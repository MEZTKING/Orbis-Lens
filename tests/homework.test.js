// Unit tests for js/homework.js (Daily/Weekly/Rotation/Monthly checklist) and E7RtaSummary pickOrder & playstyle
const test = require('node:test');
const assert = require('node:assert/strict');
const HW = require('../js/homework.js');
const SM = require('../js/rtasummary.js');

test('homework periodKey rolls over cleanly at server reset hour and auto-resets ticks', () => {
  // Global resets at 10:00 UTC
  const before = Date.parse('2026-12-27T09:59:30Z');
  const after = Date.parse('2026-12-27T10:00:30Z');
  assert.notEqual(HW.periodKey('daily', before, 'global'), HW.periodKey('daily', after, 'global'));
  assert.equal(HW.nextReset('daily', before, 'global') - before, 30000);
  assert.equal(HW.formatCountdown(3661000), '01:01:01');
  assert.equal(HW.formatCountdown(90060000), '1d 01h 01m');

  // Tick a daily task before reset: checked before, automatically unchecked after reset!
  let st = HW.normalize(null);
  st = HW.toggle(st, 'd-summon', before);
  assert.equal(HW.tasks(st, before).find((t) => t.id === 'd-summon').checked, true);
  assert.equal(HW.tasks(st, after).find((t) => t.id === 'd-summon').checked, false);
});

test('homework supports custom tasks, hiding built-ins, and essential summary counts', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  let st = HW.normalize({ server: 'europe' });
  const s0 = HW.summary(st, now);
  assert.equal(s0.essentialDone, 0);
  st = HW.addCustom(st, { period: 'daily', title: 'Farm Rift', essential: true });
  assert.equal(HW.summary(st, now).essentialTotal, s0.essentialTotal + 1);
  const added = HW.tasks(st, now).find((t) => t.title === 'Farm Rift');
  st = HW.toggle(st, added.id, now);
  assert.equal(HW.summary(st, now).essentialDone, 1);
  st = HW.removeTask(st, added.id);
  assert.equal(HW.tasks(st, now).some((t) => t.title === 'Farm Rift'), false);
  st = HW.removeTask(st, 'd-web');
  assert.equal(HW.tasks(st, now).some((t) => t.id === 'd-web'), false);
});

test('E7RtaSummary computes first/second pick win rates and playstyle buckets', () => {
  const matches = [
    { result: 'win', firstPick: 'me', turns: 6, myPicks: ['c1'] },
    { result: 'loss', firstPick: 'me', turns: 7, myPicks: ['c1'] },
    { result: 'win', firstPick: 'opp', turns: 12, myPicks: ['c2'] },
    { result: 'win', firstPick: 'opp', turns: 20, myPicks: ['c3'] },
    { result: 'loss', firstPick: 'opp', turns: 30, myPicks: ['c4'] },
  ];
  const s = SM.summary(matches, () => null);
  assert.deepEqual(s.pickOrder, { first: { n: 2, wins: 1 }, second: { n: 3, wins: 2 } });
  const ps = SM.playstyle(matches);
  assert.equal(ps.total, 5);
  assert.equal(ps.byTurns, 5);
  assert.equal(ps.buckets.find((b) => b.id === 'speed').n, 2);
  assert.equal(ps.buckets.find((b) => b.id === 'tempo').n, 1);
  assert.equal(ps.buckets.find((b) => b.id === 'standard').n, 1);
  assert.equal(ps.buckets.find((b) => b.id === 'takedown').n, 1);
  assert.equal(ps.dominant, 'Mixed');
});
