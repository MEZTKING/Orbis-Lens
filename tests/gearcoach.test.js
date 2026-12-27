// Unit tests for js/gearcoach.js (Enhance Assist, Gear Owner Finder, Farming Priorities) and E7GearAuto max/strict
const test = require('node:test');
const assert = require('node:assert/strict');
const GC = require('../js/gearcoach.js');
const AG = require('../js/gearauto.js');

test('coherence distinguishes focused DPS pieces from split mismatched rolls', () => {
  const focused = {
    gear: 'Weapon',
    set: 'DestructionSet',
    rank: 'Epic',
    level: 85,
    enhance: 9,
    main: { type: 'Attack', value: 360 },
    subs: [
      { type: 'AttackPercent', value: 12 },
      { type: 'Speed', value: 7 },
      { type: 'CriticalHitChancePercent', value: 5 },
      { type: 'CriticalHitDamagePercent', value: 12 },
    ],
  };
  const c1 = GC.coherence(focused);
  assert.equal(c1.verdict, 'focused');
  assert.equal(c1.archetype, 'Crit DPS');
  assert.ok(c1.score >= 85);

  const split = {
    gear: 'Ring',
    set: 'SpeedSet',
    rank: 'Epic',
    level: 85,
    enhance: 12,
    main: { type: 'EffectResistancePercent', value: 50 },
    subs: [
      { type: 'CriticalHitDamagePercent', value: 22 },
      { type: 'EffectivenessPercent', value: 16 },
      { type: 'EffectResistancePercent', value: 12 },
      { type: 'Attack', value: 40 },
    ],
  };
  const c2 = GC.coherence(split);
  assert.equal(c2.verdict, 'split');
  assert.ok(c2.conflicts.length >= 2);
});

test('enhanceAssist shows score rising at +9 low roll while +15 target odds drop', () => {
  const at6 = {
    gear: 'Weapon',
    set: 'DestructionSet',
    rank: 'Epic',
    level: 85,
    enhance: 6,
    main: { type: 'Attack', value: 260 },
    subs: [
      { type: 'AttackPercent', value: 8, rolls: 1 },
      { type: 'Speed', value: 7, rolls: 2 },
      { type: 'CriticalHitChancePercent', value: 5, rolls: 1 },
      { type: 'CriticalHitDamagePercent', value: 12, rolls: 2 },
    ],
  };
  const at9Low = {
    ...at6,
    enhance: 9,
    subs: [
      { type: 'AttackPercent', value: 12, rolls: 2 }, // +4% low roll
      ...at6.subs.slice(1),
    ],
  };
  const e6 = GC.enhanceAssist(at6, { targetWss: 60, runs: 1000 });
  const e9 = GC.enhanceAssist(at9Low, { targetWss: 60, runs: 1000 });
  assert.ok(e9.nowWss > e6.nowWss, 'score rose after +9 roll');
  assert.ok(e9.chancePreReforge < e6.chancePreReforge, 'odds of hitting +15 target dropped after a low roll');
  assert.ok(e6.nextRoll && e6.nextRoll.low.chancePreReforge < e6.nextRoll.high.chancePreReforge);
});

test('ownerFinder calculates exact remaining speed budget across the other 4 pieces', () => {
  // Arby: 116 base speed + 45 boots + 13 sword = 174; target 221 -> need 47 across 4 other pieces
  const sword = {
    id: 'sw1',
    gear: 'Weapon',
    set: 'DestructionSet',
    rank: 'Epic',
    level: 90,
    enhance: 15,
    main: { type: 'Attack', value: 525 },
    subs: [
      { type: 'Speed', value: 13 },
      { type: 'AttackPercent', value: 18 },
      { type: 'CriticalHitChancePercent', value: 10 },
      { type: 'CriticalHitDamagePercent', value: 19 },
    ],
  };
  const res = GC.ownerFinder(
    sword,
    [{ code: 'c2007', name: 'Arbiter Vildred', role: 'assassin' }],
    {
      baseOf: () => ({ spd: 116, atk: 1283, hp: 5138, def: 522, chc: 0.23, chd: 1.5, eff: 0, efr: 0 }),
      targetOf: () => ({ min: { spd: 221, chc: 100, chd: 340 }, set4: 'DestructionSet', set2: ['TorrentSet'] }),
      wearingOf: () => [],
    },
  );
  assert.equal(res.length, 1);
  assert.equal(res[0].setMatch, true);
  assert.equal(res[0].budget.speed.totalSoFar, 174);
  assert.equal(res[0].budget.speed.need, 47);
  assert.equal(res[0].budget.speed.otherPieces, 4);
  assert.match(res[0].lines[0], /116 base \+ 45 boots \+ 13 piece = 174 → need 47 across 4 other pieces/);
});

