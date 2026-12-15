const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/gearsort.js');
const official = require('../js/sources/official-heroes.js').heroes;

const sub = (type, value, rolls) => ({ type, value, rolls });
const item = (o) => ({ id: o.id || 'x', gear: 'Helmet', set: 'SpeedSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'Health', value: 2700 }, subs: [], equipped: null, ...o });

test('gear score follows the RexQian-fork formula (substats only)', () => {
  // 10 atk% + 10 speed (x2) + 14 cd (x8/7) + 10 cc (x8/5) + 78 flat atk (x3.46/39)
  const it = item({ subs: [sub('AttackPercent', 10, 2), sub('Speed', 10, 3), sub('CriticalHitDamagePercent', 14, 2), sub('CriticalHitChancePercent', 10, 2)] });
  assert.equal(S.wss(it.subs), Math.round(10 + 20 + 16 + 16));
  assert.equal(S.wss([sub('Attack', 78, 2)]), Math.round(78 * (3.46 / 39)));
});

test('reforge adds per-roll amounts (level 85 only, not Gaveleets)', () => {
  const it = item({ subs: [sub('AttackPercent', 20, 4), sub('Speed', 12, 4), sub('CriticalHitChancePercent', 9, 2), sub('Health', 174, 1)] });
  const r = S.reforgedSubs(it);
  assert.deepEqual(r.map((s) => s.value), [25, 15, 11, 230]); // +5, +3, +2, +56
  assert.equal(S.reforgedSubs({ ...it, level: 88 })[0].value, 20);
  assert.equal(S.isReforgeable({ ...it, name: "Gaveleet's Helm" }), false);
});

test('rolls left before +15 and missing roll counts are estimated', () => {
  assert.equal(S.rollsLeft(item({ enhance: 0, subs: [sub('Speed', 4), sub('AttackPercent', 7), sub('HealthPercent', 6), sub('CriticalHitChancePercent', 4)] })), 5);
  assert.equal(S.rollsLeft(item({ enhance: 9, subs: [sub('Speed', 4, 1), sub('AttackPercent', 14, 2), sub('HealthPercent', 6, 1), sub('CriticalHitChancePercent', 8, 3)] })), 2);
  assert.equal(S.rollsOf({ type: 'AttackPercent', value: 18 }), 3);
  // by the enhance level alone (DEVLOG #145): substats that look like more rolls than were made don't take one away
  assert.equal(S.rollsLeft(item({ enhance: 7, subs: [sub('AttackPercent', 14), sub('CriticalHitChancePercent', 10), sub('Speed', 2), sub('CriticalHitDamagePercent', 7)] })), 3);
});

test('inventory: items linked to heroes; hero profile from build; best hero and verdicts', () => {
  const data = {
    heroes: [{ id: 1, name: 'Arbiter Vildred' }, { id: 2, name: 'Belian' }],
    items: [
      { id: 'a1', gear: 'Necklace', set: 'CriticalSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'CriticalHitDamagePercent', value: 65 }, substats: [sub('CriticalHitChancePercent', 12, 3), sub('Speed', 8, 2), sub('AttackPercent', 8, 1), sub('Health', 180, 1)], ingameEquippedId: '1' },
      { id: 'b1', gear: 'Necklace', set: 'HealthSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'HealthPercent', value: 65 }, substats: [sub('HealthPercent', 14, 2), sub('Speed', 6, 2), sub('DefensePercent', 8, 1), sub('EffectResistancePercent', 9, 2)], ingameEquippedId: '2' },
      // spare crit necklace: better for AV
      { id: 'n1', gear: 'Necklace', set: 'CriticalSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'CriticalHitDamagePercent', value: 65 }, substats: [sub('CriticalHitChancePercent', 16, 4), sub('Speed', 12, 3), sub('AttackPercent', 9, 1), sub('CriticalHitDamagePercent', 6, 1)], ingameEquippedId: '0' },
      // junk necklace
      { id: 'j1', gear: 'Necklace', set: 'DefenseSet', rank: 'Heroic', level: 72, enhance: 15, main: { type: 'Defense', value: 40 }, substats: [sub('Attack', 40, 1), sub('Defense', 30, 2), sub('Health', 170, 2), sub('DefensePercent', 5, 1)], ingameEquippedId: '0' },
      // unenhanced epic with speed: enhance
      { id: 'e1', gear: 'Boots', set: 'SpeedSet', rank: 'Epic', level: 85, enhance: 0, main: { type: 'Speed', value: 9 }, substats: [sub('Speed', 4, 1), sub('CriticalHitChancePercent', 4, 1), sub('AttackPercent', 6, 1), sub('HealthPercent', 5, 1)], ingameEquippedId: '0' },
    ],
  };
  const inv = S.slimInventory(data, official);
  assert.equal(inv.find((i) => i.id === 'a1').equipped, 'c2007');
  const { profiles, results } = S.evaluateAll(inv, official);
  const av = profiles.find((p) => p.code === 'c2007');
  assert.equal(av.mains.Necklace, 'CriticalHitDamagePercent');
  assert.ok(av.weights.CriticalHitChancePercent > av.weights.DefensePercent);
  const R = (id) => results.find((r) => r.item.id === id);
  assert.equal(R('n1').verdict, 'keep');
  assert.equal(R('n1').best[0].code, 'c2007');
  assert.ok(R('n1').best[0].delta > 3);
  assert.equal(R('j1').verdict, 'sell'); // level 72 -> sell, not extract
  assert.equal(R('e1').verdict, 'enhance');
  assert.equal(R('a1').verdict, 'keep');
  assert.match(R('a1').reason, /Equipped/);
});

test('user override wins over build/class profile', () => {
  const p = S.heroProfile('c1', 'knight', [], { AttackPercent: 1 });
  assert.equal(p.weights.AttackPercent, 1);
  assert.equal(p.sources.AttackPercent, 'your setting');
  assert.equal(p.sources.HealthPercent, 'class default');
});

test('a slot holds one item: at most 2 upgrade candidates per hero and slot (DEVLOG #90)', () => {
  // a hero wearing only a weapon: its empty helmet slot made EVERY helmet "an upgrade" before
  const heroes = [{ code: 'c1', name: 'H', role: 'warrior' }];
  const weapon = { id: 'w', gear: 'Weapon', set: 'SpeedSet', rank: 'Epic', level: 90, enhance: 15, main: sub('Attack', 525), subs: [sub('Speed', 12)], equipped: 'c1' };
  const helmet = (i, spd) => ({ id: 'h' + i, gear: 'Helmet', set: 'SpeedSet', rank: 'Epic', level: 90, enhance: 15, main: sub('Health', 2835), subs: [sub('Speed', spd), sub('CriticalHitChancePercent', 4)] });
  const items = [weapon, ...[1, 2, 3, 4, 5].map((i) => helmet(i, 2 + i))];
  const ev = S.evaluateAll(items, heroes, {}, S.DEFAULT_RULES);
  const up = ev.results.filter((r) => /^Upgrade for a hero/.test(r.reason)).map((r) => r.item.id);
  assert.deepEqual(up.sort(), ['h4', 'h5']); // the two that fit best (most speed)
  // the others are judged on their own (here: not good enough)
  assert.ok(ev.results.filter((r) => ['h1', 'h2', 'h3'].includes(r.item.id)).every((r) => !/^Upgrade/.test(r.reason)));
  // the hero is still listed for them, but not as an upgrade
  const h1 = ev.results.find((r) => r.item.id === 'h1');
  assert.ok(h1.best[0].code === 'c1' && h1.best[0].delta <= S.DEFAULT_RULES.upgradeMargin);
});

test("the owner's speed rule (DEVLOG #145): below +15, a red piece with 2+ speed or any piece with 3+ is rolled for speed", () => {
  const mk = (o) => ({ id: 'x', gear: 'Armor', set: 'HealthSet', rank: 'Epic', level: 85, enhance: 0, main: { type: 'Defense', value: 60 }, ...o });
  const poor = (speed) => [{ type: 'Health', value: 160 }, { type: 'Defense', value: 30 }, { type: 'Attack', value: 35 }, { type: 'Speed', value: speed }];
  const ev = (it, rules) => S.evaluate(it, [], new Map(), rules);
  // red: 2 is enough, 1 is not
  const red2 = ev(mk({ subs: poor(2) }));
  assert.equal(red2.verdict, 'enhance');
  assert.match(red2.reason, /^Roll it for speed: 2 speed on a red piece \(your speed rule: from 2\) · 5 rolls left/);
  assert.deepEqual(red2.speedRoll, { speed: 2, from: 2, red: true, color: 'red', only: true });
  assert.equal(ev(mk({ subs: poor(1) })).verdict, 'extract');
  assert.equal(ev(mk({ subs: poor(1) })).speedRoll, undefined);
  // any other piece: from 3
  assert.equal(ev(mk({ rank: 'Heroic', subs: poor(2).slice(1) })).verdict, 'extract');
  const purple = ev(mk({ rank: 'Heroic', subs: poor(3).slice(1) }));
  assert.equal(purple.verdict, 'enhance');
  assert.match(purple.reason, /3 speed on a purple piece \(your speed rule: from 3\)/);
  // a level-72 piece too (it would be sold otherwise)
  assert.equal(ev(mk({ level: 72, subs: poor(1) })).verdict, 'sell');
  assert.equal(ev(mk({ level: 72, subs: poor(2) })).verdict, 'enhance');
  // the lines can be moved, and 0 switches a half off
  assert.equal(ev(mk({ subs: poor(3) }), { speedRollEpic: 4 }).verdict, 'extract');
  assert.equal(ev(mk({ subs: poor(4) }), { speedRollEpic: 0, speedRollOther: 0 }).verdict, 'enhance', 'the older rule (a red piece with 4 speed) still holds');
  assert.equal(ev(mk({ subs: poor(3) }), { speedRollEpic: 0, speedRollOther: 0 }).verdict, 'extract');
  assert.equal(ev(mk({ rank: 'Heroic', subs: poor(5).slice(1) }), { speedRollOther: 0 }).verdict, 'extract');
  // at +15 the rule is over: the usual rules judge what came out
  assert.equal(ev(mk({ enhance: 15, subs: poor(6) })).verdict, 'extract');
  assert.equal(S.speedRoll(mk({ enhance: 15, subs: poor(6) })), null);
  // a piece that is worth enhancing anyway keeps its reason, the rule is named after it
  const good = ev(mk({ enhance: 6, subs: [{ type: 'HealthPercent', value: 20 }, { type: 'DefensePercent', value: 14 }, { type: 'EffectResistancePercent', value: 8 }, { type: 'Speed', value: 4 }] }));
  assert.equal(good.verdict, 'enhance');
  assert.match(good.reason, /^\d rolls left: expected .* · roll it for speed \(your speed rule\)$/);
  assert.equal(good.speedRoll.only, false);
  // a worn piece stays "keep"; the rule is still noted for it
  const worn = ev(mk({ equipped: 'c1', subs: poor(3) }));
  assert.equal(worn.verdict, 'keep');
  assert.equal(worn.speedRoll.only, false);
  // the wording of a poor piece: "even a good outcome" only when that is true
  assert.match(ev(mk({ subs: poor(1) })).reason, /^(Even a good outcome|Usually ends around)/);
  const lucky = ev(mk({ subs: [{ type: 'HealthPercent', value: 8 }, { type: 'DefensePercent', value: 5 }, { type: 'EffectResistancePercent', value: 5 }, { type: 'CriticalHitChancePercent', value: 3 }] }));
  assert.equal(lucky.verdict, 'extract');
  assert.match(lucky.reason, /^Usually ends around 53, below 60 \(a lucky one ~63\)$/);
});
