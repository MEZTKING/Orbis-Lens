const test = require('node:test');
const assert = require('node:assert/strict');
const GW = require('../js/guildwar.js');
const Sync = require('../js/sync.js');

const rec = (type, id, o) => ({ id, type, updatedAt: '2026-01-01T00:00:00Z', ...o });
function sample() {
  return [
    rec('member', 'm1', { name: 'Ann', roster: ['a', 'b', 'c', 'd', 'e', 'f'] }),
    rec('member', 'm2', { name: 'Bob', roster: ['a', 'b', 'c'] }),
    rec('member', 'm3', { name: 'Cy' }),
    rec('war', 'w1', { enemyGuild: 'Foes', startedAt: '2026-01-01' }),
    rec('war', 'w2', { enemyGuild: 'Foes', startedAt: '2026-01-08' }),
    rec('target', 't1', { warId: 'w1', player: 'Rival', tower: 'A1', teams: [{ heroes: ['x', 'y', 'z'] }, { heroes: ['p', 'q', 'r'] }] }),
    rec('target', 't2', { warId: 'w2', player: 'rival ', tower: 'B2', teams: [{ heroes: ['x', 'y', 'w'] }, { heroes: ['p', 'q', 'r'] }] }),
    rec('attack', 'a1', { warId: 'w1', targetId: 't1', by: 'Ann', team: 1, heroes: ['a', 'b', 'c'], result: 'win', at: '2026-01-01T10:00:00Z' }),
    rec('attack', 'a2', { warId: 'w1', targetId: 't1', by: 'Cy', team: 2, heroes: ['d', 'e', 'f'], result: 'loss', at: '2026-01-01T11:00:00Z' }),
    rec('attack', 'a3', { warId: 'w1', targetId: 't1', by: 'Ann', team: 2, heroes: ['d', 'e', 'f'], result: 'win', at: '2026-01-02T10:00:00Z' }),
    rec('defense', 'd1', { member: 'Bob', team: 1, result: 'held' }),
    rec('defense', 'd2', { member: 'Bob', team: 2, result: 'lost' }),
  ];
}

test('state: newest copy of a record wins, deleted records disappear', () => {
  const r = sample();
  r.push({ ...r[0], name: 'Ann B', updatedAt: '2026-02-01T00:00:00Z' });
  r.push({ id: 'm3', type: 'member', deleted: true, updatedAt: '2026-03-01T00:00:00Z' });
  const s = GW.buildState(r);
  assert.deepEqual(s.members.map((m) => m.name), ['Ann B', 'Bob']);
  assert.equal(s.wars[0].id, 'w2'); // newest first
});

test('target status and war summary', () => {
  const s = GW.buildState(sample());
  const st = GW.targetStatus(s.targets.find((t) => t.id === 't1'), s.attacks);
  assert.equal(st.cleared, true);
  assert.equal(st.teams[1].attempts, 2);
  assert.equal(st.teams[1].by, 'Ann');
  const w = GW.warSummary(s, 'w1');
  assert.equal(w.cleared, 1);
  assert.equal(w.teamsCleared, 2);
  // three attacks per member per WAR (DEVLOG #56; it was two per day)
  assert.equal(GW.DEFAULT_RULES.attacksPerMember, 3);
  // one attack in the game is both rounds on one defender: Ann's two records on the same defender are ONE attack (DEVLOG #57)
  assert.deepEqual(w.members.find((m) => m.name === 'Ann'), { name: 'Ann', used: 1, left: 2 });
  assert.equal(w.attacksLeft, 2 + 3 + 2);
  const day1 = GW.warSummary(s, 'w1', GW.DEFAULT_RULES, '2026-01-01');
  assert.equal(day1.members.find((m) => m.name === 'Ann').left, 2);
});

test('attack tokens: both rounds of one attack count once; read-from-game records by their token (DEVLOG #57)', () => {
  const a = (o) => ({ warId: 'w', by: 'Ann', targetId: 't1', team: 1, ...o });
  const used = (list) => GW.attacksUsed(list, 'w').get('ann') || 0;
  assert.equal(used([a({})]), 1, 'one round logged by hand');
  assert.equal(used([a({}), a({ team: 2 })]), 1, 'both rounds by hand');
  assert.equal(used([a({}), a({ team: 2 }), a({ team: 2 })]), 2, 'a second go at the same defender');
  assert.equal(used([a({}), a({ team: 2 }), a({ targetId: 't2' })]), 2, 'two defenders');
  assert.equal(used([a({ token: 'x' }), a({ team: 2, token: 'x' })]), 1, 'read from the game: one token');
  assert.equal(used([a({ token: 'x' }), a({ team: 2, token: 'x' }), a({ token: 'x#2' }), a({ team: 2, token: 'x#2' })]), 2);
  assert.equal(used([a({ token: 'x' }), a({ team: 2, token: 'x' }), a({ by: 'Bob' })]), 1, 'other members are counted apart');
});

