// Unit tests for js/selectorpic.js: finding the icon grid of a hero selector popup in a screenshot, merging several
// screenshots. The owner's real screenshot (tests/fixtures/screens/selector-covenant-phone.jpg) is read in the browser
// test tests/e2e/selector-pic.e2e.js; here a popup is drawn: dark background, tan rings full of "face" detail, a white
// class symbol over the top left, star-coloured blobs over the bottom, a pale frame around the picked one.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/selectorpic.js');

const RING = [150, 127, 94];
function picture({ W = 1400, H = 640, r = 40, x0 = 900, y0 = 150, px = 105, py = 108, cols = 3, rows = 3, selected = null, clipTop = 0, clipBottom = H, extras = [], thick = 3 }) {
  const data = new Uint8ClampedArray(W * H * 4);
  const put = (x, y, c) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    data[i] = c[0];
    data[i + 1] = c[1];
    data[i + 2] = c[2];
    data[i + 3] = 255;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, [8 + ((x * 7 + y * 3) % 9), 16 + ((x + y) % 7), 28 + ((x * 3 + y) % 11)]);
  const icon = (cx, cy, rr, o = {}) => {
    const lo = o.clip ? clipTop : 0;
    const hi = o.clip ? clipBottom : H;
    const dot = (x, y, c) => {
      if (y >= lo && y < hi) put(x, y, c);
    };
    for (let y = cy - rr - 2; y <= cy + rr + 2; y++)
      for (let x = cx - rr - 2; x <= cx + rr + 2; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= rr - thick / 2) {
          const v = ((x >> 2) + (y >> 2)) % 2 ? 235 : 50; // a "face": blue / white checks
          dot(x, y, [v >> 1, v >> 1, v]);
        } else if (d <= rr + thick / 2) dot(x, y, RING);
      }
    if (o.plain) return;
    // class symbol (white) over the top left, stars over the bottom
    for (let y = cy - rr * 1.05; y <= cy - rr * 0.45; y++) for (let x = cx - rr * 1.1; x <= cx - rr * 0.5; x++) dot(Math.round(x), Math.round(y), [250, 250, 250]);
    for (let k = -2; k <= 2; k++)
      for (let y = cy + rr * 0.66; y <= cy + rr * 0.98; y++) for (let x = cx + k * rr * 0.3 - rr * 0.12; x <= cx + k * rr * 0.3 + rr * 0.12; x++) dot(Math.round(x), Math.round(y), [255, 170, 40]);
  };
  const frame = (cx, cy, rr) => {
    for (let t = -1.2 * rr; t <= 1.2 * rr; t++)
      for (let w = 0; w < 3; w++) {
        put(cx + t, cy - 1.2 * rr - w, [240, 239, 211]);
        put(cx + t, cy + 1.2 * rr + w, [240, 239, 211]);
        put(cx - 1.2 * rr - w, cy + t, [240, 239, 211]);
        put(cx + 1.2 * rr + w, cy + t, [240, 239, 211]);
      }
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      icon(x0 + i * px, y0 + j * py, r, { clip: true });
      if (selected && selected[0] === j && selected[1] === i) frame(x0 + i * px, y0 + j * py, r);
    }
  for (const e of extras) icon(e.x, e.y, e.r, { plain: true });
  return { width: W, height: H, data };
}

test('a 3 × 3 grid: every icon, its box, the picked one; a medal and a lone circle elsewhere are left out', () => {
  const img = picture({ selected: [1, 2], extras: [{ x: 300, y: 400, r: 26 }, { x: 500, y: 200, r: 40 }] });
  const t = P.find(img);
  assert.ok(t);
  assert.equal(t.icons.length, 9);
  assert.ok(t.icons.every((c) => !c.cut));
  assert.deepEqual(t.icons.map((c) => `${c.row}${c.col}`), ['00', '01', '02', '10', '11', '12', '20', '21', '22']);
  t.icons.forEach((c) => {
    assert.ok(Math.abs(c.cx - (900 + c.col * 105)) <= 2 && Math.abs(c.cy - (150 + c.row * 108)) <= 2, JSON.stringify(c));
    assert.ok(Math.abs(c.w - 80) <= 4 && c.w === c.h, `size ${c.w}`);
  });
  assert.deepEqual(t.icons.filter((c) => c.selected).map((c) => `${c.row}${c.col}`), ['12']);
  assert.ok(Math.abs(t.grid.pitchX - 105) <= 2 && Math.abs(t.grid.pitchY - 108) <= 2 && Math.abs(t.grid.r - 40) <= 2, JSON.stringify(t.grid));
  assert.equal(t.grid.cols.length, 3);
  assert.equal(t.grid.rows.length, 3);
});

