// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh
// DEVLOG #154, the Cards page: E7gear's profile card gallery shown in the page, and their card program downloaded and
// started through the desktop app (played here by a stand-in for E7Desktop.pcard). Their site is answered by a
// stand-in page here, so nothing is fetched from it.
//  1) app bar and home card; in a browser: the program part says it is for the desktop app
//  2) the gallery: nothing loaded until the button; shown in a walled-off frame; hidden again; "each time" kept
//  3) desktop: Download/Start locked until the risk is ticked; download → Start, cards folder, remove
const __path = require('path');
const OUT = process.env.E7_OUT || __path.join(__dirname, 'out');
require('fs').mkdirSync(OUT, { recursive: true });
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const { chromium } = require('playwright');

const fakeDesktop = () => {
  const cbs = [];
  const st = { supported: true, tool: {}, present: sessionStorage.getItem('fake-pc') === '1', version: '', installing: null, error: '' };
  const snap = () => JSON.parse(JSON.stringify({ ...st, version: st.present ? '2026.12.19.2' : '' }));
  const tell = () => cbs.forEach((cb) => cb(snap()));
  window.__pcCalls = [];
  const call = (n) => window.__pcCalls.push(n);
  window.E7Desktop = {
    pcard: {
      status: async () => snap(),
      install: async () => {
        call('install');
        st.installing = { got: 5 * 1048576, total: 19799878 };
        tell();
        await new Promise((r) => setTimeout(r, 200));
        st.installing = null;
        st.present = true;
        sessionStorage.setItem('fake-pc', '1');
        return snap();
      },
      start: async () => (call('start'), snap()),
      cards: async () => (call('cards'), snap()),
      remove: async () => {
        call('remove');
        st.present = false;
        sessionStorage.removeItem('fake-pc');
        return snap();
      },
      page: async () => call('page'),
      site: async () => call('site'),
      onChanged: (cb) => cbs.push(cb),
    },
  };
};

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  let gallery = 0;
  await ctx.route('https://e7gear.github.io/**', (r) => {
    gallery++;
    r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Profile Card Gallery</title><h1 id="g">stand-in gallery</h1><script>let p="no";try{p=String(parent.document.title)}catch(e){p="walled off"}document.body.dataset.p=p</script>' });
  });
  let p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + 'index.html');
  console.log('1) app bar:', await p.evaluate(() => [...document.querySelectorAll('.modules .modgroup')].map((g) => `${g.querySelector('.modgroup-k').textContent}: ${[...g.querySelectorAll('a')].map((a) => a.textContent).join(', ')}`).join(' | ')));
  console.log('   home card:', await p.evaluate(() => [...document.querySelectorAll('.modcard')].filter((a) => a.getAttribute('href') === 'cards.html').map((a) => a.textContent.replace(/\s+/g, ' ').trim()).join('')));
  await p.goto(BASE + 'cards.html');
  console.log('   active:', await p.$eval('.mod.active', (a) => a.textContent), '· program part:', await p.textContent('#pc-status'));
  console.log('   buttons locked in a browser:', await p.evaluate(() => ['#pc-install', '#pc-start', '#pc-cards'].map((s) => document.querySelector(s).disabled).join(',')));

  console.log('2) gallery before the button: frames', await p.$$eval('iframe', (f) => f.length), '· fetched', gallery);
  await p.click('#pc-show');
  const frame = await (await p.waitForSelector('iframe.pc-frame')).contentFrame();
  await frame.waitForSelector('#g');
  console.log('   shown:', await frame.textContent('#g'), '· fetched', gallery, '· sandbox:', await p.$eval('iframe.pc-frame', (f) => f.getAttribute('sandbox')), '· it sees this page:', await frame.evaluate(() => document.body.dataset.p));
  await p.click('#pc-hide');
  console.log('   hidden: frames', await p.$$eval('iframe', (f) => f.length));
  await p.check('#pc-auto');
  await p.reload();
  await p.waitForSelector('iframe.pc-frame');
  console.log('   "each time" ticked → shown after a reload:', await p.$$eval('iframe', (f) => f.length), '· fetched', gallery);
  await p.uncheck('#pc-auto');
  await p.click('#pc-hide');

  await p.addInitScript(fakeDesktop);
  await p.reload();
  await p.waitForFunction(() => /Not on this PC yet/.test(document.querySelector('#pc-status').textContent));
  const btns = () => p.evaluate(() => ['#pc-install', '#pc-start', '#pc-cards', '#pc-remove'].map((s) => { const e = document.querySelector(s); return `${s.slice(4)}:${e.hidden ? 'hidden' : e.disabled ? 'locked' : 'on'}`; }).join(' '));
  console.log('3) desktop, not there:', await p.textContent('#pc-status'), '·', await btns(), '· gallery after the reload: frames', await p.$$eval('iframe', (f) => f.length));
  await p.check('#pc-agree');
  console.log('   risk ticked:', await btns());
  await p.click('#pc-install');
  await p.waitForFunction(() => /On this PC/.test(document.querySelector('#pc-status').textContent));
  console.log('   downloaded:', await p.textContent('#pc-status'), '·', await btns());
  await p.click('#pc-start');
  console.log('   started:', await p.textContent('#pc-msg'));
  await p.click('#pc-cards');
  await p.click('#pc-page');
  console.log('   calls:', await p.evaluate(() => window.__pcCalls.join(', ')));
  await p.reload();
  await p.waitForFunction(() => /On this PC/.test(document.querySelector('#pc-status').textContent));
  console.log('   after a reload: risk still ticked', await p.isChecked('#pc-agree'), '·', await btns());
  await p.uncheck('#pc-agree');
  console.log('   risk unticked:', await btns());
  p.once('dialog', (d) => d.dismiss());
  await p.click('#pc-remove');
  console.log('   remove, said no:', await p.textContent('#pc-status'));
  p.once('dialog', (d) => d.accept());
  await p.click('#pc-remove');
  await p.waitForFunction(() => /Not on this PC yet/.test(document.querySelector('#pc-status').textContent));
  console.log('   removed:', await p.textContent('#pc-status'), '· calls:', await p.evaluate(() => window.__pcCalls.join(', ')));
  await p.screenshot({ path: __path.join(OUT, 'cards.png'), fullPage: true });
  console.log('errors:', errs);
  await b.close();
})();