test('a player changes their defense: the change is seen, attacks keep the line-up they were made against (DEVLOG #56)', () => {
  const s = GW.buildState(sample());
  const t1 = s.targets.find((t) => t.id === 't1');
  const seen = (codes) => codes.map((c) => (c ? { code: c, sure: true } : null));
  // the same heroes in another order: no change
  assert.deepEqual(GW.defenseChange(t1, [seen(['z', 'x', 'y']), seen(['p', 'q', 'r'])]), []);
  // round 2 is another team now
  assert.deepEqual(GW.defenseChange(t1, [seen(['x', 'y', 'z']), seen(['p', 'q', 'k'])]), [{ team: 2, was: ['p', 'q', 'r'], now: ['p', 'q', 'k'] }]);
  // an icon the app was not sure of: no claim
  assert.deepEqual(GW.defenseChange(t1, [seen(['x', 'y', 'z']), [{ code: 'p', sure: true }, { code: 'q', sure: true }, { code: 'k', sure: false }]]), []);
  // nothing saved yet for that team: nothing to compare
  assert.deepEqual(GW.defenseChange({ teams: [{ heroes: [] }] }, [seen(['x', 'y', 'z'])]), []);
  // the counter book: an attack logged against the OLD line-up stays with it after the target was updated
  const recs = sample().map((r) => (r.id === 'a1' ? { ...r, defense: ['x', 'y', 'z'] } : r.id === 't1' ? { ...r, teams: [{ heroes: ['k', 'l', 'm'] }, { heroes: ['p', 'q', 'r'] }] } : r));
  const book = GW.counterBook(GW.buildState(recs));
  assert.equal(book.get('x+y+z')[0].wins, 1);
  assert.equal(book.has('k+l+m'), false);
});

test('counter book + suggestions: exact match first, similar defenses (2 of 3) too, owners listed', () => {
  const s = GW.buildState(sample());
  const book = GW.counterBook(s);
  assert.equal(book.get('x+y+z')[0].wins, 1);
  const exact = GW.suggestCounters(['z', 'y', 'x'], book, { members: s.members });
  assert.deepEqual(exact[0].attack, ['a', 'b', 'c']);
  assert.equal(exact[0].exact, true);
  assert.deepEqual(exact[0].owners.sort(), ['Ann', 'Bob']);
  const similar = GW.suggestCounters(['x', 'y', 'w'], book, { members: s.members });
  assert.equal(similar[0].exact, false);
  // d+e+f vs p+q+r: 1 win 1 loss
  const pqr = GW.suggestCounters(['p', 'q', 'r'], book);
  assert.deepEqual([pqr[0].wins, pqr[0].games], [1, 2]);
});

test('assignment ideas: uncleared teams, members with attacks left who own a counter', () => {
  const s = GW.buildState(sample());
  const ideas = GW.assignmentIdeas(s, 'w2');
  const t1 = ideas.find((i) => i.team === 1);
  assert.deepEqual(t1.members, ['Ann', 'Bob']); // both own a+b+c and have attacks left in war 2
  assert.equal(t1.counters[0].exact, false); // x+y+w is similar (2 of 3) to the x+y+z defense Ann beat
});

test('enemy history across wars (name match ignores case/spaces), member stats, threats', () => {
  const s = GW.buildState(sample());
  const h = GW.enemyHistory(s, 'RIVAL');
  assert.equal(h.length, 2);
  assert.equal(h[0].war.id, 'w2');
  const ms = GW.memberStats(s);
  assert.deepEqual(ms.find((m) => m.name === 'Bob'), { name: 'Bob', attacks: 0, wins: 0, held: 1, lost: 1 });
  assert.equal(GW.threatHeroes(s)[0].code, 'p');
  assert.equal(GW.newId(16).length, 16);
});

// ---------------------------------------------------------------- sync
function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

