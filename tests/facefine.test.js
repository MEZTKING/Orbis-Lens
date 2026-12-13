// Fine icon matcher for tier-list pictures (js/facefine.js): templates, sliding / zooming match, the "sure" rule.
// The owner's real pictures are read in the browser test tests/e2e/gear-tierpic.e2e.js; here: made-up pictures.
const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/facefine.js');

// a made-up round "hero picture": a few soft coloured blobs inside a circle, black outside. value(u, v) for u, v in -1..1
function picture(seed) {
  let s = seed * 7919 + 13;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const blobs = [];
  for (let i = 0; i < 9; i++) blobs.push({ x: rnd() * 1.6 - 0.8, y: rnd() * 1.6 - 0.8, r: 0.15 + rnd() * 0.35, c: [rnd() * 255, rnd() * 255, rnd() * 255] });
  const base = [60 + rnd() * 120, 60 + rnd() * 120, 60 + rnd() * 120];
  return (u, v) => {
    if (u * u + v * v > 1) return [0, 0, 0];
    const c = base.slice();
    for (const b of blobs) {
      const w = Math.exp(-((u - b.x) ** 2 + (v - b.y) ** 2) / (b.r * b.r));
      for (let k = 0; k < 3; k++) c[k] = c[k] * (1 - w) + b.c[k] * w;
    }
    return c;
  };
}
// side×side RGBA of a picture drawn with its centre at (cx, cy) and half size h (pixels), 3×3 samples per pixel
function draw(pic, side, cx, cy, h, background = [20, 22, 30]) {
  const px = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const acc = [0, 0, 0];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const u = (x + (i + 0.5) / 3 - cx) / h;
      const v = (y + (j + 0.5) / 3 - cy) / h;
      const c = u * u + v * v > 1 ? background : pic(u, v);
      for (let k = 0; k < 3; k++) acc[k] += c[k] / 9;
    }
    const o = (y * side + x) * 4;
    px[o] = acc[0];
    px[o + 1] = acc[1];
    px[o + 2] = acc[2];
    px[o + 3] = 255;
  }
  return px;
}
const PICS = Array.from({ length: 30 }, (_, i) => picture(i + 1));
const TEMPLATES = PICS.map((p, i) => ({ code: `c${1000 + i}`, source: 'test', fine: F.template(draw(p, F.T, F.T / 2, F.T / 2, F.T / 2, [0, 0, 0])) }));
// the icon box is the middle half of the patch: centre P/2, half size P/4
const patch = (pic, { k = 1, dx = 0, dy = 0, cut = 1 } = {}) => {
  const half = F.P / 4;
  // cut < 1: the list shows only the middle of the picture inside its circle (zoomed in)
  const zoomed = cut < 1 ? (u, v) => pic(u * cut, v * cut) : pic;
  return draw(zoomed, F.P, F.P / 2 + dx * half, F.P / 2 + dy * half, k * half);
};

test('template: four unit-length, zero-mean vectors', () => {
  const t = TEMPLATES[0].fine;
  for (const key of ['full', 'core', 'cfull', 'ccore']) {
    let ss = 0;
    const m = [0, 0, 0];
    t[key].forEach((v, i) => {
      ss += v * v;
      m[i % 3] += v;
    });
    assert.ok(Math.abs(ss - 1) < 1e-4, key);
    assert.ok(m.every((x) => Math.abs(x) < 1e-3), key);
  }
  assert.strictEqual(t.full.length, F.MASKS.full.length * 3);
  assert.ok(F.MASKS.core.length < F.MASKS.full.length);
});

test('the same picture, exactly in the box: found, near 1, sure', () => {
  const r = F.match(patch(PICS[4]), TEMPLATES);
  assert.strictEqual(r.best.code, 'c1004');
  assert.ok(r.best.score > 0.97, String(r.best.score));
  assert.ok(F.isSure(r));
  assert.strictEqual(r.ranked[0], r.best);
  assert.ok(Math.abs(r.lead - (r.best.score - r.second.score)) < 1e-9);
});