test('the row cut by the scroll area is found and flagged, at the bottom and at the top', () => {
  // 4 rows drawn, the scroll area ends a little above the middle of the 4th
  const bottom = P.find(picture({ rows: 4, clipBottom: 150 + 3 * 108 - 6 }));
  assert.equal(bottom.icons.length, 12);
  assert.deepEqual(bottom.icons.map((c) => c.cut), [false, false, false, false, false, false, false, false, false, true, true, true]);
  // scrolled: the first row is cut from above (its stars still show), the last one from below, only the stars missing
  const both = P.find(picture({ rows: 4, clipTop: 150 - 5, clipBottom: 150 + 3 * 108 + 22 }));
  assert.equal(both.icons.length, 12);
  assert.deepEqual(both.icons.map((c) => c.cut), [true, true, true, false, false, false, false, false, false, true, true, true]);
  assert.deepEqual(both.icons.filter((c) => !c.cut).map((c) => c.row), [1, 1, 1, 2, 2, 2]);
  assert.ok(!both.icons.some((c) => c.selected));
});

test('other sizes: a small window, a large one, a picture cropped to the grid', () => {
  const small = P.find(picture({ W: 800, H: 366, r: 23, x0: 520, y0: 90, px: 60, py: 62, thick: 2, selected: [0, 0] }));
  assert.equal(small.icons.length, 9);
  assert.equal(small.icons.filter((c) => c.selected).length, 1);
  assert.ok(small.icons[0].selected);
  const large = P.find(picture({ W: 2600, H: 1200, r: 75, x0: 1700, y0: 300, px: 196, py: 200, thick: 5 }));
  assert.equal(large.icons.length, 9);
  assert.ok(Math.abs(large.grid.r - 75) <= 2);
  // icons a fifth of the picture's height across: the second try (cropped pictures)
  const crop = P.find(picture({ W: 420, H: 400, r: 40, x0: 100, y0: 90, px: 105, py: 108 }));
  assert.equal(crop.icons.length, 9);
});

test('nothing to find: an empty picture, a single ring, rings that do not line up', () => {
  assert.equal(P.find(picture({ cols: 0, rows: 0 })), null);
  assert.equal(P.find(picture({ cols: 1, rows: 1 })), null);
  assert.equal(P.find(picture({ cols: 0, rows: 0, extras: [{ x: 300, y: 200, r: 40 }, { x: 700, y: 420, r: 40 }] })), null);
  assert.equal(P.find({ width: 0, height: 0, data: [] }), null);
});

test('colours: the ring tan, the stars, the frame', () => {
  for (const c of [[149, 125, 97], [150, 128, 91], [153, 127, 94], [145, 124, 105]]) assert.ok(P.isRing(...c), c.join());
  for (const c of [[8, 17, 26], [255, 250, 240], [57, 98, 160], [240, 239, 211], [255, 170, 40]]) assert.ok(!P.isRing(...c), c.join());
  assert.ok(P.isStar(255, 170, 40) && !P.isStar(150, 127, 94) && !P.isStar(250, 250, 250));
  assert.ok(P.isFrame(240, 239, 211) && P.isFrame(216, 218, 197) && !P.isFrame(150, 127, 94) && !P.isFrame(9, 16, 22));
});

test('merge: several scrolled screenshots, each hero once, in order; the better reading wins', () => {
  const a = [{ code: 'c1', score: 0.9, sure: true, selected: true }, { code: 'c2', score: 0.7, sure: false }, { code: 'c3', score: 0.95, sure: true }];
  const b = [{ code: 'c2', score: 0.93, sure: true }, { code: 'c3', score: 0.9, sure: true }, { code: '', score: 0 }, { code: 'c4', score: 0.9, sure: true }];
  const m = P.merge([a, b]);
  assert.deepEqual(m.heroes.map((h) => h.code), ['c1', 'c2', 'c3', 'c4']);
  assert.deepEqual(m.heroes.map((h) => h.seen), [1, 2, 2, 1]);
  assert.equal(m.heroes[1].sure, true, 'the sure reading of the second screenshot replaces the unsure one');
  assert.equal(m.heroes[1].score, 0.93);
  assert.equal(m.heroes[2].score, 0.95);
  assert.equal(m.heroes[0].selected, true);
  assert.deepEqual(m.unknown.map((u) => `${u.shot}:${u.index}`), ['1:2']);
  // a screenshot from further up, pasted later: its new heroes go next to the ones they sit beside
  const c = [{ code: 'c0', score: 0.9, sure: true }, { code: 'c1', score: 0.9, sure: true }, { code: 'c1b', score: 0.9, sure: true }, { code: 'c2', score: 0.9, sure: true }];
  assert.deepEqual(P.merge([a, c]).heroes.map((h) => h.code), ['c0', 'c1', 'c1b', 'c2', 'c3']);
  assert.deepEqual(P.merge([a, [{ code: 'x1' }, { code: 'x2' }]]).heroes.map((h) => h.code), ['c1', 'c2', 'c3', 'x1', 'x2'], 'nothing in common: at the end');
  assert.deepEqual(P.merge([]).heroes, []);
});

test('playable: a story copy (c0…) means the playable hero of the same name', () => {
  const heroes = [{ code: 'c0002', name: 'Mercedes' }, { code: 'c1005', name: 'Mercedes' }, { code: 'c0900', name: 'Only A Story Hero' }, { code: 'c1015', name: 'Baal & Sezan' }];
  assert.equal(P.playable('c0002', heroes), 'c1005');
  assert.equal(P.playable('c1005', heroes), 'c1005');
  assert.equal(P.playable('c0900', heroes), 'c0900');
  assert.equal(P.playable('c9999', heroes), 'c9999');
});
