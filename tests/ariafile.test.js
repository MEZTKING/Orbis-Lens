// js/ariafile.js: Aria Importer's inventory file as a gear source (DEVLOG #146)
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../js/ariafile.js');
const S = require('../js/gearsort.js');
const G = require('../js/gear.js');
const R = require('../js/roster.js');

const official = [{ code: 'c2007', name: 'Arbiter Vildred', role: 'assassin' }, { code: 'c1117', name: 'Belian', role: 'knight' }];
const sub = (type, value, rolls, modified) => ({ type, value, rolls, ...(modified ? { modified: true } : {}) });
const sample = () => ({
  schema: 'e7rb_inventory/1',
  source: 'aria_importer/0.1.7',
  heroes: [
    { code: 'c2007', unit_id: 9001, stars: 6, awaken: 6, imprint_grade: 3, artifact: { code: 'efw15', level: 30, att: 273, max_hp: 546 }, ee: { code: 'x1', stat: 'cri', value: 8 } },
    { code: 'c1117', unit_id: '9002', stars: 6, awaken: 5, imprint_grade: 0, artifact: null, ee: null },
    { code: 'c1117', unit_id: 9003, stars: 5, awaken: 0 }, // a second copy, no gear
    { unit_id: 9004 }, // no code: left out
  ],
  items: [
    { id: 501, code: 'ecw6a', gear: 'Weapon', set: 'SpeedSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'Attack', value: 500 }, substats: [sub('Speed', 12, 4), sub('CriticalHitChancePercent', 8, 2), sub('AttackPercent', 14, 2, true), sub('Health', 180, 1)], equipped_unit_id: 9001 },
    { id: 502, gear: 'boots', set: 'Shield', rank: 'heroic', enhance: 6, main: { type: 'Speed', value: 20 }, substats: [sub('HealthPercent', 8, 1)], equipped_unit_id: '9002' },
    { gear: 'Ring', set: 'HitSet', main: { type: 'EffectivenessPercent', value: 60 }, substats: [], equipped_unit_id: null, locked: true },
    { gear: 'Sock', main: { type: 'Attack', value: 1 } }, // not a slot: left out
    { gear: 'Ring' }, // no main stat: left out
  ],
});

test('an Aria Importer file is told apart from a gear.txt', () => {
  assert.equal(A.is(sample()), true);
  assert.equal(A.version(sample()), '0.1.7');
  assert.equal(A.is({ heroes: [], items: [] }), false);
  assert.equal(A.is({ schema: 'e7rb_inventory/2', heroes: [], items: [] }), false);
  assert.equal(A.is(null), false);
  assert.equal(A.version({ source: 'something else' }), '');
  assert.throws(() => A.toGearFile({ heroes: [], items: [] }), /not an Aria Importer file/);
});

test('converted to the shape of a gear.txt: heroes by code and copy, items with their hero', () => {
  const g = A.toGearFile(sample());
  assert.deepEqual(g.heroes.map((h) => [h.code, h.id]), [['c2007', '9001'], ['c1117', '9002'], ['c1117', '9003']]);
  assert.equal(g.items.length, 3);
  const [w, b, r] = g.items;
  assert.deepEqual([w.id, w.code, w.gear, w.set, w.rank, w.level, w.enhance, w.ingameEquippedId], ['501', 'ecw6a', 'Weapon', 'SpeedSet', 'Epic', 85, 15, '9001']);
  assert.deepEqual(w.substats[2], { type: 'AttackPercent', value: 14, rolls: 2, modified: true });
  // forgiving: lower-case words, a set without "Set", "Shield" = Protection, no level (88, marked), no enhance (+15)
  assert.deepEqual([b.gear, b.set, b.rank, b.level, b.levelGuessed, b.enhance, b.ingameEquippedId], ['Boots', 'ProtectionSet', 'Heroic', 88, true, 6, '9002']);
  assert.deepEqual([r.id, r.rank, r.enhance, r.ingameEquippedId, r.l], ['aria-2', 'Epic', 15, '0', true]);
  // what the file knows beyond a gear.txt: artifact, exclusive equipment, imprint, per copy of a hero
  assert.deepEqual(g.aria.units['9001'], { code: 'c2007', stars: 6, awaken: 6, imprint: 3, artifact: { code: 'efw15', level: 30, att: 273, hp: 546 }, ee: { code: 'x1', stat: 'cri', value: 8 } });
  assert.deepEqual(g.aria.units['9003'], { code: 'c1117', stars: 5, awaken: 0, imprint: 0 });
  assert.equal(g.aria.version, '0.1.7');
});

test('the app\'s own readers take the converted file as they take a gear.txt', () => {
  const r = A.read(JSON.stringify(sample()));
  assert.ok(r.aria);
  const inv = S.slimInventory(r.data, official);
  assert.equal(inv.length, 3);
  assert.deepEqual([inv[0].equipped, inv[0].unit, inv[0].design, inv[0].id], ['c2007', '9001', 'ecw6a', '501']);
  assert.deepEqual([inv[1].equipped, inv[1].unit], ['c1117', '9002']);
  assert.deepEqual([inv[2].equipped, inv[2].locked], [null, true]);
  const builds = G.extractBuilds(r.data, official);
  assert.equal(builds.c2007.items.length, 1);
  assert.equal(builds.c1117.items.length, 1, 'the copy that wears gear');
  const roster = R.parseFribbels(r.text, official);
  assert.deepEqual(roster.heroes.map((h) => [h.code, h.stars]), [['c2007', 6], ['c1117', 6]]);
  assert.equal(roster.itemCount, 3);
  // any other gear file comes back as it is
  const plain = JSON.stringify({ heroes: [{ id: 1, name: 'Belian' }], items: [] });
  const p = A.read(plain);
  assert.equal(p.aria, null);
  assert.equal(p.text, plain);
  assert.throws(() => A.read('not json'), /not valid JSON/);
});

test('the exporter release that was checked', () => {
  assert.match(A.TOOL.url, /^https:\/\/github\.com\/E7-RTA-Bot\/aria-importer\/releases\/download\/v0\.1\.7\/AriaImporter\.exe$/);
  assert.match(A.TOOL.sha256, /^[0-9a-f]{64}$/);
  assert.ok(A.TOOL.files.includes('aria-inventory.json'));
});
