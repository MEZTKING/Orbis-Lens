/*
 * FINE hero-icon matcher for pictures that show the heroes' round icons as they are (tier-list pictures; no gold ring,
 * class / element badges or stars over them). Used by the tier-list picture reader only (js/settiers-app.js); the
 * game's own screens keep js/faces.js.
 *
 * Why another one (measured on the owner's three tier-list pictures, 146 icons): js/faces.js compares at fixed
 * places around the box (steps of 7% of the icon) through a mask that leaves out a third of the circle (where the
 * game draws badges and stars) and assumes the game's ring offset. On a tier list the same artwork then scored only
 * 0.74-0.93 with look-alikes close behind. Comparing the WHOLE circle and sliding / zooming each candidate until it
 * fits best gives 0.97-0.99 for the same artwork and under 0.85 for every other hero.
 *
 * Method
 *   template  the hero picture shrunk to T×T (the whole picture, round, black outside); two vectors of it:
 *             'full' = the circle (radius 0.9), 'core' = its middle (radius 0.6). Zero-mean per colour, unit length
 *             (dot product = normalised cross-correlation, as in js/faces.js). Plus a coarse (T/2) pair.
 *   patch     the picture around the found icon box (twice the box, P×P).
 *   1. coarse: every template at a grid of places and sizes, small vectors -> the best SHORT candidates
 *   2. fine:   each candidate slid and zoomed in small steps until the score stops rising (hill climb)
 *   'full' needs the whole template circle inside the icon (same cut, or the list shows MORE of the artwork around
 *   it); 'core' also fits when the list zoomed IN on the face (the icon shows only the middle of the template).
 *   A core match counts a little less (fewer pixels agree by chance more easily): score = max(full, core - CORE_COST).
 *
 * Pure (no DOM): Node and browser (window.E7FaceFine). Pixels come in as RGBA arrays.
 */