test('local sync: put / remove / subscribe', async () => {
  const b = await Sync.local('g1', { storage: memStorage() });
  const seen = [];
  b.subscribe((list) => seen.push(list.length));
  await b.put({ id: 'r1', type: 'member', name: 'Ann' });
  await b.put({ id: 'r1', type: 'member', name: 'Ann 2' });
  await b.remove('r1', 'Ann');
  assert.deepEqual(seen, [0, 1, 1, 1]);
  assert.equal(GW.buildState([]).members.length, 0);
  b.close();
});

function fakeFirebase() {
  const docs = new Map();
  const subs = [];
  const snap = () => ({ docs: [...docs.entries()].map(([id, d]) => ({ id, data: () => d })) });
  const col = {
    doc: (id) => ({
      set: async (data, opt) => {
        docs.set(id, opt && opt.merge ? { ...(docs.get(id) || {}), ...data } : data);
        subs.forEach((fn) => fn(snap()));
      },
    }),
    onSnapshot: (fn) => {
      subs.push(fn);
      fn(snap());
      return () => {};
    },
  };
  let signedIn = false;
  const app = {
    name: 'rta-demo',
    auth: () => ({ get currentUser() { return signedIn ? {} : null; }, signInAnonymously: async () => (signedIn = true) }),
    firestore: () => ({ collection: (c) => ({ doc: (g) => ({ collection: (r) => { assert.equal(`${c}/${g}/${r}`, 'guilds/g1/records'); return col; } }) }) }),
  };
  return { fb: { apps: [], initializeApp: () => app }, docs, isSignedIn: () => signedIn };
}

test('firebase sync (fake SDK): anonymous sign-in, guild path, live updates, soft delete', async () => {
  const f = fakeFirebase();
  const b = await Sync.firebase('g1', 'const firebaseConfig = { apiKey: "k", authDomain: "d", projectId: "demo", appId: "1:2:web:3" };', { fb: f.fb });
  assert.ok(f.isSignedIn());
  let last = [];
  b.subscribe((l) => (last = l));
  await b.put({ id: 'w1', type: 'war', enemyGuild: 'Foes' });
  assert.equal(last.length, 1);
  assert.ok(last[0].updatedAt);
  await b.remove('w1', 'Ann');
  assert.equal(last[0].deleted, true);
  assert.equal(last[0].enemyGuild, 'Foes');
});

test('config parsing and invite links', () => {
  assert.throws(() => Sync.parseConfig('{"apiKey":"x"}'), /projectId/);
  const cfg = Sync.parseConfig('{ apiKey: "k", projectId: "p", appId: "a", }');
  assert.equal(cfg.projectId, 'p');
  globalThis.btoa = globalThis.btoa || ((s) => Buffer.from(s, 'binary').toString('base64'));
  globalThis.atob = globalThis.atob || ((s) => Buffer.from(s, 'base64').toString('binary'));
  const link = Sync.inviteLink('https://x.io/guild.html', 'abc123', cfg);
  const back = Sync.parseInvite(link.split('#')[1]);
  assert.equal(back.guildCode, 'abc123');
  assert.deepEqual(back.config, cfg);
  assert.equal(Sync.parseInvite('#nothing=1'), null);
});

// ------------------------------------------------------------ verdict dots
function war(extra = []) {
  const base = [
    rec('member', 'm1', { name: 'Ann', roster: ['a', 'b', 'c'] }),
    rec('member', 'm2', { name: 'Bob', roster: ['a', 'b', 'c'] }),
    rec('war', 'w0', { enemyGuild: 'Foes', season: 'S1', startedAt: '2025-12-01' }),
    rec('war', 'w1', { enemyGuild: 'Foes', season: 'S2', startedAt: '2026-01-01' }),
    rec('target', 't0', { warId: 'w0', player: 'Rival', teams: [{ heroes: ['x', 'y', 'z'], speeds: { x: 250 }, build: 'X: Speed+Crit' }] }),
    rec('target', 't1', { warId: 'w1', player: 'Rival', teams: [{ heroes: ['x', 'y', 'z'], speeds: { y: 230 } }, { heroes: ['p', 'q', 'r'] }] }),
  ];
  return GW.buildState([...base, ...extra]);
}
const atk = (id, targetId, team, by, heroes, result, speeds) => rec('attack', id, { warId: targetId === 't0' ? 'w0' : 'w1', targetId, team, by, heroes, result, speeds, at: '2026-01-01T10:00:00Z' });
const meWith = (roster, speeds) => ({ name: 'Cy', roster: roster ? new Set(roster) : null, speeds: speeds ? new Map(Object.entries(speeds)) : null });

test('verdict grey: nothing known', () => {
  const s = war();
  const v = GW.teamVerdict(s, s.targets.find((t) => t.id === 't1'), 0, meWith(['a', 'b', 'c']));
  assert.equal(v.level, 'grey');
});

