// Disambiguating details for person search/select lists.
// Same names are common in a family tree and every PID is unique, so
// lists show name + father name + gotram + PID. Only fields that are
// already visible in the public masked view are used here -- never
// birth date, phone or other sensitive details.

import { explicitGotram } from './gotram.js';

export function personFullName(p) {
  if (!p) return '';
  return [p.firstName, p.surName].filter(Boolean).join(' ').trim();
}

// Birth gotram per patrilineal component, computed once for all
// profiles (gotram is often stored on only one member of a lineage).
function birthGotramByPid(profiles) {
  const byPid = new Map(profiles.map(p => [p.pid, p]));
  const childrenByFather = new Map();
  for (const p of profiles) {
    if (!p.fatherId) continue;
    if (!childrenByFather.has(p.fatherId)) childrenByFather.set(p.fatherId, []);
    childrenByFather.get(p.fatherId).push(p.pid);
  }
  const result = new Map();
  for (const start of profiles) {
    if (result.has(start.pid)) continue;
    const queue = [start.pid];
    const visited = new Set([start.pid]);
    let found = '';
    while (queue.length > 0) {
      const pid = queue.shift();
      const curr = byPid.get(pid);
      if (!curr) continue;
      if (!found) found = explicitGotram(curr);
      const neighbours = [
        ...(curr.fatherId ? [curr.fatherId] : []),
        ...(childrenByFather.get(pid) || []),
      ];
      for (const next of neighbours) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    for (const pid of visited) result.set(pid, found);
  }
  return result;
}

// Map pid -> { fatherName, relationName, gotram, sublabel }
export function buildPersonDetails(profiles) {
  const list = Array.isArray(profiles) ? profiles : [];
  const byPid = new Map(list.map(p => [p.pid, p]));
  const birthGotram = birthGotramByPid(list);
  const details = new Map();
  for (const p of list) {
    const father = p.fatherId ? byPid.get(p.fatherId) : null;
    const fatherName = father ? personFullName(father) : '';
    // Enriched profiles already carry display gotram (husband's for
    // married women); fall back to lineage resolution for raw data.
    let gotram = explicitGotram(p);
    if (!gotram) {
      if (p.gender === 'Female') {
        const husband = list.find(h => p.spouseIds && p.spouseIds.includes(h.pid) && h.gender === 'Male');
        gotram = husband ? (birthGotram.get(husband.pid) || '') : (birthGotram.get(p.pid) || '');
      } else {
        gotram = birthGotram.get(p.pid) || '';
      }
    }
    const parts = [];
    let relationName = '';
    let relationText = '';
    if (fatherName) {
      const label = p.gender === 'Female' ? 'D/o' : 'S/o';
      relationText = `${label} ${fatherName}`;
      parts.push(relationText);
      relationName = fatherName;
    } else if (Array.isArray(p.spouseIds) && p.spouseIds.length) {
      const spouse = p.spouseIds.map(id => byPid.get(id)).find(Boolean);
      const spouseName = spouse ? personFullName(spouse) : '';
      if (spouseName) {
        const label = p.gender === 'Female' ? 'W/o' : 'H/o';
        relationText = `${label} ${spouseName}`;
        parts.push(relationText);
        relationName = spouseName;
      }
    }
    if (gotram) parts.push(gotram);
    if (p.pid) parts.push(p.pid);
    details.set(p.pid, { fatherName, relationName, relationText, gotram, sublabel: parts.join(' · ') });
  }
  return details;
}

// Options for SearchableSelect. `subset` (e.g. only males for a father
// picker) keeps its order/filter; details are resolved against the
// full profile list so father/gotram are found even when filtered out.
export function buildPersonOptions(profiles, subset) {
  const list = Array.isArray(profiles) ? profiles : [];
  const details = buildPersonDetails(list);
  const people = Array.isArray(subset) ? subset : list;
  return people.map(p => {
    const detail = details.get(p.pid) || { fatherName: '', gotram: '', sublabel: p.pid || '' };
    const name = personFullName(p);
    return {
      value: p.pid,
      label: `${name} (${p.pid})`,
      sublabel: detail.sublabel,
      relationText: detail.relationText || '',
      gotram: detail.gotram || '',
      searchText: `${name} ${detail.fatherName} ${detail.relationName || ''} ${detail.gotram} ${p.pid || ''}`,
    };
  });
}
