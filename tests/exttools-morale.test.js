const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const E = require('../js/exttools.js');
const M = require('../js/morale.js');
const P = require('../js/profilecard.js');
const { create } = require('../desktop/profilecard.js');
const { makeZip } = require('./fixtures/profilecard/zip.js');

test('E7ExtTools pins valid SHA-256 releases and formats E7 Codex URLs', () => {
  for (const key of ['eab', 'gearPlanner']) {
    const t = E.TOOLS[key];
    assert.match(t.sha256, /^[0-9a-f]{64}$/);
    assert.match(t.url, /^https:\/\/github\.com\//);
    assert.ok(t.bytes > 1000000);
    assert.ok(t.exe.length > 0);
  }
  assert.equal(E.E7CODEX.heroUrl("Commander Lorina"), 'https://e7codex.com/characters/commander-lorina');
  assert.equal(E.E7CODEX.heroUrl("Fairytale Tenebria"), 'https://e7codex.com/characters/fairytale-tenebria');
  assert.equal(E.E7CODEX.heroUrl(''), 'https://e7codex.com/');
  assert.match(E.say(E.TOOLS.eab, null), /Windows/);
  assert.match(E.say(E.TOOLS.eab, { supported: true, present: true, version: '1.9.2' }), /installed/);
});

test('exportFribbelsPlan outputs Fribbels-compatible JSON with Roster Board overrides', () => {
  const out = E.exportFribbelsPlan({
    heroes: [{ code: 'c1001', name: 'Ran' }, { code: 'c1002', name: 'Celine' }],
    items: [
      { id: 'i1', gear: 'Weapon', rank: 'Epic', set: 'SpeedSet', level: 85, enhance: 15, main: { type: 'Attack', value: 500 }, subs: [{ type: 'Speed', value: 20 }], equipped: 'c1002' },
      { id: 'i2', gear: 'Boots', rank: 'Epic', set: 'SpeedSet', level: 85, enhance: 15, main: { type: 'Speed', value: 45 }, subs: [], equipped: '' },
    ],
    assignments: { c1001: { Weapon: 'i1', Boots: 'i2' } },
  });
  assert.equal(out.source, 'Orbis-Lens');
  assert.equal(out.items.length, 2);
  assert.equal(out.items[0].equippedById, 'c1001');
  assert.equal(out.items[0].equippedByName, 'Ran');
  const ran = out.heroes.find((h) => h.code === 'c1001');
  assert.ok(ran);
  assert.deepEqual(ran.equipment, { Weapon: 'i1', Boots: 'i2' });
});

test('desktop/profilecard.js handles nested folder ZIPs for EAB.exe and root ZIPs for Start E7 planner.bat', async () => {
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const fetchOf = (buf) => async () => ({ ok: true, status: 200, body: new Blob([buf]).stream() });

  // Nested ZIP (like EAB-v1.9.2/EAB.exe)
  const eabZip = makeZip([
    { name: 'EAB-v1.9.2/', data: null },
    { name: 'EAB-v1.9.2/EAB.exe', data: Buffer.from('MZ fake eab') },
  ]);
  const root1 = fs.mkdtempSync(path.join(os.tmpdir(), 'eab-'));
  const opened1 = [];
  const t1 = create({
    dir: path.join(root1, 'eab'),
    tool: { ...E.TOOLS.eab, bytes: eabZip.length, sha256: sha(eabZip) },
    zip: P,
    platform: 'win32',
    fetchImpl: fetchOf(eabZip),
    open: async (p) => (opened1.push(p), ''),
  });
  const st1 = await t1.install();
  assert.equal(st1.error, '');
  assert.equal(st1.present, true);
  await t1.start();
  assert.ok(opened1[0].endsWith(path.join('EAB-v1.9.2', 'EAB.exe')));
  await t1.cards(); // opens folder even when T.cards is undefined
  assert.ok(opened1[1].endsWith('EAB-v1.9.2'));

  // Root ZIP (like Start E7 planner.bat at root)
  const plZip = makeZip([{ name: 'Start E7 planner.bat', data: Buffer.from('@echo off\n') }]);
  const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-'));
  const opened2 = [];
  const t2 = create({
    dir: path.join(root2, 'planner'),
    tool: { ...E.TOOLS.gearPlanner, bytes: plZip.length, sha256: sha(plZip) },
    zip: P,
    platform: 'win32',
    fetchImpl: fetchOf(plZip),
    open: async (p) => (opened2.push(p), ''),
  });
  const st2 = await t2.install();
  assert.equal(st2.error, '');
  assert.equal(st2.present, true);
  await t2.start();
  assert.ok(opened2[0].endsWith('Start E7 planner.bat'));
});

test('E7Morale computes best camping pair and optimizes 4-hero teams offline & with CeciliaBot data', () => {
  const heroes = [
    { code: 'c1', name: 'Tamarinne' },
    { code: 'c2', name: 'Adventurer Ras' },
    { code: 'c3', name: 'Commander Lorina' },
    { code: 'c4', name: 'Roana' },
    { code: 'c5', name: 'Specter Tenebria' },
    { code: 'c6', name: 'Custom Cecilia Hero' },
  ];
  const ceciliaRaw = {
    'custom-cecilia-hero': { camping: { personalities: [12, 5], topics: ['Advice', 'Belief'] } },
  };
  const map = M.buildCampingMap(heroes, ceciliaRaw);
  assert.equal(map.c1.source, 'built-in');
  assert.equal(map.c6.source, 'ceciliabot');
  assert.deepEqual(map.c6.topics, ['Advice', 'Belief']);

  const bp = M.bestPair(['c1', 'c2', 'c3', 'c4'], map);
  assert.equal(bp.picks.length, 2);
  assert.notEqual(bp.picks[0].topic, bp.picks[1].topic);
  assert.ok(bp.morale >= 25);

  const teams = M.optimizeTeams(['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], map, { mustInclude: ['c1'], limit: 3 });
  assert.equal(teams.length, 3);
  assert.ok(teams[0].team.includes('c1'));
  assert.ok(teams[0].morale >= teams[1].morale);
});
