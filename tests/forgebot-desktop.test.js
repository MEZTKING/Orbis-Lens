// The desktop side of the forge helper (desktop/forgebot.js, DEVLOG #152) with a stand-in clicker
// (tests/fixtures/forge/fake-clicker.js): starting, one click at a time with its answer, stopping, the user moving the
// mouse, and the PowerShell clicker's text (it can only click on Windows).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('../desktop/forgebot.js');

const FAKE = path.join(__dirname, 'fixtures', 'forge', 'fake-clicker.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'e7forge-'));
const until = async (fn, ms = 8000) => {
  for (let t = 0; t < ms; t += 20) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return fn();
};

test('a run: ready, clicks answered one by one, stopped from the app', async () => {
  const dir = tmp();
  const seen = [];
  const bot = D.create({ dir, platform: 'linux', test: { helper: [process.execPath, FAKE] }, onChange: (s) => seen.push(s.phase) });
  assert.throws(() => bot.start({ stopKey: 'esc' }), /Pick the game window/);
  bot.start({ stopKey: 'q', hwnd: '1234', scale: 1.25 });
  assert.equal((await bot.act({ x: 1, y: 2 })).ok, false, 'not before the clicker is ready');
  assert.ok(await until(() => bot.status().phase === 'ready'));
  assert.deepEqual(await bot.act({ x: 1395, y: 929 }), { ok: true, why: '' });
  assert.deepEqual(await bot.act({ x: 1000, y: 429, button: 'right' }), { ok: true, why: '' });
  assert.equal((await bot.act({ x: 1.5, y: 2 })).ok, false, 'only whole screen pixels');
  assert.equal((await bot.act({ x: 1, y: 2, button: 'middle' })).ok, false);
  const rec = JSON.parse(fs.readFileSync(path.join(dir, 'clicks.json'), 'utf8'));
  assert.deepEqual(rec.clicks.map((c) => [c.x, c.y, c.button]), [[1395, 929, 'left'], [1000, 429, 'right']]);
  assert.equal(rec.job.vk, 0x51, 'Q');
  assert.equal(rec.job.hwnd, '1234');
  assert.equal(rec.job.scale, 1.25);
  bot.stop();
  assert.ok(await until(() => bot.status().phase === 'off'));
  assert.equal(bot.status().why, 'stopped in Orbis Lens');
  assert.equal((await bot.act({ x: 1, y: 2 })).ok, false);
  assert.deepEqual([...new Set(seen)], ['starting', 'ready', 'off']);
});

test('moving the mouse ends the run, and a waiting click is answered', async () => {
  const dir = tmp();
  process.env.FAKE_FORGE_ANSWER = 'moved';
  const bot = D.create({ dir, platform: 'linux', test: { helper: [process.execPath, FAKE] } });
  bot.start({ hwnd: '1' });
  assert.ok(await until(() => bot.status().phase === 'ready'));
  assert.equal((await bot.act({ x: 10, y: 10 })).ok, true);
  assert.deepEqual(await bot.act({ x: 20, y: 20 }), { ok: false, why: 'you moved the mouse' });
  assert.ok(await until(() => bot.status().phase === 'off'));
  assert.equal(bot.status().why, 'you moved the mouse');
  delete process.env.FAKE_FORGE_ANSWER;
  bot.dispose();
});

test('Windows only, and the stop keys', () => {
  assert.equal(D.create({ dir: tmp(), platform: 'linux' }).status().supported, false);
  assert.throws(() => D.create({ dir: tmp(), platform: 'linux' }).start({ hwnd: '1' }), /Windows/);
  assert.equal(D.vkOf('esc'), 0x1b);
  assert.equal(D.vkOf('A'), 0x41);
  assert.equal(D.vkOf('7'), 0x37);
  assert.throws(() => D.vkOf('f1'));
});

test('the PowerShell clicker: the checks before every click are there', () => {
  const s = D.CLICKER;
  for (const want of ['GetForegroundWindow', 'WindowFromPoint', 'you moved the mouse', 'GetAsyncKeyState', '0xC001', 'Thread.Sleep(80)', 'd / 3500', '10 + t * (-15 + 6 * t)', 'SetThreadDpiAwarenessContext']) assert.ok(s.includes(want), want);
  // the INPUT structure must be exactly Windows' size (40 bytes on 64-bit): no extra field
  assert.match(s, /public struct IN \{ public uint type; public MI mi; \}/);
  assert.ok(!/\?\.|\?\?|::new\(/.test(s), 'Windows PowerShell 5.1 syntax only');
});
