// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh
// Hero selector picture reader (js/selectorpic.js): the owner's phone screenshot of the "Special 5★ Covenant Hero
// Selector" popup (tests/fixtures/screens/selector-covenant-phone.jpg, 2354×1080).
//  1) the grid is found (3 columns, 3 whole rows + the cut 4th), the first icon is the picked one; every whole icon is
//     named by the game readers' matcher (js/faces.js + js/vision/icons.js; uses the internet for the hero icons)
//  2) the fine matcher (js/facefine.js) on the same icons: how many agree
//  3) other sizes: the same picture at 1280 and 900 wide and cropped to 16:9 names the same heroes
//  4) two scrolled pieces (rows 1-2 cut out, rows 2-4): merged by hero, each hero once, in order
// The page itself is not changed: the modules are added to summon.html by this test.
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  const errs = [];
  const g = await ctx.newPage();
  g.on('pageerror', (e) => errs.push(e.message));
  await g.goto(BASE + 'summon.html');
  for (const s of ['js/faces.js', 'js/sources/wide-portraits.js', 'js/sources/class-templates.js', 'js/sources/epic7db-icons.js', 'js/facefine.js', 'js/vision/icons.js', 'js/selectorpic.js']) await g.addScriptTag({ url: BASE + s });
  const out = await g.evaluate(async (file) => {
    const P = window.E7SelectorPic;
    const lines = [];
    const im = new Image();
    im.src = file;
    await im.decode();
    const full = P.canvasOf(im);
    const part = (x, y, w, h, scale = 1) => {
      const c = document.createElement('canvas');
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      const cx = c.getContext('2d', { willReadFrequently: true });
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(full, x, y, w, h, 0, 0, c.width, c.height);
      return c;
    };
    const names = (r) => r.icons.filter((i) => !i.cut).map((i) => `${i.name || '?'}${i.sure ? '' : '?'}`).join(', ');
    // 1)
    await window.E7Icons.load();
    const t0 = performance.now();
    const r = await P.read(full);
    const ms = performance.now() - t0;
    const g = r.grid;
    lines.push(`1) ${full.width}×${full.height}: ${r.icons.length} icons, ${r.icons.filter((i) => i.cut).length} cut; ${g.cols.length} columns × ${g.rows.length} rows, ring radius ${Math.round(g.r)}, step ${Math.round(g.pitchX)} × ${Math.round(g.pitchY)}; read ${ms < 2000 ? 'in under 2 s' : 'in over 2 s'} (icons loaded before)`);
    for (const i of r.icons) lines.push(`   row ${i.row + 1} col ${i.col + 1} [${i.x},${i.y} ${i.w}×${i.h}]${i.selected ? ' SELECTED' : ''}${i.cut ? ' cut' : ` ${i.name} (${i.code}) score ${i.score.toFixed(2)} lead ${i.lead.toFixed(2)} ${i.sure ? 'sure' : 'UNSURE'}; next: ${i.second ? i.second.name : '-'}`}`);
    // 2)
    await window.E7Icons.loadFine();
    const heroes = window.RTASources.allHeroes;
    const play = (c) => P.playable(c, heroes, window.RTARoster.normName);
    let agree = 0;
    let sure = 0;
    const whole = r.icons.filter((i) => !i.cut);
    for (const i of whole) {
      const k = window.E7FaceFine.match(window.E7FaceFine.patchOf(full, i), window.E7Icons.fine(), { group: play });
      if (k && k.best && play(k.best.code) === i.code) agree++;
      if (k && window.E7FaceFine.isSure(k)) sure++;
    }
    lines.push(`2) fine matcher: agrees on ${agree} of ${whole.length}, sure on ${sure}`);
    // 3)
    const codes = (q) => q.icons.filter((i) => !i.cut).map((i) => i.code).join(',');
    for (const [label, cv] of [['1280 wide', part(0, 0, full.width, full.height, 1280 / full.width)], ['900 wide', part(0, 0, full.width, full.height, 900 / full.width)], ['16:9 crop', part(217, 0, 1920, 1080)]]) {
      const q = await P.read(cv);
      lines.push(`3) ${label} (${cv.width}×${cv.height}): ${q ? `${q.icons.length} icons, ${q.icons.filter((i) => i.cut).length} cut, selected ${q.icons.filter((i) => i.selected).map((i) => i.name).join('+') || 'none'}, ${codes(q) === codes(r) ? `same heroes, ${q.icons.filter((i) => !i.cut && !i.sure).length} unsure` : `DIFFERENT: ${names(q)}`}` : 'no grid'}`);
    }
    // 4)
    const a = await P.read(part(1300, 140, 700, 440));
    const c = await P.read(part(1300, 400, 700, 460));
    const m = P.merge([a, c].map((q) => (q ? q.icons.filter((i) => !i.cut) : [])));
    lines.push(`4) piece A: ${a ? names(a) : 'no grid'} · piece B: ${c ? `${names(c)} (${c.icons.filter((i) => i.cut).length} cut)` : 'no grid'}`);
    lines.push(`4) merged: ${m.heroes.map((h) => `${h.name}${h.seen > 1 ? ` ×${h.seen}` : ''}${h.selected ? ' [selected]' : ''}`).join(', ')} · not read: ${m.unknown.length}`);
    return lines.join('\n');
  }, BASE + 'tests/fixtures/screens/selector-covenant-phone.jpg');
  console.log(out);
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})();
