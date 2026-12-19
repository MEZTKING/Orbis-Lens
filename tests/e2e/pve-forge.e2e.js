// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh  (needs internet: text reader)
// DEVLOG #152, the owner's pictures of Artena's Idle Forge (2000 × 1070):
//  1) each screen read: which screen, the numbers, where its buttons are, and the helper's next step from it
//  2) the reader stays quiet unless the forge helper asks (no 'forge:watch')
//  3) the card on the PvE page with a stand-in desktop clicker: a run from a full storage through selling, the upgrade
//     sheet (nothing affordable: back), the challenge and a window closed; each click is answered by the next picture
//  4) the card in a browser: Start locked (no desktop app), Test shows what it would click
const __path = require('path');
const __fs = require('fs');
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const FX = __path.join(__dirname, '..', 'fixtures', 'forge');
const { chromium } = require('playwright');
const dataUrl = (f) => 'data:image/jpeg;base64,' + __fs.readFileSync(__path.join(FX, f)).toString('base64');
const px = (a) => (a ? `${Math.round(a.fx * 2000)},${Math.round(a.fy * 1070)}` : '-');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  const errs = [];
  const lv = await ctx.newPage();
  lv.on('pageerror', (e) => errs.push(e.message));
  await lv.goto(BASE + 'live.html');
  const show = (file, watch) =>
    lv.evaluate(
      async ([url, watch]) => {
        const im = new Image();
        await new Promise((r) => { im.onload = r; im.src = url; });
        window.E7Vision._useSource(im);
        window.E7Bus.publish('forge:watch', { on: watch, ms: 30000 });
        let got = null;
        const off = window.E7Bus.on('forge:screen', (d) => (got = d));
        for (let i = 0; i < 3 && !got; i++) {
          await window.E7Vision.tick(true);
          await new Promise((r) => setTimeout(r, 50));
        }
        off();
        window.E7Bus.publish('forge:watch', { on: false });
        if (!got) return null;
        const F = window.E7ForgeBot;
        const st = F.start(F.check({}).settings, 0);
        const step = F.decide(st, { ...got, t: 1 }, 1).step;
        return { ...got, step };
      },
      [dataUrl(file), watch],
    );
  const quiet = await show('forge-main.jpg', false);
  console.log(`2) without the helper: ${quiet ? 'READ (wrong)' : 'nothing read'}`);
  for (const f of ['forge-main.jpg', 'forge-storage.jpg', 'forge-crafting-info.jpg', 'forge-upgrade.jpg', 'forge-promotion.jpg']) {
    const s = await show(f, true);
    if (s && s.kind === 'storage') s.step = await lv.evaluate((got) => { const F = window.E7ForgeBot; const st = F.start(F.check({}).settings, 0); return F.decide({ ...st, want: 'sell' }, { ...got, t: 1 }, 1).step; }, s);
    if (!s) {
      console.log(`1) ${f}: nothing read`);
      continue;
    }
    const at = Object.entries(s.at).map(([k, v]) => `${k} ${px(v)}`).join(' · ');
    const nums = [
      s.silver != null && `silver ${s.silver}`,
      s.storage && `storage ${s.storage.n}/${s.storage.of}${s.full ? ' full' : ''}`,
      s.level && `level bar ${s.level.n}/${s.level.of}`,
      s.cond && `conditions ${s.cond.n}/${s.cond.of}`,
    ].filter(Boolean).join(' · ');
    console.log(`1) ${f}: ${s.kind}${nums ? ' · ' + nums : ''}`);
    console.log(`   at: ${at}`);
    if (process.env.E7_TEXTS) console.log("   texts: " + JSON.stringify(s.texts));
    if (s.cards) console.log('   cards: ' + s.cards.map((c) => `${c.name} ${c.cost}`).join(' | '));
    console.log(`   next: ${s.step.act}${s.step.what ? ' ' + s.step.what : ''}${s.step.fx != null ? ' at ' + px(s.step) : ''} (${s.step.why})`);
  }
  // 3) a run with a stand-in clicker
  const pv = await ctx.newPage();
  pv.on('pageerror', (e) => errs.push(e.message));
  await pv.addInitScript(() => {
    localStorage.setItem('e7-forge', JSON.stringify({ agreed: true, tested: 1, settings: { delay: 0.3, jitter: 0 } }));
    let cb = null;
    window.__clicks = [];
    window.__ack = {};
    window.E7Desktop = {
      forge: {
        status: async () => ({ phase: 'off' }),
        start: async (key) => {
          window.__key = key;
          setTimeout(() => cb && cb({ phase: 'ready' }), 50);
          return { phase: 'starting' };
        },
        act: (step) =>
          new Promise((resolve) => {
            const n = window.__clicks.push(step);
            const t = setInterval(() => {
              if (window.__ack[n]) {
                clearInterval(t);
                resolve({ ok: true, why: '' });
              }
            }, 20);
          }),
        stop: async () => {
          window.__stopped = true;
          setTimeout(() => cb && cb({ phase: 'off', why: 'stopped in Orbis Lens' }), 20);
          return { phase: 'off' };
        },
        onChanged: (f) => (cb = f),
      },
    };
  });
  await pv.goto(BASE + 'pve.html');
  const picture = (f) => lv.evaluate(async (url) => {
    const im = new Image();
    await new Promise((r) => { im.onload = r; im.src = url; });
    window.E7Vision._useSource(im);
  }, dataUrl(f));
  await picture('forge-main.jpg');
  await lv.evaluate(() => window.E7Vision._loop(true));
  await pv.click('#forge-start');
  // what each click leads to (by the order of the clicks)
  const NEXT = ['forge-storage.jpg', 'forge-storage.jpg', 'forge-upgrade.jpg', 'forge-promotion.jpg', 'forge-crafting-info.jpg', null];
  const clicks = [];
  const t0 = Date.now();
  while (clicks.length < NEXT.length && Date.now() - t0 < 120000) {
    const got = await pv.evaluate(() => window.__clicks.length);
    if (got > clicks.length) {
      const c = await pv.evaluate((i) => window.__clicks[i], clicks.length);
      clicks.push(c);
      const nx = NEXT[clicks.length - 1];
      if (nx) await picture(nx);
      await pv.evaluate((n) => (window.__ack[n] = true), clicks.length);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  // (each click lands up to 7 px from the button's middle on purpose, as the Secret Shop engine's random offset)
  const SPOTS = { storage: [1395, 929], 'dialog button': [1000, 935], 'Tap to close': [1000, 1033], 'Upgrade title': [1000, 429] };
  const spot = (c) => {
    const [x, y] = [c.fx * 2000, c.fy * 1070];
    const hit = Object.entries(SPOTS).find(([, [sx, sy]]) => Math.hypot(sx - x, sy - y) <= 16);
    return hit ? hit[0] : px(c);
  };
  console.log('3) clicks: ' + clicks.map((c) => `${c.button === 'right' ? 'right-click ' : ''}${spot(c)}`).join(' → '));
  const log = await pv.evaluate(() => [...document.querySelectorAll('#forge-run .shop-log div')].map((d) => d.textContent.replace(/^[\d:.]+\s*([AP]M)?\s*/i, '')).reverse());
  console.log('   log: ' + log.join(' | '));
  await pv.click('#forge-stop');
  await new Promise((r) => setTimeout(r, 200));
  console.log('   after Stop: ' + (await pv.evaluate(() => `${!!window.__stopped} · ${document.querySelector('#forge-run .shop-head').textContent} · tiles ${[...document.querySelectorAll('#forge-run .stat')].map((x) => x.textContent).join('/')}`)) + ' · stop key ' + (await pv.evaluate(() => window.__key)));
  await lv.evaluate(() => window.E7Vision._loop(false));
  // 4) a browser: no desktop app
  const br = await ctx.newPage();
  br.on('pageerror', (e) => errs.push(e.message));
  await br.addInitScript(() => localStorage.removeItem('e7-forge'));
  await br.goto(BASE + 'pve.html');
  await picture('forge-promotion.jpg');
  await lv.evaluate(() => window.E7Vision._loop(true));
  await br.click('#forge-test');
  await br.waitForFunction(() => /Would:/.test(document.querySelector('#forge-run').textContent), null, { timeout: 60000 }).catch(() => {});
  console.log('4) browser: Start ' + (await br.isDisabled('#forge-start') ? 'locked' : 'OPEN (wrong)') + ' · ' + (await br.textContent('#forge-msg')));
  console.log('   test: ' + (await br.evaluate(() => [...document.querySelectorAll('#forge-run > div')].slice(1).map((d) => d.textContent).join(' | '))));
  await lv.evaluate(() => window.E7Vision._loop(false));
  console.log('errors:', errs);
  await b.close();
})();
