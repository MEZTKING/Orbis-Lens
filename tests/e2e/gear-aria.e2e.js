// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh
// DEVLOG #146: Aria Importer's inventory file as the gear source (no Fribbels):
//  1) the Gear page imports it: items, heroes with gear, the source named; an item's details say where it is from
//  2) the RTA Helper's roster and speeds follow (shared store), and its own import button takes the file too
//  3) a gear.txt imported afterwards: the label goes back to Fribbels
//  4) the Aria box in a browser (no desktop app): how to get the file; with a stand-in desktop bridge: download,
//     start (its file becomes the one that is re-imported by itself), an error, remove
const path = require('path');
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const FX = path.join(__dirname, 'fixtures');
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  const errs = [];
  // (the RTA Helper opened once before: its store is there, so an import on the Gear page updates its roster too)
  const r = await ctx.newPage();
  r.on('pageerror', (e) => errs.push('rta: ' + e.message));
  const said = [];
  r.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  await r.goto(BASE + 'rta.html');
  await r.waitForTimeout(600);
  await r.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const g = await ctx.newPage();
  g.on('pageerror', (e) => errs.push('gear: ' + e.message));
  g.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.accept(); });
  await g.goto(BASE + 'gear.html');
  const txt = (p, q) => p.$eval(q, (e) => e.textContent.replace(/\s+/g, ' ').trim());
  await g.evaluate(() => window.GearApp.showTab('setup'));
  console.log('0) before:', await txt(g, '#gs-kind'), '·', await txt(g, '#gs-src'), '· Aria box:', (await txt(g, '#aria-state')).slice(0, 120));
  await g.setInputFiles('#gs-file', path.join(FX, 'aria-inventory.json'));
  await g.waitForTimeout(500);
  await g.evaluate(() => window.GearApp.showTab('setup'));
  console.log('1) imported:', await txt(g, '#gs-kind'), '·', await txt(g, '#gs-src'));
  console.log('   store:', JSON.stringify(await g.evaluate(() => { const s = window.GearStore.load(); const u = Object.values(s.units); return { kind: s.fileKind, items: s.items.length, worn: s.items.filter((x) => x.equipped).length, withUnit: s.items.filter((x) => x.unit).length, codes: s.items.filter((x) => x.design).length, units: u.length, artifacts: u.filter((x) => x.artifact).length, ee: u.filter((x) => x.ee).length, imprints: u.filter((x) => x.imprint).length }; })));
  await g.evaluate(() => { window.GearApp.showTab('items'); document.querySelector('[data-item]').click(); });
  await g.waitForTimeout(300);
  console.log('   an item:', (await txt(g, '#gs-detail .gd-head')).slice(0, 90));
  // 2) the RTA Helper
  await r.reload();
  await r.waitForTimeout(600);
  console.log('2) RTA Helper roster:', JSON.stringify(await r.evaluate(() => { const f = JSON.parse(localStorage.getItem('rta-helper-v2')).fribbels; return { via: f.via, heroes: f.heroes.length, builds: Object.keys(f.builds).length, geared: Object.values(f.builds).filter((x) => x.items.length === 6).length, file: f.fileName }; })));
  await r.evaluate(() => localStorage.removeItem('rta-gear-v1'));
  await r.setInputFiles('#fribbels-file', path.join(FX, 'aria-inventory.json'));
  await r.waitForTimeout(500);
  console.log('   its own import button:', said[0], '· gear store:', JSON.stringify(await r.evaluate(() => { const s = JSON.parse(localStorage.getItem('rta-gear-v1')); return { kind: s.fileKind, items: s.items.length, worn: s.items.filter((x) => x.equipped).length }; })));
  // 3) back to a gear.txt
  await g.reload();
  await g.setInputFiles('#gs-file', path.join(FX, 'gear3.txt'));
  await g.waitForTimeout(500);
  await g.evaluate(() => window.GearApp.showTab('setup'));
  console.log('3) a gear.txt after it:', await txt(g, '#gs-kind'), '·', (await txt(g, '#gs-src')).slice(0, 60), '· units kept:', await g.evaluate(() => Object.keys(window.GearStore.load().units).length));
  // 4) the desktop bridge (a stand-in)
  const d = await ctx.newPage();
  d.on('pageerror', (e) => errs.push('desktop: ' + e.message));
  await d.addInitScript(() => {
    const st = { supported: true, tool: { name: 'Aria Importer', version: '0.1.7' }, present: false, installing: null, error: '', exportFile: null };
    let gf = { path: null, suggest: null };
    const subs = [];
    const gsubs = [];
    const tell = () => subs.forEach((f) => f({ ...st }));
    window.__calls = [];
    window.E7Desktop = {
      aria: {
        status: async () => ({ ...st }),
        install: async () => { window.__calls.push('install'); st.installing = { got: 9437184, total: 18468864 }; tell(); await new Promise((r) => setTimeout(r, 250)); st.installing = null; st.present = true; return { ...st }; },
        start: async () => { window.__calls.push('start'); if (window.__failStart) st.error = 'Windows could not start it: blocked'; return { ...st }; },
        remove: async () => { window.__calls.push('remove'); st.present = false; st.error = ''; return { ...st }; },
        page: async () => {},
        onChanged: (f) => subs.push(f),
      },
      gearFile: {
        info: async () => gf,
        choose: async () => gf,
        useAutosave: async () => gf,
        useAria: async () => { window.__calls.push('useAria'); gf = { path: 'C:\\Users\\me\\Documents\\AriaInventory\\aria-inventory.json', name: 'aria-inventory.json', missing: true, aria: true }; return gf; },
        stop: async () => { gf = { path: null, suggest: null }; return gf; },
        read: async () => null,
        onChanged: (f) => gsubs.push(f),
      },
    };
  });
  await d.goto(BASE + 'gear.html');
  await d.evaluate(() => window.GearApp.showTab('setup'));
  await d.waitForTimeout(300);
  const vis = (id) => d.$eval(id, (e) => !e.classList.contains('hidden'));
  console.log('4) desktop, not downloaded:', await txt(d, '#aria-state'), '· buttons:', JSON.stringify({ get: await vis('#aria-get'), start: await vis('#aria-start') }), '· re-import:', await txt(d, '#gf-state'));
  const done = d.click('#aria-get');
  await d.waitForTimeout(120);
  console.log('   downloading:', await txt(d, '#aria-state'));
  await done;
  await d.waitForTimeout(350);
  console.log('   then:', await txt(d, '#aria-state'), '· buttons:', JSON.stringify({ get: await vis('#aria-get'), start: await vis('#aria-start'), remove: await vis('#aria-remove') }));
  await d.click('#aria-start');
  await d.waitForTimeout(300);
  console.log('   started:', JSON.stringify(await d.evaluate(() => window.__calls)), '· re-import:', await txt(d, '#gf-state'), '· "Use Aria Importer\'s file" still offered:', await vis('#gf-aria'));
  await d.evaluate(() => (window.__failStart = true));
  await d.click('#aria-start');
  await d.waitForTimeout(200);
  console.log('   Windows says no:', await txt(d, '#aria-state'));
  await d.click('#aria-remove');
  await d.waitForTimeout(200);
  console.log('   removed:', await txt(d, '#aria-state'));
  console.log('errors:', errs);
  await b.close();
})();
