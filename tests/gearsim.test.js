// js/gearsim.js: the enhance simulator and "what to do" (DEVLOG #78)
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/gearsim.js');
const S = require('../js/gearsort.js');

const bow = { gear: 'Weapon', rank: 'Epic', level: 85, enhance: 6, main: { type: 'Attack', value: 220 }, subs: [{ type: 'AttackPercent', value: 6 }, { type: 'Speed', value: 4 }, { type: 'EffectResistancePercent', value: 16 }, { type: 'CriticalHitDamagePercent', value: 13 }] };
const helm = { gear: 'Helmet', rank: 'Heroic', level: 85, enhance: 0, main: { type: 'Health', value: 540 }, subs: [{ type: 'EffectivenessPercent', value: 8 }, { type: 'CriticalHitDamagePercent', value: 4 }, { type: 'HealthPercent', value: 8 }] };

test('a +6 item gets three rolls (+9, +12, +15), each within the roll sizes', () => {
  for (let seed = 1; seed < 50; seed++) {
    const r = M.simulate(bow, M.rngFrom(seed));
    assert.deepEqual(r.steps.map((x) => x.at), [9, 12, 15]);
    for (const x of r.steps) {
      assert.equal(x.kind, 'roll');
      assert.ok(x.add >= M.ROLL[x.type][0] && x.add <= M.ROLL[x.type][1]);
    }
    assert.equal(r.item.enhance, 15);
    assert.equal(r.wss, S.wss(r.item.subs));
    assert.ok(r.reforgedWss >= r.wss);
  }
  // the item itself is not changed
  assert.equal(bow.subs[0].value, 6);
});

test('a Heroic item gets its 4th substat at +12: new, not the main stat, not one it has', () => {
  for (let seed = 1; seed < 50; seed++) {
    const r = M.simulate(helm, M.rngFrom(seed));
    const nw = r.steps.filter((x) => x.kind === 'new');
    assert.equal(nw.length, 1);
    assert.equal(nw[0].at, 12);
    assert.ok(!['Health', 'EffectivenessPercent', 'CriticalHitDamagePercent', 'HealthPercent'].includes(nw[0].type));
    assert.equal(r.item.subs.length, 4);
  }
  // a weapon never gets defense
  const w3 = { ...bow, enhance: 0, subs: bow.subs.slice(0, 2) };
  for (let seed = 1; seed < 80; seed++) for (const x of M.simulate(w3, M.rngFrom(seed)).steps) assert.ok(!/Defense/.test(x.type));
});

test('outcomes: a range around the expected score, repeatable with a seed', () => {
  const a = M.outcomes(bow, { runs: 500, rng: M.rngFrom(9) });
  const b = M.outcomes(bow, { runs: 500, rng: M.rngFrom(9) });
  assert.deepEqual(a, b);
  assert.ok(a.worst <= a.low && a.low <= a.mid && a.mid <= a.high && a.high <= a.best);
  assert.ok(a.mid > S.wss(bow.subs));
  assert.ok(a.chanceKeep >= 0 && a.chanceKeep <= 1);
  // already +15: no rolls, the score as it is
  const done = M.outcomes({ ...bow, enhance: 15 });
  assert.equal(done.runs, 0);
  assert.equal(done.mid, S.wss(bow.subs));
});

test('what to do: one plain sentence per verdict', () => {
  const r = (verdict, extra = {}) => ({ item: { ...bow, ...(extra.item || {}) }, verdict, reason: 'Good gear score (70)', wss: 55, reforgedWss: 65, best: extra.best || [] });
  assert.equal(M.advice(r('reforge')).action, 'Reforge');
  assert.match(M.advice(r('reforge')).text, /55 → 65/);
  assert.match(M.advice(r('keep', { best: [{ code: 'c1', delta: 20 }] }), { nameOf: () => 'Lilias' }).text, /put it on Lilias/);
  assert.match(M.advice(r('enhance')).text, /Enhance to \+9/);
  assert.match(M.advice(r('extract')).text, /Extract/);
  assert.match(M.advice(r('sell')).text, /Sell/);
  assert.match(M.advice(r('extract'), { worn: true }).text, /wears it/);
  assert.equal(M.advice(r('extract'), { worn: true }).action, 'Keep');
});

