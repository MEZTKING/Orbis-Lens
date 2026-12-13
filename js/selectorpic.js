/*
 * Reading a "hero selector" popup of the game from a screenshot (e.g. "Special 5★ Covenant Hero Selector"):
 * the scrolling grid of round hero icons on the popup's right side.
 *
 * What the icons look like (the owner's phone screenshot, 2354×1080): a thin tan / gold ring around the round
 * portrait, the class symbol (white) over the top left of the ring, the stars over its bottom; NO element badge.
 * The picked hero has a pale yellow square frame around its icon. The scroll area cuts the last (or first) row.
 *
 * Nothing here depends on where the popup sits or how big the picture is: the icons are found by their look.
 *   1. ring colour: every pixel in the ring's tan (RING) → a coarse grid of cells (about 360 cells high)
 *   2. circles: every ring cell votes for the centres of the circles it could lie on (a Hough transform, radii
 *      3%-11% of the picture's height, then up to 26% for a cropped picture); the best centres are then fitted on the full picture (place and radius)
 *   3. the grid: the icons of one size that line up in columns and rows (at least 2 by 2 or 3 in a row); other round
 *      things (a medal, skill icons) do not line up and are dropped
 *   4. cut icons: the places one row above and below the grid are looked at for a part of a ring; an icon is `cut`
 *      when the upper right of its ring is missing, its sides are missing or no stars show where the stars belong
 *   5. the picked one: pale bright lines on at least three sides of the icon, at 1.2 × the ring's radius
 *
 * find(imageData) → null (no grid) or
 *   { icons: [{ x, y, w, h,          the box around the ring (what RTAFaces.fromRect wants), picture pixels
 *               cx, cy, r,           the ring's centre and radius
 *               row, col,            place in the grid (row 0 = the highest row seen, cut rows included)
 *               cut,                 true = the scroll area cuts it: do not read the hero from it
 *               selected,            true = the yellow frame is around it
 *               ring }],             share of the ring seen (0-1; the class symbol and stars hide about a third)
 *     grid: { r, cols: [x…], rows: [y…], pitchX, pitchY, x0, y0, x1, y1 } }   rows in reading order
 * merge(lists) → the heroes of several screenshots (scrolled) in order, each once: see below.
 * playable(code, heroes, normName) → a story copy (code c0…) as the playable hero of the same name.
 *
 * Pure (no DOM): Node and browser (window.E7SelectorPic). The browser helper `read(source, opts)` at the bottom
 * names the icons with the game readers' matcher (js/faces.js + js/vision/icons.js).
 */
