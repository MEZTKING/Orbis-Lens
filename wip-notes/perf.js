// How long the decoration takes when a page opens: node wip-notes/perf.js  (server on :8799)
const { chromium } = require('playwright');
const BASE = process.env.E7_BASE || 'http://localhost:8799/';
(async () => {
  const b = await chromium.launch();
  const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const cold = [], warm = [];
  for (let i = 0; i < 8; i++) {
    const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } });
    const p = await ctx.newPage();
    for (const f of ['index', 'rta', 'gear']) { await p.goto(BASE + f + '.html'); cold.push(await p.evaluate(() => E7Theme.ms)); }
    for (const f of ['index', 'rta', 'gear']) { await p.goto(BASE + f + '.html'); warm.push(await p.evaluate(() => E7Theme.ms)); }
    await ctx.close();
  }
  const r = (v) => Math.round(v * 10) / 10;
  console.log('first visit of a page (nebula drawn): median', r(med(cold)), 'ms, worst', r(Math.max(...cold)), 'ms');
  console.log('later visits in the same session (nebula from sessionStorage): median', r(med(warm)), 'ms, worst', r(Math.max(...warm)), 'ms');
  const p = await b.newPage();
  await p.goto(BASE + 'index.html');
  console.log('sizes:', await p.evaluate(() => { const s = document.documentElement.style; let n = 0; for (const k of s) n += s.getPropertyValue(k).length; return 'all pictures together ' + Math.round(n / 1024) + ' KB of text, nebula ' + Math.round(s.getPropertyValue('--e7-nebula').length / 1024) + ' KB, sky ' + Math.round(s.getPropertyValue('--e7-sky').length / 1024) + ' KB'; }));
  await b.close();
})();