test('item upgrades: enhance, reforge and modify lists (DEVLOG #80)', () => {
  const mk = (id, enhance, subs, extra = {}) => ({ id, gear: 'Weapon', rank: 'Epic', level: 85, enhance, main: { type: 'Attack', value: 500 }, subs, ...extra });
  const good = mk('g', 6, [{ type: 'AttackPercent', value: 6 }, { type: 'Speed', value: 4 }, { type: 'EffectResistancePercent', value: 16 }, { type: 'CriticalHitDamagePercent', value: 13 }]);
  const plus15 = mk('p', 15, [{ type: 'Speed', value: 17 }, { type: 'CriticalHitChancePercent', value: 15 }, { type: 'CriticalHitDamagePercent', value: 20 }, { type: 'Health', value: 340 }]);
  const ev = S.evaluateAll([good, plus15], [], {}, S.DEFAULT_RULES);
  const p = M.upgradePlan(ev.results, { runs: 200 });
  assert.deepEqual(p.enhance.map((x) => x.r.item.id), ['g']);
  assert.ok(p.enhance[0].gain > 0);
  assert.deepEqual(p.reforge.map((x) => x.r.item.id), ['p']);
  assert.ok(p.reforge[0].gain > 0);
  // the weakest substat of the +15 item is flat health 340 (two rolls, worth 6); a weapon never gets defense
  assert.equal(p.modify[0].sub.type, 'Health');
  assert.ok(!/Defense/.test(p.modify[0].to.type));
  assert.ok(p.modify[0].gain >= 4);
});

test("the speed rule in the simulator (DEVLOG #145): speed outlook, the sentence, the list", () => {
  const mk = (o) => ({ id: 'x', gear: 'Armor', set: 'HealthSet', rank: 'Epic', level: 85, enhance: 0, main: { type: 'Defense', value: 60 }, ...o });
  const poor = (speed) => [{ type: 'Health', value: 160 }, { type: 'Defense', value: 30 }, { type: 'Attack', value: 35 }, { type: 'Speed', value: speed }];
  // speed now, the most it can reach (every roll into speed, 4 each), how often it ends at the "always keep" speed
  const o = M.outcomes(mk({ subs: poor(3) }), { runs: 2000, rng: M.rngFrom(7), speedKeep: 12 });
  assert.equal(o.speed.now, 3);
  assert.equal(o.speed.max, 23);
  assert.ok(o.speed.chance > 0.02 && o.speed.chance < 0.15, String(o.speed.chance));
  assert.ok(o.chanceAt15 <= o.chanceKeep);
  // a Heroic piece: its +12 roll is the new substat, so one roll fewer can go into speed
  assert.equal(M.outcomes(mk({ rank: 'Heroic', subs: poor(3).slice(1) }), { runs: 50, rng: M.rngFrom(7) }).speed.max, 3 + 4 * 4);
  assert.equal(M.outcomes(mk({ subs: poor(3).slice(0, 3) }), { runs: 50, rng: M.rngFrom(7) }).speed.max, 0);
  assert.deepEqual(M.outcomes(mk({ enhance: 15, subs: poor(13) })).speed, { now: 13, max: 13, keep: 12, chance: 1 });
  // the sentence
  const r = S.evaluate(mk({ subs: poor(3) }), [], new Map());
  const a = M.advice(r, { out: o });
  assert.equal(a.action, 'Enhance');
  assert.match(a.text, /^Roll it for speed: 3 speed on a red piece \(your speed rule: from 2\)\. Enhance to \+3 and see whether the roll went into speed\. About \d+% of the time it ends at 12\+ speed\.$/);
  assert.match(M.advice(S.evaluate(mk({ enhance: 12, subs: poor(3) }), [], new Map())).text, /Enhance it to \+15: the last roll\./);
  // the list on the Upgrades tab: every piece the rule names, the likeliest first; worn ones too
  const items = [mk({ id: 'a', subs: poor(2) }), mk({ id: 'b', enhance: 6, subs: poor(7) }), mk({ id: 'c', subs: poor(1) }), mk({ id: 'd', enhance: 15, subs: poor(9) }), mk({ id: 'e', equipped: 'c1', enhance: 9, subs: poor(4) })];
  const plan = M.upgradePlan(items.map((it) => S.evaluate(it, [], new Map())), { runs: 200 });
  assert.deepEqual(plan.speed.map((x) => x.r.item.id), ['b', 'a', 'e'].sort((x, y) => plan.speed.findIndex((p) => p.r.item.id === x) - plan.speed.findIndex((p) => p.r.item.id === y)));
  assert.equal(plan.speed[0].r.item.id, 'b');
  assert.equal(plan.speedCount, 3);
});

