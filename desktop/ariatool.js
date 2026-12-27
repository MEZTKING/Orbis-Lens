/*
 * Aria Importer, the gear exporter (DEVLOG #146). A separate Windows program (github.com/E7-RTA-Bot/aria-importer):
 * started before the game, it writes your heroes and every item to Documents\AriaInventory. Orbis Lens only
 *   - downloads exactly the release pinned in js/ariafile.js (TOOL: address, size, SHA-256; anything else is deleted),
 *   - starts it when the owner presses the button (its own window, as a double-click would),
 *   - reads the file it writes (the gear file that is re-imported by itself, desktop/main.js).
 * None of its code is in this repository.
 *
 *   create({ dir, tool, documents, platform, fetchImpl, open, onChange })
 *     -> { status(), install(), start(), remove(), exportFile(), defaultExport, exe }
 *   status() -> { supported, tool: { name, version, page }, present, installing: { got, total } | null, error,
 *                 exportFile: { path, name, mtime } | null }
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function create({ dir, tool, documents, platform = process.platform, fetchImpl = null, open = null, onChange = null }) {
  const T = tool;
  const supported = platform === 'win32';
  const home = path.join(dir, `${T.slug || 'aria'}-${T.version}`);
  const exe = path.join(home, T.file);
  const part = path.join(dir, 'download.part');
  const folder = T.folder ? path.join(documents, T.folder) : documents;
  const defaultExport = path.join(folder, T.files[0]);
  let installing = null;
  let error = '';
  let timer = null;
  const rm = (p) => {
    try {
      fs.rmSync(p, { recursive: true, force: true });
    } catch (_) { /* gone already */ }
  };
  /** The newest of the files the exporter may have written. */
  function exportFile() {
    let best = null;
    for (const name of T.files) {
      const p = path.join(folder, name);
      try {
        const st = fs.statSync(p);
        if (st.isFile() && (!best || st.mtimeMs > best.mtime)) best = { path: p, name, mtime: st.mtimeMs };
      } catch (_) { /* not there */ }
    }
    return best;
  }
  const status = () => ({ supported, tool: { name: T.name, version: T.version, page: T.page }, present: fs.existsSync(exe), installing: installing && { ...installing }, error, exportFile: exportFile() });
  function changed() {
    if (!onChange || timer) return;
    timer = setTimeout(() => {
      timer = null;
      onChange(status());
    }, 150);
  }
  async function install() {
    if (installing) return status();
    if (!supported) throw new Error(`${T.name} is a Windows program.`);
    if (!fetchImpl) throw new Error('This app cannot download here.');
    error = '';
    installing = { got: 0, total: T.bytes || 0 };
    changed();
    try {
      fs.mkdirSync(dir, { recursive: true });
      rm(part);
      const res = await fetchImpl(T.url, { redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`The download did not start (answer ${res.status}).`);
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(part);
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const buf = Buffer.from(value);
          hash.update(buf);
          if (!out.write(buf)) await new Promise((r) => out.once('drain', r));
          installing.got += buf.length;
          if (T.bytes && installing.got > T.bytes * 1.05 + 1024) throw new Error('The download is bigger than the published release. Stopped.');
          changed();
        }
      } finally {
        await new Promise((r) => out.end(r));
      }
      if (hash.digest('hex') !== T.sha256) throw new Error('The download is not the published release (its fingerprint is different). It was deleted; nothing was installed.');
      rm(home);
      fs.mkdirSync(home, { recursive: true });
      fs.renameSync(part, exe);
    } catch (e) {
      error = e.message;
    } finally {
      rm(part);
      installing = null;
      changed();
    }
    return status();
  }
  /** Start the exporter in its own window. -> status (error set when Windows could not start it). */
  async function start() {
    if (!supported) throw new Error(`${T.name} is a Windows program.`);
    if (!fs.existsSync(exe)) throw new Error(`${T.name} is not on this PC yet.`);
    error = '';
    const r = open ? await open(exe) : 'This app cannot start programs here.';
    if (r) error = `Windows could not start it: ${r}`;
    changed();
    return status();
  }
  function remove() {
    if (installing) return status();
    rm(home);
    error = '';
    changed();
    return status();
  }
  return { status, install, start, remove, exportFile, defaultExport, exe, folder };
}

module.exports = { create };
