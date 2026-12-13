/*
 * Orbis Lens look: every decoration is drawn by this file when a page opens, there are no picture files.
 *   - the night sky behind a page: a nebula (layered value noise on a small canvas, stretched over the window)
 *     and, on top of it, stars, faint constellation lines and orbit rings as one SVG picture
 *   - gold filigree corners and a divider for cards and headings
 *   - the emblems of the modules (RTA, Arena, Guild War, PvE, Gear, Summon, Live), the groups and the brand
 * Everything is original geometry (stars, rings, blades, shields, crystals): no game art, no game logo.
 *
 * The pictures are handed to css/styles.css as custom properties on <html> (--e7-sky, --e7-ico-rta, ...) and
 * <html> gets the class "e7t"; the style sheet only decorates under that class, so overlay.html and vision.html
 * (which do not load this file) stay plain. Nothing here animates and nothing runs after the page has opened.
 *
 * Everything above "in the page" is pure (same seed -> same picture) and is unit tested in tests/theme.test.js.
 */
(function (root) {
  'use strict';

  // ---- seeded random ----
  function hash(str) {
    let h = 2166136261 >>> 0;
    const s = String(str);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  // mulberry32: small, fast, good enough for decoration
  function rng(seed) {
    let a = (typeof seed === 'number' ? seed : hash(seed)) >>> 0;
    const next = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.range = (lo, hi) => lo + (hi - lo) * next();
    next.int = (lo, hi) => Math.floor(next.range(lo, hi + 1));
    next.pick = (list) => list[Math.floor(next() * list.length)];
    return next;
  }

  // ---- noise (for the nebula) ----
  // value noise on a 64 x 64 lattice (it repeats beyond that), smooth interpolation; returns a function (x, y) -> 0..1
  function noise2(seed) {
    const r = rng(seed);
    const grid = new Float32Array(64 * 64);
    for (let i = 0; i < grid.length; i++) grid[i] = r();
    const at = (x, y) => grid[((y & 63) << 6) | (x & 63)];
    return (x, y) => {
      const x0 = Math.floor(x), y0 = Math.floor(y);
      let fx = x - x0, fy = y - y0;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
  }
  // layered noise, 0..1
  function fbm(noise, x, y, octaves) {
    let sum = 0, amp = 0.5, norm = 0;
    for (let o = 0; o < octaves; o++) { sum += amp * noise(x, y); norm += amp; x = x * 2 + 17.3; y = y * 2 + 9.1; amp *= 0.5; }
    return sum / norm;
  }
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

  // The nebula as RGBA bytes (w*h*4): deep night blue, indigo and violet clouds with a little teal and a warm
  // gold haze, darker towards the edges. Small on purpose (the page stretches it; clouds are soft anyway).
  function nebula(w, h, seed) {
    const n1 = noise2(hash('a' + seed)), n2 = noise2(hash('b' + seed)), n3 = noise2(hash('c' + seed));
    const r = rng(hash('n' + seed));
    const ox = r.range(0, 50), oy = r.range(0, 50), angle = r.range(-0.5, 0.5);
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const out = new Uint8ClampedArray(w * h * 4);
    const base = [7, 10, 26], indigo = [44, 50, 132], violet = [104, 60, 150], teal = [30, 110, 140], gold = [150, 112, 60];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const u = x / w, v = y / h;
        const px = (u * ca - v * sa) * 3.2 + ox, py = (u * sa + v * ca) * 2.2 + oy;
        // the clouds are bent by a second noise so they do not look like plain blobs
        const wx = n2(px * 0.9 + 3.1, py * 0.9), wy = n2(px * 0.9, py * 0.9 + 7.7);
        const cloud = fbm(n1, px + wx * 1.6, py + wy * 1.6, 4);
        const tint = n3(px * 0.6 + wy, py * 0.6 + wx);
        const dens = smooth(0.38, 0.74, cloud);
        const wisps = smooth(0.52, 0.82, cloud) * 0.6;
        const dx = u - 0.5, dy = v - 0.5;
        const vignette = 1 - smooth(0.25, 0.95, Math.sqrt(dx * dx * 1.1 + dy * dy * 1.6) * 1.35) * 0.75;
        const kV = smooth(0.45, 0.7, tint), kT = smooth(0.5, 0.25, tint), kG = smooth(0.72, 0.9, tint) * wisps;
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          let col = indigo[c] + (violet[c] - indigo[c]) * kV;
          col += (teal[c] - col) * kT * 0.55;
          col += (gold[c] - col) * kG * 0.5;
          const lit = (dens * 0.62 + wisps * 0.42) * vignette;
          // a grain of +-1 keeps the dark gradients from showing steps once the picture is stretched
          out[i + c] = base[c] * (0.55 + 0.45 * vignette) + col * lit + (r() - 0.5) * 2.2;
        }
        out[i + 3] = 255;
      }
    }
    return out;
  }

  // ---- geometry ----
  const f1 = (v) => String(Math.round(v * 10) / 10);
  const pts = (list) => list.map((p, i) => (i ? 'L' : 'M') + f1(p[0]) + ' ' + f1(p[1])).join('') + 'Z';
  // points of a star with n tips (outer radius ro, inner ri), first tip up unless turned by rot (radians)
  function starPoints(cx, cy, ro, ri, n, rot) {
    const out = [];
    for (let i = 0; i < n * 2; i++) {
      const a = (rot || 0) - Math.PI / 2 + (i * Math.PI) / n, rad = i % 2 ? ri : ro;
      out.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
    }
    return out;
  }
  const starPath = (cx, cy, ro, ri, n, rot) => pts(starPoints(cx, cy, ro, ri, n, rot));
  function polygonPoints(cx, cy, rad, n, rot) {
    const out = [];
    for (let i = 0; i < n; i++) { const a = (rot || 0) - Math.PI / 2 + (i * 2 * Math.PI) / n; out.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]); }
    return out;
  }
  // short strokes around a circle (a dial), as one path
  function ticksPath(cx, cy, r1, r2, n, rot) {
    let d = '';
    for (let i = 0; i < n; i++) {
      const a = (rot || 0) + (i * 2 * Math.PI) / n, c = Math.cos(a), s = Math.sin(a);
      d += 'M' + f1(cx + r1 * c) + ' ' + f1(cy + r1 * s) + 'L' + f1(cx + r2 * c) + ' ' + f1(cy + r2 * s);
    }
    return d;
  }
  // a curl that winds inwards: the filigree of the corners and the divider
  function spiralPath(cx, cy, r0, turns, startAngle, dir) {
    const steps = Math.max(8, Math.round(turns * 18));
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, a = startAngle + (dir || 1) * t * turns * 2 * Math.PI, rad = r0 * (1 - t * 0.86);
      d += (i ? 'L' : 'M') + f1(cx + rad * Math.cos(a)) + ' ' + f1(cy + rad * Math.sin(a));
    }
    return d;
  }

  // ---- the sky: stars, constellations, orbit rings ----
  function starField(seed, w, h, count) {
    const r = rng(hash('s' + seed));
    const out = [];
    for (let i = 0; i < count; i++) {
      const m = r();                                   // most stars are faint, few are bright
      out.push({ x: r.range(0, w), y: r.range(0, h), size: m > 0.97 ? 3 : m > 0.86 ? 2 : m > 0.55 ? 1 : 0 });
    }
    return out;
  }
  // a few made-up constellations: each a chain of stars that never jumps far, with now and then a branch
  function constellations(seed, w, h, count) {
    const r = rng(hash('k' + seed));
    const out = [];
    const cols = Math.ceil(Math.sqrt(count * (w / h))), rows = Math.ceil(count / cols);
    const cells = [];
    for (let i = 0; i < cols * rows; i++) cells.push(i);
    for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = cells[i]; cells[i] = cells[j]; cells[j] = t; }
    for (let k = 0; k < count; k++) {
      const cw = w / cols, ch = h / rows, cx = (cells[k] % cols) * cw, cy = Math.floor(cells[k] / cols) * ch;
      const n = r.int(4, 7), stars = [], lines = [];
      let x = cx + r.range(0.25, 0.75) * cw, y = cy + r.range(0.25, 0.75) * ch, dir = r.range(0, Math.PI * 2);
      const step = Math.min(cw, ch) * 0.24;
      for (let i = 0; i < n; i++) {
        stars.push([x, y]);
        if (i) lines.push([i - 1, i]);
        dir += r.range(-1.1, 1.1);
        const len = step * r.range(0.6, 1.2);
        x = Math.min(cx + cw * 0.94, Math.max(cx + cw * 0.06, x + Math.cos(dir) * len));
        y = Math.min(cy + ch * 0.94, Math.max(cy + ch * 0.06, y + Math.sin(dir) * len));
      }
      if (n > 4 && r() < 0.7) {                        // a side branch from a star in the middle
        const from = r.int(1, n - 2), a = r.range(0, Math.PI * 2), len = step * r.range(0.5, 0.9);
        stars.push([stars[from][0] + Math.cos(a) * len, stars[from][1] + Math.sin(a) * len]);
        lines.push([from, stars.length - 1]);
      }
      out.push({ stars, lines });
    }
    return out;
  }
  const GOLD = '#d9b25c', GOLD_HI = '#fbe7ae', GOLD_LO = '#8f6a2a';
  const ELEMENT = { fire: '#ff6a3d', ice: '#58b8ff', earth: '#69c060', light: '#f3d36b', dark: '#b07cff' };

  function skySVG(seed, w, h) {
    w = w || 1600; h = h || 1000;
    const r = rng(hash('o' + seed));
    const stars = starField(seed, w, h, 300);
    const bySize = ['', '', '', ''];
    let sparks = '';
    for (const s of stars) {
      if (s.size === 3) sparks += starPath(s.x, s.y, 5.5, 1, 4, 0);
      else bySize[s.size] += 'M' + f1(s.x) + ' ' + f1(s.y) + 'h.01';
    }
    let svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 " + w + ' ' + h + "' preserveAspectRatio='xMidYMid slice'>";
    // orbit rings: big tilted ellipses around a point off to one side, one of them dashed, with a small "planet"
    const ox = r.range(0.62, 0.9) * w, oy = r.range(0.05, 0.35) * h, tilt = r.range(-28, -8);
    svg += "<g fill='none' stroke='" + GOLD + "' transform='rotate(" + f1(tilt) + ' ' + f1(ox) + ' ' + f1(oy) + ")'>";
    [0.24, 0.36, 0.52].forEach((k, i) => {
      const rx = k * w, ry = rx * 0.34;
      svg += "<ellipse cx='" + f1(ox) + "' cy='" + f1(oy) + "' rx='" + f1(rx) + "' ry='" + f1(ry) + "' stroke-width='" + (i === 1 ? 0.8 : 1.1) + "' stroke-opacity='" + (0.2 - i * 0.045) + "'" + (i === 1 ? " stroke-dasharray='2 9'" : '') + '/>';
      const a = r.range(1.9, 4.2);
      svg += "<circle cx='" + f1(ox + rx * Math.cos(a)) + "' cy='" + f1(oy + ry * Math.sin(a)) + "' r='" + (3.4 - i * 0.7) + "' fill='" + GOLD_HI + "' fill-opacity='.5' stroke='none'/>";
    });
    svg += "<path d='" + ticksPath(ox, oy, 0.1 * w, 0.1 * w + 7, 48, 0) + "' stroke-width='1' stroke-opacity='.2'/>";
    svg += "<circle cx='" + f1(ox) + "' cy='" + f1(oy) + "' r='" + f1(0.1 * w - 5) + "' stroke-width='.8' stroke-opacity='.16'/></g>";
    // a second dial, low on the other side
    const dx = r.range(0.04, 0.2) * w, dy = r.range(0.78, 0.98) * h, dr = 0.13 * w;
    svg += "<g fill='none' stroke='" + GOLD + "'><circle cx='" + f1(dx) + "' cy='" + f1(dy) + "' r='" + f1(dr) + "' stroke-width='1' stroke-opacity='.14'/>";
    svg += "<circle cx='" + f1(dx) + "' cy='" + f1(dy) + "' r='" + f1(dr * 0.72) + "' stroke-width='.8' stroke-opacity='.1' stroke-dasharray='1 7'/>";
    svg += "<path d='" + ticksPath(dx, dy, dr + 4, dr + 12, 72, 0) + "' stroke-width='1' stroke-opacity='.14'/>";
    svg += "<path d='" + starPath(dx, dy, dr * 0.72, dr * 0.1, 8, 0) + "' stroke-width='.8' stroke-opacity='.09'/></g>";
    // stars: one path per brightness (a zero-length round stroke is a dot)
    const look = [[1.1, 0.4, '#aab4e8'], [1.6, 0.6, '#d5dbff'], [2.4, 0.85, '#ffffff']];
    look.forEach((l, i) => { if (bySize[i]) svg += "<path d='" + bySize[i] + "' fill='none' stroke='" + l[2] + "' stroke-linecap='round' stroke-width='" + l[0] + "' stroke-opacity='" + l[1] + "'/>"; });
    if (sparks) svg += "<path d='" + sparks + "' fill='#fff6dc' fill-opacity='.8'/>";
    // constellations
    let lines = '', dots = '', rings = '';
    for (const c of constellations(seed, w, h, 6)) {
      for (const l of c.lines) lines += 'M' + f1(c.stars[l[0]][0]) + ' ' + f1(c.stars[l[0]][1]) + 'L' + f1(c.stars[l[1]][0]) + ' ' + f1(c.stars[l[1]][1]);
      c.stars.forEach((s, i) => { dots += 'M' + f1(s[0]) + ' ' + f1(s[1]) + 'h.01'; if (i === 0) rings += starPath(s[0], s[1], 7, 1.4, 4, 0); });
    }
    svg += "<path d='" + lines + "' fill='none' stroke='" + GOLD_HI + "' stroke-width='.8' stroke-opacity='.22'/>";
    svg += "<path d='" + dots + "' fill='none' stroke='" + GOLD_HI + "' stroke-linecap='round' stroke-width='3.2' stroke-opacity='.75'/>";
    svg += "<path d='" + rings + "' fill='" + GOLD_HI + "' fill-opacity='.8'/>";
    return svg + '</svg>';
  }

  // ---- gold trim ----
  const GOLD_DEF = "<linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='" + GOLD_HI + "'/><stop offset='.5' stop-color='" + GOLD + "'/><stop offset='1' stop-color='" + GOLD_LO + "'/></linearGradient>";
  // a filigree corner, 44 x 44; which: 'tl' | 'tr' | 'bl' | 'br'; small: without the curls (for small sizes)
  function cornerSVG(which, small) {
    const flip = { tl: '', tr: "transform='translate(44 0) scale(-1 1)'", bl: "transform='translate(0 44) scale(1 -1)'", br: "transform='translate(44 44) scale(-1 -1)'" }[which || 'tl'];
    let g = "<path d='M1 40V7Q1 1 7 1H40' stroke-width='1.3'/>";                       // the outer line
    g += "<path d='M5.5 24V9Q5.5 5.5 9 5.5H24' stroke-width='.8' stroke-opacity='.6'/>"; // the inner line (double border)
    if (small) g = "<path d='M2 40V8Q2 2 8 2H40' stroke-width='2'/><path d='M9 26V9H26' stroke-width='1.4' stroke-opacity='.55'/><path d='" + starPath(15.5, 15.5, 5.6, 1.6, 4, 0) + "' fill='url(#g)' stroke='none'/>";
    else {
      g += "<path d='" + spiralPath(16.5, 12.5, 5.6, 1.35, Math.PI / 2, -1) + "' stroke-width='1'/>";
      g += "<path d='" + spiralPath(12.5, 16.5, 5.6, 1.35, 0, 1) + "' stroke-width='1'/>";
      g += "<path d='" + starPath(8.6, 8.6, 3.6, 1.1, 4, 0) + "' fill='url(#g)' stroke='none'/>";
    }
    g += "<path d='" + pts(polygonPoints(40, 1, 1.5, 4, 0)) + pts(polygonPoints(1, 40, 1.5, 4, 0)) + "' fill='" + GOLD + "' stroke='none'/>";
    return "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 44 44' width='44' height='44'><defs>" + GOLD_DEF + "</defs><g fill='none' stroke='url(#g)' stroke-linecap='round' " + flip + '>' + g + '</g></svg>';
  }
  // a divider ornament, 220 x 16: a star between two curls, lines fading out to both sides
  function dividerSVG() {
    let g = "<path d='M0 8H84M136 8H220' stroke='url(#f)' stroke-width='1'/>";
    g += "<path d='" + spiralPath(92, 8, 4.6, 1.3, Math.PI, 1) + spiralPath(128, 8, 4.6, 1.3, 0, -1) + "' stroke='" + GOLD + "' stroke-width='1' fill='none' stroke-linecap='round'/>";
    g += "<path d='" + starPath(110, 8, 7.5, 2, 4, 0) + "' fill='url(#g)'/>";
    g += "<path d='" + pts(polygonPoints(100, 8, 1.6, 4, 0)) + pts(polygonPoints(120, 8, 1.6, 4, 0)) + "' fill='" + GOLD + "'/>";
    return "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 220 16' width='220' height='16'><defs>" + GOLD_DEF
      + "<linearGradient id='f' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='" + GOLD + "' stop-opacity='0'/><stop offset='.38' stop-color='" + GOLD + "'/><stop offset='.62' stop-color='" + GOLD + "'/><stop offset='1' stop-color='" + GOLD + "' stop-opacity='0'/></linearGradient></defs>" + g + '</svg>';
  }

  // ---- emblems (64 x 64) ----
  // a blade pointing up through the middle of the emblem, turned by deg
  function blade(deg, len) {
    const top = 32 - (len || 24);
    return "<g transform='rotate(" + deg + " 32 32)'><path d='M32 " + top + 'L34.4 ' + (top + 6) + 'V40H29.6V' + (top + 6) + "Z' fill='url(#g)'/>"
      + "<path d='M32 " + (top + 5) + "V39' stroke='#3a2a0c' stroke-opacity='.55' stroke-width='.7'/>"
      + "<rect x='25' y='40' width='14' height='2.8' rx='1.2' fill='url(#g)'/><rect x='30.7' y='42.8' width='2.6' height='7' fill='" + GOLD_LO + "'/><circle cx='32' cy='51.6' r='2.3' fill='url(#g)'/></g>";
  }
  const GLYPH = {
    // RTA: two crossed blades under a star
    rta: (c) => blade(-40) + blade(40) + "<path d='" + starPath(32, 13.5, 6.5, 1.9, 4, 0) + "' fill='" + c + "'/>",
    // Arena: a shield with a star
    arena: (c) => "<path d='M32 9L50 15V31C50 42 41.5 49.5 32 54C22.5 49.5 14 42 14 31V15Z' fill='" + c + "' fill-opacity='.16' stroke='url(#g)' stroke-width='2.4' stroke-linejoin='round'/>"
      + "<path d='M32 14.5L45.5 19V31C45.5 39.5 39 45 32 48.6C25 45 18.5 39.5 18.5 31V19Z' fill='none' stroke='" + GOLD + "' stroke-opacity='.55' stroke-width='.8'/>"
      + "<path d='" + starPath(32, 30, 11, 3.2, 4, 0) + "' fill='url(#g)'/><path d='" + starPath(32, 30, 5.4, 1.8, 4, Math.PI / 4) + "' fill='" + c + "'/>",
    // Guild War: a tower with a banner
    guild: (c) => "<path d='M21 52V27H17.5V18H23V22H28.5V18H35.5V22H41V18H46.5V27H43V52Z' fill='" + GOLD + "' fill-opacity='.14' stroke='url(#g)' stroke-width='2.2' stroke-linejoin='round'/>"
      + "<path d='M28 52V43A4 4 0 0 1 36 43V52' fill='#0b1026' stroke='" + GOLD + "' stroke-width='1.2'/><path d='M21 31.5H43' stroke='" + GOLD + "' stroke-opacity='.6' stroke-width='.9'/>"
      + "<path d='M32 18V6.5' stroke='url(#g)' stroke-width='1.6' stroke-linecap='round'/><path d='M32.8 7L43 10.2L32.8 13.6Z' fill='" + c + "'/>",
    // PvE: a compass rose
    pve: (c) => "<circle cx='32' cy='32' r='19.5' fill='none' stroke='url(#g)' stroke-width='1.8'/><path d='" + ticksPath(32, 32, 15.2, 17.6, 24, 0) + "' stroke='" + GOLD + "' stroke-opacity='.7' stroke-width='.8'/>"
      + "<path d='" + starPath(32, 32, 13.5, 3.6, 4, Math.PI / 4) + "' fill='" + GOLD_LO + "'/><path d='" + starPath(32, 32, 23.5, 4.2, 4, 0) + "' fill='url(#g)'/>"
      + "<circle cx='32' cy='32' r='3.4' fill='" + c + "' stroke='#0b1026' stroke-width='.8'/>",
    // Gear: a cut crystal in a setting
    gear: (c) => {
      const o = polygonPoints(32, 32, 19, 6, 0), i = polygonPoints(32, 32, 9.5, 6, 0);
      let facets = '';
      for (let k = 0; k < 6; k++) facets += 'M' + f1(o[k][0]) + ' ' + f1(o[k][1]) + 'L' + f1(i[k][0]) + ' ' + f1(i[k][1]);
      return "<path d='" + ticksPath(32, 32, 22.5, 25, 12, Math.PI / 12) + "' stroke='" + GOLD + "' stroke-width='1.6' stroke-linecap='round'/>"
        + "<path d='" + pts(o) + "' fill='" + c + "' fill-opacity='.2' stroke='url(#g)' stroke-width='2.2' stroke-linejoin='round'/>"
        + "<path d='" + pts(i) + "' fill='" + c + "' fill-opacity='.75' stroke='" + GOLD_HI + "' stroke-width='.9'/><path d='" + facets + "' stroke='" + GOLD + "' stroke-width='.9'/>"
        + "<path d='M27.5 29L32 24.5' stroke='#fff' stroke-opacity='.8' stroke-width='1.2' stroke-linecap='round'/>";
    },
    // Summon: a star inside a summoning ring
    summon: (c) => {
      let small = '';
      for (const p of polygonPoints(32, 32, 20.5, 6, Math.PI / 6)) small += starPath(p[0], p[1], 3, 1, 4, 0);
      return "<circle cx='32' cy='32' r='20.5' fill='none' stroke='" + GOLD + "' stroke-opacity='.7' stroke-width='.9' stroke-dasharray='1.5 2.5'/>"
        + "<circle cx='32' cy='32' r='14.5' fill='" + c + "' fill-opacity='.22' stroke='url(#g)' stroke-width='1.6'/>"
        + "<path d='" + starPath(32, 32, 17.5, 3.6, 4, 0) + "' fill='url(#g)'/><path d='" + starPath(32, 32, 8, 2.4, 4, Math.PI / 4) + "' fill='" + c + "'/>"
        + "<path d='" + small + "' fill='" + GOLD_HI + "'/>";
    },
    // Live: an eye that watches, with a star for a pupil
    live: (c) => "<path d='M8 32Q32 10.5 56 32Q32 53.5 8 32Z' fill='" + c + "' fill-opacity='.1' stroke='url(#g)' stroke-width='2.2' stroke-linejoin='round'/>"
      + "<circle cx='32' cy='32' r='9.6' fill='#0b1026' stroke='url(#g)' stroke-width='1.8'/><path d='" + starPath(32, 32, 7.4, 2.2, 4, 0) + "' fill='" + c + "'/>"
      + "<path d='M32 14.5V8.5M21 17.5L18 12.5M43 17.5L46 12.5' stroke='" + GOLD + "' stroke-width='1.5' stroke-linecap='round'/>",
    // the brand: a lens with an orbit around it
    brand: (c) => "<ellipse cx='32' cy='32' rx='27' ry='9.5' transform='rotate(-24 32 32)' fill='none' stroke='" + GOLD + "' stroke-width='1.3' stroke-opacity='.85'/>"
      + "<circle cx='32' cy='32' r='14.5' fill='#0d1330' stroke='url(#g)' stroke-width='3'/><circle cx='32' cy='32' r='10.6' fill='none' stroke='" + GOLD + "' stroke-opacity='.5' stroke-width='.7'/>"
      + "<path d='" + starPath(32, 32, 9.5, 2.5, 4, 0) + "' fill='" + c + "'/><circle cx='56.4' cy='20.6' r='2.6' fill='" + GOLD_HI + "'/>",
    // the groups
    pvp: () => blade(-42, 26) + blade(42, 26),
    both: (c) => "<circle cx='32' cy='32' r='21' fill='none' stroke='url(#g)' stroke-width='2.6'/><path d='" + starPath(32, 32, 19, 4.6, 4, 0) + "' fill='url(#g)'/><path d='" + starPath(32, 32, 9, 2.6, 4, Math.PI / 4) + "' fill='" + c + "'/>",
  };
  const EMBLEM_COLOR = { rta: ELEMENT.fire, arena: ELEMENT.ice, guild: ELEMENT.earth, pve: ELEMENT.earth, gear: ELEMENT.ice, summon: ELEMENT.dark, live: ELEMENT.light, brand: GOLD_HI, pvp: ELEMENT.fire, both: ELEMENT.light };
  const EMBLEMS = Object.keys(EMBLEM_COLOR);
  // opts.plain: only the sign (for small sizes); otherwise the sign sits on a dark medallion with a gold rim
  function emblemSVG(name, opts) {
    const glyph = GLYPH[name];
    if (!glyph) return '';
    const plain = opts && opts.plain;
    let s = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' width='64' height='64'><defs>" + GOLD_DEF
      + "<radialGradient id='b' cx='.5' cy='.38' r='.7'><stop offset='0' stop-color='#2b3676'/><stop offset='1' stop-color='#090d22'/></radialGradient></defs>";
    if (!plain) {
      s += "<circle cx='32' cy='32' r='30.4' fill='url(#b)' stroke='url(#g)' stroke-width='1.8'/><circle cx='32' cy='32' r='27.4' fill='none' stroke='" + GOLD + "' stroke-opacity='.4' stroke-width='.7'/>";
      s += "<g transform='translate(32 32) scale(.8) translate(-32 -32)'>" + glyph(EMBLEM_COLOR[name]) + '</g>';
    } else s += glyph(EMBLEM_COLOR[name]);
    return s + '</svg>';
  }

  const dataURL = (svg) => 'data:image/svg+xml,' + svg.replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/"/g, "'");
  // every page has its own sky; the name of the page picks it
  const pageSeed = (path) => (String(path || '').split(/[?#]/)[0].split('/').pop() || 'index.html').replace(/\.html$/, '') || 'index';

  const api = { hash, rng, noise2, fbm, nebula, starPoints, starPath, polygonPoints, ticksPath, spiralPath, starField, constellations, skySVG, cornerSVG, dividerSVG, emblemSVG, dataURL, pageSeed, EMBLEMS, ELEMENT };

  // ---- in the page ----
  const NEB_W = 160, NEB_H = 100, CACHE = 'e7-theme-nebula-2:';
  function nebulaURL(doc, seed) {
    let store = null;
    try { store = root.sessionStorage; const hit = store && store.getItem(CACHE + seed); if (hit) return hit; } catch (e) { store = null; }
    const cv = doc.createElement('canvas');
    cv.width = NEB_W; cv.height = NEB_H;
    const g = cv.getContext('2d');
    if (!g) return '';
    const img = g.createImageData(NEB_W, NEB_H);
    img.data.set(nebula(NEB_W, NEB_H, seed));
    g.putImageData(img, 0, 0);
    const url = cv.toDataURL('image/png');   // PNG: JPEG blocks show once it is stretched
    try { if (store) store.setItem(CACHE + seed, url); } catch (e) { /* full or blocked: draw it again next time */ }
    return url;
  }
  function apply(doc) {
    doc = doc || root.document;
    const el = doc.documentElement, t0 = root.performance ? root.performance.now() : 0;
    const seed = pageSeed(root.location && root.location.pathname);
    const set = (k, v) => el.style.setProperty(k, 'url("' + v + '")');
    const neb = nebulaURL(doc, seed);
    if (neb) set('--e7-nebula', neb);
    set('--e7-sky', dataURL(skySVG(seed)));
    for (const c of ['tl', 'tr', 'bl', 'br']) { set('--e7-corner-' + c, dataURL(cornerSVG(c))); set('--e7-corner-s-' + c, dataURL(cornerSVG(c, true))); }
    set('--e7-divider', dataURL(dividerSVG()));
    for (const n of EMBLEMS) { set('--e7-ico-' + n, dataURL(emblemSVG(n))); set('--e7-glyph-' + n, dataURL(emblemSVG(n, { plain: true }))); }
    el.classList.add('e7t');
    api.ms = root.performance ? root.performance.now() - t0 : 0;
    return api.ms;
  }
  api.apply = apply;

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.E7Theme = api;
    if (root.document && root.document.documentElement) { try { apply(root.document); } catch (e) { /* the page works without its decoration */ } }
  }
})(typeof self !== 'undefined' ? self : this);
