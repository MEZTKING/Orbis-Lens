// Unit tests for js/coachfile.js (Epic7Coach Tool v1.0.8 pin & Epic7Coach.json reader)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const C = require('../js/coachfile.js');
const { create } = require('../desktop/ariatool.js');

test('Epic7Coach Tool pin has exact release metadata and SHA-256', () => {
  assert.equal(C.TOOL.version, '1.0.8');
  assert.equal(C.TOOL.file, 'Epic7CoachTool.exe');
  assert.equal(C.TOOL.bytes, 16391328);
  assert.equal(C.TOOL.sha256, '2daef3cf6418d69d75ff3a3d3cedb7677bab79b8c1d69335b1819a0d63e849ae');
  assert.match(C.TOOL.url, /Epic7Coach\/Epic7CoachTool\/releases\/download\/v1\.0\.8\/Epic7CoachTool\.exe$/);
});

test('Epic7Coach.json detection does not hijack Fribbels gear.txt or Aria Importer files', () => {
  assert.equal(C.is({ heroes: [], items: [] }), false);
  assert.equal(C.is({ schema: 'e7rb_inventory/1', heroes: [], items: [] }), false);
  assert.equal(C.is({ source: 'Epic7CoachTool/1.0.8', heroes: [], items: [] }), true);
  assert.equal(C.is({ heroes: [], items: [], storageItems: [] }), true);
  assert.equal(C.is({ inventory: { units: [], equipment: [] } }), true);
});

test('toGearFile parses equipped, bag, and Gear Storage items plus hero artifacts, EE and imprints', () => {
  const sample = {
    source: 'Epic7CoachTool/1.0.8',
    heroes: [
      {
        code: 'c2007',
        unit_id: '101',
        stars: 6,
        awaken: 6,
        imprint_grade: 5,
        artifact: { code: 'efa01', level: 30, att: 21, max_hp: 416 },
        ee: { code: 'ee1', stat: 'att_rate', value: 14 },
      },
    ],
    items: [
      {
        id: 'g1',
        slot: 'sword',
        set: 'set_destruction',
        rarity: 'red',
        level: 85,
        enhance: 15,
        main: { stat: 'atk', value: 500 },
        substats: [
          { stat: 'spd', value: 13, rolls: 3 },
          { stat: 'crit_damage', value: 21, rolls: 3 },
          { stat: 'atk_pct', value: 12, rolls: 2 },
          { stat: 'cc', value: 5, rolls: 1 },
        ],
        equipped_unit_id: '101',
      },
      {
        id: 'g2',
        gear: 'Boots',
        set: 'Torrent',
        rank: 'Epic',
        level: 85,
        enhance: 15,
        main: { type: 'Speed', value: 45 },
        substats: [{ type: 'AttackPercent', value: 16 }],
      },
    ],
    storageItems: [
      {
        id: 's1',
        gear: 'Ring',
        set: 'ShieldSet',
        rank: 'Heroic',
        level: 85,
        enhance: 0,
        main: { type: 'HealthPercent', value: 12 },
        substats: [{ type: 'Speed', value: 4 }],
      },
    ],
  };

  const r = C.read(JSON.stringify(sample));
  assert.ok(r.coach);
  assert.equal(r.coach.version, '1.0.8');
  assert.equal(r.data.items.length, 3);
  assert.equal(r.data.items[0].gear, 'Weapon');
  assert.equal(r.data.items[0].set, 'DestructionSet');
  assert.equal(r.data.items[0].main.type, 'Attack');
  assert.equal(r.data.items[0].substats[0].type, 'Speed');
  assert.equal(r.data.items[0].substats[1].type, 'CriticalHitDamagePercent');
  assert.equal(r.data.items[0].ingameEquippedId, '101');
  assert.equal(r.data.items[2].set, 'ProtectionSet');
  assert.equal(r.data.items[2].stored, true);
  assert.deepEqual(r.coach.coverage, {
    total: 3,
    equipped: 1,
    spare: 1,
    storage: 1,
    heroes: 1,
    withArtifact: 1,
    withEE: 1,
    withImprint: 1,
  });
  assert.equal(r.coach.units['101'].artifact.code, 'efa01');
  assert.equal(r.coach.units['101'].ee.value, 14);
  assert.equal(r.coach.units['101'].imprint, 5);
});

test('desktop/ariatool.js downloads, verifies, starts and finds Epic7Coach.json with E7CoachFile.TOOL', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coach-'));
  const body = Buffer.from('MZ fake Epic7CoachTool ' + 'z'.repeat(2048));
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  const opened = [];
  const t = create({
    dir: path.join(root, 'coach'),
    documents: path.join(root, 'Downloads'),
    platform: 'win32',
    tool: { ...C.TOOL, bytes: body.length, sha256: sha },
    fetchImpl: async () => ({ ok: true, status: 200, body: new Blob([body]).stream() }),
    open: async (p) => (opened.push(p), ''),
  });
  const st = await t.install();
  assert.equal(st.error, '');
  assert.equal(st.present, true);
  assert.match(t.exe, /coach-1\.0\.8[/\\]Epic7CoachTool\.exe$/);
  await t.start();
  assert.deepEqual(opened, [t.exe]);
  fs.mkdirSync(path.join(root, 'Downloads'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Downloads', 'Epic7Coach.json'), '{}');
  assert.equal(t.exportFile().name, 'Epic7Coach.json');
});
