// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh
// DEVLOG #144, Summon page "Secret Shop refresh": the card that sets up, starts and stops a run of the separate engine.
// The desktop app's side (E7Desktop.shop) is played here by a stand-in that speaks the engine's lines.
//  1) in a browser: the card says it is for the desktop app; nothing can be started
//  2) desktop, engine not there: Download → installed; Start stays locked until a test run passed AND the risk is ticked
//  3) a wrong setting never starts anything; the estimate for a budget
//  4) a real run: counters from the engine's reports, the end, the history; a run stopped by me; an engine that gives up
//  5) everything kept after a reload; a run that ended while the page was closed is still recorded
const __path = require('path');
const OUT = process.env.E7_OUT || __path.join(__dirname, 'out');
require('fs').mkdirSync(OUT, { recursive: true });
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const { chromium } = require('playwright');

// the stand-in for E7Desktop.shop: runs js/shopbot.js' own reducer over scripted engine lines
const fakeDesktop = () => {
  const cbs = [];
  const mem = JSON.parse(sessionStorage.getItem('fake-shop') || '{"installed":false,"last":null}');
  const keep = () => sessionStorage.setItem('fake-shop', JSON.stringify({ installed: st.installed, last: st.last }));
  const st = { supported: true, installed: mem.installed, verified: mem.installed, missing: [], version: '0.3.0', folder: 'C:/shop/engine-0.3.0', installing: null, run: null, last: mem.last, error: '' };
  const snap = () => JSON.parse(JSON.stringify(st));
  const tell = () => { keep(); cbs.forEach((cb) => cb(snap())); };
  let timer = null;
  let calls = [];
  const feed = (line) => {
    const SB = window.E7ShopBot;
    st.run = SB.reduce(st.run, typeof line === 'string' ? SB.parseLine(line) : line);
    if (st.run.phase === 'done') { st.last = st.run; st.run = null; clearInterval(timer); }
    tell();
  };
  window.__shopCalls = calls;
  window.__shopFail = '';
  window.E7Desktop = {
    shop: {
      status: async () => snap(),
      install: async () => {
        st.installing = { phase: 'download', got: 40 * 1048576, total: 107 * 1048576 };
        tell();
        await new Promise((r) => setTimeout(r, 150));
        st.installing = null; st.installed = true; st.verified = true;
        tell();
        return snap();
      },
      remove: async () => { st.installed = false; st.verified = false; tell(); return snap(); },
      open: async () => '',
      start: async (settings, opts) => {
        calls.push({ settings, dryRun: !!(opts && opts.dryRun) });
        if (window.__shopFail) throw new Error("Error invoking remote method 'e7:shop': Error: " + window.__shopFail);
        const SB = window.E7ShopBot;
        st.run = SB.start(settings, { dryRun: !!(opts && opts.dryRun) });
        const script = opts && opts.dryRun
          ? ['E7GUI_STARTED', 'Dry run: Covenant bookmark recognized and its Buy button found; skipped.', 'E7GUI_MOUSE_STOPPED {"reason": "Dry run complete: home, shop, both pages and the Refresh button were recognized. Stopped before Refresh; nothing was spent."}', 'E7LENS_EXIT 0']
          : window.__shopScript || ['E7GUI_STARTED', 'Game window: 1920 x 1080', 'E7GUI_STATS {"refreshes": 1, "skystone_spent": 3, "covenant": 0, "mystic": 0, "friendship": 0}', 'E7GUI_STATS {"refreshes": 2, "skystone_spent": 6, "covenant": 1, "mystic": 0, "friendship": 0}', 'E7GUI_STATS {"refreshes": 3, "skystone_spent": 9, "covenant": 1, "mystic": 1, "friendship": 0}', 'E7LENS_EXIT 0'];
        let i = 0;
        timer = setInterval(() => { if (window.__shopHold && i >= window.__shopHold) return; if (i < script.length) feed(script[i++]); }, 40);
        tell();
        return snap();
      },
      stop: async () => { feed({ type: 'asked-stop' }); setTimeout(() => { feed('E7GUI_MOUSE_STOPPED {"reason": "Stopped by user."}'); feed('E7LENS_EXIT 0'); }, 60); return snap(); },
      onChanged: (cb) => cbs.push(cb),
    },
  };
};

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const txt = (p, q) => p.$eval(q, (e) => e.textContent.replace(/\s+/g, ' ').trim());
  const btn = (p) => p.evaluate(() => Object.fromEntries(['test', 'start', 'stop'].map((k) => [k, !document.getElementById('shop-' + k).disabled])));

  // 1) a browser
  let ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  let p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + 'summon.html');
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  console.log('1) in a browser:', await txt(p, '#shop-engine'), '· buttons usable:', JSON.stringify(await btn(p)));
  console.log('   the warning is there:', /account can be penalised or banned/.test(await txt(p, '.shop-warn')), '· the engine named with its licence:', /Blue Natto \(free software, GPL-3\.0\)/.test(await txt(p, '#shop-card')));
  await ctx.close();

  // 2) the desktop app
  ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  await ctx.addInitScript(fakeDesktop);
  p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(BASE + 'summon.html');
  await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await p.reload();
  console.log('2) desktop, no engine:', await txt(p, '#shop-engine'), '· buttons:', JSON.stringify(await btn(p)), '·', await txt(p, '#shop-msg'));
  await p.click('#shop-install');
  await p.waitForSelector('#shop-engine progress');
  console.log('   downloading:', await txt(p, '#shop-engine'));
  await p.waitForSelector('#shop-engine .ok');
  console.log('   then:', await txt(p, '#shop-engine'), '· buttons:', JSON.stringify(await btn(p)), '·', await txt(p, '#shop-msg'));
  await p.check('#shop-agree');
  console.log('   risk ticked, no test yet: Start usable', (await btn(p)).start);
  await p.uncheck('#shop-agree');
  await p.click('#shop-test');
  await p.waitForSelector('.shop-run.ended');
  console.log('   test run:', await txt(p, '.shop-head'), '· engine line:', await txt(p, '#shop-engine .ok'));
  console.log('   tested, risk not ticked: Start usable', (await btn(p)).start, '·', await txt(p, '#shop-msg'));
  await p.check('#shop-agree');
  console.log('   tested and ticked: Start usable', (await btn(p)).start, '·', await txt(p, '#shop-msg'));

  // 3) settings
  await p.fill('#shop-budget', '2');
  console.log('3) budget 2:', await txt(p, '#shop-estimate'), '· Start usable', (await btn(p)).start);
  await p.fill('#shop-budget', '3000');
  console.log('   budget 3000:', await txt(p, '#shop-estimate'));
  await p.fill('#shop-gold', '1000000');
  await p.uncheck('#shop-mystic');
  console.log('   bookmarks only, gold limit 1,000,000:', await txt(p, '#shop-estimate'));
  await p.fill('#shop-gold', '');
  await p.check('#shop-mystic');
  await p.fill('#shop-budget', '9');

  // 4) runs
  await p.evaluate(() => (window.__shopHold = 4)); // hold it in the middle to look
  await p.click('#shop-start');
  await p.waitForFunction(() => /2/.test((document.querySelector('.shop-tile .stat') || {}).textContent || ''));
  console.log('4) running:', await txt(p, '.shop-head'), '·', await txt(p, '.shop-tiles'), '· buttons:', JSON.stringify(await btn(p)), '· form locked:', await p.$eval('#shop-budget', (e) => e.disabled));
  await p.screenshot({ path: `${OUT}/summon-shop-running.png` });
  console.log('   asked for:', JSON.stringify(await p.evaluate(() => window.__shopCalls[window.__shopCalls.length - 1])));
  await p.evaluate(() => (window.__shopHold = 0));
  await p.waitForSelector('.shop-run.ended');
  console.log('   ended:', await txt(p, '.shop-head'), '·', await txt(p, '.shop-tiles'));
  console.log('   history:', await txt(p, '.shop-hist summary'));
  await p.fill('#shop-budget', '300');
  await p.evaluate(() => { window.__shopHold = 3; });
  await p.click('#shop-start');
  await p.waitForFunction(() => document.querySelector('.shop-run.live[data-phase="running"]'));
  await p.click('#shop-stop');
  await p.waitForSelector('.shop-run.ended');
  console.log('   stopped by me:', await txt(p, '.shop-head'), '· history:', await txt(p, '.shop-hist summary'));
  await p.evaluate(() => { window.__shopHold = 0; window.__shopScript = ['E7GUI_STARTED', 'E7GUI_MOUSE_STOPPED {"reason": "The shop was not recognised. No input sent."}', 'E7LENS_EXIT 0']; });
  await p.click('#shop-start');
  await p.waitForFunction(() => /not recognised/.test((document.querySelector('.shop-run.ended .shop-head') || {}).textContent || ''));
  console.log('   the engine gives up:', await txt(p, '.shop-head'), '· said in red:', !!(await p.$('.shop-run.ended .shop-head .bad')), '· not in the history:', await txt(p, '.shop-hist summary'));
  await p.evaluate(() => (window.__shopFail = 'A run is already going on.'));
  await p.click('#shop-start');
  await p.waitForFunction(() => /already going on/.test(document.querySelector('#shop-msg').textContent));
  console.log('   the app says no:', await txt(p, '#shop-msg'));
  await p.screenshot({ path: `${OUT}/summon-shop.png`, fullPage: false });
  await p.$eval('#shop-card', (e) => e.scrollIntoView());
  await p.screenshot({ path: `${OUT}/summon-shop-card.png` });

  // 5) after a reload; a run that ended while the page was away
  await p.reload();
  await p.waitForSelector('.shop-hist');
  console.log('5) after a reload: budget', await p.inputValue('#shop-budget'), '· ticked', await p.isChecked('#shop-agree'), '· Start usable', (await btn(p)).start, '· history:', await txt(p, '.shop-hist summary'));
  await p.evaluate(() => {
    const m = JSON.parse(sessionStorage.getItem('fake-shop'));
    const SB = window.E7ShopBot;
    let s = SB.start({ budget: 30 }, { now: Date.now() - 60000 });
    for (const l of ['E7GUI_STARTED', 'E7GUI_STATS {"refreshes": 10, "skystone_spent": 30, "covenant": 2, "mystic": 0, "friendship": 0}', 'E7LENS_EXIT 0']) s = SB.reduce(s, SB.parseLine(l), Date.now() - 30000);
    m.last = s;
    sessionStorage.setItem('fake-shop', JSON.stringify(m));
  });
  await p.reload();
  await p.waitForFunction(() => /3 runs/.test((document.querySelector('.shop-hist summary') || {}).textContent || ''));
  console.log('   a run that ended while the page was closed:', await txt(p, '.shop-hist summary'));
  await p.click('.shop-hist summary');
  console.log('   rows:', await p.$$eval('.shop-table tbody tr', (r) => r.length), '· kept in:', await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('e7-shop'))).sort().join(', ')));
  await p.click('#shop-clear');
  console.log('   history cleared: gone', !(await p.$('.shop-hist')), '· and stays gone after a reload:', await (async () => { await p.reload(); await p.waitForTimeout(300); return !(await p.$('.shop-hist')); })());
  console.log('errors:', errs);
  await b.close();
})();
