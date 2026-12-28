/*
 * The Profile Card program (DEVLOG #154). A separate Windows program by E7gear (github.com/E7gear/e7-profilecard):
 * it makes and edits profile cards and places a card's shapes in the game by itself. Orbis Lens only
 *   - downloads exactly the release pinned in js/profilecard.js (TOOL: address, size, SHA-256; anything else is deleted),
 *   - unpacks that ZIP unchanged into the app's data folder (every file as it is in the ZIP; nothing added or changed),
 *   - starts its program when the owner presses the button (its own window, as a double-click would),
 *   - opens the folder where it keeps the cards.
 * None of its code is in this repository (its license allows no copies of any part). The program updates itself in its
 * own folder, so the fingerprint is checked at the download, not afterwards.
 *
 *   create({ dir, tool, zip, platform, fetchImpl, open, onChange })   tool, zip: js/profilecard.js's TOOL and itself
 *     -> { status(), install(), start(), remove(), cards(), home, exe }
 *   status() -> { supported, tool: { name, version, page, site }, present, version, installing: { got, total } | null,
 *                 error }
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

/** Unpack a ZIP (already checked) into `to`; Z = js/profilecard.js (readZip, safeName). Throws on a name that would leave the folder or a damaged entry. */
function unzip(buf, to, Z) {
  for (const e of Z.readZip(buf)) {
    const rel = Z.safeName(e.name);
    if (!rel) throw new Error(`The ZIP has a file name that is not allowed: ${e.name}`);
    const dest = path.join(to, ...rel.split('/').filter(Boolean));
    if (e.dir) {
      fs.mkdirSync(dest, { recursive: true });
      continue;
    }
    const o = e.offset;
    if (buf.readUInt32LE(o) !== 0x04034b50) throw new Error('The ZIP file is damaged.');
    const start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
    const data = buf.subarray(start, start + e.csize);
    const body = e.method === 8 ? zlib.inflateRawSync(data) : data;
    if (body.length !== e.size) throw new Error(`The ZIP file is damaged (${e.name}).`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, body);
  }
}

function findExe(baseDir, rel) {
  const parts = String(rel || '').split('/').filter(Boolean);
  if (!parts.length) return '';
  const direct = path.join(baseDir, ...parts);
  if (fs.existsSync(direct)) return direct;
  try {
    for (const d of fs.readdirSync(baseDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const nested = path.join(baseDir, d.name, ...parts);
      if (fs.existsSync(nested)) return nested;
    }
  } catch (_) { /* baseDir missing */ }
  return '';
}

function create({ dir, tool, zip, platform = process.platform, fetchImpl = null, open = null, onChange = null }) {
  const T = tool;
  const label = T.name || 'This program';
  const supported = platform === 'win32';
  const home = path.join(dir, 'program');
  const fresh = path.join(dir, 'program.new');
  const note = path.join(dir, 'installed.json');
  const exe = path.join(home, ...T.exe.split('/'));
  const activeExe = () => findExe(home, T.exe);
  let installing = null;
  let error = '';
  let timer = null;
  const rm = (p) => {
    try {
      fs.rmSync(p, { recursive: true, force: true });
    } catch (_) { /* gone already */ }
  };
  function version() {
    try {
      return String(JSON.parse(fs.readFileSync(note, 'utf8')).version || '');
    } catch (_) {
      return '';
    }
  }
  const status = () => {
    const present = Boolean(activeExe());
    return { supported, tool: { name: T.name, version: T.version, page: T.page, site: T.site }, present, version: present ? version() : '', installing: installing && { ...installing }, error };
  };
  function changed() {
    if (!onChange || timer) return;
    timer = setTimeout(() => {
      timer = null;
      onChange(status());
    }, 150);
  }
  async function install() {
    if (installing) return status();
    if (!supported) throw new Error(`${label} is a Windows program.`);
    if (!fetchImpl) throw new Error('This app cannot download here.');
    if (activeExe()) return status(); // it updates itself; remove it first to download it again
    error = '';
    installing = { got: 0, total: T.bytes || 0 };
    changed();
    try {
      fs.mkdirSync(dir, { recursive: true });
      rm(fresh);
      const res = await fetchImpl(T.url, { redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`The download did not start (answer ${res.status}).`);
      const hash = crypto.createHash('sha256');
      const parts = [];
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        hash.update(buf);
        parts.push(buf);
        installing.got += buf.length;
        if (T.bytes && installing.got > T.bytes * 1.05 + 1024) throw new Error('The download is bigger than the published release. Stopped.');
        changed();
      }
      if (hash.digest('hex') !== T.sha256) throw new Error('The download is not the published release (its fingerprint is different). It was deleted; nothing was installed.');
      unzip(Buffer.concat(parts), fresh, zip);
      if (!findExe(fresh, T.exe)) throw new Error('The program is not in the download. Nothing was installed.');
      rm(home);
      fs.renameSync(fresh, home);
      fs.writeFileSync(note, JSON.stringify({ version: T.version, sha256: T.sha256, at: new Date().toISOString() }));
    } catch (e) {
      error = e.message;
    } finally {
      rm(fresh);
      installing = null;
      changed();
    }
    return status();
  }
  async function launch(p, what) {
    if (!supported) throw new Error(`${label} is a Windows program.`);
    if (!activeExe()) throw new Error(`${label} is not on this PC yet.`);
    error = '';
    const r = open ? await open(p) : 'This app cannot start programs here.';
    if (r) error = `Windows could not open ${what}: ${r}`;
    changed();
    return status();
  }
  /** Start the program in its own window. */
  const start = () => launch(activeExe() || exe, 'the program');
  /** Open the folder where it keeps its files (or its own folder). */
  function cards() {
    const found = activeExe() || exe;
    if (!T.cards) return launch(path.dirname(found), 'the folder');
    const c = path.join(home, ...T.cards.split('/'));
    return launch(fs.existsSync(c) ? c : path.dirname(found), 'the folder');
  }
  function remove() {
    if (installing) return status();
    rm(home);
    rm(note);
    error = '';
    changed();
    return status();
  }
  return { status, install, start, cards, remove, home, exe };
}

module.exports = { create, unzip };
