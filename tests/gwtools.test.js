const test = require('node:test');
const assert = require('node:assert/strict');
const GW = require('../js/gwtools.js');

const names = { c1001: 'Ran', c1002: 'Seaseria', c1003: 'Belian', c1004: 'Candy', c1005: 'A.Yufine', c1006: 'Zio' };
const nameOf = (c) => names[c] || c;

test('formatDiscordReport formats teams, speeds, notes, and suggested counters', () => {
  const md = GW.formatDiscordReport({
    fort: 'Domino',
    enemy: 'GuildAce',
    stronghold: true,
    teams: [['c1001', 'c1002', 'c1003'], ['c1004', 'c1005', 'c1006']],
    speeds: [{ c1001: 312 }, { c1006: 265 }],
    note: 'Ran on RnL, Belian on Elbris',
  }, {
    nameOf,
    warName: 'vs TopGuild',
    counters: [{ team: ['c1006', 'c1004', 'c1005'], rate: 0.85 }],
  });
  assert.match(md, /\*\*\[Domino\] GuildAce\*\* \(Stronghold\) · \*vs TopGuild\*/);
  assert.match(md, /Ran \(312 spd\) \/ Seaseria \/ Belian/);
  assert.match(md, /Candy \/ A\.Yufine \/ Zio \(265 spd\)/);
  assert.match(md, /Ran on RnL/);
  assert.match(md, /Zio \/ Candy \/ A\.Yufine \(85%\)/);
});

test('formatWarSummary lists all scouted targets or empty notice', () => {
  assert.match(GW.formatWarSummary({ enemyGuild: 'Orbis' }, { targets: [], nameOf }), /No enemy defenses scouted/);
  const full = GW.formatWarSummary({ enemyGuild: 'Orbis' }, {
    targets: [
      { fort: 'Domino', enemy: 'Player1', teams: [['c1001'], ['c1004']] },
      { fort: 'Crown', enemy: 'Player2', teams: [['c1003'], ['c1006']] },
    ],
    nameOf,
  });
  assert.match(full, /vs Orbis/);
  assert.match(full, /Player1/);
  assert.match(full, /Player2/);
});

test('weekly fortress rotation conveyor belt handles bench, preview, and Discord formatting', () => {
  const init = GW.normalizeRotation({
    week: 1,
    forts: [
      { name: 'Domino', members: ['Alice', 'Bob', 'Cara', 'Dan', 'Eve'] },
      { name: 'Crown', members: ['Finn', 'Gail', 'Hank'] },
      { name: 'Log', members: [] },
    ],
    bench: ['Bob'],
  });
  const w1 = GW.lineupFor(init, 0);
  assert.equal(w1[0].stronghold, 'Alice');
  assert.deepEqual(w1[0].defenseTowers, ['Cara', 'Dan']); // Bob is benched
  assert.deepEqual(w1[0].smallTowers, ['Eve']);

  // Preview week 2 without mutating
  const preview2 = GW.lineupFor(init, 1);
  assert.equal(preview2[0].stronghold, 'Cara');
  assert.deepEqual(preview2[0].defenseTowers, ['Dan', 'Eve']);
  assert.deepEqual(preview2[0].smallTowers, ['Alice']);

  // Advance 1 week
  const next = GW.advanceRotation(init);
  assert.equal(next.week, 2);
  const w2 = GW.lineupFor(next, 0);
  assert.equal(w2[0].stronghold, 'Cara');
  assert.deepEqual(w2[0].defenseTowers, ['Dan', 'Eve']);
  assert.deepEqual(w2[0].smallTowers, ['Alice']);

  const discord = GW.formatRotationDiscord(next, 0);
  assert.match(discord, /Week 2/);
  assert.match(discord, /Stronghold:\*\* Cara/);
  assert.match(discord, /Bench \/ Vacation:\*\* Bob/);
});
