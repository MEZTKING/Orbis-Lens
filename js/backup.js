/*
 * One backup of everything kept on this PC (DEVLOG #121). Pure (Node + browser). Browser: window.E7Backup.
 * The app keeps each module's data under its own storage key (docs/HANDOFF.md, "Storage"). RTA → Data → Export only
 * saved the RTA store. This packs every key that holds the owner's own data into one file and puts it back, key by
 * key: the sources stay separate exactly as they are stored, nothing is merged.
 *
 * Not in the file (on purpose): things the app downloads or works out again (top players' games, hero pictures,
 * caches, the game-watcher log, queues of things just read) and the pictures kept in the browser's database (saved
 * game pictures, gear pictures, profile art). The file DOES hold the guild's sharing settings: keep it private.
 *
 *   wanted(key)                          -> should this storage key be in a backup
 *   pack(entries, { at, appVersion })    -> { app: 'orbis-lens', format: 1, at, appVersion, keys: { key: text } }
 *   parse(text)                          -> { ok: true, backup } | { ok: false, error }
 *   summary(backup)                      -> [text] what is in it, in words
 *   plan(backup, currentKeys)            -> { replace: [keys], add: [keys], untouched: [keys] }
 */
(function (root) {
  'use strict';
  const SKIP = new Set([
    'e7-vision-log', 'e7-match-trace', 'e7-gw-results', 'e7-gw-pending-attack', 'e7-gw-scouted', 'e7-gw-fortseen', 'e7-gw-fort-cache',
    'e7-gw-known-names', 'e7-gw-standby', 'e7-guild-heroes', 'e7-records-players', 'e7-records-seasons', 'e7-cecilia-heroes', 'e7-cecilia-artifacts', 'e7-cecilia-camping', 'rta-helper-v1',
  ]);
  const wanted = (key) => /^(rta-|e7-)/.test(key) && !SKIP.has(key) && !/^e7-cecilia-hero-/.test(key) && !/^e7-diag/.test(key);

  function pack(entries, { at = new Date().toISOString(), appVersion = '' } = {}) {
    const keys = {};
    for (const [k, v] of entries || []) if (wanted(k) && typeof v === 'string') keys[k] = v;
    return { app: 'orbis-lens', format: 1, at, appVersion, keys };
  }
  function parse(text) {
    let b;
    try {
      b = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: 'This is not a backup file (it could not be read).' };
    }
    if (b && b.version === 2 && b.matches && !b.app) return { ok: false, error: 'This is an RTA-only export: import it on RTA → Data → Import backup.' };
    if (!b || b.app !== 'orbis-lens' || !b.keys || typeof b.keys !== 'object') return { ok: false, error: 'This is not an Orbis Lens backup file.' };
    if (b.format !== 1) return { ok: false, error: 'This backup was made by a newer version of the app: update the app first.' };
    const keys = {};
    for (const [k, v] of Object.entries(b.keys)) if (wanted(k) && typeof v === 'string') keys[k] = v;
    if (!Object.keys(keys).length) return { ok: false, error: 'The backup file is empty.' };
    return { ok: true, backup: { ...b, keys } };
  }
  const json = (b, k) => {
    try {
      return JSON.parse(b.keys[k] || 'null');
    } catch (e) {
      return null;
    }
  };
  const len = (x) => (Array.isArray(x) ? x.length : x && typeof x === 'object' ? Object.keys(x).length : 0);
  function summary(b) {
    const L = [];
    const rta = json(b, 'rta-helper-v2');
    if (rta) L.push(`RTA: ${len(rta.matches)} matches, notes on ${len(rta.notes)} heroes, ${len(rta.presets)} team presets${rta.fribbels ? ', your roster' : ''}`);
    const gear = json(b, 'rta-gear-v1');
    if (gear) L.push(`Gear: ${len(gear.items)} items from gear.txt, ${len(gear.scanned)} read from the game`);
    const ar = json(b, 'e7-arena');
    if (ar) L.push(`Arena: ${len(ar.fights)} fights`);
    const conn = json(b, 'e7-guild-conn');
    if (conn && conn.guildCode) L.push(`Guild War: your guild's sharing settings${conn.myName ? ` (you are ${conn.myName})` : ''}`);
    const local = Object.keys(b.keys).filter((k) => /^rta-guild-/.test(k));
    if (local.length) L.push(`Guild War: the records kept on this PC (${local.length} guild${local.length === 1 ? '' : 's'})`);
    const rot = json(b, 'e7-gw-rotation');
    if (rot && Array.isArray(rot.forts)) L.push(`Guild War fortress rotation: Week ${rot.week || 1}`);
    const faces = json(b, 'e7-face-examples');
    if (faces && len(faces.examples)) L.push(`Taught hero faces: ${len(faces.examples)}`);
    const arts = json(b, 'e7-gear-arts');
    if (len(arts)) L.push(`Gear designs named: ${len(arts)}`);
    const rec = json(b, 'e7-records');
    if (rec && rec.me) L.push('Official records: your account');
    const hw = json(b, 'e7-homework');
    if (hw) L.push(`Homework checklist: ${hw.server || 'global'} server${len(hw.custom) ? `, ${len(hw.custom)} custom tasks` : ''}`);
    const tl = json(b, 'e7-tierlist');
    if (tl && Array.isArray(tl.tiers)) L.push(`Custom tier list: ${tl.tiers.length} tiers`);
    const n = Object.keys(b.keys).length;
    L.push(`${n} setting${n === 1 ? '' : 's'} and data set${n === 1 ? '' : 's'} in all`);
    return L;
  }
  function plan(b, currentKeys) {
    const cur = new Set(currentKeys || []);
    const inFile = Object.keys(b.keys);
    return { replace: inFile.filter((k) => cur.has(k)), add: inFile.filter((k) => !cur.has(k)), untouched: [...cur].filter((k) => wanted(k) && !(k in b.keys)) };
  }

  const api = { wanted, pack, parse, summary, plan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7Backup = api;
})(typeof self !== 'undefined' ? self : this);
