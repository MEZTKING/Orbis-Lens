// DEVLOG #157: Rust/WASM gear optimizer parity & native Rust wintrack.exe fallback tests
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const A = require('../js/gearauto.js');
const B = require('../js/gearbuild.js');
const wintrack = require('../desktop/wintrack.js');

const base = { atk: 1283, hp: 5138, def: 522, spd: 118, chc: 0.23, chd: 1.5, eff: 0.12, efr: 0.05 };
const baseWithExtras = B.withExtras(base, {
  artifact: { level: 30, att: 273, max_hp: 416 },
  ee: { stat: 'spd', value: 10 },
  imprint: 5,
});

function makeInventory() {
  const sets = ['SpeedSet', 'CriticalSet', 'PenetrationSet', 'DestructionSet', 'TorrentSet', 'AttackSet', 'HealthSet', 'DefenseSet'];
  const out = [];
  let id = 0;
  for (let k = 0; k < 24; k++) {
    for (let s = 0; s < B.SLOTS.length; s++) {
      const gear = B.SLOTS[s];
      id++;
      out.push({
        id: 'p' + id,
        gear,
        set: sets[(k + s) % sets.length],
        rank: 'Epic',
        level: 85,
        enhance: 15,
        main: gear === 'Boots'
          ? { type: k % 3 === 0 ? 'AttackPercent' : 'Speed', value: k % 3 === 0 ? 60 : 45 }
          : gear === 'Necklace'
            ? { type: k % 3 === 0 ? 'HealthPercent' : 'CriticalHitDamagePercent', value: 65 }
            : gear === 'Ring'
              ? { type: k % 3 === 0 ? 'DefensePercent' : 'AttackPercent', value: 60 }
              : gear === 'Weapon'
                ? { type: 'Attack', value: 500 }
                : gear === 'Helmet'
                  ? { type: 'Health', value: 2700 }
                  : { type: 'Defense', value: 300 },
        subs: [
          { type: 'Speed', value: 4 + (id * 7) % 15 },
          { type: 'AttackPercent', value: 6 + (id * 11) % 20 },
          { type: 'CriticalHitChancePercent', value: 4 + (id * 5) % 14 },
          { type: k % 2 === 0 ? 'Health' : 'HealthPercent', value: k % 2 === 0 ? 140 : 8 + (id * 3) % 14 },
        ],
      });
    }
  }
  return out;
}

test('Rust/WASM gear optimizer loads and matches JS engine exactly across all 6 scoring modes', () => {
  assert.equal(A.wasmReady(), true, 'gearopt.wasm should load synchronously in Node');
  const items = makeInventory();
  const ownIds = items.slice(0, 6).map((x) => x.id);

  const cases = [
    ['damage', base, { goal: 'damage', min: { chc: 70 }, perSlot: 8 }],
    ['speed', base, { goal: 'speed', set4: 'SpeedSet', perSlot: 8 }],
    ['tank', base, { goal: 'tank', min: { hp: 11000 }, perSlot: 8 }],
    ['bruiser + extras', baseWithExtras, { goal: 'bruiser', set2: ['CriticalSet'], perSlot: 8 }],
    ['skill + Pen/Torrent + allowMod', base, { goal: 'skill', heroName: 'Straze', set4: 'SpeedSet', set2: ['PenetrationSet'], allowMod: true, perSlot: 8 }],
    ['order + caps + keep bonus', base, { order: ['spd', 'chc', 'chd', 'atk'], cap: { chc: 100 }, keep: { ids: ownIds, bonus: 6 }, perSlot: 8 }],
    ['max speed ceiling + strict', base, { goal: 'damage', max: { spd: 215 }, strict: true, perSlot: 8 }],
    ['impossible min near-miss fallback', base, { goal: 'damage', min: { spd: 400 }, strict: false, perSlot: 7 }],
    ['impossible min strict empty', base, { goal: 'damage', min: { spd: 400 }, strict: true, perSlot: 7 }],
  ];

  for (const [label, b, opts] of cases) {
    const rJs = A.optimize(b, items, { ...opts, engine: 'js' });
    const rWasm = A.optimize(b, items, { ...opts, engine: 'wasm' });
    assert.equal(rJs.engine, 'js');
    assert.equal(rWasm.engine, 'rust-wasm', label);
    assert.equal(rWasm.exact, rJs.exact, `${label}: exact mismatch`);
    assert.equal(rWasm.builds.length, rJs.builds.length, `${label}: count mismatch`);
    if (rJs.builds.length) {
      assert.equal(rWasm.builds[0].score, rJs.builds[0].score, `${label}: top score mismatch`);
      assert.deepEqual(rWasm.builds[0].stats, rJs.builds[0].stats, `${label}: top stats mismatch`);
      assert.equal(rWasm.builds[0].meets, rJs.builds[0].meets, `${label}: meets mismatch`);
    }
  }
});

test('desktop/wintrack.js prefers native Rust wintrack.exe and falls back to PowerShell on error', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e7wt-rs-'));
  const fakeExe = path.join(dir, 'wintrack.exe');
  fs.writeFileSync(fakeExe, 'stub');

  const calls = [];
  const sp = (cmd, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killed = false;
    child.kill = () => { child.killed = true; };
    calls.push({ cmd, args, child });
    return child;
  };

  // 1. Happy path: spawns native wintrack.exe directly with [hwnd, pid, rclick]
  const got = [];
  const t1 = wintrack.track('132456', 42, (s) => got.push(s), { spawn: sp, exe: fakeExe, rclick: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, fakeExe);
  assert.deepEqual(calls[0].args, ['132456', '42', '1']);
  calls[0].child.stdout.emit('data', Buffer.from('10 20 1280 720 1\nrclick 1764570000123\n'));
  assert.deepEqual(got, [{ x: 10, y: 20, w: 1280, h: 720, front: true }, { rclick: true, at: 1764570000123 }]);
  t1.stop();
  assert.equal(calls[0].child.killed, true);

  // 2. Fallback path: if native exe fails before emitting data, seamlessly falls back to PowerShell
  const calls2 = [];
  const sp2 = (cmd, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    calls2.push({ cmd, args, child });
    return child;
  };
  const got2 = [];
  const t2 = wintrack.track('999', 7, (s) => got2.push(s), { spawn: sp2, exe: fakeExe, dir });
  assert.equal(calls2[0].cmd, fakeExe);
  calls2[0].child.emit('error', new Error('EACCES blocked'));
  assert.equal(calls2.length, 2, 'should fall back to PowerShell');
  assert.equal(calls2[1].cmd, 'powershell.exe');
  calls2[1].child.stdout.emit('data', Buffer.from('0 0 1920 1080 1\n'));
  assert.deepEqual(got2, [{ x: 0, y: 0, w: 1920, h: 1080, front: true }]);
  t2.stop();
});
