import React, { useState, useEffect, useRef } from 'react';
import { Lock, Eye, EyeOff } from 'lucide-react';
import { decryptData } from '../lib/crypto';
import { isStaticHosting, getSettingsUrl, loginWithPassword, getSessionToken, authHeaders, clearLegacyPasswords } from '../lib/api';

/**
 * DecryptionGate — family lock screen.
 * Dynamic hosting: password is exchanged once for a signed session token;
 * only the token is stored, never the plaintext password.
 * Static hosting: no password hash is shipped in code/config. Only
 * AES-encrypted data can be unlocked, with the password kept in memory
 * for that decryption only.
 */
export default function DecryptionGate({ rawData, loadError, onDecrypt, children }) {
  const isEncrypted = rawData && rawData.encrypted === true;
  const isStatic = isStaticHosting();
  const [localSettings, setLocalSettings] = useState(null);
  const [loadingSettings, setLoadingSettings] = useState(!isStatic);

  useEffect(() => { clearLegacyPasswords(); }, []);

  useEffect(() => {
    if (isStatic) return;
    fetch(getSettingsUrl(), { headers: authHeaders() })
      .then(res => {
        if (res.ok) return res.json();
        throw new Error('Not authorized');
      })
      .then(data => { setLocalSettings(data); setLoadingSettings(false); })
      .catch(() => {
        setLocalSettings({ requireFamilyLockOnPhp: true });
        setLoadingSettings(false);
      });
  }, [isStatic]);

  const requireLockOnPhp = window.VAMSHA_CONFIG?.requireFamilyLockOnPhp === true ||
                           window.VAMSHA_CONFIG?.requireFamilyLockOnPhp === 'true' ||
                           localSettings?.requireFamilyLockOnPhp === true;

  const isAuthError = loadError && (
    loadError.includes('401') ||
    loadError.toLowerCase().includes('password') ||
    loadError.toLowerCase().includes('unauthorized')
  );

  const hasSession = !!getSessionToken();
  // Public masked view: dynamic hosting no longer locks the whole tree.
  // Unauthenticated visitors see server-masked details; the banner below
  // offers family login to reveal full details. Only static encrypted
  // data still uses the full lock screen.
  const isLocked = isEncrypted;

  const adminEmail = window.VAMSHA_CONFIG?.adminContactEmail || '';
  const adminPhone = window.VAMSHA_CONFIG?.adminContactPhone || '';

  const [decryptedData, setDecryptedData] = useState(null);
  const showRevealPrompt = !isStatic && !hasSession && !(decryptedData && !decryptedData.masked);
  const [pwd, setPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const inputRef = useRef();

  const onDecryptRef = useRef(onDecrypt);
  useEffect(() => { onDecryptRef.current = onDecrypt; }, [onDecrypt]);

  useEffect(() => {
    if (!loadingSettings && !isLocked) {
      onDecryptRef.current(rawData, null, null);
      setDecryptedData(rawData);
    }
  }, [rawData, isLocked, loadingSettings]);

  useEffect(() => {
    if (isLocked && !decryptedData && !verifying) inputRef.current?.focus();
  }, [isLocked, decryptedData, verifying]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!pwd.trim()) return;
    setVerifying(true);
    setError('');
    try {
      const enteredPwd = pwd.trim();
      if (isStatic || import.meta.env.DEV) {
        if (!isEncrypted) {
          throw new Error('Static hosting cannot verify passwords. Use the server deployment to sign in.');
        }
        const decryptedText = await decryptData(rawData.data, enteredPwd);
        const parsed = JSON.parse(decryptedText);
        setPwd('');
        onDecryptRef.current(parsed, null, null);
        setDecryptedData(parsed);
      } else {
        const session = await loginWithPassword(enteredPwd);
        setPwd('');
        const { fetchProfiles } = await import('../lib/api');
        const data = await fetchProfiles();
        let branchId = data.activeBranchId || session.branchId || null;
        let rootPid = data.activeBranchRootPid || session.rootPid || null;
        if (branchId === 'ADMIN' || session.role === 'admin') { branchId = null; rootPid = null; }
        if (branchId) {
          localStorage.setItem('vamsha_active_branch_id', branchId);
          localStorage.setItem('vamsha_active_branch_root_pid', rootPid);
        } else {
          localStorage.removeItem('vamsha_active_branch_id');
          localStorage.removeItem('vamsha_active_branch_root_pid');
        }
        let parsed = data;
        if (data && data.encrypted === true) {
          const decryptedText = await decryptData(data.data, enteredPwd);
          parsed = JSON.parse(decryptedText);
        }
        onDecryptRef.current(parsed, branchId, rootPid);
        setDecryptedData(parsed);
      }
    } catch (err) {
      setError(err.message && err.message.includes('Static hosting') ? err.message : 'Wrong password. Please try again.');
      setPwd('');
      inputRef.current?.focus();
    } finally {
      setVerifying(false);
    }
  };

  if (loadingSettings) {
    return null;
  }

  // Public masked view: render the tree, with a login prompt to reveal
  // the masked sensitive details (phone, birth date, rashi, nakshatra).
  if (!isLocked || decryptedData) {
    if (!showRevealPrompt) return children;
    return (
      <>
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center',
          justifyContent: 'center', padding: '0.7rem 1rem',
          background: '#FFF8E6', borderBottom: '1px solid #EFE0C0',
          fontSize: '0.88rem', color: '#6b5510', textAlign: 'center',
        }}>
          <span>🔒 Phone, birth date, rashi and nakshatra are masked. Enter the family password to view full details.</span>
          <form onSubmit={handleSubmit} style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            <input
              type={showPwd ? 'text' : 'password'}
              value={pwd}
              onChange={(e) => { setPwd(e.target.value); setError(''); }}
              placeholder="Family password"
              disabled={verifying}
              style={{ padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid #D8C9A3', fontSize: '0.88rem' }}
            />
            <button type="submit" disabled={!pwd.trim() || verifying} style={{
              padding: '0.45rem 0.9rem', borderRadius: '8px', border: 'none',
              background: 'linear-gradient(135deg, var(--color-maroon, #63131D), #9C2A35)',
              color: 'white', fontWeight: 600, cursor: pwd.trim() && !verifying ? 'pointer' : 'not-allowed',
            }}>{verifying ? 'Unlocking…' : 'Unlock'}</button>
          </form>
          {error && <span style={{ color: '#c0392b' }}>⚠️ {error}</span>}
        </div>
        {children}
      </>
    );
  }


  return (
    <div style={{
      minHeight: '80vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '2rem',
      backgroundColor: 'var(--color-light, #F4EFE6)',
      fontFamily: "var(--font-main), -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    }}>
      <div style={{
        background: 'white',
        borderRadius: '20px',
        padding: '3rem 3.5rem',
        width: '100%',
        maxWidth: '430px',
        boxShadow: '0 20px 60px rgba(99,19,29,0.12)',
        border: '1px solid #F0E8E0',
        textAlign: 'center',
        animation: 'decryptionGateIn 0.3s ease',
      }}>
        <style>{`
          @keyframes decryptionGateIn {
            from { transform: translateY(16px); opacity: 0; }
            to   { transform: translateY(0);    opacity: 1; }
          }
          @keyframes decryptSpin { to { transform: rotate(360deg); } }
        `}</style>

        {/* Brand Lock Icon */}
        <div style={{
          width: 76, height: 76, borderRadius: '50%',
          background: 'linear-gradient(135deg, var(--color-maroon, #63131D), #9C2A35)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 1.5rem',
          boxShadow: '0 8px 24px rgba(99,19,29,0.3)',
        }}>
          <Lock size={32} color="white" />
        </div>

        <h2 style={{ color: 'var(--color-maroon, #63131D)', fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.5rem' }}>
          Family Tree
        </h2>
        <p style={{ color: '#666', fontSize: '0.92rem', marginBottom: '2rem', lineHeight: 1.5 }}>
          This family tree is protected. Please enter the family password to view.
          {(adminEmail || adminPhone) && (
            <span style={{ 
              display: 'block', 
              marginTop: '1rem', 
              fontSize: '0.82rem', 
              color: '#777', 
              backgroundColor: '#FAF9F6', 
              padding: '0.6rem 0.8rem', 
              borderRadius: '8px', 
              border: '1px solid #EFE4DC',
              textAlign: 'left'
            }}>
              🔑 For password access, please contact the administrator:
              {adminEmail && <span style={{ display: 'block', marginTop: '4px' }}>📧 <strong>{adminEmail}</strong></span>}
              {adminPhone && <span style={{ display: 'block', marginTop: '2px' }}>📞 <strong>{adminPhone}</strong></span>}
            </span>
          )}
        </p>

        <form onSubmit={handleSubmit}>
          <div style={{ position: 'relative', marginBottom: '1.2rem' }}>
            <input
              ref={inputRef}
              type={showPwd ? 'text' : 'password'}
              value={pwd}
              onChange={(e) => { setPwd(e.target.value); setError(''); }}
              placeholder="Family password"
              disabled={verifying}
              style={{
                width: '100%',
                padding: '0.9rem 3rem 0.9rem 1.2rem',
                borderRadius: '10px',
                border: error ? '1.5px solid #c0392b' : '1.5px solid #E0D5CC',
                fontSize: '1rem',
                boxSizing: 'border-box',
                outline: 'none',
                transition: 'border-color 0.2s',
                background: '#FDFAF7',
              }}
            />
            <button
              type="button"
              onClick={() => setShowPwd(v => !v)}
              style={{
                position: 'absolute', right: '0.9rem', top: '50%',
                transform: 'translateY(-50%)',
                background: 'none', border: 'none', cursor: 'pointer', color: '#aaa',
                padding: '4px',
              }}
            >
              {showPwd ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          {error && (
            <p style={{
              color: '#c0392b', fontSize: '0.85rem',
              marginBottom: '1.2rem', textAlign: 'left',
              padding: '0.6rem 0.8rem',
              background: '#FFF0EE', borderRadius: '8px',
              lineHeight: 1.4
            }}>
              ⚠️ {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!pwd.trim() || verifying}
            style={{
              width: '100%',
              padding: '0.95rem',
              borderRadius: '10px',
              background: pwd.trim() && !verifying
                ? 'linear-gradient(135deg, var(--color-maroon, #63131D), #9C2A35)'
                : '#E0D5CC',
              color: pwd.trim() && !verifying ? 'white' : '#999',
              border: 'none',
              fontSize: '1rem',
              fontWeight: 600,
              cursor: pwd.trim() && !verifying ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.6rem',
              transition: 'background 0.2s',
              boxShadow: pwd.trim() && !verifying ? '0 4px 12px rgba(99,19,29,0.2)' : 'none'
            }}
          >
            {verifying ? (
              <>
                <span style={{
                  width: 18, height: 18,
                  border: '2px solid rgba(255,255,255,0.3)',
                  borderTopColor: 'white',
                  borderRadius: '50%',
                  animation: 'decryptSpin 0.7s linear infinite',
                  display: 'inline-block',
                }} />
                Unlocking…
              </>
            ) : (
              'Unlock Tree'
            )}
          </button>
        </form>

        <p style={{ color: '#999', fontSize: '0.78rem', marginTop: '1.5rem' }}>
          🔒 The password will be saved securely on this device.
        </p>
      </div>
    </div>
  );
}
