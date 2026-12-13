// Unit tests for js/selector.js (DEVLOG #139): which hero to take from a selector ticket.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/selector.js');

const top = {
  games: 5000,
  heroes: {
    c1001: { n: 1200, pick: 0.24, wr: 0.55, preban: 0.1 }, // much played and strong
    c1002: { n: 40, pick: 0.008, wr: 0.4, preban: 0 }, // rarely played, weak
    c1003: { n: 10, pick: 0.002, wr: 0.9, preban: 0 }, // too few games for its win rate to count
  },
};
const matches = [
  { myPicks: ['c1002', 'c1004'], result: 'win' },
  { myPicks: ['c1002', 'c1004'], result: 'loss' },
  { myPicks: ['c1004'], result: 'win' },
  { myPicks: ['c1001'], result: 'win', fun: true }, // played for fun: not counted
];

test('ranking: each part has its own source; top players, my matches, arena, PvE, notes', () => {
  const rows = S.rank(['c1002', 'c1001', 'c1003', 'c1004', 'c1005'], {
    top,
    matches,
    arena: [{ mine: ['c1005', 'c1004', null, null], result: 'win' }, { mine: ['c1005'], result: 'loss' }, { mine: ['c1005'], fun: true }],
    pve: [{ name: 'Hunt 13', heroes: ['c1004'] }, { name: 'Abyss', heroes: ['c1004', 'c1005'] }],
    notes: { c1003: { tier: 'S' } },
  });
  assert.deepEqual(rows.map((r) => r.code), ['c1004', 'c1001', 'c1005', 'c1002', 'c1003']);
  const by = Object.fromEntries(rows.map((r) => [r.code, r]));
  assert.deepEqual(by.c1001.parts.map((p) => [p.source, p.points, p.text]), [
    ['top players', 29, 'Top players pick it in 24% of games and pre-ban it in 10%'],
    ['top players', 5, 'Top players win 55% of 1200 games with it'],
  ]);
  assert.deepEqual(by.c1004.parts.map((p) => p.source), ['my matches', 'arena', 'my PvE setups']);
  assert.equal(by.c1004.parts[0].text, 'You picked it in 3 of your 3 RTA matches'); // the match for fun is not counted
  assert.equal(by.c1004.parts[2].text, 'In 2 of your PvE setups (Hunt 13, Abyss)');
  assert.equal(by.c1005.parts[0].text, 'In your team in 2 of 2 arena fights'); // the fight for fun is not counted
  // too few top-player games: only the pick rate counts, not the 90 % win rate; my notes' tier counts
  assert.deepEqual(by.c1003.parts.map((p) => p.source), ['top players', 'my notes']);
  assert.equal(by.c1002.parts.find((p) => p.text.startsWith('Top players win')).points, -10);
  assert.ok(by.c1001.known && !rows.find((r) => r.code === 'c1003').full);
});

test('focus: the chosen content counts fully, the others at a third', () => {
  const data = { top, matches: [], pve: [{ name: 'Hunt', heroes: ['c1009'] }, { name: 'Raid', heroes: ['c1009'] }, { name: 'Abyss', heroes: ['c1009'] }] };
  assert.equal(S.rank(['c1001', 'c1009'], data)[0].code, 'c1001'); // 34 vs 15
  const pve = S.rank(['c1001', 'c1009'], data, { focus: 'pve' });
  assert.equal(pve[0].code, 'c1009');
  assert.equal(pve.find((r) => r.code === 'c1001').score, 11.4); // (29 + 5) / 3
});

test('roster and marks: a hero you do not have is worth more; "imprint full" goes to the bottom', () => {
  const rows = S.rank(['c1001', 'c1002', 'c1006'], { top, owned: new Set(['c1001', 'c1002']), full: ['c1001'] });
  assert.deepEqual(rows.map((r) => r.code), ['c1006', 'c1002', 'c1001']);
  assert.equal(rows[0].parts[0].source, 'your roster');
  assert.equal(rows[0].owned, false);
  const full = rows[2];
  assert.equal(full.full, true);
  assert.equal(full.score, 3.4);
  assert.deepEqual(full.parts.at(-1), { points: -30.6, text: 'Imprint already full: another copy adds nothing', source: 'your mark' });
  // nothing known: score 0, known false; unknown roster (null) never says "you don't have it"
  const none = S.rank(['c1007'], { owned: null })[0];
  assert.deepEqual([none.score, none.known, none.owned, none.parts.length], [0, false, null, 0]);
});

test('normalize: stored settings are cleaned', () => {
  assert.deepEqual(S.normalize(null), { heroes: [], focus: 'all', full: [] });
  assert.deepEqual(S.normalize({ heroes: ['c1', 'c1', 3, ''], focus: 'gw', full: 'x' }), { heroes: ['c1'], focus: 'all', full: [] });
  assert.equal(S.normalize({ focus: 'arena' }).focus, 'arena');
});
