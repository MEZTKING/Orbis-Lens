// Unit tests for the pure part of js/theme.js: the seeded random, the geometry and the generated pictures
// (the same seed must always give the same picture, and the pictures must stay small and self-contained).
const test = require('node:test');
const assert = require('node:assert');
const T = require('../js/theme.js');

test('the seeded random repeats for a seed and stays between 0 and 1', () => {
  const a = T.rng('rta'), b = T.rng('rta'), c = T.rng('gear');
  const A = [], B = [], C = [];
  for (let i = 0; i < 200; i++) { A.push(a()); B.push(b()); C.push(c()); }
  assert.deepStrictEqual(A, B);
  assert.notDeepStrictEqual(A, C);
  assert.ok(A.every((v) => v >= 0 && v < 1));
  const mean = A.reduce((s, v) => s + v, 0) / A.length;
  assert.ok(mean > 0.4 && mean < 0.6, 'spread evenly: ' + mean);
  const r = T.rng(7);
  for (let i = 0; i < 100; i++) { const v = r.int(2, 5); assert.ok(Number.isInteger(v) && v >= 2 && v <= 5); const f = r.range(-1, 1); assert.ok(f >= -1 && f < 1); }
  assert.ok(['x', 'y'].includes(r.pick(['x', 'y'])));
  assert.strictEqual(T.hash('abc'), T.hash('abc'));
  assert.notStrictEqual(T.hash('abc'), T.hash('abd'));
});

test('noise is smooth, repeatable and within 0..1', () => {
  const n = T.noise2(5), m = T.noise2(5);
  for (let i = 0; i < 300; i++) {
    const x = i * 0.137, y = i * 0.071, v = n(x, y);
    assert.ok(v >= 0 && v <= 1);
    assert.strictEqual(v, m(x, y));
    assert.ok(Math.abs(v - n(x + 0.01, y)) < 0.05, 'no jumps between neighbours');
    const f = T.fbm(n, x, y, 4);
    assert.ok(f >= 0 && f <= 1);
  }
  assert.strictEqual(n(3, 4), n(3 + 64, 4 + 64), 'it repeats every 64 cells, so it never runs out');
});

test('the nebula: right size, opaque, dark night colours, the same for the same page', () => {
  const a = T.nebula(40, 25, 'index'), b = T.nebula(40, 25, 'index'), c = T.nebula(40, 25, 'rta');
  assert.strictEqual(a.length, 40 * 25 * 4);
  assert.deepStrictEqual(Array.from(a), Array.from(b));
  assert.notDeepStrictEqual(Array.from(a), Array.from(c));
  let sum = 0, max = 0, blue = 0, red = 0;
  for (let i = 0; i < a.length; i += 4) { assert.strictEqual(a[i + 3], 255); const l = (a[i] + a[i + 1] + a[i + 2]) / 3; sum += l; max = Math.max(max, l); blue += a[i + 2]; red += a[i]; }
  assert.ok(sum / (a.length / 4) < 60, 'dark on average, text stays readable on it');
  assert.ok(max < 170, 'no bright patches');
  assert.ok(blue > red, 'blue / indigo, not red');
});

test('star and polygon geometry', () => {
  const s = T.starPoints(0, 0, 10, 4, 5, 0);
  assert.strictEqual(s.length, 10);
  assert.ok(Math.abs(s[0][0]) < 1e-9 && Math.abs(s[0][1] + 10) < 1e-9, 'the first tip points up');
  s.forEach((p, i) => assert.ok(Math.abs(Math.hypot(p[0], p[1]) - (i % 2 ? 4 : 10)) < 1e-9));
  const hex = T.polygonPoints(5, 5, 2, 6, 0);
  assert.strictEqual(hex.length, 6);
  hex.forEach((p) => assert.ok(Math.abs(Math.hypot(p[0] - 5, p[1] - 5) - 2) < 1e-9));
  assert.match(T.starPath(32, 32, 10, 3, 4, 0), /^M32 22L[\d. -]+(L[\d. -]+){6}Z$/);
  assert.strictEqual((T.ticksPath(0, 0, 5, 7, 12, 0).match(/M/g) || []).length, 12);
  const sp = T.spiralPath(0, 0, 10, 1.5, 0, 1);
  assert.match(sp, /^M10 0L/);
  const last = sp.split('L').pop().split(' ').map(Number);
  assert.ok(Math.hypot(last[0], last[1]) < 2, 'the curl winds inwards');
});