(function (root) {
  'use strict';
  const T = 32; // template side
  const P = 128; // patch side (twice the icon box, so the box is P/2 across)
  const FULL_R = 0.9;
  const CORE_R = 0.6;
  const CORE_COST = 0.03;
  const SHORT = 24; // templates refined per icon
  const MIN_ENERGY = 6; // flat patch = empty slot (as in js/faces.js)

  const maskOf = (n, r) => {
    const m = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = ((x + 0.5) / n) * 2 - 1;
      const v = ((y + 0.5) / n) * 2 - 1;
      if (u * u + v * v < r * r) m.push(y * n + x);
    }
    return Int32Array.from(m);
  };
  const C = T / 2;
  const MASKS = { full: maskOf(T, FULL_R), core: maskOf(T, CORE_R), cfull: maskOf(C, FULL_R), ccore: maskOf(C, CORE_R) };

  /** zero-mean per colour channel, unit length (in place). Returns the pixels' spread (≈ standard deviation, 0-255). */
  function normalise(v) {
    const n = v.length / 3;
    const m = [0, 0, 0];
    for (let i = 0; i < v.length; i++) m[i % 3] += v[i];
    let ss = 0;
    for (let i = 0; i < v.length; i++) {
      v[i] -= m[i % 3] / n;
      ss += v[i] * v[i];
    }
    const s = Math.sqrt(ss);
    if (s > 0) for (let i = 0; i < v.length; i++) v[i] /= s;
    return s / Math.sqrt(v.length);
  }
  function dot(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }
  /** box shrink of a square RGBA picture by a whole factor -> Float32 RGB (side/f) */
  function shrink(px, side, f) {
    const n = (side / f) | 0;
    const out = new Float32Array(n * n * 3);
    const k = 1 / (f * f);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) {
        const p = ((y * f + j) * side + x * f + i) * 4;
        r += px[p];
        g += px[p + 1];
        b += px[p + 2];
      }
      const o = (y * n + x) * 3;
      out[o] = r * k;
      out[o + 1] = g * k;
      out[o + 2] = b * k;
    }
    return out;
  }
  const pick = (rgb, mask) => {
    const v = new Float32Array(mask.length * 3);
    for (let j = 0; j < mask.length; j++) {
      const p = mask[j] * 3;
      v[j * 3] = rgb[p];
      v[j * 3 + 1] = rgb[p + 1];
      v[j * 3 + 2] = rgb[p + 2];
    }
    normalise(v);
    return v;
  };
  /** Template from the hero picture's T×T RGBA pixels (whole picture; transparent = black). */
  function template(rgba) {
    const big = shrink(rgba, T, 1);
    const small = shrink(rgba, T, 2);
    return { full: pick(big, MASKS.full), core: pick(big, MASKS.core), cfull: pick(small, MASKS.cfull), ccore: pick(small, MASKS.ccore) };
  }

  /** The template-shaped window (centre cx, cy; half size h; pixels of `img`, side S, RGB floats) through `mask`. */
  function sampleInto(v, img, S, cx, cy, h, n, mask) {
    const step = (2 * h) / n;
    const ox = cx - h + step / 2 - 0.5;
    const oy = cy - h + step / 2 - 0.5;
    const max = S - 2;
    for (let j = 0; j < mask.length; j++) {
      const i = mask[j];
      const gx = i % n;
      const fx = ox + gx * step;
      const fy = oy + ((i - gx) / n) * step;
      let x0 = Math.floor(fx);
      let y0 = Math.floor(fy);
      let ax = fx - x0;
      let ay = fy - y0;
      if (x0 < 0) { x0 = 0; ax = 0; } else if (x0 > max) { x0 = max; ax = 1; }
      if (y0 < 0) { y0 = 0; ay = 0; } else if (y0 > max) { y0 = max; ay = 1; }
      const p = (y0 * S + x0) * 3;
      const q = p + S * 3;
      const w00 = (1 - ax) * (1 - ay);
      const w10 = ax * (1 - ay);
      const w01 = (1 - ax) * ay;
      const w11 = ax * ay;
      v[j * 3] = img[p] * w00 + img[p + 3] * w10 + img[q] * w01 + img[q + 3] * w11;
      v[j * 3 + 1] = img[p + 1] * w00 + img[p + 4] * w10 + img[q + 1] * w01 + img[q + 4] * w11;
      v[j * 3 + 2] = img[p + 2] * w00 + img[p + 5] * w10 + img[q + 2] * w01 + img[q + 5] * w11;
    }
    return normalise(v);
  }

  // coarse places: template half size (k) and centre shift, as fractions of the icon box's half size. The boxes found
  // on a tier-list picture are up to a third of their half size off, and lists cut the pictures 0.72-1.1 of the box.
  const grid = (ks) => {
    const o = [];
    for (const k of ks) for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) o.push({ k, dx: dx * 0.13, dy: dy * 0.13 });
    return o;
  };
  const COARSE = { full: grid([0.74, 0.86, 1.0]), core: grid([0.86, 1.0, 1.16, 1.35]) };
  const MOVES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  // every template's coarse vectors side by side (one block of memory: the coarse pass reads them all, many times)
  const banks = new WeakMap();
  function bankOf(templates) {
    let b = banks.get(templates);
    if (b && b.n === templates.length) return b;
    const lf = MASKS.cfull.length * 3;
    const lc = MASKS.ccore.length * 3;
    b = { n: templates.length, full: new Float32Array(templates.length * lf), core: new Float32Array(templates.length * lc) };
    templates.forEach((t, i) => {
      b.full.set(t.fine.cfull, i * lf);
      b.core.set(t.fine.ccore, i * lc);
    });
    banks.set(templates, b);
    return b;
  }

  /**
   * patch: RGBA, P×P, the picture around an icon box (the box is the middle half). templates: [{ code, source, fine }]
   * (fine = template(...)). opts: { group(code) -> key: codes that are the same hero (story copies) count as one;
   * short; coarse (other places, for tests) }.
   * Returns { empty, ranked: [{ code, score, source, kind: 'full'|'core', k, dx, dy }] best per hero, best first,
   *           best, second, lead }  (shaped like RTAFaces.classify's answer).
   */
  function match(patch, templates, opts = {}) {
    const big = shrink(patch, P, 1); // icon box = P/2 across; fine grid T over it = 2 px per sample
    const small = shrink(patch, P, 2); // P/2: box = P/4 across; coarse grid C over it = 2 px per sample
    const SS = P / 2;
    const half = P / 4; // the box's half size in `big`
    const bufs = { full: new Float32Array(MASKS.full.length * 3), core: new Float32Array(MASKS.core.length * 3) };
    // empty slot?
    if (sampleInto(bufs.full, big, P, P / 2, P / 2, half, T, MASKS.full) < MIN_ENERGY) return { empty: true, ranked: [], best: null, second: null, lead: 0 };
    // 1. coarse
    const n = templates.length;
    const bank = bankOf(templates);
    const cs = new Float32Array(n).fill(-2);
    const cv = new Array(n).fill(null);
    for (const kind of ['full', 'core']) {
      const mask = MASKS['c' + kind];
      const buf = new Float32Array(mask.length * 3);
      const len = buf.length;
      const all = bank[kind];
      const cost = kind === 'core' ? CORE_COST : 0;
      for (const v of (opts.coarse || COARSE)[kind]) {
        const e = sampleInto(buf, small, SS, SS / 2 + (v.dx * half) / 2, SS / 2 + (v.dy * half) / 2, (v.k * half) / 2, C, mask);
        if (e < MIN_ENERGY / 2) continue;
        for (let t = 0, o = 0; t < n; t++, o += len) {
          let s = -cost;
          for (let i = 0; i < len; i++) s += buf[i] * all[o + i];
          if (s > cs[t]) {
            cs[t] = s;
            cv[t] = v;
          }
        }
      }
    }
    const order = [];
    for (let t = 0; t < n; t++) if (cv[t]) order.push(t);
    order.sort((a, b) => cs[b] - cs[a]);
    order.length = Math.min(order.length, opts.short || SHORT);
    // 2. fine: slide and zoom each candidate until the score stops rising; both kinds count at every place
    const group = opts.group || ((c) => c);
    const byHero = new Map();
    let top = -2;
    for (const t of order) {
      const f = templates[t].fine;
      let kind = 'full';
      const at = (k2, dx2, dy2) => {
        const cx = P / 2 + dx2 * half;
        const cy = P / 2 + dy2 * half;
        const a = sampleInto(bufs.full, big, P, cx, cy, k2 * half, T, MASKS.full) < MIN_ENERGY ? -1 : dot(bufs.full, f.full);
        const b = sampleInto(bufs.core, big, P, cx, cy, k2 * half, T, MASKS.core) < MIN_ENERGY ? -1 : dot(bufs.core, f.core) - CORE_COST;
        kind = b > a ? 'core' : 'full';
        return b > a ? b : a;
      };
      let { k, dx, dy } = cv[t];
      let best = at(k, dx, dy);
      let bestKind = kind;
      let step = 0.045;
      let rounds = 0;
      while (step > 0.01) {
        // far behind after two rounds: it will not catch up (a climb gains a few hundredths)
        if (++rounds > 2 && best < top - 0.25) break;
        let moved = false;
        for (const [mx, my, mk] of MOVES) {
          const k2 = k * (1 + mk * step);
          const dx2 = dx + mx * step * k;
          const dy2 = dy + my * step * k;
          const s = at(k2, dx2, dy2);
          if (s > best + 1e-4) {
            best = s;
            bestKind = kind;
            k = k2;
            dx = dx2;
            dy = dy2;
            moved = true;
          }
        }
        if (!moved) step /= 2;
      }
      if (best > top) top = best;
      const hero = group(templates[t].code);
      const cur = byHero.get(hero);
      if (!cur || best > cur.score) byHero.set(hero, { code: templates[t].code, score: best, source: templates[t].source, kind: bestKind, k, dx, dy });
    }
    const ranked = [...byHero.values()].sort((a, b) => b.score - a.score);
    const best = ranked[0] || null;
    const second = ranked[1] || null;
    return { empty: false, ranked, best, second, lead: best && second ? best.score - second.score : best ? best.score : 0 };
  }

  // Sure = nearly the same picture AND clearly ahead of the next hero. Measured on the owner's three tier-list
  // pictures (video frames, icons 72-131 px; 146 icons, and the same at half size): the right hero's picture scored
  // 0.93-1.00, at least 0.09 ahead; the best OTHER hero never passed 0.90 (alternate versions of one hero: Vildred /
  // Arbiter Vildred 0.90, Pavel / Festive Eda 0.88, the Adins 0.87). A hero whose picture is not among the templates
  // scored 0.78-0.80 with look-alikes 0.00-0.02 behind: never sure.
  const SURE_SCORE = 0.93;
  const SURE_LEAD = 0.05;
  const isSure = (r) => !!(r && !r.empty && r.best && r.best.score >= SURE_SCORE && r.lead >= SURE_LEAD);

  // ------------------------------------------------------------- browser: pixels from pictures
  let c1 = null;
  let c2 = null;
  const canvases = () => {
    if (!c1) {
      c1 = document.createElement('canvas');
      c2 = document.createElement('canvas');
    }
    return [c1, c2];
  };
  // shrink in steps of at most 2 (a one-step canvas shrink is too blocky to compare, as in js/faces.js)
  function draw(src, sx, sy, sw, sh, side) {
    const [a, b] = canvases();
    let from = src;
    let fx = sx;
    let fy = sy;
    let fw = sw;
    let fh = sh;
    if (sw > side * 2) {
      const mid = Math.min(side * 4, Math.ceil(sw / 2));
      a.width = a.height = mid;
      const ax = a.getContext('2d');
      ax.imageSmoothingQuality = 'high';
      ax.fillStyle = '#000';
      ax.fillRect(0, 0, mid, mid);
      ax.drawImage(src, sx, sy, sw, sh, 0, 0, mid, mid);
      from = a;
      fx = fy = 0;
      fw = fh = mid;
    }
    if (b.width !== side) b.width = b.height = side;
    const bx = b.getContext('2d', { willReadFrequently: true });
    bx.imageSmoothingQuality = 'high';
    bx.fillStyle = '#000';
    bx.fillRect(0, 0, side, side);
    bx.drawImage(from, fx, fy, fw, fh, 0, 0, side, side);
    return bx.getImageData(0, 0, side, side).data;
  }
  /** T×T RGBA of a hero picture (an <img>; transparent corners become black): what template() takes. */
  function thumbOf(img) {
    const W = img.naturalWidth || img.width;
    const H = img.naturalHeight || img.height;
    return new Uint8Array(draw(img, 0, 0, W, H, T).buffer.slice(0));
  }
  /** P×P RGBA around the icon box `rect` of a picture (canvas / image): what match() takes. */
  function patchOf(src, rect) {
    const size = Math.min(rect.w, rect.h);
    return draw(src, rect.x + rect.w / 2 - size, rect.y + rect.h / 2 - size, 2 * size, 2 * size, P);
  }

  const api = { T, P, FULL_R, CORE_R, CORE_COST, SHORT, SURE_SCORE, SURE_LEAD, MASKS, COARSE, normalise, shrink, template, sampleInto, match, isSure, thumbOf, patchOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7FaceFine = api;
})(typeof self !== 'undefined' ? self : this);
