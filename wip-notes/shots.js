// Screenshots of every page for the redesign preview: node wip-notes/shots.js  (server on :8799)
const { chromium } = require('playwright');
const path = require('path');
const BASE = process.env.E7_BASE || 'http://localhost:8799/';
const OUT = process.env.SHOTS || path.join(__dirname, 'shots');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  const shot = (name) => p.screenshot({ path: path.join(OUT, name + '.jpg'), type: 'jpeg', quality: 82 });
  for (const f of ['index', 'rta', 'arena', 'gear', 'guild', 'pve', 'summon', 'live']) {
    await p.goto(BASE + f + '.html'); await p.waitForTimeout(500);
    console.log(f, 'theme ms:', await p.evaluate(() => window.E7Theme && Math.round(E7Theme.ms * 10) / 10));
    await shot(f + '-1300');
  }
  await p.setViewportSize({ width: 900, height: 900 });
  for (const f of ['index', 'rta']) { await p.goto(BASE + f + '.html'); await p.waitForTimeout(500); await shot(f + '-900'); }
  // the overlay over a mid-grey page: it must stay see-through
  await p.setViewportSize({ width: 1300, height: 900 });
  await p.setContent(`<body style="margin:0;background:#808080 repeating-linear-gradient(45deg, transparent 0 40px, rgba(255,255,255,.08) 40px 80px)"><iframe src="${BASE}overlay.html?desktop=1" style="border:0;width:1300px;height:900px" allowtransparency="true"></iframe></body>`);
  await p.waitForTimeout(600);
  const fr = p.frames()[1];
  await fr.evaluate(() => {
    const l = document.getElementById('layers');
    l.innerHTML = '<div class="ov" style="left:60px;top:80px"><div class="ov-card"><b>Sample card</b><div class="l">Speed 285 · fast opener</div><div class="l">Counter: example hero</div></div></div>'
      + '<div class="ov" style="left:650px;top:60px"><div class="ov-busy"><span class="spin"></span>Reading the draft…</div></div>'
      + '<div class="ov" style="left:400px;top:300px"><span class="ov-label">Label</span></div>';
  });
  console.log('overlay body bg:', await fr.evaluate(() => getComputedStyle(document.body).backgroundColor + ' | html: ' + getComputedStyle(document.documentElement).backgroundColor + ' | e7t: ' + document.documentElement.classList.contains('e7t')));
  await shot('overlay-over-grey');
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})();