test('everything about one item, line by line (DEVLOG #145)', () => {
  const mk = (o) => ({ id: 'x', gear: 'Armor', set: 'HealthSet', rank: 'Epic', level: 85, enhance: 0, main: { type: 'Defense', value: 60 }, ...o });
  const lines = (it, opts = {}) => {
    const r = S.evaluate(it, [], new Map());
    const out = it.enhance < 15 ? M.outcomes(it, { runs: 500, rng: M.rngFrom(3) }) : null;
    return M.details(r, { out, whom: 'Fits Krau best (not an upgrade)', ...opts }).lines;
  };
  // a poor red piece with speed: roll for speed, the rolls, how it usually ends, the keep line, the speed, whom
  const a = lines(mk({ subs: [{ type: 'Health', value: 160 }, { type: 'Defense', value: 30 }, { type: 'Attack', value: 35 }, { type: 'Speed', value: 3 }] }));
  assert.match(a[0], /^Roll it for speed: 3 speed on a red piece/);
  assert.ok(!/About \d+%/.test(a[0]), 'the numbers have their own lines');
  assert.equal(a[1], '5 rolls left (+3, +6, +9, +12, +15).');
  assert.match(a[2], /^At \+15: usually gear score \d+–\d+ \(worst \d+, best \d+\), about \d+ after reforge\.$/);
  assert.match(a[3], /^It reaches your "keep" line \(60\) \d+% of the time at \+15(, \d+% once reforged)?\.$/);
  assert.match(a[4], /^Speed 3 now, at most 23 at \+15; \d+% of the time it ends at 12\+\.$/);
  assert.equal(a[a.length - 1], 'Fits Krau best (not an upgrade)');
  // a Heroic piece without speed: extract, with the reason
  const b = lines(mk({ rank: 'Heroic', subs: [{ type: 'Health', value: 160 }, { type: 'Defense', value: 30 }, { type: 'Attack', value: 35 }] }));
  assert.equal(b[0], 'Extract it (level 85+ gives materials).');
  assert.equal(b[1], '5 rolls left (+3, +6, +9, +12, +15); a new substat at +12.');
  assert.ok(b.includes('Not worth the gold: it usually ends below your "keep" line, and it has no speed substat.'));
  // at +15: reforge with every number that changes; the weakest substat and what to change it to
  const c = lines(mk({ enhance: 15, subs: [{ type: 'HealthPercent', value: 22, rolls: 3 }, { type: 'DefensePercent', value: 15, rolls: 2 }, { type: 'Speed', value: 13, rolls: 4 }, { type: 'Health', value: 330, rolls: 2 }] }));
  assert.match(c[0], /^Keep it/);
  assert.equal(c[1], 'Reforging it (level 85 → 90): gear score 69 → 84 · HP% 22% → 26%, Def% 15% → 18%, Spd 13 → 16, HP 330 → 442.');
  assert.match(c[2], /^Weakest substat: HP 330\. Changed to .* it would add about \d+ to its gear score\.$/);
  // a +15 piece to extract: what reforging would give, and the lines it missed
  const d = lines(mk({ enhance: 15, subs: [{ type: 'Health', value: 160 }, { type: 'DefensePercent', value: 20 }, { type: 'Speed', value: 6 }, { type: 'HealthPercent', value: 10 }] }));
  assert.equal(d[0], 'Extract it (level 85+ gives materials).');
  assert.match(d[1], /^Even reforged \(level 85 → 90\): gear score 45 → 55/);
  assert.equal(d[2], 'Your "keep" line is 60; a speed substat of 12+ is always kept (it has 6).');
  // in the game's score (the page's choice), the numbers follow
  const r = S.evaluate(mk({ enhance: 15, subs: [{ type: 'HealthPercent', value: 24 }, { type: 'DefensePercent', value: 20 }, { type: 'EffectResistancePercent', value: 16 }, { type: 'Attack', value: 35 }] }), [], new Map());
  const g = M.details(r, { show: { label: 'score', now: 86, after: 100, at15: (w) => w + 25 } }).lines;
  assert.match(g[0], /^Reforge it \(level 85 → 90\): score 86 → 100\./);
  // a worn piece below +15 with speed: keep, and the speed rule is said
  const w = S.evaluate(mk({ equipped: 'c1', enhance: 9, subs: [{ type: 'Health', value: 160 }, { type: 'Defense', value: 30 }, { type: 'Attack', value: 35 }, { type: 'Speed', value: 4 }] }), [], new Map());
  const wl = M.details(w, { out: M.outcomes(w.item, { runs: 100, rng: M.rngFrom(3) }), nameOf: () => 'Krau' }).lines;
  assert.match(wl[0], /^Keep it: Krau wears it\./);
  assert.ok(wl.includes('Your speed rule: 4 speed on a red piece (from 2), roll it for speed.'));
});