(function (root) {
  'use strict';
  const CELLS_HIGH = 360; // the coarse grid's height in cells
  const R_MIN = 0.03; // ring radius / picture height
  const R_MAX = 0.11;
  const R_CROP = 0.26; // … in a picture cropped to the popup or the grid (second try)
  const PEAK = 0.42; // share of a circle's cells that must be ring-coloured (coarse)
  const RING_OK = 0.5; // share of the ring seen for a whole icon (fine)
  const RING_CUT = 0.14; // … for a cut icon at a place of the grid
  const ANGLES = 120;

  /** the ring's tan: (150,127,94) on the phone screenshot, a little lighter or darker elsewhere */
  function isRing(r, g, b) {
    return r >= 100 && r <= 225 && r - g >= 8 && r - g <= 48 && g - b >= 8 && g - b <= 62 && b >= 45;
  }
  /** star colours: the orange top (and the yellow of unawakened stars) */
  function isStar(r, g, b) {
    return r >= 200 && g >= 90 && g <= 235 && b <= 120 && r - b >= 110;
  }
  /** the picked hero's frame: pale yellow-white, bright */
  function isFrame(r, g, b) {
    return r >= 185 && g >= 185 && b >= 110 && r - b <= 110 && Math.abs(r - g) <= 30;
  }

  function ringMask(img) {
    const { width: W, height: H, data } = img;
    const m = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < m.length; i++, p += 4) if (isRing(data[p], data[p + 1], data[p + 2])) m[i] = 1;
    return m;
  }

  /** Coarse circle centres: [{ cx, cy, r, score }] in picture pixels. */
  function coarse(mask, W, H, lo, hi) {
    const s = Math.max(1, Math.round(H / CELLS_HIGH));
    const gw = Math.ceil(W / s);
    const gh = Math.ceil(H / s);
    const cell = new Uint8Array(gw * gh);
    for (let y = 0; y < H; y++) {
      const gy = (y / s) | 0;
      for (let x = 0; x < W; x++) if (mask[y * W + x]) cell[gy * gw + ((x / s) | 0)] = 1;
    }
    const pts = [];
    for (let i = 0; i < cell.length; i++) if (cell[i]) pts.push(i);
    const r0 = Math.max(4, Math.floor((lo * H) / s));
    const r1 = Math.max(r0 + 1, Math.ceil((hi * H) / s));
    const out = [];
    const acc = new Uint16Array(gw * gh);
    const peaks = [];
    for (let r = r0; r <= r1; r++) {
      // the cells of a circle of radius r (each once)
      const seen = new Set();
      const offs = [];
      const n = Math.ceil(2 * Math.PI * r * 1.5);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 2 * Math.PI;
        const dx = Math.round(r * Math.cos(a));
        const dy = Math.round(r * Math.sin(a));
        const key = dx * 4096 + dy;
        if (!seen.has(key)) {
          seen.add(key);
          offs.push(dx, dy);
        }
      }
      acc.fill(0);
      for (const i of pts) {
        const x = i % gw;
        const y = (i - x) / gw;
        for (let k = 0; k < offs.length; k += 2) {
          const cx = x - offs[k];
          const cy = y - offs[k + 1];
          if (cx >= 0 && cy >= 0 && cx < gw && cy < gh) acc[cy * gw + cx]++;
        }
      }
      const need = PEAK * (offs.length / 2);
      for (let i = 0; i < acc.length; i++) {
        if (acc[i] < need) continue;
        const x = i % gw;
        peaks.push({ cx: (x + 0.5) * s, cy: ((i - x) / gw + 0.5) * s, r: r * s, score: acc[i] / (offs.length / 2) });
      }
    }
    // the best first; a weaker one close to a taken one is the same circle
    peaks.sort((a, b) => b.score - a.score);
    for (const p of peaks) {
      if (out.some((o) => Math.hypot(o.cx - p.cx, o.cy - p.cy) < Math.max(o.r, p.r) * 0.9)) continue;
      out.push(p);
      if (out.length >= 80) break;
    }
    return { peaks: out, s };
  }

  const COS = new Float32Array(ANGLES);
  const SIN = new Float32Array(ANGLES);
  for (let k = 0; k < ANGLES; k++) {
    COS[k] = Math.cos((k / ANGLES) * 2 * Math.PI);
    SIN[k] = Math.sin((k / ANGLES) * 2 * Math.PI);
  }
  /** Which of the ANGLES directions show ring colour at radius r (±1 px) around (cx, cy): a count, or the flags. */
  function ringHits(mask, W, H, cx, cy, r, flags) {
    let n = 0;
    for (let k = 0; k < ANGLES; k++) {
      let hit = 0;
      for (let d = -1; d <= 1 && !hit; d++) {
        const x = Math.round(cx + (r + d) * COS[k]);
        const y = Math.round(cy + (r + d) * SIN[k]);
        if (x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x]) hit = 1;
      }
      if (flags) flags[k] = hit;
      n += hit;
    }
    return n;
  }
  /** Best place and radius near a guess (all the equally good ones averaged). { cx, cy, r, ring } */
  function fit(mask, W, H, g, dPos, dR) {
    let best = -1;
    let sx = 0;
    let sy = 0;
    let sr = 0;
    let cnt = 0;
    for (let r = g.r - dR; r <= g.r + dR; r++) {
      if (r < 4) continue;
      for (let cy = g.cy - dPos; cy <= g.cy + dPos; cy++) {
        for (let cx = g.cx - dPos; cx <= g.cx + dPos; cx++) {
          const n = ringHits(mask, W, H, cx, cy, r);
          if (n > best) {
            best = n;
            sx = sy = sr = cnt = 0;
          }
          if (n === best) {
            sx += cx;
            sy += cy;
            sr += r;
            cnt++;
          }
        }
      }
    }
    return { cx: sx / cnt, cy: sy / cnt, r: sr / cnt, ring: best / ANGLES };
  }

  /** values → groups of values closer than `tol` to their neighbour; [{ v (mean), n, items }] sorted by v */
  function cluster(items, key, tol) {
    const sorted = [...items].sort((a, b) => key(a) - key(b));
    const out = [];
    for (const it of sorted) {
      const last = out[out.length - 1];
      if (last && key(it) - key(last.items[last.items.length - 1]) <= tol) last.items.push(it);
      else out.push({ items: [it] });
    }
    for (const c of out) {
      c.n = c.items.length;
      c.v = c.items.reduce((a, it) => a + key(it), 0) / c.n;
    }
    return out;
  }
  const median = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  };
  /** the step of a lattice from its sorted line positions (the smallest gap; larger gaps are whole steps) */
  function pitchOf(vs) {
    if (vs.length < 2) return 0;
    const gaps = [];
    for (let i = 1; i < vs.length; i++) gaps.push(vs[i] - vs[i - 1]);
    const min = Math.min(...gaps);
    let sum = 0;
    let n = 0;
    for (const g of gaps) {
      const k = Math.round(g / min);
      sum += g;
      n += k;
    }
    return sum / n;
  }

  function shareOf(img, x0, y0, x1, y1, fn) {
    const { width: W, height: H, data } = img;
    let n = 0;
    let all = 0;
    for (let y = Math.max(0, Math.round(y0)); y <= Math.min(H - 1, Math.round(y1)); y++) {
      for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, Math.round(x1)); x++) {
        const p = (y * W + x) * 4;
        all++;
        if (fn(data[p], data[p + 1], data[p + 2])) n++;
      }
    }
    return all ? n / all : 0;
  }
  /** Is the yellow frame around this icon? Bright pale pixels on the sides of a square at about 1.2 r. */
  function framed(img, c) {
    const { width: W, height: H, data } = img;
    const at = (x, y) => {
      x = Math.round(x);
      y = Math.round(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      const p = (y * W + x) * 4;
      return isFrame(data[p], data[p + 1], data[p + 2]);
    };
    let sides = 0;
    // right, bottom, left, top; along each side 7 places (the left / top ones away from the class symbol)
    for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      let hits = 0;
      for (let k = 0; k < 7; k++) {
        const t = ux < 0 || uy < 0 ? 0.1 + k * 0.12 : -0.72 + k * 0.24; // left side: lower half; top side: right half
        let hit = false;
        for (let d = 1.08; d <= 1.42 && !hit; d += 1 / Math.max(8, c.r)) hit = at(c.cx + ux * d * c.r + Math.abs(uy) * t * c.r, c.cy + uy * d * c.r + Math.abs(ux) * t * c.r);
        if (hit) hits++;
      }
      if (hits >= 5) sides++;
    }
    return sides >= 3;
  }

  /**
   * The selector grid of a screenshot. imageData: { width, height, data (RGBA) }.
   * Returns null when no grid of ringed icons is found.
   */
  function find(img) {
    if (!img || !img.width || !img.height) return null;
    const mask = ringMask(img);
    // a whole screenshot first; a picture cropped to the popup or the grid has larger icons for its height
    return findIn(img, mask, R_MIN, R_MAX) || findIn(img, mask, R_MAX, R_CROP);
  }
  function findIn(img, mask, lo, hi) {
    const { width: W, height: H } = img;
    const { peaks, s } = coarse(mask, W, H, lo, hi);
    // fit each on the full picture
    let circles = [];
    for (const p of peaks) {
      const f = fit(mask, W, H, { cx: Math.round(p.cx), cy: Math.round(p.cy), r: Math.round(p.r) }, 2 * s, 2 * s);
      if (f.ring >= RING_OK && !circles.some((o) => Math.hypot(o.cx - f.cx, o.cy - f.cy) < o.r)) circles.push(f);
    }
    if (circles.length < 2) return null;
    // one size: the size most circles share (within 7%)
    let group = [];
    for (const c of circles) {
      const g = circles.filter((o) => Math.abs(o.r - c.r) <= c.r * 0.07);
      if (g.length > group.length) group = g;
    }
    // … that line up: columns and rows with at least two icons on one of them
    const r = median(group.map((c) => c.r));
    const tol = r * 0.25;
    const lined = (list) => {
      const cols = cluster(list, (c) => c.cx, tol);
      const rows = cluster(list, (c) => c.cy, tol);
      return list.filter((c) => cols.find((k) => k.items.includes(c)).n >= 2 || rows.find((k) => k.items.includes(c)).n >= 2);
    };
    group = lined(group);
    // one block: icons further than 4 radii from every other one are something else
    group = group.filter((c) => group.some((o) => o !== c && Math.hypot(o.cx - c.cx, o.cy - c.cy) < r * 4));
    group = lined(group);
    if (group.length < 2) return null;
    let cols = cluster(group, (c) => c.cx, tol).map((k) => k.v);
    let rows = cluster(group, (c) => c.cy, tol).map((k) => k.v);
    let pitchX = pitchOf(cols);
    let pitchY = pitchOf(rows);
    if (!pitchX && !pitchY) return null;
    if (!pitchX) pitchX = pitchY;
    if (!pitchY) pitchY = pitchX;
    if (pitchX < r * 2 || pitchY < r * 2) return null; // rings never overlap

    // every place of the grid, with one more row above and below (cut by the scroll area) and missing columns between
    const colN = Math.round((cols[cols.length - 1] - cols[0]) / pitchX) + 1;
    const rowN = Math.round((rows[rows.length - 1] - rows[0]) / pitchY) + 1;
    const icons = [];
    const flags = new Uint8Array(ANGLES);
    const arc = (c, fromDeg, toDeg) => {
      ringHits(mask, W, H, Math.round(c.cx), Math.round(c.cy), Math.round(c.r), flags);
      let n = 0;
      let all = 0;
      for (let k = 0; k < ANGLES; k++) {
        const deg = (k / ANGLES) * 360;
        const inside = fromDeg <= toDeg ? deg >= fromDeg && deg <= toDeg : deg >= fromDeg || deg <= toDeg;
        if (!inside) continue;
        all++;
        n += flags[k];
      }
      return all ? n / all : 0;
    };
    for (let ri = -1; ri <= rowN; ri++) {
      for (let ci = 0; ci < colN; ci++) {
        const gx = cols[0] + ci * pitchX;
        const gy = rows[0] + ri * pitchY;
        if (gy + r < 0 || gy - r > H) continue;
        let c = group.find((o) => Math.abs(o.cx - gx) <= tol && Math.abs(o.cy - gy) <= tol);
        if (!c) {
          const d = Math.max(2, Math.round(r * 0.08));
          c = fit(mask, W, H, { cx: Math.round(gx), cy: Math.round(gy), r: Math.round(r) }, d, 1);
          if (c.ring < RING_CUT) continue;
        }
        // angles: 0 = right, 90 = down. The class symbol hides the upper left, the stars the bottom.
        const upperRight = arc(c, 280, 350);
        const sides = Math.min(arc(c, 350, 30), arc(c, 150, 185));
        const stars = shareOf(img, c.cx - c.r * 0.4, c.cy + c.r * 0.66, c.cx + c.r * 0.4, c.cy + c.r * 0.92, isStar);
        const cut = upperRight < 0.5 || sides < 0.5 || stars < 0.04;
        icons.push({
          x: Math.round(c.cx - c.r), y: Math.round(c.cy - c.r), w: Math.round(2 * c.r), h: Math.round(2 * c.r),
          cx: c.cx, cy: c.cy, r: c.r, row: ri, col: ci, cut, selected: false, ring: Math.round(c.ring * 100) / 100, stars: Math.round(stars * 100) / 100,
        });
      }
    }
    if (icons.filter((c) => !c.cut).length < 2) return null;
    for (const c of icons) c.selected = !c.cut && framed(img, c);
    // rows numbered from the first row that has an icon
    const firstRow = Math.min(...icons.map((c) => c.row));
    for (const c of icons) c.row -= firstRow;
    icons.sort((a, b) => a.row - b.row || a.col - b.col);
    const rowYs = [...new Set(icons.map((c) => c.row))].map((k) => rows[0] + (k + firstRow) * pitchY);
    return {
      icons,
      grid: {
        r, cols: cols.length === colN ? cols : Array.from({ length: colN }, (_, i) => cols[0] + i * pitchX), rows: rowYs, pitchX, pitchY,
        x0: Math.min(...icons.map((c) => c.x)), y0: Math.min(...icons.map((c) => c.y)),
        x1: Math.max(...icons.map((c) => c.x + c.w)), y1: Math.max(...icons.map((c) => c.y + c.h)),
      },
    };
  }

  /**
   * The heroes of several screenshots of one selector (scrolled between them), each hero once, in the order seen.
   * lists: [[{ code, score, sure, selected, … }]] (one list per screenshot, icons in reading order; icons without a
   * code are kept apart as `unknown`). A hero seen again keeps its place; the better reading (sure, then score) wins.
   * A screenshot that overlaps an earlier one puts its new heroes next to the ones they sit beside (before or after).
   * → { heroes: [{ code, score, sure, selected, seen }], unknown: [{ shot, index, … }] }
   */
  function merge(lists) {
    const heroes = [];
    const unknown = [];
    (lists || []).forEach((list, shot) => {
      let after = -1; // place of the last hero of this screenshot
      let lead = []; // new heroes seen before the first known one: they go in front of it
      (list || []).forEach((it, index) => {
        if (!it || !it.code) {
          if (it) unknown.push({ ...it, shot, index });
          return;
        }
        const at = heroes.findIndex((h) => h.code === it.code);
        if (at >= 0) {
          const h = heroes[at];
          const better = (it.sure && !h.sure) || (!!it.sure === !!h.sure && (it.score || 0) > (h.score || 0));
          heroes[at] = { ...(better ? { ...h, ...it } : h), selected: !!(h.selected || it.selected), seen: h.seen + 1 };
          after = at;
          if (lead.length) {
            heroes.splice(at, 0, ...lead);
            after += lead.length;
            lead = [];
          }
        } else if (after < 0 && heroes.length) lead.push({ ...it, selected: !!it.selected, seen: 1 });
        else {
          after = after >= 0 ? after + 1 : heroes.length;
          heroes.splice(after, 0, { ...it, selected: !!it.selected, seen: 1 });
        }
      });
      heroes.push(...lead); // nothing in common with the earlier screenshots: at the end
    });
    return { heroes, unknown };
  }

  /** A story-only copy of a hero (code c0…) means the playable hero of the same name (as js/settiers-app.js). */
  function playable(code, heroes, normName) {
    if (!/^c0/.test(code || '')) return code;
    const norm = normName || ((s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''));
    const h = (heroes || []).find((x) => x.code === code);
    const p = h && heroes.find((x) => x.code !== code && !/^c0/.test(x.code) && norm(x.name) === norm(h.name));
    return p ? p.code : code;
  }

  const api = { find, merge, playable, isRing, isStar, isFrame, RING_OK, RING_CUT };

  // ------------------------------------------------------------------ browser: naming the icons
  if (typeof document !== 'undefined') {
    /** an <img> / canvas / ImageBitmap → a canvas of its own size */
    const canvasOf = (src) => {
      if (src instanceof HTMLCanvasElement) return src;
      const c = document.createElement('canvas');
      c.width = src.naturalWidth || src.videoWidth || src.width;
      c.height = src.naturalHeight || src.videoHeight || src.height;
      c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0);
      return c;
    };
    /**
     * Find the grid in a picture and name its icons (needs js/faces.js, js/roster.js, the hero list and
     * js/vision/icons.js; js/sources/class-templates.js narrows by class symbol when loaded).
     * source: <img>, canvas or ImageBitmap. opts.cut: true = also try to name the cut icons (default: leave them).
     * → null (no grid) or { icons: [{ …find()'s fields, code, name, score, lead, sure, role, second }], grid, ms }
     *   code '' = not read. `sure` = the matcher's own rule (RTAFaces.isConfident).
     */
    async function read(source, opts = {}) {
      const F = root.RTAFaces;
      const I = root.E7Icons;
      const S = root.RTASources || {};
      const R = root.RTARoster || {};
      if (!F || !I) throw new Error('js/faces.js and js/vision/icons.js are needed to name the heroes');
      const t0 = Date.now();
      const cv = canvasOf(source);
      const found = find(cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height));
      if (!found) return null;
      const tFind = Date.now() - t0;
      await I.load();
      const heroes = S.allHeroes || (S.officialSnapshot && S.officialSnapshot.heroes) || [];
      const byCode = new Map(heroes.map((h) => [h.code, h]));
      const ct = S.classTemplates || [];
      // one template list where a story copy counts as its playable hero (so the two never compete)
      const templates = I.base().map((t) => ({ ...t, code: playable(t.code, heroes, R.normName) }));
      const playHeroes = heroes.filter((h) => !/^c0/.test(h.code));
      for (const ic of found.icons) {
        ic.code = '';
        ic.name = '';
        ic.score = 0;
        ic.lead = 0;
        ic.sure = false;
        if (ic.cut && !opts.cut) continue;
        const b = F.badgesAt(cv, ic, ct);
        ic.role = b.role || '';
        const faces = F.fromRect(cv, ic, opts.variants || F.GAME_VARIANTS);
        let k = F.classify(faces, templates, { allow: F.badgeAllow(null, b.role, playHeroes) });
        if (!k.best || k.best.score < F.MIN_SCORE) {
          // the class symbol may have been misread: everyone
          const all = F.classify(faces, templates);
          if (all.best && (!k.best || all.best.score > k.best.score + 0.05)) k = all;
        }
        if (k.empty || !k.best) continue;
        ic.code = k.best.code;
        ic.name = (byCode.get(ic.code) || {}).name || ic.code;
        ic.score = Math.round(k.best.score * 1000) / 1000;
        ic.lead = Math.round(k.lead * 1000) / 1000;
        ic.sure = !ic.cut && F.isConfident(k);
        ic.second = k.second ? { code: k.second.code, name: (byCode.get(k.second.code) || {}).name || k.second.code, score: Math.round(k.second.score * 1000) / 1000 } : null;
      }
      return { ...found, ms: { find: tFind, all: Date.now() - t0 } };
    }
    api.read = read;
    api.canvasOf = canvasOf;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7SelectorPic = api;
})(typeof self !== 'undefined' ? self : this);
