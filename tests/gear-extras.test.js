// A hero's artifact, exclusive equipment and imprint in the stats (E7GearBuild.extras / withExtras, DEVLOG #153).
// tests/fixtures/aria-two-heroes.json: two heroes from the owner's Aria Importer file with the six items each wore;
// the expected numbers are what Maid Cecilia's optimizer showed for them on the owner's screenshots (2026-12-20).
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../js/gearbuild.js');
const AG = require('../js/gearauto.js');
const snap = require('../js/sources/fribbels-data.js');
const FX = require('./fixtures/aria-two-heroes.json');

const unitOf = (u) => ({ code: u.code, imprint: u.imprint_grade, ...(u.artifact ? { artifact: { code: u.artifact.code, level: u.artifact.level, att: u.artifact.att, hp: u.artifact.max_hp } } : {}), ...(u.ee ? { ee: { stat: u.ee.stat, value: u.ee.value } } : {}) });
const pick = (s) => [s.atk, s.chc, s.chd, s.spd, s.hp, s.def, s.eff, s.efr];

test('Unbound Knight Arowell and Guard Captain Krau come out exactly as on the game (Cecilia\'s numbers)', () => {
  const want = { c4004: [1373, 33, 182, 147, 30465, 1505, 15, 137], c5070: [1985, 21, 169, 219, 16882, 2546, 6, 53] };
  for (const code of Object.keys(want)) {
    const base = B.withExtras(snap.stats[code], unitOf(FX[code].unit));
    assert.deepEqual(pick(B.heroStats(base, FX[code].items)), want[code], code);
    assert.notDeepEqual(pick(B.heroStats(snap.stats[code], FX[code].items)), want[code], 'without them it is not exact');
  }
  assert.deepEqual(B.extras(unitOf(FX.c5070.unit), snap.stats.c5070).map((x) => `${x.from}: ${x.type} ${x.value}`), ['artifact +15: Attack 63', 'exclusive equipment: DefensePercent 14', 'imprint SS: DefensePercent 18']);
  assert.deepEqual(B.extras(unitOf(FX.c4004.unit), snap.stats.c4004).map((x) => `${x.from}: ${x.type} ${x.value}`), ['artifact +9: Attack 32', 'artifact +9: Health 290', 'imprint SSS: Health 920']);
});

test('imprint grades count from the lowest the hero\'s rarity has', () => {
  assert.equal(B.gradeName(4, 5), 'SS');
  assert.equal(B.gradeName(5, 5), 'SSS');
  assert.equal(B.gradeName(1, 5), 'B');
  assert.equal(B.gradeName(7, 3), 'SSS');
  assert.equal(B.gradeName(1, 3), 'D');
  assert.equal(B.gradeName(0, 5), '');
  assert.equal(B.gradeName(9, 5), 'SSS', 'never past the top');
  assert.equal(B.withExtras(snap.stats.c5070, null), snap.stats.c5070, 'no unit: the base as it was');
  assert.equal(B.withExtras(snap.stats.c5070, { code: 'c5070', imprint: 0 }), snap.stats.c5070);
});

test('Auto-gear counts them too (its fast sums are the same as heroStats)', () => {
  const base = B.withExtras(snap.stats.c5070, unitOf(FX.c5070.unit));
  const items = FX.c5070.items.map((it, i) => ({ ...it, id: 'k' + i }));
  const r = AG.optimize(base, items, { goal: 'tank' });
  const b = r.builds[0];
  const st = B.heroStats(base, Object.values(b.items));
  for (const k of B.KEYS) assert.equal(b.stats[k], st[k], k);
  assert.equal(b.stats.def, 2546);
  const g = AG.vec({ main: { type: 'Attack', value: 0 }, substats: [] });
  assert.equal(AG.finish(base, g, new Array(30).fill(0)).atk, Math.round(snap.stats.c5070.atk * 1 + 63), 'finish adds them as well');
});
