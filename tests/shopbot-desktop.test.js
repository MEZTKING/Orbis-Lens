// The desktop side of the Secret Shop refresher (desktop/shopbot.js, DEVLOG #144) with a stand-in engine
// (tests/fixtures/shop/fake-engine.js): starting, the counters, stopping, a test run, the download with its
// fingerprint check, and the PowerShell starter itself when a PowerShell is at hand (E7_PWSH or "pwsh" on the PATH).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const SB = require('../js/shopbot.js');
const D = require('../desktop/shopbot.js');

const FAKE = path.join(__dirname, 'fixtures', 'shop', 'fake-engine.js');
const tmp = (name = 'e7shop-') => fs.mkdtempSync(path.join(os.tmpdir(), name));
const until = async (fn, ms = 8000) => {
  for (let t = 0; t < ms; t += 25) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return fn();
};
const direct = (dir, extra = []) => ({ engine: process.execPath, args: [FAKE, ...extra], dir });

test('a run to the end of its budget: the counters are the engine\'s, the settings reach it as arguments', async () => {
  const dir = tmp();
  const argsOut = path.join(dir, 'args.json');
  process.env.FAKE_ARGS_OUT = argsOut;
  const seen = [];
  const bot = D.create({ dir, logic: SB, test: direct(dir), onChange: (s) => seen.push(s) });
  assert.equal(bot.status().installed, true);
  const st = bot.start({ budget: 31, goldCap: 5000000, friendship: true });
  assert.equal(st.run.phase, 'starting');
  assert.throws(() => bot.start({ budget: 30 }), /already going on/);
  assert.ok(await until(() => !bot.status().run));
  delete process.env.FAKE_ARGS_OUT;
  const last = bot.status().last;
  assert.equal(last.phase, 'done');
  assert.equal(last.ok, true);
  assert.match(last.reason, /budget is used/);
  assert.deepEqual([last.refreshes, last.skystones, last.covenant, last.mystic, last.friendship], [10, 30, 5, 2, 3]);
  assert.equal(last.gold, 5 * 184000 + 2 * 280000 + 3 * 18000);
  assert.ok(last.log.includes('Game window: 1920 x 1080'));
  const got = JSON.parse(fs.readFileSync(argsOut, 'utf8'));
  assert.deepEqual(got.argv, SB.args({ budget: 31, goldCap: 5000000, friendship: true }));
  assert.ok(seen.some((s) => s.run && s.run.phase === 'running' && s.run.refreshes > 0), 'the page hears about it while it runs');
  // kept for the next start of the app (the page may have been closed)
  const again = D.create({ dir, logic: SB, test: direct(dir) });
  assert.equal(again.status().last.refreshes, 10);
  bot.dispose();
  again.dispose();
});

test('Stop, a test run, a run the engine gives up, a pause, and settings that never start anything', async () => {
  const dir = tmp();
  process.env.FAKE_STEP = '30';
  let bot = D.create({ dir, logic: SB, test: direct(dir) });
  assert.throws(() => bot.start({ budget: 1 }), /at least 3/);
  assert.equal(bot.status().run, null);
  bot.start({ budget: 3000 });
  assert.ok(await until(() => bot.status().run && bot.status().run.refreshes >= 3));
  assert.equal(bot.stop().run.phase, 'stopping');
  assert.ok(await until(() => !bot.status().run));
  let last = bot.status().last;
  assert.equal(last.ok, true);
  assert.match(last.reason, /^Stopped by you/);
  assert.ok(last.refreshes >= 3 && last.refreshes < 1000);

  bot.start({ budget: 300 }, { dryRun: true });
  assert.ok(await until(() => !bot.status().run));
  last = bot.status().last;
  assert.equal(last.dryRun, true);
  assert.equal(last.ok, true);
  assert.match(last.reason, /^Test passed/);
  assert.equal(last.skystones, 0);
  assert.equal(SB.row(last), null);
  bot.dispose();

  bot = D.create({ dir, logic: SB, test: direct(dir, ['--fake-fail']) });
  bot.start({ budget: 300 });
  assert.ok(await until(() => !bot.status().run));
  last = bot.status().last;
  assert.equal(last.ok, false);
  assert.equal(last.reason, 'The shop was not recognised. No input sent.');
  bot.dispose();

  bot = D.create({ dir, logic: SB, test: direct(dir, ['--fake-pause']) });
  const phases = [];
  bot.start({ budget: 12 });
  assert.ok(await until(() => { const r = bot.status().run; if (r && phases[phases.length - 1] !== r.phase) phases.push(r.phase); return !r; }));
  assert.ok(phases.includes('paused'), phases.join(','));
  assert.equal(bot.status().last.ok, true);
  // closing the app stops a run
  bot.start({ budget: 3000 });
  assert.ok(await until(() => bot.status().run && bot.status().run.phase === 'running'));
  bot.dispose();
  assert.ok(await until(() => { try { return /Stopped/.test(JSON.parse(fs.readFileSync(path.join(dir, 'last-run.json'), 'utf8')).reason); } catch (_) { return false; } }));
  delete process.env.FAKE_STEP;
});

