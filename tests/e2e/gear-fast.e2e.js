// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh  (needs internet: text reader)
// DEVLOG #149: the card for an opened item, at the watcher's real pace (a pass every quarter second), on the owner's
// real Inventory pictures:
//  1) a new item is read ONCE (10 to 12 lines of text, not twenty and more; how many depends on which text reader of
//     the pool gets which line, so the test says "one reading" up to 14) and its card is there well within 3 s
//  2) the next item clicked right after it: its own card (a ring whose panel looks like the boots before it was shown
//     as those boots), again one reading
//  3) an item read before: its card at once, no text read at all
//  4) the panel closed: the card goes
//  5) DEVLOG #151: an item window opened from a hero's equipment screen: one reading, and at once when read before
const __path = require('path');
const __fs = require('fs');
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const FX = __path.join(__dirname, '..', 'fixtures', 'screens');
const { chromium } = require('playwright');
const dataUrl = (f) => 'data:image/jpeg;base64,' + __fs.readFileSync(__path.join(FX, f)).toString('base64');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  const errs = [];
  const lv = await ctx.newPage();
  lv.on('pageerror', (e) => errs.push('live: ' + e.message));
  await lv.goto(BASE + 'live.html');
  await lv.evaluate(async () => {
    localStorage.removeItem('e7-gearscan-boxes');
    window.__ov = [];
    window.__times = [];
    const post = window.E7Overlay.post;
    window.E7Overlay.post = (layer, items) => (window.__ov.push({ layer, items, t: performance.now() }), post(layer, items));
    const clear = window.E7Overlay.clear;
    window.E7Overlay.clear = (layer) => (window.__ov.push({ layer, items: [], t: performance.now() }), clear(layer));
    // count the text readings
    window.__ocr = 0;
    const im = new Image();
    await new Promise((r) => { im.onload = r; im.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; });
    window.E7Vision._useSource(im);
    // (only the two item readers': the inventory's panel, and the window opened from a hero's screen)
    for (const r of window.E7Vision._readers.filter((q) => q.id === 'gear-item' || q.id === 'hero-gear-item')) {
      const read = r.read;
      r.read = (c) => read({ ...c, w: c.w, h: c.h, get source() { return c.source; }, ocr: (...a) => (window.__ocr++, c.ocr(...a)), freeze: () => { const f = c.freeze(); return { ...f, get source() { return f.source; }, ocr: (...a) => (window.__ocr++, f.ocr(...a)) }; } });
    }
  });
  const show = (file, want = (p) => p.items.length) =>
    lv.evaluate(async ([url, want]) => {
      const im = new Image();
      await new Promise((r) => { im.onload = r; im.src = url; });
      window.__ov = [];
      window.__ocr = 0;
      window.E7Vision._useSource(im);
      const t0 = performance.now();
      window.E7Vision._loop(true);
      const hit = () => window.__ov.find((p) => p.layer === 'gear' && (want === 'gone' ? !p.items.length : p.items.length));
      while (performance.now() - t0 < 15000 && !hit()) await new Promise((r) => setTimeout(r, 20));
      const ms = Math.round(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 700)); // (anything read after the card would show here)
      window.E7Vision._loop(false);
      const c = hit();
      return { card: c ? (c.items[0] ? c.items[0].title : 'gone') : null, ms, readings: window.__ocr, note: window.E7Vision._readers.find((q) => q.id === 'gear-item').note };
    }, [dataUrl(file), want === 'gone' ? 'gone' : 'card']);
  const line = (r, max = 3000) => `${r.card} · within ${max / 1000} s: ${r.ms < max} · ${r.readings === 0 ? 'no text read' : r.readings <= 14 ? 'one reading' : `text readings: ${r.readings}`} · ${r.note}`;
  await show('gear-weapon-wide.jpg'); // (the first reading starts the text readers: not timed)
  console.log('1) a new item (boots):', line(await show('gear-boots-wide.jpg')));
  console.log('2) the next one right after (a ring that looks like them):', line(await show('gear-ring-wide.jpg')));
  console.log('3) the boots again (read before):', line(await show('gear-boots-wide.jpg'), 1000));
  const gone = await show('steam-rta-preban-select.png', 'gone');
  console.log('4) the panel closed:', gone.card, '· within 1.5 s:', gone.ms < 1500, '·', gone.note);
  // 5) DEVLOG #151: the same for an item window opened from a hero's equipment screen
  const win = (file) =>
    lv.evaluate(async (url) => {
      const im = new Image();
      await new Promise((r) => { im.onload = r; im.src = url; });
      window.__ocr = 0;
      let ev = null;
      const off = window.E7Bus.on('gear:item', (d) => (ev = ev || (d.from === 'hero-window' ? d : null)));
      window.E7Vision._useSource(im);
      const t0 = performance.now();
      window.E7Vision._loop(true);
      while (performance.now() - t0 < 15000 && !ev) await new Promise((r) => setTimeout(r, 20));
      const ms = Math.round(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 700));
      window.E7Vision._loop(false);
      off();
      if (window.__times) window.__times.push(ms);
      return { card: ev ? `${ev.item.gear} · ${ev.item.main.type} ${ev.item.main.value}` : null, ms, readings: window.__ocr, note: window.E7Vision._readers.find((q) => q.id === 'hero-gear-item').note };
    }, dataUrl(file));
  await win('hero-gear-popup-weapon-wide.jpg'); // (not timed: the first one of this kind)
  console.log('5) a hero\'s item window (necklace):', line(await win('hero-gear-popup-necklace-wide.jpg')));
  console.log('   the weapon window again (read before):', line(await win('hero-gear-popup-weapon-wide.jpg'), 1000));
  if (process.env.E7_TIMES) console.log('   (times, ms)', (await win('hero-gear-popup-necklace-wide.jpg')).ms, 'read before;', JSON.stringify(await lv.evaluate(() => window.__times)));
  console.log('errors:', errs);
  await b.close();
})();
