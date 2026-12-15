/*
 * Aria Importer's inventory file (DEVLOG #146). Pure (Node + browser). Browser: window.E7AriaFile.
 *
 * Aria Importer (github.com/E7-RTA-Bot/aria-importer, the exporter of e7rtabot.com's "Maid Cecilia's Inventory") is a
 * separate Windows program: started before the game, it writes one file with your heroes, every item, the artifact,
 * exclusive equipment and imprint each hero has (Documents\AriaInventory\aria-inventory.json; the site also names it
 * maid-cecilia-inventory.json). Orbis Lens only READS that file. Its layout is not documented: it was worked out
 * from e7rtabot.com's own reader (checked 2026-12-15), so everything here is forgiving about missing fields:
 *
 *   { schema: 'e7rb_inventory/1', source: 'aria_importer/0.1.7',
 *     heroes: [{ code, unit_id, stars, awaken, imprint_grade, artifact: { code, level, att, max_hp },
 *                ee: { code, stat, value } }],
 *     items:  [{ code (the game's design code), gear, set, rank, level, enhance, main: { type, value },
 *                substats: [{ type, value, rolls, modified }], equipped_unit_id }] }
 *   (stat and set names as in a Fribbels gear.txt)
 *
 *   TOOL                 the exporter release this was checked against (address, size, SHA-256), and where it writes
 *   is(data)             is this parsed JSON such a file?
 *   version(data)        '0.1.7' from its `source`, or ''
 *   toGearFile(data)     -> { heroes, items, aria: { version, units } } in the shape of a Fribbels gear.txt (what
 *                        RTAGearSort.slimInventory, RTAGear.extractBuilds and RTARoster.parseFribbels read), plus
 *                        aria.units = { [unit_id]: { code, stars, awaken, imprint, artifact, ee } }
 *   read(text)           parse a gear file's text: -> { data, text, aria } where an Aria file comes back converted
 *                        (aria = { version, units }) and any other file as it is (aria = null)
 */
(function (root) {
  'use strict';
  const SCHEMA = 'e7rb_inventory/1';
  const TOOL = {
    name: 'Aria Importer',
    by: 'E7 RTA Bot',
    page: 'https://github.com/E7-RTA-Bot/aria-importer',
    releases: 'https://github.com/E7-RTA-Bot/aria-importer/releases',
    version: '0.1.7',
    url: 'https://github.com/E7-RTA-Bot/aria-importer/releases/download/v0.1.7/AriaImporter.exe',
    file: 'AriaImporter.exe',
    bytes: 18468864,
    sha256: '321d0101f6a6739d1715bf84ea5610f5df97c99c4951c62920f4058b9819aebf',
    folder: 'AriaInventory', // in Documents
    files: ['aria-inventory.json', 'maid-cecilia-inventory.json'],
  };
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const idOf = (x) => (typeof x === 'number' && Number.isFinite(x) ? String(x) : typeof x === 'string' && x.trim() && !/^(undefined|null|0)$/.test(x.trim()) ? x.trim() : '');
  const num = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : d);

  const is = (data) => isObj(data) && data.schema === SCHEMA && Array.isArray(data.heroes) && Array.isArray(data.items);
  function version(data) {
    const m = /^aria_importer\/(\d+\.\d+\.\d+)/i.exec(String((data && data.source) || '').trim());
    return m ? m[1] : '';
  }

  const GEARS = ['Weapon', 'Helmet', 'Armor', 'Necklace', 'Ring', 'Boots'];
  const RANKS = ['Epic', 'Heroic', 'Rare', 'Good', 'Normal'];
  const cap = (s) => String(s || '').trim().toLowerCase().replace(/^./, (c) => c.toUpperCase());
  function setName(s) {
    let t = String(s || '').trim();
    if (!t) return '';
    if (!/Set$/.test(t)) t = t.replace(/^./, (c) => c.toUpperCase()) + 'Set';
    return t === 'ShieldSet' ? 'ProtectionSet' : t; // (the site's reader does the same)
  }
  function item(it, i) {
    if (!isObj(it) || !isObj(it.main) || typeof it.main.type !== 'string') return null;
    const gear = GEARS.find((g) => g === cap(it.gear));
    if (!gear) return null;
    const rank = RANKS.find((r) => r === cap(it.rank)) || 'Epic';
    const level = num(it.level, null);
    const uid = idOf(it.equipped_unit_id);
    const id = idOf(it.id) || idOf(it.item_id) || idOf(it.uid) || `aria-${i}`;
    return {
      id,
      ingameId: id,
      ...(typeof it.code === 'string' && it.code ? { code: it.code } : {}),
      gear,
      set: setName(it.set),
      rank,
      // a file without the level: 88 (kept as high-level gear, not offered for reforging), marked as a guess
      level: level === null ? 88 : level,
      ...(level === null ? { levelGuessed: true } : {}),
      enhance: Math.max(0, Math.min(15, num(it.enhance, 15))),
      main: { type: it.main.type, value: num(it.main.value, 0) },
      substats: (Array.isArray(it.substats) ? it.substats : [])
        .filter((s) => isObj(s) && typeof s.type === 'string')
        .map((s) => ({ type: s.type, value: num(s.value, 0), ...(num(s.rolls, 0) > 0 ? { rolls: num(s.rolls, 0) } : {}), ...(s.modified === true ? { modified: true } : {}) })),
      ingameEquippedId: uid || '0',
      ...(it.locked === true || it.lock === true || it.l === true ? { l: true } : {}),
    };
  }

  function toGearFile(data) {
    if (!is(data)) throw new Error('This is not an Aria Importer file.');
    const heroes = [];
    const units = {};
    for (const h of data.heroes) {
      if (!isObj(h) || typeof h.code !== 'string' || !h.code) continue;
      const uid = idOf(h.unit_id);
      if (!uid) continue;
      const a = isObj(h.artifact) && typeof h.artifact.code === 'string' && h.artifact.code ? { code: h.artifact.code, level: Math.max(0, Math.min(30, Math.round(num(h.artifact.level, 0)))), ...(num(h.artifact.att, null) !== null ? { att: num(h.artifact.att, 0) } : {}), ...(num(h.artifact.max_hp, null) !== null ? { hp: num(h.artifact.max_hp, 0) } : {}) } : null;
      const e = isObj(h.ee) && typeof h.ee.stat === 'string' && num(h.ee.value, null) !== null ? { ...(typeof h.ee.code === 'string' ? { code: h.ee.code } : {}), stat: h.ee.stat, value: num(h.ee.value, 0) } : null;
      const unit = { code: h.code, stars: num(h.stars, 0), awaken: num(h.awaken, 0), imprint: Math.max(0, Math.round(num(h.imprint_grade, 0))), ...(a ? { artifact: a } : {}), ...(e ? { ee: e } : {}) };
      units[uid] = unit;
      heroes.push({ id: uid, ingameId: uid, code: h.code, stars: unit.stars, awaken: unit.awaken });
    }
    const items = data.items.map(item).filter(Boolean);
    return { heroes, items, aria: { version: version(data), units } };
  }

  function read(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      throw new Error('This file is not valid JSON.');
    }
    if (!is(data)) return { data, text, aria: null };
    const g = toGearFile(data);
    return { data: g, text: JSON.stringify({ heroes: g.heroes, items: g.items }), aria: g.aria };
  }

  const api = { SCHEMA, TOOL, is, version, toGearFile, read };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7AriaFile = api;
})(typeof self !== 'undefined' ? self : this);
