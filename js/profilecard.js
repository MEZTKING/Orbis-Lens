/*
 * Profile cards (DEVLOG #154). Pure (Node + browser). Browser: window.E7ProfileCard.
 *
 * E7gear's "Profile Card Gallery" (e7gear.github.io/e7-profilecard) is a fan archive of in-game profile card designs,
 * and its Windows program "Epic Seven Profile Card Auto-Placer" (github.com/E7gear/e7-profilecard) makes and edits cards
 * and places a card's shapes in the game's card editor by itself. Its license: "All rights reserved"; personal,
 * non-commercial use, and the original unmodified ZIP from the official page may be passed on; no part of it may be
 * copied or changed. So none of its code, shapes or pictures are in this repository. Orbis Lens only
 *   - shows the gallery site in the Cards page (only after the owner presses the button),
 *   - downloads exactly the release pinned here from its official page (size and SHA-256; anything else is deleted),
 *     unpacks it unchanged into the app's data folder, and starts its program when the owner presses the button.
 * The program then runs by itself, in its own window, and updates itself in its own folder (so the fingerprint is
 * checked when Orbis Lens downloads it, not afterwards).
 *
 *   TOOL            the release this was checked against
 *   safeName(name)  a ZIP entry's name as a relative path ('' when it would leave the folder or is not a plain path)
 *   readZip(buf)    the ZIP's central directory -> [{ name, method, csize, size, offset, dir }] (throws when it is not
 *                   a ZIP this can read: ZIP64, encrypted, or a method other than stored / deflated)
 *   say(st)         one line for the page from the desktop status
 */
(function (root) {
  'use strict';
  const TOOL = {
    name: 'Epic Seven Profile Card Auto-Placer',
    short: 'Profile Card program',
    by: 'E7gear',
    site: 'https://e7gear.github.io/e7-profilecard/',
    page: 'https://github.com/E7gear/e7-profilecard',
    releases: 'https://github.com/E7gear/e7-profilecard/releases',
    version: '2026.12.19.2',
    url: 'https://github.com/E7gear/e7-profilecard/releases/download/v2026.12.19.2/E7ProfileCard-Windows.zip',
    bytes: 19799878,
    sha256: 'dfa62b0c810fea92b6d65c343bd6e49b4f6f7966d384f963ebb998f320ff2575',
    exe: 'E7ProfileCard/E7ProfileCard.exe', // inside the unpacked folder
    cards: 'E7ProfileCard/my_cards', // where it saves cards (made by the program on its first run)
  };

  function safeName(name) {
    const s = String(name || '').replace(/\\/g, '/');
    if (!s || s.startsWith('/') || /^[a-z]:/i.test(s) || /[\0<>:"|?*]/.test(s)) return '';
    const parts = s.split('/');
    const dir = s.endsWith('/');
    if (dir) parts.pop();
    if (!parts.length || parts.some((p) => !p || p === '.' || p === '..' || /[. ]$/.test(p))) return '';
    return parts.join('/') + (dir ? '/' : '');
  }

  function readZip(buf) {
    const u16 = (o) => buf[o] | (buf[o + 1] << 8);
    const u32 = (o) => (buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16)) + buf[o + 3] * 0x1000000;
    let end = -1;
    for (let o = buf.length - 22; o >= Math.max(0, buf.length - 22 - 65535); o--) {
      if (u32(o) === 0x06054b50) {
        end = o;
        break;
      }
    }
    if (end < 0) throw new Error('Not a ZIP file.');
    const count = u16(end + 10);
    let o = u32(end + 16);
    if (count === 0xffff || o === 0xffffffff) throw new Error('A ZIP64 file: not supported.');
    const dec = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
    const out = [];
    for (let i = 0; i < count; i++) {
      if (o + 46 > buf.length || u32(o) !== 0x02014b50) throw new Error('The ZIP file is damaged.');
      const flags = u16(o + 8);
      const method = u16(o + 10);
      const csize = u32(o + 20);
      const size = u32(o + 24);
      const nlen = u16(o + 28);
      const xlen = u16(o + 30);
      const clen = u16(o + 32);
      const offset = u32(o + 42);
      const raw = buf.subarray(o + 46, o + 46 + nlen);
      const name = dec ? dec.decode(raw) : String.fromCharCode(...raw);
      if (flags & 1) throw new Error('An encrypted ZIP file: not supported.');
      if (method !== 0 && method !== 8) throw new Error(`A ZIP method this cannot unpack (${method}).`);
      if (csize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new Error('A ZIP64 file: not supported.');
      out.push({ name, method, csize, size, offset, dir: name.endsWith('/') });
      o += 46 + nlen + xlen + clen;
    }
    return out;
  }

  function mb(n) {
    return `${(n / 1048576).toFixed(1)} MB`;
  }
  function say(st) {
    if (!st) return 'The Profile Card program is part of the desktop app (Windows).';
    if (!st.supported) return 'The Profile Card program is a Windows program.';
    if (st.installing) return `Downloading… ${mb(st.installing.got)} of ${mb(st.installing.total || TOOL.bytes)}`;
    if (st.error) return st.error;
    if (st.present) return `On this PC (downloaded version ${st.version || TOOL.version}; the program updates itself).`;
    return `Not on this PC yet (${mb(TOOL.bytes)} download).`;
  }

  const api = { TOOL, safeName, readZip, say };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7ProfileCard = api;
})(typeof window !== 'undefined' ? window : globalThis);
