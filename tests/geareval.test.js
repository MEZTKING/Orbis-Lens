const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/geareval.js');
const B = require('../js/gearbuild.js');
const AG = require('../js/gearauto.js');

test('statCheck protects standout single-stat rolls beyond Speed', () => {
  const highEr = { id: 'e1', gear: 'Ring', set: 'ResistSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'EffectResistancePercent', value: 60 }, subs: [{ type: 'HealthPercent', value: 29 }, { type: 'DefensePercent', value: 6 }] };
  const hit = E.statCheck(highEr);
  assert.ok(hit && hit.stat === 'HealthPercent' && hit.value === 29);
  const low = { id: 'e2', gear: 'Ring', set: 'ResistSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'EffectResistancePercent', value: 60 }, subs: [{ type: 'HealthPercent', value: 12 }] };
  assert.strictEqual(E.statCheck(low), null);
});

test('resetCandidate flags low-rolled +15 Epic pieces with synergistic substats', () => {
  const badRollGoodSubs = {
    id: 'r1', gear: 'Weapon', set: 'SpeedSet', rank: 'Epic', level: 85, enhance: 15,
    main: { type: 'Attack', value: 500 },
    subs: [
      { type: 'Speed', value: 6 },
      { type: 'AttackPercent', value: 9 },
      { type: 'CriticalHitChancePercent', value: 6 },
      { type: 'CriticalHitDamagePercent', value: 10 },
    ],
  };
  const rst = E.resetCandidate(badRollGoodSubs);
  assert.strictEqual(rst.worthReset, true);
  assert.match(rst.reason, /Reset Stone/);
});

test('scarcityFlags warns with SELL E when mass-selling drops a bucket below minKeep', () => {
  const results = [
    { item: { id: '1', gear: 'Ring', set: 'SpeedSet', main: { type: 'HealthPercent', value: 60 } }, verdict: 'keep' },
    { item: { id: '2', gear: 'Ring', set: 'SpeedSet', main: { type: 'HealthPercent', value: 60 } }, verdict: 'extract' },
    { item: { id: '3', gear: 'Ring', set: 'SpeedSet', main: { type: 'HealthPercent', value: 60 } }, verdict: 'extract' },
  ];
  const flags = E.scarcityFlags(results, { minKeep: 3 });
  assert.ok(flags.has('2') && flags.get('2').badge === 'SELL E');
  assert.ok(!flags.has('1'));
});

test('modQualify and bulkEvaluate classify up to 16 pieces including MOD and CONTINUE', () => {
  const modPiece = {
    id: 'm1', gear: 'Weapon', set: 'SpeedSet', rank: 'Epic', level: 85, enhance: 15,
    main: { type: 'Attack', value: 500 },
    subs: [
      { type: 'Speed', value: 10 },
      { type: 'AttackPercent', value: 16 },
      { type: 'CriticalHitDamagePercent', value: 12 },
      { type: 'Health', value: 150 },
    ],
  };
  const mq = E.modQualify(modPiece, { keepWss: 56 });
  assert.ok(mq && mq.qualifies && mq.from === 'Health' && mq.to === 'CriticalHitChancePercent');
  const bulk = E.bulkEvaluate([modPiece], { targetWss: 56 });
  assert.strictEqual(bulk.length, 1);
  assert.strictEqual(bulk[0].verdict, 'MOD');
});

test('rollPlanner computes roll budget and reinvests spare rolls without needing a gear file', () => {
  const base = { atk: 1283, hp: 5138, def: 522, spd: 118, chc: 0.23, chd: 1.5, eff: 0, efr: 0 };
  const plan = E.rollPlanner(base, {
    set4: 'SpeedSet', set2: 'CriticalSet', neck: 'chd', ring: 'atkP', boots: 'spd',
    target: { atk: 3800, spd: 250, chc: 100, chd: 280 },
    reinvest: 'atkP',
  });
  assert.strictEqual(plan.feasible, true);
  assert.ok(plan.totalRolls > 10 && plan.spareRolls > 0);
  assert.ok(plan.reinvested && plan.reinvested.finalProjected.atk > 3800);
});

test('E7GearBuild.buildScore and E7GearAuto allowMod + skill goal work cleanly', () => {
  const base = { atk: 1283, hp: 5138, def: 522, spd: 118, chc: 0.23, chd: 1.5, eff: 0, efr: 0 };
  const mk = (id, gear, set, main, subs) => ({ id, gear, set, rank: 'Epic', level: 85, enhance: 15, main, subs });
  const items = [
    mk('w1', 'Weapon', 'SpeedSet', { type: 'Attack', value: 500 }, [{ type: 'Speed', value: 12 }, { type: 'AttackPercent', value: 16 }, { type: 'CriticalHitChancePercent', value: 12 }, { type: 'Health', value: 180 }]),
    mk('h1', 'Helmet', 'SpeedSet', { type: 'Health', value: 2700 }, [{ type: 'Speed', value: 12 }, { type: 'AttackPercent', value: 15 }, { type: 'CriticalHitChancePercent', value: 12 }, { type: 'CriticalHitDamagePercent', value: 16 }]),
    mk('a1', 'Armor', 'SpeedSet', { type: 'Defense', value: 300 }, [{ type: 'Speed', value: 12 }, { type: 'CriticalHitChancePercent', value: 14 }, { type: 'CriticalHitDamagePercent', value: 18 }, { type: 'HealthPercent', value: 10 }]),
    mk('n1', 'Necklace', 'CriticalSet', { type: 'CriticalHitDamagePercent', value: 65 }, [{ type: 'Speed', value: 10 }, { type: 'AttackPercent', value: 16 }, { type: 'CriticalHitChancePercent', value: 12 }, { type: 'HealthPercent', value: 8 }]),
    mk('r1', 'Ring', 'CriticalSet', { type: 'AttackPercent', value: 60 }, [{ type: 'Speed', value: 10 }, { type: 'CriticalHitChancePercent', value: 12 }, { type: 'CriticalHitDamagePercent', value: 18 }, { type: 'HealthPercent', value: 8 }]),
    mk('b1', 'Boots', 'SpeedSet', { type: 'Speed', value: 45 }, [{ type: 'AttackPercent', value: 18 }, { type: 'CriticalHitChancePercent', value: 12 }, { type: 'CriticalHitDamagePercent', value: 18 }, { type: 'HealthPercent', value: 8 }]),
  ];
  const bs = B.buildScore(base, items);
  assert.ok(bs > 300, `Expected buildScore > 300, got ${bs}`);
  const rNoMod = AG.optimize(base, items, { goal: 'skill', heroName: 'Arbiter Vildred', allowMod: false });
  const rMod = AG.optimize(base, items, { goal: 'skill', heroName: 'Arbiter Vildred', allowMod: true });
  assert.ok(rNoMod.builds.length === 1 && rMod.builds.length === 1);
  assert.ok(rMod.builds[0].mods && rMod.builds[0].mods.length >= 1, 'Expected mod suggestion on w1 flat HP');
  assert.ok(rMod.builds[0].score > rNoMod.builds[0].score, 'Mod gem should improve skill damage score');
});
