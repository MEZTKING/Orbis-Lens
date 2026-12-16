// js/gearplan.js: the roster board's plan (DEVLOG #147)
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/gearplan.js');
const AG = require('../js/gearauto.js');
const B = require('../js/gearbuild.js');

test('a hero\'s target: by class with "not slower than now", the older saved form, and the board\'s own', () => {
  const a = P.target(null, 'knight', { spd: 200 });
  assert.deepEqual(a.order.map((o) => o.k), ['hp', 'def', 'spd', 'efr']);
  assert.equal(a.order.find((o) => o.k === 'spd').min, 194);
  assert.equal(a.byClass, true);
  // a class without speed on its list still keeps its speed
  assert.equal(P.target(null, 'warrior', { spd: 150 }).order.find((o) => o.k === 'spd').min, 145);
  // a hero who hits with crits keeps their crit chance; a knight's list has none
  assert.equal(P.target(null, 'warrior', { spd: 150, chc: 92 }).order.find((o) => o.k === 'chc').min, 92);
  assert.equal(P.target(null, 'knight', { spd: 150, chc: 92 }).order.some((o) => o.k === 'chc'), false);
  // the older form (Auto-gear's "Remember as this hero's target", #95): its goal and minimums
  const old = P.target({ goal: 'damage', min: { spd: 230, eff: 65 }, set4: 'SpeedSet', set2: ['CriticalSet'] }, 'mage', { spd: 240 });
  assert.deepEqual(old.order, [{ k: 'atk', min: 0, cap: 0 }, { k: 'chc', min: 0, cap: 0 }, { k: 'chd', min: 0, cap: 0 }, { k: 'spd', min: 230, cap: 0 }, { k: 'eff', min: 65, cap: 0 }]);
  assert.deepEqual([old.set4, old.set2, old.byClass], ['SpeedSet', ['CriticalSet'], undefined]);
  // the board's form: cleaned (unknown stats and repeats out, numbers only)
  const mine = P.target({ order: [{ k: 'spd', min: '250' }, { k: 'zzz' }, { k: 'spd', min: 1 }, { k: 'chc', cap: 100, min: -5 }], set2: ['HitSet', '', 'ImmunitySet'] }, 'mage', null);
  assert.deepEqual(mine.order, [{ k: 'spd', min: 250, cap: 0 }, { k: 'chc', min: 0, cap: 100 }]);
  assert.deepEqual(mine.set2, ['HitSet', 'ImmunitySet']);
  assert.deepEqual(P.toOpts(mine), { order: ['spd', 'chc'], min: { spd: 250 }, cap: { chc: 100 }, set4: '', set2: ['HitSet', 'ImmunitySet'] });
});

test('set rows: who asks for which set, in line order; asked rows first', () => {
  const targets = { a: { set4: 'SpeedSet', set2: ['CriticalSet'] }, b: { set4: 'CounterSet', set2: [] }, c: { set4: 'SpeedSet', set2: ['HitSet', 'HitSet'] } };
  const four = P.setRows(['c', 'a', 'b'], (c) => targets[c], 4);
  assert.deepEqual(four.slice(0, 2).map((r) => [r.set, r.heroes]), [['SpeedSet', ['c', 'a']], ['CounterSet', ['b']]]);
  assert.ok(four.length >= 10 && four.slice(2).every((r) => !r.heroes.length && B.SET_PIECES[r.set] === 4));
  const two = P.setRows(['c', 'a', 'b'], (c) => targets[c], 2);
  assert.deepEqual(two.filter((r) => r.heroes.length).map((r) => [r.set, r.heroes]), [['CriticalSet', ['a']], ['HitSet', ['c']]]);
});

test('"put my geared heroes on": the heroes in line stay first, the rest by their gear; sets as worn', () => {
  const r = P.autoArrange([{ code: 'a', sets: ['SpeedSet', 'CriticalSet'], score: 300 }, { code: 'b', sets: ['HitSet', 'HitSet', 'ImmunitySet'], score: 420 }, { code: 'c', sets: [], score: 500 }, { code: 'd', sets: ['CounterSet', 'ImmunitySet', 'HitSet'], score: 100 }], ['d', 'zz']);
  assert.deepEqual(r.order, ['d', 'c', 'b', 'a']);
  assert.deepEqual(r.sets.a, { set4: 'SpeedSet', set2: ['CriticalSet'] });
  assert.deepEqual(r.sets.b, { set4: '', set2: ['HitSet', 'HitSet', 'ImmunitySet'] });
  assert.deepEqual(r.sets.c, { set4: '', set2: [] });
  assert.deepEqual(r.sets.d, { set4: 'CounterSet', set2: ['ImmunitySet'] });
});

