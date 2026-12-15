// desktop/ariatool.js: the gear exporter downloaded (pinned), started, and its file found (DEVLOG #146)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { create } = require('../desktop/ariatool.js');
const A = require('../js/ariafile.js');

const body = Buffer.from('MZ pretend exporter ' + 'x'.repeat(4000));
const sha = crypto.createHash('sha256').update(body).digest('hex');
const fetchOf = (buf, status = 200) => async () => ({ ok: status === 200, status, headers: { get: () => String(buf.length) }, body: new Blob([buf]).stream() });
function setup(extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aria-'));
  const opened = [];
  const tool = { ...A.TOOL, bytes: body.length, sha256: sha, ...(extra.tool || {}) };
  const t = create({ dir: path.join(root, 'data'), documents: path.join(root, 'Documents'), platform: 'win32', tool, fetchImpl: fetchOf(body), open: async (p) => (opened.push(p), ''), ...extra, ...(extra.tool ? { tool } : {}) });
  return { root, t, opened };
}

test('download: only the pinned release is kept; then it can be started', async () => {
  const { t, opened } = setup();
  assert.equal(t.status().present, false);
  await assert.rejects(() => t.start(), /not on this PC yet/);
  const st = await t.install();
  assert.equal(st.error, '');
  assert.equal(st.present, true);
  assert.equal(st.installing, null);
  assert.deepEqual(fs.readFileSync(t.exe), body);
  assert.equal((await t.start()).error, '');
  assert.deepEqual(opened, [t.exe]);
  assert.equal(t.remove().present, false);
});

test('a download with another fingerprint, a bigger one, or a refused one: deleted, nothing installed', async () => {
  const wrong = setup({ fetchImpl: fetchOf(Buffer.from('something else')) });
  const a = await wrong.t.install();
  assert.match(a.error, /not the published release/);
  assert.equal(a.present, false);
  assert.deepEqual(fs.readdirSync(path.join(wrong.root, 'data')), []);
  const big = setup({ fetchImpl: fetchOf(Buffer.concat([body, Buffer.alloc(body.length)])) });
  assert.match((await big.t.install()).error, /bigger than the published release/);
  assert.equal(big.t.status().present, false);
  const refused = setup({ fetchImpl: fetchOf(body, 404) });
  assert.match((await refused.t.install()).error, /did not start \(answer 404\)/);
  // Windows says no when starting
  const no = setup({ open: async () => 'blocked' });
  await no.t.install();
  assert.match((await no.t.start()).error, /Windows could not start it: blocked/);
});

test('not Windows: nothing is downloaded or started', async () => {
  const { t } = setup({ platform: 'linux' });
  assert.equal(t.status().supported, false);
  await assert.rejects(() => t.install(), /Windows program/);
  await assert.rejects(() => t.start(), /Windows program/);
});

test("the exporter's file: the newest of the names it may use, in Documents\\AriaInventory", () => {
  const { root, t } = setup();
  assert.equal(t.status().exportFile, null);
  assert.equal(t.defaultExport, path.join(root, 'Documents', 'AriaInventory', 'aria-inventory.json'));
  fs.mkdirSync(t.folder, { recursive: true });
  fs.writeFileSync(path.join(t.folder, 'maid-cecilia-inventory.json'), '{}');
  assert.equal(t.exportFile().name, 'maid-cecilia-inventory.json');
  fs.writeFileSync(path.join(t.folder, 'aria-inventory.json'), '{}');
  fs.utimesSync(path.join(t.folder, 'aria-inventory.json'), new Date(Date.now() + 5000), new Date(Date.now() + 5000));
  assert.equal(t.exportFile().name, 'aria-inventory.json');
});