test('where it does not run, and an engine that is not there', () => {
  const dir = tmp();
  const linux = D.create({ dir, logic: SB, platform: 'linux' });
  assert.equal(linux.status().supported, false);
  assert.throws(() => linux.start({ budget: 30 }), /Windows desktop app only/);
  const win = D.create({ dir, logic: SB, platform: 'win32' });
  assert.deepEqual([win.status().supported, win.status().installed], [true, false]);
  assert.throws(() => win.start({ budget: 30 }), /Download the engine first/);
  assert.ok(win.status().folder.endsWith('engine-' + SB.ENGINE.version));
});

test('the administrator start: Windows\' own PowerShell by its full path, the script and the job by their paths, quotes kept', () => {
  const env = { SystemRoot: 'C:\\Windows' };
  const a = D.elevatedArgs("C:\\Users\\O'Brien\\AppData\\Roaming\\Epic 7 Engine\\shop\\run-engine.ps1", "C:\\Users\\O'Brien\\AppData\\Roaming\\Epic 7 Engine\\shop\\job.json", env);
  assert.deepEqual(a.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  const outer = Buffer.from(a[5], 'base64').toString('utf16le');
  assert.match(outer, /Start-Process -FilePath 'C:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe' -Verb RunAs -WindowStyle Hidden/);
  const inner = Buffer.from(/-EncodedCommand ([A-Za-z0-9+/=]+)'/.exec(outer)[1], 'base64').toString('utf16le');
  assert.equal(inner, "& 'C:\\Users\\O''Brien\\AppData\\Roaming\\Epic 7 Engine\\shop\\run-engine.ps1' -Job 'C:\\Users\\O''Brien\\AppData\\Roaming\\Epic 7 Engine\\shop\\job.json'");
  assert.ok(!/["']/.test(/-ArgumentList '([^']*)'/.exec(outer)[1]), 'nothing in the argument list needs quoting');
  // the script is plain Windows PowerShell 5.1: none of the newer operators
  assert.ok(!/\?\?|&&|\|\||\?\s*:/.test(D.WRAPPER.replace(/"[^"]*"|'[^']*'/g, '')), 'no PowerShell 7 only syntax');
});

// ---- the download ---------------------------------------------------------------------------------------------------
/** A zip with the files stored as they are (enough for a test). */
function zipOf(entries) {
  const parts = [], central = [];
  let at = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text), nm = Buffer.from(name), crc = zlib.crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nm.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(at, 42);
    parts.push(head, nm, data);
    central.push(cen, nm);
    at += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}
const hasUnzip = spawnSync('unzip', ['-v']).status === 0 && typeof zlib.crc32 === 'function';

test('the download: only the release with the pinned fingerprint is unpacked', { skip: !hasUnzip && 'needs unzip' }, async () => {
  const zip = zipOf({ 'runtime/engine.txt': 'the engine', 'README.md': 'hello' });
  const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
  const server = http.createServer((req, res) => {
    if (req.url === '/moved.zip') return res.writeHead(302, { location: '/real.zip' }).end();
    if (req.url === '/real.zip') return res.writeHead(200, { 'content-length': zip.length }).end(zip);
    res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const dir = tmp();
    const bot = D.create({ dir, logic: SB, platform: 'linux', test: { url: base + '/moved.zip', sha256, bytes: zip.length, exe: ['runtime', 'engine.txt'], unzip: 'unzip', pwsh: 'none' } });
    assert.equal(bot.status().installed, false);
    const st = await bot.install();
    assert.equal(st.error, '');
    assert.equal(st.installed, true);
    assert.equal(st.verified, true);
    assert.equal(fs.readFileSync(path.join(bot.engineDir, 'runtime', 'engine.txt'), 'utf8'), 'the engine');
    assert.equal(JSON.parse(fs.readFileSync(path.join(bot.engineDir, 'orbis-lens.json'), 'utf8')).sha256, sha256);
    assert.ok(!fs.existsSync(bot.files.zip), 'the download is not kept');
    assert.equal(st.installing, null);
    bot.dispose();

    // another file under the same address: deleted, nothing installed
    const dir2 = tmp();
    const bad = D.create({ dir: dir2, logic: SB, platform: 'linux', test: { url: base + '/real.zip', sha256: sha256.replace(/^./, (c) => (c === '0' ? '1' : '0')), bytes: zip.length, exe: ['runtime', 'engine.txt'], unzip: 'unzip', pwsh: 'none' } });
    const st2 = await bad.install();
    assert.match(st2.error, /not the published release/);
    assert.equal(st2.installed, false);
    assert.deepEqual(fs.readdirSync(dir2), []);
    // a download that does not start
    const gone = D.create({ dir: dir2, logic: SB, platform: 'linux', test: { url: base + '/nothing.zip', sha256, exe: ['runtime', 'engine.txt'], unzip: 'unzip', pwsh: 'none' } });
    assert.match((await gone.install()).error, /did not start \(answer 404\)/);
    bad.dispose();
    gone.dispose();
  } finally {
    server.close();
  }
});

// ---- the PowerShell starter, for real (not the administrator question) ------------------------------------------------
const pwsh = [process.env.E7_PWSH, 'pwsh'].filter(Boolean).find((p) => spawnSync(p, ['-NoProfile', '-Command', '1']).status === 0);

test('the PowerShell starter: runs the engine, copies its lines, stops it on request; folders with spaces and a quote', { skip: !pwsh && 'no PowerShell here (set E7_PWSH)' }, async () => {
  const dir = path.join(tmp("O'Brien e7 shop-"), 'Epic 7 Engine', 'shop');
  fs.mkdirSync(dir, { recursive: true });
  process.env.FAKE_STEP = '60';
  const wrapped = { engine: process.execPath, dir, args: [FAKE] };
  const bot = D.create({ dir, logic: SB, platform: 'linux', test: { pwsh, wrapped } });
  // "installed" for this test: the marker the install writes
  fs.mkdirSync(path.join(bot.engineDir, 'runtime'), { recursive: true });
  fs.writeFileSync(path.join(bot.engineDir, 'runtime', 'E7ADBShopRefresh.exe'), '');
  fs.writeFileSync(path.join(bot.engineDir, 'orbis-lens.json'), JSON.stringify({ verified: true }));
  bot.start({ budget: 9, stopKey: "'" });
  assert.ok(await until(() => !bot.status().run, 30000));
  let last = bot.status().last;
  assert.equal(last.ok, true, last.reason + ' | ' + last.log.join(' / '));
  assert.deepEqual([last.refreshes, last.skystones, last.covenant], [3, 9, 1]);
  const log = fs.readFileSync(bot.files.log, 'utf8');
  assert.match(log, /^E7LENS_WRAPPER_STARTED\nE7LENS_ENGINE_PID \d+\nE7GUI_STARTED\n/);
  assert.match(log, /E7LENS_EXIT 0\n$/);

  bot.start({ budget: 30000 });
  assert.ok(await until(() => bot.status().run && bot.status().run.refreshes >= 2, 30000));
  bot.stop();
  assert.ok(await until(() => !bot.status().run, 30000));
  last = bot.status().last;
  assert.match(last.reason, /^Stopped by you/);
  assert.match(fs.readFileSync(bot.files.log, 'utf8'), /E7LENS_STOP_SENT\n/);
  assert.ok(!fs.existsSync(bot.files.stop), 'the stop file is cleared');

  // an engine that is not there: said, not hung
  const broken = D.create({ dir, logic: SB, platform: 'linux', test: { pwsh, wrapped: { engine: path.join(dir, 'missing.exe'), dir, args: [] } } });
  broken.start({ budget: 9 });
  assert.ok(await until(() => !broken.status().run, 30000));
  assert.equal(broken.status().last.ok, false);
  assert.ok(broken.status().last.reason.length > 5);
  // an engine that does not listen: ended after the wait (1 s here, 20 s in the app), and said
  const deaf = D.create({ dir, logic: SB, platform: 'linux', test: { pwsh, grace: 1, wrapped: { engine: process.execPath, dir, args: [FAKE, '--fake-deaf'] } } });
  deaf.start({ budget: 30000 });
  assert.ok(await until(() => deaf.status().run && deaf.status().run.refreshes >= 1, 30000));
  deaf.stop();
  assert.ok(await until(() => !deaf.status().run, 30000));
  assert.match(deaf.status().last.reason, /^Stopped by you/);
  assert.ok(deaf.status().last.log.includes('The engine did not stop by itself and was ended.'));
  assert.match(fs.readFileSync(deaf.files.log, 'utf8'), /E7LENS_STOP_FORCED\n[\s\S]*E7LENS_EXIT /);
  bot.dispose();
  broken.dispose();
  deaf.dispose();
  delete process.env.FAKE_STEP;
});