test('stars and constellations stay inside the picture and repeat for a seed', () => {
  const stars = T.starField('pve', 1600, 1000, 300);
  assert.strictEqual(stars.length, 300);
  assert.ok(stars.every((s) => s.x >= 0 && s.x <= 1600 && s.y >= 0 && s.y <= 1000 && s.size >= 0 && s.size <= 3));
  assert.ok(stars.filter((s) => s.size === 0).length > stars.filter((s) => s.size === 3).length * 5, 'mostly faint stars');
  assert.deepStrictEqual(stars, T.starField('pve', 1600, 1000, 300));
  const cons = T.constellations('pve', 1600, 1000, 6);
  assert.strictEqual(cons.length, 6);
  for (const c of cons) {
    assert.ok(c.stars.length >= 4 && c.stars.length <= 8);
    assert.strictEqual(c.lines.length, c.stars.length - 1, 'a tree: every star is joined, no loops');
    for (const l of c.lines) assert.ok(l[0] >= 0 && l[1] < c.stars.length && l[0] !== l[1]);
    for (const s of c.stars) assert.ok(s[0] > -120 && s[0] < 1720 && s[1] > -120 && s[1] < 1120);
  }
  assert.deepStrictEqual(cons, T.constellations('pve', 1600, 1000, 6));
});

test('the generated pictures are small, self-contained SVG', () => {
  const sky = T.skySVG('index');
  assert.strictEqual(sky, T.skySVG('index'));
  assert.notStrictEqual(sky, T.skySVG('rta'));
  assert.ok(sky.length < 30000, 'sky: ' + sky.length);
  const all = [sky, T.dividerSVG()];
  for (const c of ['tl', 'tr', 'bl', 'br']) { all.push(T.cornerSVG(c), T.cornerSVG(c, true)); }
  assert.deepStrictEqual(T.EMBLEMS, ['rta', 'arena', 'guild', 'pve', 'gear', 'summon', 'live', 'brand', 'pvp', 'both']);
  for (const n of T.EMBLEMS) { all.push(T.emblemSVG(n), T.emblemSVG(n, { plain: true })); assert.ok(T.emblemSVG(n).length < 4000); assert.notStrictEqual(T.emblemSVG(n), T.emblemSVG(n, { plain: true })); }
  assert.strictEqual(T.emblemSVG('nothing'), '');
  for (const svg of all) {
    assert.match(svg, /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg' viewBox='0 0 \d+ \d+'/);
    assert.match(svg, /<\/svg>$/);
    assert.ok(!/NaN|undefined|Infinity/.test(svg), 'no broken numbers');
    assert.ok(!/<image|<text|<script|href=|"/.test(svg), 'only shapes: no pictures, text, links or scripts');
    assert.strictEqual((svg.match(/<g[ >]/g) || []).length, (svg.match(/<\/g>/g) || []).length);
    const url = T.dataURL(svg);
    assert.match(url, /^data:image\/svg\+xml,%3Csvg/);
    assert.ok(!/[#<>"]/.test(url.slice(19)), 'safe inside url("...")');
  }
  assert.notStrictEqual(T.cornerSVG('tl'), T.cornerSVG('br'));
});

test('every page gets its own sky', () => {
  assert.strictEqual(T.pageSeed('/web/rta.html'), 'rta');
  assert.strictEqual(T.pageSeed('C:/x/web/guild.html?a=1#war'), 'guild');
  assert.strictEqual(T.pageSeed('/'), 'index');
  assert.strictEqual(T.pageSeed(''), 'index');
  assert.strictEqual(T.pageSeed(undefined), 'index');
});