test('verdict red: lost repeatedly, never won', () => {
  const s = war([atk('a1', 't1', 1, 'Ann', ['a', 'b', 'c'], 'loss'), atk('a2', 't1', 1, 'Bob', ['d', 'e', 'f'], 'loss')]);
  assert.equal(GW.teamVerdict(s, s.targets.find((t) => t.id === 't1'), 0, meWith(['a', 'b', 'c'])).level, 'red');
});

test('verdict yellow: one win only / not owned / no roster', () => {
  const one = war([atk('a1', 't0', 1, 'Ann', ['a', 'b', 'c'], 'win')]);
  const t1 = (s) => s.targets.find((t) => t.id === 't1');
  assert.equal(GW.teamVerdict(one, t1(one), 0, meWith(['a', 'b', 'c'])).label, 'Not enough information');
  const two = war([atk('a1', 't0', 1, 'Ann', ['a', 'b', 'c'], 'win'), atk('a2', 't1', 1, 'Bob', ['a', 'b', 'c'], 'win')]);
  const notMine = GW.teamVerdict(two, t1(two), 0, meWith(['a', 'b']));
  assert.equal(notMine.level, 'yellow');
  assert.deepEqual(notMine.others.sort(), ['Ann', 'Bob']);
  assert.match(GW.teamVerdict(two, t1(two), 0, meWith(null)).lines.join(' '), /Share your roster/);
});

test('verdict proven (green ring) without gear, green with gear that checks out, yellow when slower', () => {
  const s = war([atk('a1', 't0', 1, 'Ann', ['a', 'b', 'c'], 'win', { a: 260 }), atk('a2', 't1', 1, 'Bob', ['a', 'b', 'c'], 'win', { a: 270 })]);
  const t = s.targets.find((x) => x.id === 't1');
  assert.equal(GW.teamVerdict(s, t, 0, meWith(['a', 'b', 'c'])).level, 'proven');
  // enemy speeds: x 250 (season 1), y 230 (now) -> fastest 250; my a 280 >= 260 needed and > 250*1.03
  const g = GW.teamVerdict(s, t, 0, meWith(['a', 'b', 'c'], { a: 280, b: 150 }));
  assert.equal(g.level, 'green');
  assert.match(g.lines.join(' '), /outspeed them: 280 vs their fastest ~250/);
  const slow = GW.teamVerdict(s, t, 0, meWith(['a', 'b', 'c'], { a: 240 }));
  assert.equal(slow.level, 'yellow');
  assert.match(slow.lines.join(' '), /slowest one that won had 260/);
});

test('player dot = weakest team; profile spans wars and seasons', () => {
  const s = war([atk('a1', 't0', 1, 'Ann', ['a', 'b', 'c'], 'win'), atk('a2', 't1', 1, 'Bob', ['a', 'b', 'c'], 'win')]);
  const v = GW.targetVerdict(s, s.targets.find((x) => x.id === 't1'), meWith(['a', 'b', 'c']));
  assert.equal(v.teams[0].level, 'proven');
  assert.equal(v.teams[1].level, 'grey');
  assert.equal(v.level, 'grey');
  const p = GW.playerProfile(s, 'rival');
  assert.equal(p.appearances.length, 2);
  assert.deepEqual(p.seasons.sort(), ['S1', 'S2']);
  const x = p.heroes.find((h) => h.code === 'x');
  assert.equal(x.seen, 2);
  assert.equal(x.max, 250);
  assert.equal(p.builds[0].text, 'X: Speed+Crit');
  assert.deepEqual([p.wins, p.losses], [2, 0]);
});

test('matchPlayer: tolerant to small OCR mistakes, rejects strangers', () => {
  const names = ['RivalOne', 'Moonblade', 'Kai', '라이벌'];
  assert.equal(GW.matchPlayer('RivalOne', names), 'RivalOne');
  assert.equal(GW.matchPlayer('Riva1One', names), 'RivalOne'); // 1 -> l
  assert.equal(GW.matchPlayer(' rivalone\n', names), 'RivalOne');
  assert.equal(GW.matchPlayer('Lv.60 Moonblade', names), 'Moonblade'); // extra text around it
  assert.equal(GW.matchPlayer('Kal', names), 'Kai');
  assert.equal(GW.matchPlayer('라이벌', names), '라이벌');
  assert.equal(GW.matchPlayer('Somebody', names), null);
  assert.equal(GW.matchPlayer('x', names), null);
});