// a small inventory: two heroes, the bag
const it = (id, gear, set, main, subs, equipped = null) => ({ id, gear, set, rank: 'Epic', level: 85, enhance: 15, main: { type: main[0], value: main[1] }, subs: subs.map(([type, value]) => ({ type, value })), equipped });
const base = { atk: 1000, hp: 6000, def: 600, spd: 110, chc: 0.15, chd: 1.5, eff: 0, efr: 0 };
const SL = B.SLOTS;
const worn = (code, set, spd) => SL.map((g, i) => it(`${code}-${g}`, g, set, g === 'Boots' ? ['Speed', 40] : ['HealthPercent', 30], [['Speed', spd], ['HealthPercent', 5]], code));
const bag = SL.map((g, i) => it(`bag-${g}`, g, 'SpeedSet', g === 'Boots' ? ['Speed', 45] : ['AttackPercent', 30], [['Speed', 14], ['CriticalHitChancePercent', 9]]));

test('the stats that matter, in order, with a cap: what the optimizer is asked to maximise', () => {
  const items = [...worn('h1', 'HealthSet', 4), ...bag];
  // speed first, then health: the bag's speed set, with two of the health pieces (speed and health both count)
  const fast = AG.optimize(base, items, P.toOpts(P.target({ order: [{ k: 'spd' }, { k: 'hp' }] }, 'knight', null)));
  assert.ok(fast.builds[0].stats.spd > 240);
  assert.ok(fast.builds[0].stats.sets.some((x) => x.set === 'SpeedSet'));
  // health first, speed capped at what it has: health items stay
  const tank = AG.optimize(base, items, P.toOpts(P.target({ order: [{ k: 'hp' }, { k: 'spd', cap: 150 }] }, 'knight', null)));
  assert.ok(tank.builds[0].stats.hp > fast.builds[0].stats.hp);
  assert.ok(tank.builds[0].stats.spd < fast.builds[0].stats.spd);
  assert.ok(Object.values(tank.builds[0].items).filter((x) => x.equipped === 'h1').length >= 4);
  // a minimum that cannot be reached: the closest build, said so
  const no = AG.optimize(base, items, P.toOpts(P.target({ order: [{ k: 'spd', min: 400 }] }, 'knight', null)));
  assert.equal(no.exact, false);
  assert.equal(no.builds[0].meets, false);
  // the older goals still work as they did
  assert.equal(AG.optimize(base, items, { goal: 'speed' }).builds[0].stats.spd, 266);
  assert.equal(AG.optimize(base, items, P.toOpts(P.target({ order: [{ k: 'spd' }] }, 'knight', null))).builds[0].stats.spd, 266);
});

test('a run: what changed, and the swap checklist hero by hero', () => {
  const items = [...worn('h1', 'HealthSet', 4), ...worn('h2', 'HealthSet', 6), ...bag];
  const wornBy = (x) => x.equipped;
  const nowOf = (code) => items.filter((x) => x.equipped === code);
  const entries = [
    { code: 'h1', base, opts: P.toOpts(P.target({ order: [{ k: 'spd' }] }, 'knight', null)) },
    { code: 'h2', base, opts: P.toOpts(P.target({ order: [{ k: 'spd' }] }, 'knight', null)) },
  ];
  const res = AG.planAll(entries, items, { wornBy, allowed: () => true });
  // h1 (first in line) takes the bag's speed set; h2 gets the best of what is left, some of it from h1
  assert.deepEqual(Object.values(res[0].build.items).map((x) => x.id).sort(), bag.map((x) => x.id).sort());
  const s = P.summary(res, nowOf);
  assert.equal(s.heroes, 2);
  assert.equal(s.geared, 2);
  assert.equal(s.fromBag, 6);
  assert.equal(s.swaps, s.fromBag + s.fromHeroes);
  const j = P.journey(res, nowOf, wornBy);
  assert.equal(j[0].code, 'h1');
  assert.equal(j[0].steps.length, 6);
  assert.deepEqual([j[0].steps[0].slot, j[0].steps[0].on.id, j[0].steps[0].off.id, j[0].steps[0].from], ['Weapon', 'bag-Weapon', 'h1-Weapon', null]);
  const total = j.reduce((a, h) => a + h.steps.length, 0);
  assert.equal(total, s.swaps);
  assert.deepEqual(P.progress(j, { 'bag-Weapon': 1, 'bag-Boots': 1, nothing: 1 }), { total, done: 2 });
  // items worn already are not steps
  const same = P.journey([{ code: 'h2', build: { items: Object.fromEntries(nowOf('h2').map((x) => [x.gear, x])) }, exact: true, taken: [] }], nowOf, wornBy);
  assert.deepEqual(same, []);
});

