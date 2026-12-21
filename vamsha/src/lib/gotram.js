// Gotram is usually stored explicitly on only one member of a lineage
// (often a descendant, not the root ancestor). The public tree resolves
// it dynamically by inheritance, so admin screens must resolve it the
// same way instead of reading the raw field, which is often blank.
// Legacy records may use `gotra` instead of `gotram`.
export function explicitGotram(p) {
  if (!p) return '';
  return (p.gotram || p.gotra || '').trim();
}

// BFS over the patrilineal component (up to father, down to children)
// to find any explicitly stored gotram, mirroring App.jsx enrichment.
export function resolveBirthGotram(profiles, startPid) {
  if (!startPid || !Array.isArray(profiles)) return '';
  const byPid = new Map(profiles.map(p => [p.pid, p]));
  const queue = [startPid];
  const visited = new Set([startPid]);
  while (queue.length > 0) {
    const currPid = queue.shift();
    const curr = byPid.get(currPid);
    if (!curr) continue;
    const own = explicitGotram(curr);
    if (own) return own;
    if (curr.fatherId && !visited.has(curr.fatherId)) {
      visited.add(curr.fatherId);
      queue.push(curr.fatherId);
    }
    for (const child of profiles) {
      if (child.fatherId === currPid && !visited.has(child.pid)) {
        visited.add(child.pid);
        queue.push(child.pid);
      }
    }
  }
  return '';
}

// Display gotram for a person: married women take husband's birth
// gotram (same rule as public tree enrichment).
export function resolveDisplayGotram(profiles, person) {
  if (!person) return '';
  if (person.gender === 'Female') {
    const husband = profiles.find(h => person.spouseIds && person.spouseIds.includes(h.pid) && h.gender === 'Male');
    if (husband) return resolveBirthGotram(profiles, husband.pid);
  }
  return resolveBirthGotram(profiles, person.pid);
}
