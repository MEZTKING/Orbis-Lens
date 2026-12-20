// js/profilecard.js: the pinned card program, safe ZIP names and the ZIP directory (DEVLOG #154)
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const P = require('../js/profilecard.js');
const { makeZip } = require('./fixtures/profilecard/zip.js');

test('the pinned release: official page, exact version, size and fingerprint', () => {
  const T = P.TOOL;
  assert.match(T.url, /^https:\/\/github\.com\/E7gear\/e7-profilecard\/releases\/download\/v2026\.12\.19\.2\/E7ProfileCard-Windows\.zip$/);
  assert.equal(T.version, '2026.12.19.2');
  assert.match(T.sha256, /^[0-9a-f]{64}$/);
  assert.ok(T.bytes > 1e6);
  assert.equal(T.site, 'https://e7gear.github.io/e7-profilecard/');
  assert.equal(T.exe, 'E7ProfileCard/E7ProfileCard.exe');
});

test('ZIP names: only plain paths inside the folder', () => {
  assert.equal(P.safeName('E7ProfileCard/_internal/res/LICENSE.txt'), 'E7ProfileCard/_internal/res/LICENSE.txt');
  assert.equal(P.safeName('E7ProfileCard/시작하기 (Read me).txt'), 'E7ProfileCard/시작하기 (Read me).txt');
  assert.equal(P.safeName('a\\b.txt'), 'a/b.txt');
  assert.equal(P.safeName('E7ProfileCard/'), 'E7ProfileCard/');
  for (const bad of ['', '../x', 'a/../../x', '/etc/x', 'C:/x', 'c:x', 'a//b', 'a/./b', 'a/b.', 'a/b ', 'a:b', 'a/b?']) assert.equal(P.safeName(bad), '', bad);
});

test('ZIP directory: names (UTF-8), methods and sizes; other kinds refused', () => {
  const zip = makeZip([
    { name: 'E7ProfileCard/', data: null },
    { name: 'E7ProfileCard/E7ProfileCard.exe', data: Buffer.from('MZ' + 'a'.repeat(500)) },
    { name: 'E7ProfileCard/시작하기 (Read me).txt', data: Buffer.from('hello'), store: true },
  ]);
  const list = P.readZip(zip);
  assert.deepEqual(list.map((e) => [e.name, e.method, e.size, e.dir]), [
    ['E7ProfileCard/', 0, 0, true],
    ['E7ProfileCard/E7ProfileCard.exe', 8, 502, false],
    ['E7ProfileCard/시작하기 (Read me).txt', 0, 5, false],
  ]);
  assert.equal(zlib.inflateRawSync(zip.subarray(list[1].offset + 30 + Buffer.byteLength(list[1].name), list[1].offset + 30 + Buffer.byteLength(list[1].name) + list[1].csize)).length, 502);
  assert.throws(() => P.readZip(Buffer.from('not a zip at all, just text '.repeat(3))), /Not a ZIP/);
  const odd = Buffer.from(zip);
  odd.writeUInt16LE(14, odd.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 10); // method 14 (LZMA)
  assert.throws(() => P.readZip(odd), /cannot unpack \(14\)/);
  const enc = Buffer.from(zip);
  enc.writeUInt16LE(1, enc.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 8);
  assert.throws(() => P.readZip(enc), /encrypted/);
});

test('what the page says', () => {
  assert.match(P.say(null), /desktop app/);
  assert.match(P.say({ supported: false }), /Windows program/);
  assert.match(P.say({ supported: true }), /Not on this PC yet \(18\.9 MB download\)/);
  assert.match(P.say({ supported: true, installing: { got: 1048576 * 3, total: 1048576 * 6 } }), /Downloading… 3\.0 MB of 6\.0 MB/);
  assert.equal(P.say({ supported: true, error: 'boom' }), 'boom');
  assert.match(P.say({ supported: true, present: true, version: '2026.12.19.2' }), /On this PC \(downloaded version 2026\.12\.19\.2; the program updates itself\)/);
});