test('"change as little as possible": an item the hero wears is only swapped for a gain bigger than the bonus (#148)', () => {
  // the hero wears speed 12 per item; the bag has one item a little faster (13) and one much faster (20)
  const own = SL.map((g) => it(`own-${g}`, g, 'HealthSet', ['HealthPercent', 30], [['Speed', 12]], 'h1'));
  const little = it('bag-little', 'Weapon', 'HealthSet', ['HealthPercent', 30], [['Speed', 13]]);
  const much = it('bag-much', 'Helmet', 'HealthSet', ['HealthPercent', 30], [['Speed', 20]]);
  const items = [...own, little, much];
  const opts = P.toOpts(P.target({ order: [{ k: 'spd' }] }, 'knight', null));
  const ids = (r) => Object.values(r.builds[0].items).map((x) => x.id).filter((id) => id.startsWith('bag')).sort();
  // freely: both; 1 speed = 2 points, so a bonus of 4 keeps the weapon (+1 speed) and still takes the helmet (+8)
  assert.deepEqual(ids(AG.optimize(base, items, opts)), ['bag-little', 'bag-much']);
  const clear = AG.optimize(base, items, { ...opts, keep: { ids: own.map((x) => x.id), bonus: 4 } });
  assert.deepEqual(ids(clear), ['bag-much']);
  assert.equal(clear.builds[0].own, 5);
  // the score given is the plain one, without the bonus
  assert.equal(clear.builds[0].score, Math.round(2 * clear.builds[0].stats.spd));
  // a big bonus keeps everything; and the hero's own items are candidates even when a slot is full of better ones
  assert.deepEqual(ids(AG.optimize(base, items, { ...opts, keep: { ids: own.map((x) => x.id), bonus: 40 } })), []);
  const many = [...own, ...Array.from({ length: 30 }, (_, i) => it(`bag-w${i}`, 'Weapon', 'HealthSet', ['HealthPercent', 30], [['Speed', 12.5 + i / 100]]))];
  assert.deepEqual(ids(AG.optimize(base, many, { ...opts, keep: { ids: own.map((x) => x.id), bonus: 4 } })), []);
});

test('a hero who keeps their gear, reaching the minimums, and how freely a run swaps (#148)', () => {
  assert.equal(P.target({ order: [{ k: 'spd' }], lock: true }, 'knight', null).lock, true);
  assert.equal('lock' in P.target({ order: [{ k: 'spd' }] }, 'knight', null), false);
  const t = P.target({ order: [{ k: 'spd', min: 200 }, { k: 'hp' }, { k: 'efr', min: 100 }] }, 'knight', null);
  assert.equal(P.meets(t, { spd: 200, hp: 1, efr: 120 }), true);
  assert.equal(P.meets(t, { spd: 199, hp: 1, efr: 120 }), false);
  assert.equal(P.meets(t, null), false);
  assert.deepEqual(P.SWAPS.map((o) => o.v), [0, 4, 10]);
  const s = P.summary([{ code: 'a', build: null, lock: true }, { code: 'b', build: { items: {} }, exact: true }], () => []);
  assert.deepEqual([s.heroes, s.geared, s.kept], [2, 1, 1]);
});
