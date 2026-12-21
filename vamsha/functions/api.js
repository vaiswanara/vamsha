/**
 * Vamsha Cloudflare Pages Functions API Handler
 * Handles all tree operations (Profiles, History, Submissions, Cloudinary)
 * powered by Cloudflare KV namespace and Cloudinary.
 */

// Helper to hash passwords to SHA-256 for comparisons
async function sha256(message) {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// Helper to generate Cloudinary signature
async function generateCloudinarySignature(params, apiSecret) {
  const sortedKeys = Object.keys(params).sort();
  const paramString = sortedKeys
    .map(key => `${key}=${params[key]}`)
    .join('&') + apiSecret;

  const encoder = new TextEncoder();
  const data = encoder.encode(paramString);
  const hashBuffer = await crypto.subtle.digest('SHA-1', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// Helper to get PID Prefix dynamically
function getPidPrefix(env, settings) {
  return settings?.pidPrefix || env?.PID_PREFIX || env?.VITE_PID_PREFIX || 'PID';
}

// --- Authentication (Stage 1 security) ---
// Passwords come ONLY from Cloudflare secrets: ADMIN_PASSWORD / FAMILY_PASSWORD.
// Each secret may be the plaintext password or its SHA-256 hex hash.
// Optional SESSION_SECRET signs session tokens; if unset, a server-side
// secret above is used as the signing key (never sent to the browser).
// There are intentionally NO fallback passwords/hashes in code.

function timingSafeEqual(a, b) {
  const aa = new TextEncoder().encode(String(a));
  const bb = new TextEncoder().encode(String(b));
  let diff = aa.length ^ bb.length;
  const len = Math.max(aa.length, bb.length);
  for (let i = 0; i < len; i++) diff |= (aa[i % aa.length] || 0) ^ (bb[i % bb.length] || 0);
  return diff === 0;
}

async function passwordMatches(input, secret) {
  if (!input || !secret) return false;
  if (/^[a-fA-F0-9]{64}$/.test(secret)) {
    return timingSafeEqual(await sha256(input), secret.toLowerCase());
  }
  return timingSafeEqual(input, secret);
}

function sessionSigningKey(env) {
  return env.SESSION_SECRET || env.ADMIN_PASSWORD || env.FAMILY_PASSWORD || '';
}

function b64urlEncode(bytes) {
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

async function hmacSign(env, payloadB64) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(sessionSigningKey(env)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return b64urlEncode(new Uint8Array(sig));
}

async function createSessionToken(env, auth) {
  if (!sessionSigningKey(env)) return null;
  const payload = {
    role: auth.role,
    branchId: auth.branchId || null,
    rootPid: auth.rootPid || null,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, // 12 hours
  };
  const payloadB64 = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  return `${payloadB64}.${await hmacSign(env, payloadB64)}`;
}

async function verifySessionToken(env, token) {
  if (!token || !sessionSigningKey(env)) return null;
  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const expected = await hmacSign(env, parts[0]);
  if (!timingSafeEqual(expected, parts[1])) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!['admin', 'family', 'branch'].includes(payload.role)) return null;
    return { authorized: true, role: payload.role, branchId: payload.branchId || undefined, rootPid: payload.rootPid || undefined };
  } catch (e) { return null; }
}

// Verify a plaintext password (login only). Returns auth metadata or null.
async function verifyPassword(env, input) {
  if (!input) return null;
  if (await passwordMatches(input, env.ADMIN_PASSWORD)) return { authorized: true, role: 'admin' };
  if (await passwordMatches(input, env.FAMILY_PASSWORD)) return { authorized: true, role: 'family' };
  const KV = env.VAMSHA_KV;
  if (KV) {
    try {
      const settings = await readSettings(env);
      if (settings) {
        if (settings.familyBranches) {
          const hashed = await sha256(input);
          for (const [branchId, branchConfig] of Object.entries(settings.familyBranches)) {
            if (branchConfig.passwordHash && timingSafeEqual(hashed, String(branchConfig.passwordHash).toLowerCase())) {
              return { authorized: true, role: 'branch', branchId, rootPid: branchConfig.rootPid };
            }
          }
        }
      }
    } catch (e) {}
  }
  return null;
}

function roleSatisfies(auth, role) {
  if (!auth || !auth.authorized) return false;
  if (role === 'admin') return auth.role === 'admin';
  return true; // family-level: admin, family and branch all qualify
}

// Check authorization. Preferred: Authorization: Bearer <session token>.
// Legacy X-Admin-Password / X-Family-Password headers are still accepted
// (value may be a session token or, during transition, the password),
// but passwords in URL query parameters are NOT accepted.
async function checkAuthorization(request, env, role = 'family') {
  const authHeader = request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const auth = await verifySessionToken(env, authHeader.slice(7).trim());
    if (auth) return roleSatisfies(auth, role) ? auth : { authorized: false };
  }
  for (const header of ['X-Admin-Password', 'X-Family-Password']) {
    const value = request.headers.get(header) || '';
    if (!value) continue;
    const tokenAuth = await verifySessionToken(env, value);
    if (tokenAuth) return roleSatisfies(tokenAuth, role) ? tokenAuth : { authorized: false };
    const pwdAuth = await verifyPassword(env, value);
    if (pwdAuth) return roleSatisfies(pwdAuth, role) ? pwdAuth : { authorized: false };
  }
  return { authorized: false };
}

async function isAuthorized(request, env, role = 'family') {
  const auth = await checkAuthorization(request, env, role);
  return auth.authorized;
}

// --- Public masked view ---
// Unauthenticated visitors may view the tree (names, parents, gotram,
// photo, email). Sensitive fields are masked HERE, server-side, so the
// raw values are never sent to the browser. Family/admin/branch login
// reveals the full values.
function maskPhone(v) {
  const digits = String(v).replace(/\D/g, '');
  return digits.length > 5 ? digits.slice(0, 5) + '*****' : '*****';
}
function maskProfile(p) {
  if (!p || typeof p !== 'object') return p;
  const m = { ...p, _masked: true };
  for (const k of ['phone', 'phoneNumber', 'mobile', 'contactNumber', 'whatsapp']) {
    if (m[k]) m[k] = maskPhone(m[k]);
  }
  for (const k of ['dob', 'dateOfBirth', 'birthDate']) {
    if (m[k]) m[k] = '**-***-*****';
  }
  for (const k of ['birthTime', 'timeOfBirth', 'birth_time']) {
    if (m[k]) m[k] = '**:**';
  }
  for (const k of ['rashi', 'nakshatra', 'star', 'birthStar']) {
    if (m[k]) m[k] = '*****';
  }
  if (m.deathDate) {
    const year = String(m.deathDate).match(/\d{4}/);
    m.deathDate = year ? `**-***-${year[0]}` : '**-***-*****';
  }
  if (m.notes) m.notes = '';
  // email is intentionally left visible (owner decision).
  return m;
}
function hasMaskedValues(profiles) {
  return Array.isArray(profiles) && profiles.some(p => p && (
    p._masked === true ||
    [p.phone, p.dob, p.rashi, p.nakshatra, p.birthTime].some(v => typeof v === 'string' && v.includes('*****'))
  ));
}

function getReachableProfiles(profiles, startPid) {
  if (!startPid) return profiles;
  
  const profilesMap = {};
  profiles.forEach(p => {
    if (p.pid) {
      profilesMap[p.pid] = p;
    }
  });

  if (!profilesMap[startPid]) return [];

  const visited = new Set([startPid]);
  const queue = [startPid];

  while (queue.length > 0) {
    const currPid = queue.shift();
    const p = profilesMap[currPid];
    if (!p) continue;

    const add = (nextId) => {
      if (nextId && !visited.has(nextId) && profilesMap[nextId]) {
        visited.add(nextId);
        queue.push(nextId);
      }
    };

    // 1. Parents
    if (p.fatherId) add(p.fatherId);
    if (p.motherId) add(p.motherId);

    // 2. Children
    profiles.forEach(other => {
      if (other.fatherId === currPid || other.motherId === currPid) {
        add(other.pid);
      }
    });

    // 3. Spouses
    if (p.spouseIds && Array.isArray(p.spouseIds)) {
      p.spouseIds.forEach(spouseId => add(spouseId));
    }
    // Bidirectional spouses
    profiles.forEach(other => {
      if (other.spouseIds && Array.isArray(other.spouseIds) && other.spouseIds.includes(currPid)) {
        add(other.pid);
      }
    });

    // 4. Siblings
    const fatherId = p.fatherId;
    const motherId = p.motherId;
    if (fatherId || motherId) {
      profiles.forEach(other => {
        if (other.pid === currPid) return;
        const sameFather = fatherId && other.fatherId === fatherId;
        const sameMother = motherId && other.motherId === motherId;
        if (sameFather || sameMother) {
          add(other.pid);
        }
      });
    }
  }

  return profiles.filter(p => visited.has(p.pid));
}

// Upload file helper to Cloudinary (signed upload)
// pid: optional person ID (e.g. 'PID0001') — when provided, saves as PID0001.jpg (no timestamp)
async function uploadToCloudinary(fileBlob, cloudName, apiKey, apiSecret, pid = '') {
  const timestamp = Math.floor(Date.now() / 1000);
  // If PID is known → save as vamsha/PID0001 (clean overwrite of previous photo)
  // If no PID     → add timestamp+random suffix to avoid collisions
  let publicId;
  const randomSuffix = Math.random().toString(36).substring(2, 8);
  if (pid) {
    // Cloudinary: PID0001_ab3xf7 (random suffix prevents overwrite, no timestamp)
    publicId = `vamsha/${pid.trim().toUpperCase()}_${randomSuffix}`;
  } else {
    publicId = `vamsha/upload_${randomSuffix}`;
  }
  const signatureParams = { folder: 'vamsha', public_id: publicId, timestamp };
  const signature = await generateCloudinarySignature(signatureParams, apiSecret);

  const uploadFormData = new FormData();
  uploadFormData.append('file', fileBlob);
  uploadFormData.append('api_key', apiKey);
  uploadFormData.append('timestamp', timestamp.toString());
  uploadFormData.append('public_id', publicId);
  uploadFormData.append('folder', 'vamsha');
  uploadFormData.append('signature', signature);

  const cloudinaryUrl = `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`;
  const uploadRes = await fetch(cloudinaryUrl, {
    method: 'POST',
    body: uploadFormData
  });

  if (!uploadRes.ok) {
    const errorText = await uploadRes.text();
    throw new Error(`Cloudinary upload failed: ${errorText}`);
  }

  return uploadRes.json();
}


// --- Stage 2: D1 data layer (binding VAMSHA_DB, database vamsha-db) ---
// D1 is the primary store after migration; KV remains a fallback/mirror so
// live data is never lost if D1 is empty or not yet migrated.
// Tables: profiles(pid,data,updated_at), pending(pending_id,data,submitted_at),
// history(id,pid,action,timestamp,data), settings(key,data), meta(key,value).
let schemaReady=null;
async function ensureSchema(env){
  const db=env.VAMSHA_DB; if(!db) return false;
  if(!schemaReady){
    schemaReady=(async()=>{
      await db.batch([
        db.prepare("CREATE TABLE IF NOT EXISTS profiles (pid TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT)"),
        db.prepare("CREATE TABLE IF NOT EXISTS pending (pending_id TEXT PRIMARY KEY, data TEXT NOT NULL, submitted_at TEXT)"),
        db.prepare("CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, pid TEXT, action TEXT, timestamp TEXT, data TEXT NOT NULL)"),
        db.prepare("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, data TEXT NOT NULL)"),
        db.prepare("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)"),
      ]);
      return true;
    })().catch(e=>{ schemaReady=null; throw e; });
  }
  return schemaReady;
}
async function d1Migrated(env){
  if(!env.VAMSHA_DB) return false;
  try{ await ensureSchema(env);
    const row=await env.VAMSHA_DB.prepare("SELECT value FROM meta WHERE key='migrated_at'").first();
    return !!row;
  }catch(e){ return false; }
}
async function kvJson(env,key,fallback){
  try{ if(!env.VAMSHA_KV) return fallback; const v=await env.VAMSHA_KV.get(key); return v?JSON.parse(v):fallback; }catch(e){ return fallback; }
}
async function readProfiles(env){
  if(await d1Migrated(env)){
    try{
      const {results}=await env.VAMSHA_DB.prepare("SELECT data FROM profiles ORDER BY pid").all();
      const rows=results.map(r=>{try{return JSON.parse(r.data)}catch(e){return null}}).filter(Boolean);
      if(rows.length) return rows;
    }catch(e){ /* D1 read failed: fall through to KV mirror */ }
  }
  const v=await kvJson(env,'profiles',null);
  return Array.isArray(v)?v:null;
}
async function readSettings(env){
  if(await d1Migrated(env)){
    try{
      const row=await env.VAMSHA_DB.prepare("SELECT data FROM settings WHERE key='settings'").first();
      if(row){ try{return JSON.parse(row.data)}catch(e){} }
    }catch(e){ /* fall through to KV mirror */ }
  }
  return kvJson(env,'settings',null);
}
async function readPending(env){
  if(await d1Migrated(env)){
    try{
      const {results}=await env.VAMSHA_DB.prepare("SELECT data FROM pending ORDER BY submitted_at").all();
      return results.map(r=>{try{return JSON.parse(r.data)}catch(e){return null}}).filter(Boolean);
    }catch(e){ /* fall through to KV mirror */ }
  }
  const v=await kvJson(env,'pending',[]); return Array.isArray(v)?v:[];
}
async function readHistory(env){
  if(await d1Migrated(env)){
    try{
      const {results}=await env.VAMSHA_DB.prepare("SELECT data FROM history ORDER BY id").all();
      return results.map(r=>{try{return JSON.parse(r.data)}catch(e){return null}}).filter(Boolean);
    }catch(e){ /* fall through to KV mirror */ }
  }
  const v=await kvJson(env,'history',[]); return Array.isArray(v)?v:[];
}
function pidNumber(pid,prefix){
  const m=String(pid||'').toUpperCase().match(new RegExp('^'+prefix+'(\\d+)$'));
  return m?parseInt(m[1],10):0;
}
async function allocatePid(env,profiles,prefix){
  let next=0;
  (profiles||[]).forEach(p=>{ next=Math.max(next,pidNumber(p.pid,prefix)); });
  if(env.VAMSHA_DB){
    await ensureSchema(env);
    const row=await env.VAMSHA_DB.prepare("SELECT value FROM meta WHERE key='pid_counter'").first();
    if(row) next=Math.max(next,parseInt(row.value,10)||0);
    next+=1;
    await env.VAMSHA_DB.prepare("INSERT INTO meta(key,value) VALUES('pid_counter',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(next)).run();
  } else next+=1;
  return prefix+String(next).padStart(4,'0');
}
// Per-profile write: upsert changed, delete removed. KV mirror kept.
async function writeProfiles(env,newProfiles,oldProfiles){
  const now=new Date().toISOString();
  if(env.VAMSHA_DB && await d1Migrated(env)){
    const oldMap=new Map((oldProfiles||[]).map(p=>[p.pid,JSON.stringify(p)]));
    const newPids=new Set(newProfiles.map(p=>p.pid));
    const stmts=[];
    for(const p of newProfiles){
      const data=JSON.stringify(p);
      if(oldMap.get(p.pid)!==data)
        stmts.push(env.VAMSHA_DB.prepare("INSERT INTO profiles(pid,data,updated_at) VALUES(?,?,?) ON CONFLICT(pid) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at").bind(p.pid,data,now));
    }
    for(const pid of oldMap.keys())
      if(!newPids.has(pid)) stmts.push(env.VAMSHA_DB.prepare("DELETE FROM profiles WHERE pid=?").bind(pid));
    for(let i=0;i<stmts.length;i+=100) await env.VAMSHA_DB.batch(stmts.slice(i,i+100));
  }
  if(env.VAMSHA_KV) await env.VAMSHA_KV.put('profiles',JSON.stringify(newProfiles));
  await setMeta(env,'last_mirror_at',now);
}
async function writeSettings(env,settings){
  if(env.VAMSHA_DB && await d1Migrated(env))
    await env.VAMSHA_DB.prepare("INSERT INTO settings(key,data) VALUES('settings',?) ON CONFLICT(key) DO UPDATE SET data=excluded.data").bind(JSON.stringify(settings)).run();
  if(env.VAMSHA_KV) await env.VAMSHA_KV.put('settings',JSON.stringify(settings));
}
async function writePending(env,pending){
  if(env.VAMSHA_DB && await d1Migrated(env)){
    const stmts=[env.VAMSHA_DB.prepare("DELETE FROM pending")];
    for(const s of pending) stmts.push(env.VAMSHA_DB.prepare("INSERT OR REPLACE INTO pending(pending_id,data,submitted_at) VALUES(?,?,?)").bind(s.pendingId||'',JSON.stringify(s),s.submittedAt||''));
    for(let i=0;i<stmts.length;i+=100) await env.VAMSHA_DB.batch(stmts.slice(i,i+100));
  }
  if(env.VAMSHA_KV) await env.VAMSHA_KV.put('pending',JSON.stringify(pending));
}
async function appendHistory(env,entries){
  if(!entries.length) return;
  if(env.VAMSHA_DB && await d1Migrated(env)){
    const stmts=entries.map(e=>env.VAMSHA_DB.prepare("INSERT INTO history(pid,action,timestamp,data) VALUES(?,?,?,?)").bind(e.pid||'',e.action||'',e.timestamp||'',JSON.stringify(e)));
    for(let i=0;i<stmts.length;i+=100) await env.VAMSHA_DB.batch(stmts.slice(i,i+100));
  }
  const existing=await kvJson(env,'history',[]);
  if(env.VAMSHA_KV) await env.VAMSHA_KV.put('history',JSON.stringify([...(Array.isArray(existing)?existing:[]),...entries]));
}
// Idempotent KV -> D1 copy. Safe to run repeatedly; D1 rows are upserted.
async function migrateKvToD1(env){
  if(!env.VAMSHA_DB) throw new Error('D1 binding VAMSHA_DB is not bound to this project.');
  await ensureSchema(env);
  const profiles=await kvJson(env,'profiles',[]);
  const settings=await kvJson(env,'settings',null);
  const pending=await kvJson(env,'pending',[]);
  const history=await kvJson(env,'history',[]);
  const now=new Date().toISOString(); const stmts=[];
  let maxPid=0;
  for(const p of (Array.isArray(profiles)?profiles:[])){
    if(!p.pid) continue;
    maxPid=Math.max(maxPid,pidNumber(p.pid,'PID'));
    stmts.push(env.VAMSHA_DB.prepare("INSERT INTO profiles(pid,data,updated_at) VALUES(?,?,?) ON CONFLICT(pid) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at").bind(p.pid,JSON.stringify(p),now));
  }
  if(settings) stmts.push(env.VAMSHA_DB.prepare("INSERT INTO settings(key,data) VALUES('settings',?) ON CONFLICT(key) DO UPDATE SET data=excluded.data").bind(JSON.stringify(settings)));
  for(const s of (Array.isArray(pending)?pending:[]))
    stmts.push(env.VAMSHA_DB.prepare("INSERT OR REPLACE INTO pending(pending_id,data,submitted_at) VALUES(?,?,?)").bind(s.pendingId||'',JSON.stringify(s),s.submittedAt||''));
  for(let i=0;i<stmts.length;i+=100) await env.VAMSHA_DB.batch(stmts.slice(i,i+100));
  // History: replace wholesale to stay idempotent (no natural key).
  const h=[env.VAMSHA_DB.prepare("DELETE FROM history")];
  for(const e of (Array.isArray(history)?history:[]))
    h.push(env.VAMSHA_DB.prepare("INSERT INTO history(pid,action,timestamp,data) VALUES(?,?,?,?)").bind(e.pid||'',e.action||'',e.timestamp||'',JSON.stringify(e)));
  for(let i=0;i<h.length;i+=100) await env.VAMSHA_DB.batch(h.slice(i,i+100));
  await env.VAMSHA_DB.batch([
    env.VAMSHA_DB.prepare("INSERT INTO meta(key,value) VALUES('migrated_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(now),
    env.VAMSHA_DB.prepare("INSERT INTO meta(key,value) VALUES('pid_counter',?) ON CONFLICT(key) DO UPDATE SET value=MAX(CAST(value AS INTEGER),CAST(excluded.value AS INTEGER))").bind(String(maxPid)),
  ]);
  return { profiles:(profiles||[]).length, pending:(pending||[]).length, history:(history||[]).length, settings:!!settings, migrated_at:now };
}


// --- Backup / Restore (admin only) ---
const BACKUP_VERSION = 1;
async function getMeta(env,key){
  if(env.VAMSHA_DB){ try{ await ensureSchema(env); const r=await env.VAMSHA_DB.prepare("SELECT value FROM meta WHERE key=?").bind(key).first(); if(r) return r.value; }catch(e){} }
  if(env.VAMSHA_KV){ try{ return await env.VAMSHA_KV.get('meta_'+key); }catch(e){} }
  return null;
}
async function setMeta(env,key,value){
  if(env.VAMSHA_DB){ try{ await ensureSchema(env); await env.VAMSHA_DB.prepare("INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key,String(value)).run(); }catch(e){} }
  if(env.VAMSHA_KV){ try{ await env.VAMSHA_KV.put('meta_'+key,String(value)); }catch(e){} }
}
async function replaceHistory(env,history){
  if(env.VAMSHA_DB && await d1Migrated(env)){
    const stmts=[env.VAMSHA_DB.prepare("DELETE FROM history")];
    for(const e of history) stmts.push(env.VAMSHA_DB.prepare("INSERT INTO history(pid,action,timestamp,data) VALUES(?,?,?,?)").bind(e.pid||'',e.action||'',e.timestamp||'',JSON.stringify(e)));
    for(let i=0;i<stmts.length;i+=100) await env.VAMSHA_DB.batch(stmts.slice(i,i+100));
  }
  if(env.VAMSHA_KV) await env.VAMSHA_KV.put('history',JSON.stringify(history));
}
async function buildBackup(env){
  const [profiles,settings,pending,history]=await Promise.all([
    readProfiles(env).then(v=>Array.isArray(v)?v:[]),
    readSettings(env).then(v=>v||{}),
    readPending(env), readHistory(env)]);
  return { app:'vamsha', backup_version:BACKUP_VERSION, exported_at:new Date().toISOString(),
    source:(await d1Migrated(env))?'d1':'kv',
    counts:{profiles:profiles.length,pending:pending.length,history:history.length,settings:Object.keys(settings||{}).length},
    profiles, settings, pending, history };
}
function validateBackup(data){
  const errors=[];
  let b=data;
  if(Array.isArray(data)) b={app:'vamsha',backup_version:0,profiles:data,settings:null,pending:[],history:[]}; // legacy data.json
  if(!b||typeof b!=='object'||Array.isArray(b)) return {valid:false,errors:['Backup must be a JSON object.']};
  if(b.app && b.app!=='vamsha') errors.push('This backup is not from Vamsha.');
  if(b.backup_version!==undefined && (!Number.isInteger(b.backup_version)||b.backup_version<0||b.backup_version>BACKUP_VERSION))
    errors.push('Unsupported backup version: '+b.backup_version);
  if(!Array.isArray(b.profiles)) errors.push('profiles must be an array.');
  else {
    if(b.profiles.length===0) errors.push('Backup contains no profiles. Use Wipe instead if you really want to clear data.');
    const seen=new Set();
    b.profiles.forEach((pr,i)=>{
      if(!pr||typeof pr!=='object') errors.push('Profile #'+(i+1)+' is not an object.');
      else if(!pr.pid||typeof pr.pid!=='string') errors.push('Profile #'+(i+1)+' has no pid.');
      else if(seen.has(pr.pid)) errors.push('Duplicate pid: '+pr.pid);
      else seen.add(pr.pid);
    });
    if(hasMaskedValues(b.profiles)) errors.push('Backup contains masked public data; refusing to restore it.');
  }
  if(b.settings!==undefined && b.settings!==null && (typeof b.settings!=='object'||Array.isArray(b.settings))) errors.push('settings must be an object.');
  for(const k of ['pending','history']) if(b[k]!==undefined && !Array.isArray(b[k])) errors.push(k+' must be an array.');
  if(b.counts && Array.isArray(b.profiles) && b.counts.profiles!==undefined && b.counts.profiles!==b.profiles.length)
    errors.push('Profile count does not match backup header.');
  const counts={profiles:Array.isArray(b.profiles)?b.profiles.length:0,
    pending:Array.isArray(b.pending)?b.pending.length:0,
    history:Array.isArray(b.history)?b.history.length:0};
  return {valid:errors.length===0,errors,counts,backup_version:b.backup_version??0,exported_at:b.exported_at||null,backup:b};
}
async function backupStatus(env){
  const [profiles,pending,history]=await Promise.all([
    readProfiles(env).then(v=>Array.isArray(v)?v.length:0),readPending(env).then(v=>v.length),readHistory(env).then(v=>v.length)]);
  return { success:true, backup_version:BACKUP_VERSION,
    last_backup_at:await getMeta(env,'last_backup_at'),
    last_backup_version:await getMeta(env,'last_backup_version'),
    last_restore_at:await getMeta(env,'last_restore_at'),
    counts:{profiles,pending,history},
    automatic_backup:{ enabled:!!(env.VAMSHA_DB&&env.VAMSHA_KV),
      method:(env.VAMSHA_DB&&env.VAMSHA_KV)?'Every save is mirrored from D1 to KV automatically; a pre-restore snapshot is kept before any restore.':'Bind both D1 (VAMSHA_DB) and KV (VAMSHA_KV) for automatic mirroring.',
      last_mirror_at:await getMeta(env,'last_mirror_at'),
      pre_restore_snapshot_at:await getMeta(env,'pre_restore_snapshot_at') } };
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const method = request.method;
  const action = url.searchParams.get('action') || '';

  // Initialize KV Namespace check
  const KV = env.VAMSHA_KV;
  if (!KV && !env.VAMSHA_DB) {
    return new Response(JSON.stringify({ error: 'No data store bound: add KV binding VAMSHA_KV and/or D1 binding VAMSHA_DB to this environment (Production and Preview separately) in Cloudflare Pages Settings > Bindings, then redeploy.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Set CORS headers
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Content-Type': 'application/json'
  };

  if (method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // ─── GET ROUTER ───────────────────────────────────────────────────────────
    if (method === 'GET') {
      if (action === 'get_pending') {
        if (!await isAuthorized(request, env, 'admin')) {
          return new Response(JSON.stringify({ error: 'Unauthorized admin credentials.' }), { status: 401, headers: corsHeaders });
        }
        return new Response(JSON.stringify(await readPending(env)), { headers: corsHeaders });
      }

      if (action === 'history' || action === 'get_history') {
        if (!await isAuthorized(request, env, 'family')) {
          return new Response(JSON.stringify({ error: 'Unauthorized history access.' }), { status: 401, headers: corsHeaders });
        }
        return new Response(JSON.stringify(await readHistory(env)), { headers: corsHeaders });
      }

      if (action === 'get_settings' || action === 'settings') {
        // Public masked view: settings are readable without login, but
        // branch password hashes are stripped below for non-admins.
        const auth = await checkAuthorization(request, env, 'family');

        let parsedSettings = await readSettings(env);
        if (!parsedSettings) {
          parsedSettings = {
            adminUploadService: 'cloudinary',
            userUploadService: 'cloudinary'
          };
        }

        // Secure: strip familyBranches if not admin!
        if (auth.role !== 'admin') {
          delete parsedSettings.familyBranches;
        }

        return new Response(JSON.stringify(parsedSettings), { headers: corsHeaders });
      }

      // Default: get profiles. Public masked view: no login needed to
      // view the tree; unauthenticated responses are masked server-side.
      const auth = await checkAuthorization(request, env, 'family');

      let parsedProfiles = await readProfiles(env);
      if (!parsedProfiles) {
        try {
          const fallbackRes = await fetch(`${url.origin}/data.json`);
          if (fallbackRes.ok) {
            const fetchedText = await fallbackRes.text();
            try {
              parsedProfiles = JSON.parse(fetchedText);
              if(KV) await KV.put('profiles', fetchedText);
            } catch (jsonErr) {
              parsedProfiles = [];
            }
          }
        } catch (err) {}
      }

      parsedProfiles = Array.isArray(parsedProfiles) ? parsedProfiles : [];
      const masked = !auth.authorized;
      if (masked) parsedProfiles = parsedProfiles.map(maskProfile);

      // Filter profiles if it's a branch login
      const responseHeaders = { ...corsHeaders, 'X-Vamsha-Masked': masked ? '1' : '0' };
      if (auth.authorized && auth.role === 'branch' && auth.rootPid) {
        parsedProfiles = getReachableProfiles(parsedProfiles, auth.rootPid);
        responseHeaders['X-Active-Branch-Id'] = auth.branchId;
        responseHeaders['X-Active-Branch-Root-Pid'] = auth.rootPid;
      } else if (auth.authorized && auth.role === 'admin') {
        responseHeaders['X-Active-Branch-Id'] = 'ADMIN';
      }

      // Expose headers for CORS
      responseHeaders['Access-Control-Expose-Headers'] = 'X-Active-Branch-Id, X-Active-Branch-Root-Pid, X-Vamsha-Masked';

      return new Response(JSON.stringify(parsedProfiles), { headers: responseHeaders });
    }

    // ─── POST ROUTER ──────────────────────────────────────────────────────────
    if (method === 'POST') {
      const contentType = request.headers.get('content-type') || '';

      // JSON parsing routes
      if (contentType.includes('application/json')) {
        const body = await request.json();
        const reqAction = body.action || action;

        // 0a. Login: exchange password (JSON body) for a signed session token.
        // The browser stores only the token, never the plaintext password.
        if (reqAction === 'login') {
          if (!env.ADMIN_PASSWORD && !env.FAMILY_PASSWORD) {
            return new Response(JSON.stringify({ error: 'Server authentication is not configured. Set ADMIN_PASSWORD and FAMILY_PASSWORD secrets in Cloudflare.' }), { status: 503, headers: corsHeaders });
          }
          const auth = await verifyPassword(env, body.password || '');
          if (!auth || (body.role === 'admin' && auth.role !== 'admin')) {
            return new Response(JSON.stringify({ error: 'Incorrect password' }), { status: 401, headers: corsHeaders });
          }
          const token = await createSessionToken(env, auth);
          if (!token) {
            return new Response(JSON.stringify({ error: 'Server session signing is not configured.' }), { status: 503, headers: corsHeaders });
          }
          return new Response(JSON.stringify({
            success: true, token, role: auth.role,
            branchId: auth.branchId || null, rootPid: auth.rootPid || null,
          }), { headers: corsHeaders });
        }

        // 0. Handle AdminGate password verification ping
        if (body && body.__ping) {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized admin credentials.' }), { status: 401, headers: corsHeaders });
          }
          return new Response(JSON.stringify({ success: true, ping: true }), { headers: corsHeaders });
        }

        // 0b. Stage 2: D1 status / migration / PID allocation (admin only)
        if (reqAction === 'd1_status' || reqAction === 'migrate_kv_to_d1' || reqAction === 'allocate_pid') {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized.' }), { status: 401, headers: corsHeaders });
          }
          if (!env.VAMSHA_DB) {
            return new Response(JSON.stringify({ error: 'D1 binding VAMSHA_DB is not bound to this project.' }), { status: 503, headers: corsHeaders });
          }
          if (reqAction === 'migrate_kv_to_d1') {
            const result = await migrateKvToD1(env);
            return new Response(JSON.stringify({ success: true, ...result }), { headers: corsHeaders });
          }
          if (reqAction === 'allocate_pid') {
            const profiles = await readProfiles(env) || [];
            const settings = await readSettings(env) || {};
            const pid = await allocatePid(env, profiles, getPidPrefix(env, settings));
            return new Response(JSON.stringify({ success: true, pid }), { headers: corsHeaders });
          }
          await ensureSchema(env);
          const counts = {};
          for (const t of ['profiles','pending','history']) {
            const row = await env.VAMSHA_DB.prepare(`SELECT COUNT(*) AS c FROM ${t}`).first();
            counts[t] = row ? row.c : 0;
          }
          return new Response(JSON.stringify({ success: true, migrated: await d1Migrated(env), counts }), { headers: corsHeaders });
        }


        // 0c. Backup / Restore (admin only)
        if (['backup_status','download_backup','validate_backup','restore_backup'].includes(reqAction)) {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized.' }), { status: 401, headers: corsHeaders });
          }
          if (reqAction === 'backup_status') {
            return new Response(JSON.stringify(await backupStatus(env)), { headers: corsHeaders });
          }
          if (reqAction === 'download_backup') {
            const backup = await buildBackup(env);
            await setMeta(env,'last_backup_at',backup.exported_at);
            await setMeta(env,'last_backup_version',String(backup.backup_version));
            return new Response(JSON.stringify({ success:true, backup }), { headers: corsHeaders });
          }
          if (reqAction === 'validate_backup') {
            const v = validateBackup(body.backup);
            return new Response(JSON.stringify({ success:true, valid:v.valid, errors:v.errors, counts:v.counts, backup_version:v.backup_version, exported_at:v.exported_at }), { headers: corsHeaders });
          }
          // restore_backup: explicit confirm required, validated, snapshot first
          if (body.confirm !== true) {
            return new Response(JSON.stringify({ error: 'Restore not confirmed.' }), { status: 400, headers: corsHeaders });
          }
          const v = validateBackup(body.backup);
          if (!v.valid) {
            return new Response(JSON.stringify({ error: 'Invalid backup: ' + v.errors.join(' '), errors:v.errors }), { status: 400, headers: corsHeaders });
          }
          const snapshot = await buildBackup(env);
          if (env.VAMSHA_KV) await env.VAMSHA_KV.put('backup_pre_restore', JSON.stringify(snapshot));
          await setMeta(env,'pre_restore_snapshot_at',snapshot.exported_at);
          const b = v.backup;
          const oldProfiles = await readProfiles(env) || [];
          const profiles = b.profiles.map(pr=>{ const c={...pr}; delete c._masked; return c; });
          await writeProfiles(env, profiles, oldProfiles);
          if (b.settings) await writeSettings(env, b.settings);
          if (Array.isArray(b.pending)) await writePending(env, b.pending);
          if (Array.isArray(b.history)) await replaceHistory(env, b.history);
          const restoredAt = new Date().toISOString();
          await setMeta(env,'last_restore_at',restoredAt);
          await appendHistory(env,[{pid:'',action:'restore_backup',timestamp:restoredAt,oldData:{profiles:oldProfiles.length}}]);
          return new Response(JSON.stringify({ success:true, restored_at:restoredAt, counts:v.counts, pre_restore_snapshot_at:snapshot.exported_at }), { headers: corsHeaders });
        }

        // 1. Download image and pipe to Cloudinary
        if (reqAction === 'download_photo') {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized.' }), { status: 401, headers: corsHeaders });
          }
          let { url: imageUrl, pid, apiKey, apiSecret, cloudName } = body;
          
          if (!cloudName) cloudName = env.CLOUDINARY_CLOUD_NAME || 'klr3yhep';
          if (!apiKey) apiKey = env.CLOUDINARY_API_KEY || '896888396441996';
          if (!apiSecret) apiSecret = env.CLOUDINARY_API_SECRET || '';

          if (!imageUrl || !pid || !apiKey || !apiSecret || !cloudName) {
            return new Response(JSON.stringify({ error: 'Missing parameters for Cloudinary upload.' }), { status: 400, headers: corsHeaders });
          }

          const imageRes = await fetch(imageUrl);
          if (!imageRes.ok) {
            throw new Error(`Failed to fetch image from source URL: ${imageUrl}`);
          }
          const imageBlob = await imageRes.blob();
          const cloudData = await uploadToCloudinary(imageBlob, cloudName, apiKey, apiSecret);

          return new Response(JSON.stringify({
            success: true,
            secure_url: cloudData.secure_url,
            public_id: cloudData.public_id
          }), { headers: corsHeaders });
        }

        // 2. Save settings
        if (reqAction === 'save_settings') {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized.' }), { status: 401, headers: corsHeaders });
          }
          // Clean up action parameter from payload if it was sent in body
          const settingsToSave = { ...body };
          delete settingsToSave.action;
          await writeSettings(env, settingsToSave);
          return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        }

        // 3. Cloudinary Bulk Sync scan
        if (reqAction === 'bulk_map_cloudinary') {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized.' }), { status: 401, headers: corsHeaders });
          }
          let { apiKey, apiSecret, cloudName, updateDb } = body;
          if (!cloudName) {
            cloudName = env.CLOUDINARY_CLOUD_NAME;
            if (!cloudName) {
              const settings = await readSettings(env);
              if (settings) cloudName = settings.cloudinaryCloudName;
            }
            if (!cloudName) {
              cloudName = 'klr3yhep';
            }
          }

          if (!apiKey || !apiSecret) {
            return new Response(JSON.stringify({ error: 'Cloudinary credentials missing.' }), { status: 400, headers: corsHeaders });
          }

          const auth = btoa(`${apiKey}:${apiSecret}`);
          const cloudinaryListUrl = `https://api.cloudinary.com/v1_1/${cloudName}/resources/image?max_results=500`;
          
          const cloudRes = await fetch(cloudinaryListUrl, {
            headers: { 'Authorization': `Basic ${auth}` }
          });
          
          if (!cloudRes.ok) {
            const errText = await cloudRes.text();
            throw new Error(`Cloudinary API resource fetch failed: ${errText}`);
          }

          const cloudData = await cloudRes.json();
          const resources = cloudData.resources || [];
          const urlMap = {};
          const dateMap = {};

          let settings = await readSettings(env) || {};
          const prefix = getPidPrefix(env, settings);
          const regex = new RegExp(`(${prefix}|PID)\\d+`, 'i');

          resources.forEach(resAsset => {
            const publicId = resAsset.public_id || '';
            const secureUrl = resAsset.secure_url || '';
            const createdAt = resAsset.created_at || '';

            const match = publicId.match(regex) || secureUrl.match(regex);
            if (match) {
              let pid = match[0].toUpperCase();
              const matchedPrefix = pid.startsWith('PID') ? 'PID' : prefix.toUpperCase();
              const numPart = pid.replace(matchedPrefix, '');
              if (numPart.length < 4) {
                pid = matchedPrefix + numPart.padStart(4, '0');
              }
              if (!urlMap[pid] || (createdAt && new Date(createdAt) > new Date(dateMap[pid]))) {
                urlMap[pid] = secureUrl;
                dateMap[pid] = createdAt;
              }
            }
          });

          // Fetch profiles
          let profiles = await readProfiles(env) || [];
          let updatedCount = 0;
          const updatedMappings = [];

          const updatedProfiles = profiles.map(profile => {
            const pid = (profile.pid || '').toUpperCase();
            const fullName = `${profile.firstName || ''} ${profile.surName || ''}`.trim();
            if (pid && urlMap[pid]) {
              updatedCount++;
              updatedMappings.push({
                pid,
                name: fullName,
                photoUrl: urlMap[pid]
              });
              if (updateDb !== false) {
                return { ...profile, photoUrl: urlMap[pid] };
              }
            }
            return profile;
          });

          if (updateDb !== false && updatedCount > 0) {
            await writeProfiles(env, updatedProfiles, profiles);
          }

          return new Response(JSON.stringify({
            success: true,
            updatedCount,
            mappings: updatedMappings
          }), { headers: corsHeaders });
        }

        // 4. Local Bulk Sync scan (not supported on serverless disk, return message)
        if (reqAction === 'bulk_map_local') {
          return new Response(JSON.stringify({ error: 'Local server folder scanning is not supported in Serverless KV mode.' }), { status: 400, headers: corsHeaders });
        }

        // Default: save profiles
        if (Array.isArray(body)) {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized admin credentials.' }), { status: 401, headers: corsHeaders });
          }
          if (hasMaskedValues(body)) {
            return new Response(JSON.stringify({ error: 'Refusing to save masked public data. Reload after admin login to load full details first.' }), { status: 400, headers: corsHeaders });
          }
          body.forEach(p => { if (p) delete p._masked; });

          let oldProfiles = await readProfiles(env) || [];
          // Server-side PID allocation for new profiles without a PID.
          const allocatedPids = [];
          const settingsForPid = await readSettings(env) || {};
          const pidPrefix = getPidPrefix(env, settingsForPid);
          for (const p of body) {
            if (!p.pid || /^(NEW|TEMP|PENDING)/i.test(String(p.pid))) {
              p.pid = await allocatePid(env, [...oldProfiles, ...body], pidPrefix);
              allocatedPids.push(p.pid);
            }
          }
          const newPids = new Set(body.map(p => p.pid));
          const deletedProfiles = oldProfiles.filter(p => !newPids.has(p.pid));
          const historyEntries = [];
          const timestamp = new Date().toISOString();

          // Compute deletion logs
          deletedProfiles.forEach(oldProfile => {
            historyEntries.push({
              pid: oldProfile.pid,
              action: 'delete',
              timestamp,
              oldData: oldProfile
            });
          });

          // Compute modifications logs
          body.forEach(newProfile => {
            const oldProfile = oldProfiles.find(p => p.pid === newProfile.pid);
            if (oldProfile) {
              const changedFields = {};
              let hasChange = false;
              const allKeys = new Set([...Object.keys(oldProfile), ...Object.keys(newProfile)]);

              allKeys.forEach(key => {
                const valOld = oldProfile[key];
                const valNew = newProfile[key];
                if (JSON.stringify(valOld) !== JSON.stringify(valNew)) {
                  changedFields[key] = valOld !== undefined ? valOld : null;
                  hasChange = true;
                }
              });

              if (hasChange) {
                historyEntries.push({
                  pid: newProfile.pid,
                  action: 'edit',
                  timestamp,
                  oldData: changedFields
                });
              }
            }
          });

          await appendHistory(env, historyEntries);
          await writeProfiles(env, body, oldProfiles);
          return new Response(JSON.stringify({ success: true, profiles_saved: body.length, allocatedPids }), { headers: corsHeaders });
        }
      }

      // FormData parsing routes (uploads and submissions)
      if (contentType.includes('multipart/form-data')) {
        const formData = await request.formData();
        const action = formData.get('action') || '';

        // 1. Submit pending profile
        if (action === 'submit_pending') {
          if (!await isAuthorized(request, env, 'family')) {
            return new Response(JSON.stringify({ error: 'Invalid family passcode.' }), { status: 401, headers: corsHeaders });
          }

          const file = formData.get('photo');
          let photoUrl = '';

          // Upload file directly to Cloudinary if file size is > 0
          if (file && file.size > 0) {
            const cloudName = env.CLOUDINARY_CLOUD_NAME || 'klr3yhep';
            const apiKey = env.CLOUDINARY_API_KEY || '896888396441996';
            const apiSecret = env.CLOUDINARY_API_SECRET || '';

            if (apiSecret) {
              // Use the real PID if this is an update of an existing person, else use PENDING prefix
              const submissionPid = formData.get('isUpdateOfPid') || 'PENDING';
              const cloudData = await uploadToCloudinary(file, cloudName, apiKey, apiSecret, submissionPid);
              photoUrl = cloudData.secure_url;
            } else {
              return new Response(JSON.stringify({ error: 'Server is missing CLOUDINARY_API_SECRET configuration.' }), { status: 500, headers: corsHeaders });
            }
          }

          const pendingId = 'PENDING_' + Date.now();
          const newSubmission = {
            pendingId,
            firstName: formData.get('firstName') || '',
            surName: formData.get('surName') || '',
            gender: formData.get('gender') || 'Male',
            birthDate: formData.get('birthDate') || '',
            birthPlace: formData.get('birthPlace') || '',
            gotra: formData.get('gotra') || '',
            nakshatra: formData.get('nakshatra') || '',
            rashi: formData.get('rashi') || '',
            phone: formData.get('phone') || '',
            email: formData.get('email') || '',
            fatherNameText: formData.get('fatherNameText') || '',
            motherNameText: formData.get('motherNameText') || '',
            spouseNameText: formData.get('spouseNameText') || '',
            photoUrl: photoUrl || formData.get('photoUrl') || '',
            isUpdateOfPid: formData.get('isUpdateOfPid') || '',
            submittedAt: new Date().toISOString()
          };

          const pending = await readPending(env);
          pending.push(newSubmission);
          await writePending(env, pending);

          return new Response(JSON.stringify({ success: true, pendingId }), { headers: corsHeaders });
        }

        // 2. Delete pending submission
        if (action === 'delete_pending') {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized.' }), { status: 401, headers: corsHeaders });
          }

          const pendingId = formData.get('pendingId') || '';
          let pending = await readPending(env);
          pending = pending.filter(s => s.pendingId !== pendingId);
          await writePending(env, pending);

          return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        }

        // 3. Standard file upload
        if (action === 'upload' || formData.has('file')) {
          if (!await isAuthorized(request, env, 'admin')) {
            return new Response(JSON.stringify({ error: 'Unauthorized.' }), { status: 401, headers: corsHeaders });
          }

          const file = formData.get('file') || formData.get('photo');
          if (!file || file.size === 0) {
            return new Response(JSON.stringify({ error: 'No file provided for upload.' }), { status: 400, headers: corsHeaders });
          }

          const cloudName = env.CLOUDINARY_CLOUD_NAME || 'klr3yhep';
          const apiKey = env.CLOUDINARY_API_KEY || '896888396441996';
          const apiSecret = env.CLOUDINARY_API_SECRET || '';

          if (!apiSecret) {
            return new Response(JSON.stringify({ error: 'Server is missing CLOUDINARY_API_SECRET configuration.' }), { status: 500, headers: corsHeaders });
          }

          // Pass PID from FormData so photo is named PID0001_timestamp_random in Cloudinary
          const uploadPid = formData.get('pid') || '';
          const cloudData = await uploadToCloudinary(file, cloudName, apiKey, apiSecret, uploadPid);

          return new Response(JSON.stringify({
            success: true,
            secure_url: cloudData.secure_url,
            public_id: cloudData.public_id,
            bytes: file.size
          }), { headers: corsHeaders });
        }
      }
    }

    return new Response(JSON.stringify({ error: `Unsupported request method/action combination: ${method} ${action}` }), {
      status: 400,
      headers: corsHeaders
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: corsHeaders
    });
  }
}
