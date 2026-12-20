// desktop/profilecard.js: E7gear's card program downloaded (pinned), unpacked unchanged, started (DEVLOG #154)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { create } = require('../desktop/profilecard.js');
const P = require('../js/profilecard.js');
const { makeZip } = require('./fixtures/profilecard/zip.js');

const exeBody = Buffer.from('MZ pretend card program ' + 'x'.repeat(3000));
const zipOf = (entries) => makeZip(entries);
const good = zipOf([
  { name: 'E7ProfileCard/', data: null },
  { name: 'E7ProfileCard/E7ProfileCard.exe', data: exeBody },
  { name: 'E7ProfileCard/_internal/res/LICENSE.txt', data: Buffer.from('All rights reserved.') },
  { name: 'E7ProfileCard/시작하기 (Read me).txt', data: Buffer.from('read me'), store: true },
]);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const fetchOf = (buf, status = 200) => async () => ({ ok: status === 200, status, body: new Blob([buf]).stream() });
function setup({ zip = good, served = zip, ...extra } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pcard-'));
  const opened = [];
  const tool = { ...P.TOOL, bytes: zip.length, sha256: sha(zip) };
  const t = create({ dir: path.join(root, 'data'), tool, zip: P, platform: 'win32', fetchImpl: fetchOf(served), open: async (p) => (opened.push(p), ''), ...extra });
  return { root, t, opened };
}

test('download: only the pinned ZIP, unpacked unchanged; started; cards folder; removed', async () => {
  const { root, t, opened } = setup();
  assert.equal(t.status().present, false);
  await assert.rejects(() => t.start(), /not on this PC yet/);
  const st = await t.install();
  assert.equal(st.error, '');
  assert.equal(st.present, true);
  assert.equal(st.version, P.TOOL.version);
  assert.deepEqual(fs.readFileSync(t.exe), exeBody);
  assert.equal(fs.readFileSync(path.join(t.home, 'E7ProfileCard', '시작하기 (Read me).txt'), 'utf8'), 'read me');
  assert.deepEqual(fs.readdirSync(path.join(root, 'data')).sort(), ['installed.json', 'program']);
  assert.equal((await t.start()).error, '');
  // before its first run there is no my_cards folder: its own folder opens
  await t.cards();
  fs.mkdirSync(path.join(t.home, 'E7ProfileCard', 'my_cards'));
  await t.cards();
  assert.deepEqual(opened, [t.exe, path.dirname(t.exe), path.join(t.home, 'E7ProfileCard', 'my_cards')]);
  // already there (it updates itself): a second download does nothing
  fs.writeFileSync(t.exe, 'updated by itself');
  await t.install();
  assert.equal(fs.readFileSync(t.exe, 'utf8'), 'updated by itself');
  const gone = t.remove();
  assert.equal(gone.present, false);
  assert.deepEqual(fs.readdirSync(path.join(root, 'data')), []);
});

test('another fingerprint, a bigger download, a refused one, a ZIP leaving its folder, no program: nothing installed', async () => {
  const wrong = setup({ served: zipOf([{ name: 'E7ProfileCard/E7ProfileCard.exe', data: Buffer.from('other') }]) });
  assert.match((await wrong.t.install()).error, /not the published release/);
  assert.deepEqual(fs.readdirSync(path.join(wrong.root, 'data')), []);
  const big = setup({ served: Buffer.concat([good, good, good, good]) });
  assert.match((await big.t.install()).error, /bigger than the published release/);
  assert.equal(big.t.status().present, false);
  const refused = setup({ fetchImpl: fetchOf(good, 404) });
  assert.match((await refused.t.install()).error, /did not start \(answer 404\)/);
  const slip = zipOf([{ name: 'E7ProfileCard/E7ProfileCard.exe', data: exeBody }, { name: '../outside.txt', data: Buffer.from('no') }]);
  const s = setup({ zip: slip });
  assert.match((await s.t.install()).error, /file name that is not allowed: \.\.\/outside\.txt/);
  assert.equal(fs.existsSync(path.join(s.root, 'outside.txt')), false);
  assert.deepEqual(fs.readdirSync(path.join(s.root, 'data')), []);
  const empty = setup({ zip: zipOf([{ name: 'readme.txt', data: Buffer.from('x') }]) });
  assert.match((await empty.t.install()).error, /not in the download/);
  assert.equal(empty.t.status().present, false);
  const no = setup({ open: async () => 'blocked' });
  await no.t.install();
  assert.match((await no.t.start()).error, /Windows could not open the program: blocked/);
});

test('not Windows: nothing is downloaded or started', async () => {
  const { t } = setup({ platform: 'linux' });
  assert.equal(t.status().supported, false);
  await assert.rejects(() => t.install(), /Windows program/);
  await assert.rejects(() => t.start(), /Windows program/);
});