test('farmingPriorities identifies missing +15 slots per set and ranks hunts', () => {
  const mk = (id, gear, set) => ({ id, gear, set, rank: 'Epic', level: 85, enhance: 15, main: { type: 'Attack', value: 500 }, subs: [] });
  const items = [
    mk('1', 'Weapon', 'TorrentSet'),
    mk('2', 'Helmet', 'TorrentSet'),
    mk('3', 'Armor', 'TorrentSet'),
    mk('4', 'Necklace', 'TorrentSet'),
    // missing Ring and Boots on Torrent!
  ];
  const fp = GC.farmingPriorities(items, [{ code: 'c2007' }, { code: 'c1079' }], {
    priority: ['c2007', 'c1079'],
    targetOf: () => ({ set4: 'DestructionSet', set2: ['TorrentSet'] }),
  });
  const torrent = fp.sets.find((s) => s.set === 'TorrentSet');
  assert.ok(torrent);
  assert.equal(torrent.hunt, 'Caides');
  assert.deepEqual(torrent.shortSlots.map((x) => x.slot).sort(), ['Boots', 'Ring']);
  const dest = fp.sets.find((s) => s.set === 'DestructionSet');
  assert.ok(dest && dest.gap === 8);
  assert.equal(fp.hunts[0].hunt, 'Banshee');
});

test('E7GearAuto.optimize respects hard max Speed ceiling and strict toggle', () => {
  const base = { spd: 116, atk: 1200, hp: 5000, def: 500, chc: 0.23, chd: 1.5, eff: 0, efr: 0 };
  const items = [
    { id: 'w1', gear: 'Weapon', set: 'DestructionSet', main: { type: 'Attack', value: 500 }, subs: [{ type: 'Speed', value: 15 }] },
    { id: 'w2', gear: 'Weapon', set: 'DestructionSet', main: { type: 'Attack', value: 500 }, subs: [{ type: 'Speed', value: 4 }, { type: 'AttackPercent', value: 25 }] },
    { id: 'h1', gear: 'Helmet', set: 'DestructionSet', main: { type: 'Health', value: 2700 }, subs: [{ type: 'Speed', value: 8 }] },
    { id: 'a1', gear: 'Armor', set: 'DestructionSet', main: { type: 'Defense', value: 300 }, subs: [{ type: 'Speed', value: 8 }] },
    { id: 'n1', gear: 'Necklace', set: 'DestructionSet', main: { type: 'CriticalHitDamagePercent', value: 65 }, subs: [{ type: 'Speed', value: 6 }] },
    { id: 'r1', gear: 'Ring', set: 'TorrentSet', main: { type: 'AttackPercent', value: 60 }, subs: [{ type: 'Speed', value: 6 }] },
    { id: 'b1', gear: 'Boots', set: 'TorrentSet', main: { type: 'Speed', value: 45 }, subs: [] },
    { id: 'b2', gear: 'Boots', set: 'TorrentSet', main: { type: 'AttackPercent', value: 60 }, subs: [{ type: 'Speed', value: 8 }] },
  ];
  // Max speed 165 forces slower boots/weapon instead of 45 speed boots
  const tuned = AG.optimize(base, items, { goal: 'damage', min: { spd: 140 }, max: { spd: 165 }, strict: true });
  assert.equal(tuned.exact, true);
  assert.ok(tuned.builds.length > 0);
  assert.ok(tuned.builds[0].stats.spd >= 140 && tuned.builds[0].stats.spd <= 165, `got ${tuned.builds[0].stats.spd}`);

  // Impossible strict constraint returns 0 builds when strict: true, non-empty when strict: false
  const impossibleStrict = AG.optimize(base, items, { goal: 'damage', min: { spd: 350 }, strict: true });
  assert.equal(impossibleStrict.exact, false);
  assert.equal(impossibleStrict.builds.length, 0);
  const impossibleClose = AG.optimize(base, items, { goal: 'damage', min: { spd: 350 }, strict: false });
  assert.equal(impossibleClose.exact, false);
  assert.ok(impossibleClose.builds.length > 0);
});