test('box off by a quarter and the icon smaller or bigger than the box: still found and sure, place reported', () => {
  for (const [i, o] of [[7, { k: 0.78, dx: 0.24, dy: -0.2 }], [12, { k: 1.08, dx: -0.22, dy: 0.25 }], [20, { k: 0.9, dx: -0.3, dy: -0.3 }]]) {
    const r = F.match(patch(PICS[i], o), TEMPLATES);
    assert.strictEqual(r.best.code, `c${1000 + i}`);
    assert.ok(r.best.score > 0.95, `${i}: ${r.best.score}`);
    assert.ok(F.isSure(r), `${i}: lead ${r.lead}`);
    assert.ok(Math.abs(r.best.k - o.k) < 0.05 && Math.abs(r.best.dx - o.dx) < 0.05 && Math.abs(r.best.dy - o.dy) < 0.05, JSON.stringify(r.best));
  }
});

test('a list that zoomed in on the face (shows the middle of the picture): found through the core', () => {
  const r = F.match(patch(PICS[9], { cut: 0.75 }), TEMPLATES);
  assert.strictEqual(r.best.code, 'c1009');
  assert.strictEqual(r.best.kind, 'core');
  assert.ok(r.best.k > 1.2, String(r.best.k));
  assert.ok(r.best.score > 0.93, String(r.best.score));
  assert.ok(F.isSure(r));
});

test('a picture that is not among the templates: an answer, but never sure', () => {
  for (let i = 0; i < 30; i++) {
    const r = F.match(patch(PICS[i], { k: 0.95 }), TEMPLATES.filter((_, j) => j !== i));
    assert.ok(r.best && r.best.code !== `c${1000 + i}`);
    assert.ok(!F.isSure(r), `${i}: ${r.best.score} / ${r.lead}`);
  }
});

test('an empty slot (flat colour): empty, not sure', () => {
  const r = F.match(new Uint8Array(F.P * F.P * 4).fill(40), TEMPLATES);
  assert.strictEqual(r.empty, true);
  assert.strictEqual(r.best, null);
  assert.ok(!F.isSure(r));
});

test('group: two codes with the same picture are one hero (story copies), the lead is to the next HERO', () => {
  const twin = TEMPLATES.concat([{ code: 'c0004', source: 'test', fine: TEMPLATES[4].fine }]);
  const apart = F.match(patch(PICS[4]), twin);
  assert.ok(apart.lead < 0.01 && !F.isSure(apart));
  const one = F.match(patch(PICS[4]), twin, { group: (c) => (c === 'c0004' ? 'c1004' : c) });
  assert.ok(['c1004', 'c0004'].includes(one.best.code));
  assert.ok(F.isSure(one));
  assert.ok(one.ranked.filter((x) => ['c1004', 'c0004'].includes(x.code)).length === 1);
});

test('several pictures of one hero: the best one counts, its source is reported', () => {
  const two = TEMPLATES.concat([{ code: 'c1003', source: 'other art', fine: F.template(draw(picture(99), F.T, F.T / 2, F.T / 2, F.T / 2, [0, 0, 0])) }]);
  const r = F.match(patch(picture(99)), two);
  assert.strictEqual(r.best.code, 'c1003');
  assert.strictEqual(r.best.source, 'other art');
  assert.strictEqual(F.match(patch(PICS[3]), two).best.source, 'test');
});

test('isSure: needs a high score AND a clear lead', () => {
  const r = (score, lead) => ({ empty: false, best: { code: 'a', score }, second: { code: 'b', score: score - lead }, lead });
  assert.ok(F.isSure(r(0.97, 0.1)));
  assert.ok(!F.isSure(r(0.97, 0.02)), 'two heroes that look the same');
  assert.ok(!F.isSure(r(0.9, 0.3)), 'another picture of a look-alike');
  assert.ok(!F.isSure(null) && !F.isSure({ empty: true, best: null, lead: 0 }));
  assert.ok(F.SURE_SCORE >= 0.92 && F.SURE_LEAD >= 0.05);
});

test('fast enough: one icon against 900 templates', () => {
  const many = [];
  for (let i = 0; i < 900; i++) many.push(TEMPLATES[i % 30]);
  const p = patch(PICS[2], { k: 0.9, dx: 0.1 });
  F.match(p, many);
  const t0 = Date.now();
  F.match(p, many);
  assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
});
