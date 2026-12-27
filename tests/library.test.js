// Unit tests for js/library.js (Hero Library, Artifact Library, Tier List)
const test = require('node:test');
const assert = require('node:assert/strict');
const Lib = require('../js/library.js');

test('heroRoles assigns single and dual color-coded role archetypes', () => {
  const bruiserOnly = Lib.heroRoles({ code: 'c1', role: 'warrior' }, { tags: ['bruiser', 'counter'] });
  assert.equal(bruiserOnly.length, 1);
  assert.equal(bruiserOnly[0].id, 'bruiser');

  const dual = Lib.heroRoles({ code: 'c2', role: 'knight' }, { tags: ['bruiser', 'barrier', 'counter'] });
  assert.equal(dual.length, 2);
  assert.deepEqual(dual.map((x) => x.id).sort(), ['bruiser', 'mitigation']);
});

test('filterHeroes searches by name AND by skill effect / mechanic', () => {
  const heroes = [
    { code: 'c1', name: 'Arbiter Vildred', element: 'dark', role: 'assassin' },
    { code: 'c2', name: 'Destina', element: 'wind', role: 'manauser' },
    { code: 'c3', name: 'Ran', element: 'ice', role: 'assassin' },
  ];
  const tags = { c1: ['revive', 'aoe'], c2: ['revive', 'cleanse', 'heal'], c3: ['opener', 'defense break'] };
  const revivers = Lib.filterHeroes(heroes, { q: 'revive', tagsOf: (c) => tags[c] || [] });
  assert.deepEqual(revivers.map((h) => h.code), ['c1', 'c2']);
  const defBreak = Lib.filterHeroes(heroes, { q: 'defense break', tagsOf: (c) => tags[c] || [] });
  assert.deepEqual(defBreak.map((h) => h.code), ['c3']);
});

test('heroBuilds keeps separate build variants apart and never blends stats', () => {
  const knowledge = {
    SOURCE: 'E7DaT knowledge',
    builds: () => [
      { artifact: 'Wind Rider', sets: ['Destruction', 'Torrent'], share: 52, startCR: 78 },
      { artifact: 'Alexa\'s Basket', sets: ['Speed', 'Torrent'], share: 31, startCR: 92 },
    ],
  };
  const bs = Lib.heroBuilds('c2007', {
    knowledge,
    base: { spd: 116 },
    myBuild: { stats: { spd: 230, atk: 4100, hp: 9000, def: 800, chc: 100, chd: 320, eff: 0, efr: 0 }, sets: ['Speed', 'Torrent'], avgScore: 95 },
  });
  assert.equal(bs.length, 3);
  assert.equal(bs[0].id, 'mine');
  assert.equal(bs[1].label, 'Destruction / Torrent');
  assert.equal(bs[2].label, 'Speed / Torrent');
  assert.ok(bs[2].estSpeed > bs[1].estSpeed, 'Speed/Torrent estimate faster than Destruction/Torrent');
});

test('groupIdenticalArtifacts collapses identical-effect artifacts into one entry while preserving names for search', () => {
  const arts = [
    { code: 'a1', name: 'Summer Photogenic', role: '', rarity: 4, effect: 'Increases damage dealt to bosses by **20%**.', users: [{ code: 'c1', share: 10 }] },
    { code: 'a2', name: 'Winter Clone Photo', role: '', rarity: 4, effect: 'Increases damage dealt to bosses by 20%.', users: [{ code: 'c2', share: 5 }] },
    { code: 'a3', name: 'Tagehel\'s Ancient Book', role: 'mage', rarity: 4, effect: 'Start battle with 20 Souls.', users: [] },
  ];
  const grouped = Lib.groupIdenticalArtifacts(arts);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].clones.length, 1);
  assert.equal(grouped[0].clones[0].name, 'Winter Clone Photo');
  assert.equal(grouped[0].users.length, 2);
  const found = Lib.filterArtifacts(grouped, { q: 'winter clone' });
  assert.equal(found.length, 1);
  assert.equal(found[0].name, 'Summer Photogenic');
});

test('defaultTiers and moveHero manage tier list cleanly without duplicate heroes', () => {
  const heroes = Array.from({ length: 25 }, (_, i) => ({ code: `c${i}`, name: `Hero ${i}` }));
  const topRows = heroes.map((h, i) => ({ code: h.code, pickRate: 50 - i, prebanRate: 10, winRate: 52, games: 100 }));
  const board = Lib.defaultTiers(heroes, { topRows });
  assert.equal(board.source, 'top players');
  assert.ok(board.tiers[0].heroes.includes('c0'));
  const moved = Lib.moveHero(board, 'c0', 'b');
  assert.equal(moved.source, 'my tier list');
  assert.equal(moved.tiers[0].heroes.includes('c0'), false);
  assert.equal(moved.tiers.find((t) => t.id === 'b').heroes.includes('c0'), true);
});