test('guildwar: a defender the fortress map showed beaten counts as cleared, also without a logged attack (DEVLOG #50)', () => {
  const target = { id: 'tb', warId: 'w', player: 'Foe', teams: [], beaten: true };
  const none = GW.targetStatus(target, []);
  assert.strictEqual(none.cleared, true);
  assert.strictEqual(none.fromGame, true);
  assert.ok(none.teams.every((t) => t.cleared && t.fromGame && t.by === null));
  // a logged win keeps its author; the other team is "from the game"
  const one = GW.targetStatus(target, [{ targetId: 'tb', team: 1, result: 'win', by: 'Ann' }]);
  assert.deepStrictEqual(one.teams.map((t) => [t.cleared, t.fromGame, t.by]), [[true, false, 'Ann'], [true, true, null]]);
  // not beaten: as before
  const open = GW.targetStatus({ ...target, beaten: false }, [{ targetId: 'tb', team: 1, result: 'win', by: 'Ann' }]);
  assert.strictEqual(open.cleared, false);
  assert.strictEqual(open.fromGame, false);
});

// DEVLOG #143: the defenses near a team are found through an index of the book; the answers must be the ones the
// plain walk through the whole book gave.
test('suggestCounters / recordVs with the index give what a walk through the whole book gives', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pool = 'abcdefghijkl'.split('');
  const pick = (n) => { const s = []; while (s.length < n) { const c = pool[Math.floor(rnd() * pool.length)]; if (!s.includes(c) || rnd() < 0.05) s.push(c); } return s; };
  const targets = [], attacks = [];
  for (let t = 0; t < 60; t++) {
    targets.push({ id: 't' + t, teams: [{ heroes: pick(1 + Math.floor(rnd() * 3)) }, { heroes: pick(3) }] });
    for (let a = 0; a < 3; a++) attacks.push({ id: `a${t}-${a}`, targetId: 't' + t, team: (a % 2) + 1, by: 'M' + (a % 4), heroes: pick(3), result: rnd() < 0.6 ? 'win' : 'loss', speeds: rnd() < 0.3 ? { [pool[0]]: 200 + a } : {} });
  }
  const state = { targets, attacks, members: [] };
  const book = GW.counterBook(state);
  const naiveCounters = (heroes) => {
    const dk = GW.teamKey(heroes), want = new Set(heroes), rows = [];
    for (const [k, list] of book) {
      const exact = k === dk;
      if (!exact && k.split('+').filter((c) => want.has(c)).length < 2) continue;
      for (const r of list) if (r.wins > 0) rows.push(`${r.attack.join('+')}|${exact}|${r.wins}/${r.games}`);
    }
    return rows;
  };
  const naiveVs = (heroes) => {
    const want = new Set(heroes); let simWins = 0, simLosses = 0;
    for (const [k, l] of book) {
      if (k === GW.teamKey(heroes) || k.split('+').filter((c) => want.has(c)).length < 2) continue;
      for (const r of l) { simWins += r.wins; simLosses += r.games - r.wins; }
    }
    return { simWins, simLosses };
  };
  let exactSeen = 0;
  for (let i = 0; i < 300; i++) {
    const heroes = i < 120 ? targets[i % 60].teams[i % 2].heroes : pick(1 + Math.floor(rnd() * 3));
    const got = GW.suggestCounters(heroes, book, { limit: 1e6 });
    const want = naiveCounters(heroes);
    // every row the walk finds is in the answer (merged by attack team and exact / similar), nothing else
    const sum = (rows, f) => rows.reduce((n, r) => n + f(r), 0);
    assert.strictEqual(sum(got, (r) => r.wins), sum(want, (r) => Number(r.split('|')[2].split('/')[0])), 'wins for ' + heroes);
    assert.strictEqual(sum(got, (r) => r.games), sum(want, (r) => Number(r.split('/')[1])), 'games for ' + heroes);
    assert.deepStrictEqual([...new Set(got.map((r) => `${GW.teamKey(r.attack)}|${r.exact}`))].sort(), [...new Set(want.map((r) => `${GW.teamKey(r.split('|')[0].split('+'))}|${r.split('|')[1]}`))].sort());
    if (got.some((r) => r.exact)) exactSeen++;
    const vs = GW.recordVs(book, heroes);
    assert.deepStrictEqual({ simWins: vs.simWins, simLosses: vs.simLosses }, naiveVs(heroes));
  }
  assert.ok(exactSeen > 50, 'exact defenses were among the cases');
});
