// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh
// DEVLOG #92 / #93 on tests/e2e/fixtures/gear-codes.txt (the owner's items of three heroes + 24 others, ids replaced):
//  1) auto-gear Eligos: damage, Speed set, speed 200+, from free items + his own, then from any hero; the builds meet
//     the minimum, the board shows six items, the stats compare with now, items from other heroes are named
//  2) "Save as a preset" makes a preset with those six; "Show the moves" lists the moves
//  4) gear the whole gearing list (DEVLOG #95): a remembered target, the order, no item used twice, presets for all
//  3) free up inventory space: spare items, what to extract (by slot and set, or least valuable first; ticks for what is
//     done, DEVLOG #100), locked apart, parking once a hero
//     is in "Heroes you don't gear"
const __path = require('path');
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const { chromium } = require('playwright');
const { autoAsk, ask } = require('./_ask.js');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  await autoAsk(ctx);
  const errs = [];
  const g = require('./reveal')(await ctx.newPage());
  g.on('pageerror', (e) => errs.push(e.message));
  await g.goto(BASE + 'gear.html');
  await g.evaluate(() => localStorage.clear());
  await g.reload();
  await g.waitForTimeout(400);
  await g.setInputFiles('#gs-file', __path.join(__dirname, 'fixtures', 'gear-codes.txt'));
  await g.waitForTimeout(600);
  // 1)
  const run = async (pool) => {
    await g.fill('#ag-hero', 'Eligos');
    await g.selectOption('#ag-goal', 'damage');
    await g.selectOption('#ag-set4', 'SpeedSet');
    await g.fill('#ag-spd', '200');
    await g.selectOption('#ag-pool', pool);
    await g.click('#ag-go');
    await g.waitForFunction(() => !/Searching/.test(document.querySelector('#ag-out').textContent), null, { timeout: 20000 });
    return g.evaluate(() => ({
      builds: [...document.querySelectorAll('#ag-out [data-ag-pick]')].map((x) => x.textContent),
      slots: document.querySelectorAll('#ag-out .hb-slot[data-item]').length,
      speed: [...document.querySelectorAll('#ag-out .hb-stats div')].find((d) => /Speed/.test(d.textContent)).textContent,
      cmp: !!document.querySelector('#ag-out table.cmp'),
      others: ((document.querySelector('#ag-out .loses') || {}).textContent || '').split(/wears it now/).length - 1,
      warn: !!document.querySelector('#ag-out .loses.warn') && /No combination/.test(document.querySelector('#ag-out').textContent),
    }));
  };
  const own = await run('free');
  console.log('1) free items + his own:', JSON.stringify(own));
  const any = await run('all');
  console.log('   any hero:', JSON.stringify(any));
  // 2)
  await ask(g, 'Eligos auto');
  await g.click('#ag-out [data-ag-act="preset"]');
  await g.waitForTimeout(300);
  console.log('2) preset saved:', await g.evaluate(() => { const p = window.GearApp.gs.presets.slice(-1)[0]; return p && `${p.name} · ${Object.keys(p.items).length} items`; }));
  await g.click('#ag-out [data-ag-act="moves"]');
  await g.waitForTimeout(300);
  console.log('   moves listed:', await g.evaluate(() => window.GearApp.gs.moves.length));
  // 3)
  // the Upgrades tab's lists are drawn when that tab shows (DEVLOG #142)
  const clean = () => g.evaluate(() => (window.GearApp.showTab('upgrades'), { head: document.querySelector('#cl-out p').textContent.trim(), cols: [...document.querySelectorAll('#cl-out h4')].map((h) => h.textContent.replace(/\s+/g, ' ').trim()), groups: [...document.querySelectorAll('#cl-out .cl-group summary')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()) }));
  console.log('3) clean-up:', JSON.stringify(await clean()));
  console.log('   rows built while the groups are closed:', await g.$$eval('#cl-out .cl-group .cl-row', (r) => r.length), '· groups:', await g.$$eval('#cl-out .cl-group', (r) => r.length));
  await g.fill('#sk-hero', 'Rhianna and Luciella');
  await g.click('#sk-add');
  await g.waitForTimeout(300);
  console.log('   with Rhianna in "don\'t gear" (her six slots are full): ', JSON.stringify((await clean()).cols));
  // DEVLOG #100: by slot and set; a group ticked as done; one item unticked; the ticks kept after a reload
  await g.click('#cl-out [data-cl-group]');
  await g.waitForTimeout(200);
  // (a second group too, DEVLOG #145: with the speed rule the groups hold one item each, and one tick is taken off below)
  await g.click('#cl-out details.cl-group:not([data-all-done]) [data-cl-group]');
  await g.waitForTimeout(200);
  const ticked = await clean();
  console.log('   first group ticked done:', ticked.head, '·', ticked.groups[ticked.groups.length - 1]);
  // a group's rows are built when it is opened (DEVLOG #142): open the group that is all done
  await g.evaluate(() => (document.querySelector('#cl-out details.cl-group[data-all-done]').open = true));
  await g.waitForSelector('#cl-out [data-cl-done]:checked');
  console.log('   that group opened: rows built', await g.$$eval('#cl-out .cl-group[open] .cl-row', (r) => r.length));
  const one = await g.$('#cl-out [data-cl-done]:checked');
  if (one) await one.uncheck();
  await g.waitForTimeout(150);
  await g.reload();
  await g.waitForTimeout(500);
  console.log('   after a reload:', (await clean()).head, '· ticks saved:', await g.evaluate(() => Object.keys(window.GearStore.load().cleaned).length));
  await g.click('#cl-out input[name="cl-view"][value="lists"]');
  await g.waitForTimeout(150);
  console.log('   least valuable first:', JSON.stringify((await clean()).cols));
  // 4) DEVLOG #95: the whole gearing list, most important first, no item twice; a remembered target
  await g.fill('#ag-hero', 'Eligos');
  await g.selectOption('#ag-goal', 'damage');
  await g.selectOption('#ag-set4', 'SpeedSet');
  await g.fill('#ag-spd', '230');
  await g.click('#ag-target');
  await g.waitForTimeout(200);
  console.log('4) target:', await g.textContent('#ag-target-msg'));
  for (const h of ['Rhianna and Luciella', 'Eligos', 'Arbiter Vildred']) {
    await g.fill('#pr-hero', h);
    await g.click('#pr-add');
    await g.waitForTimeout(150);
  }
  await g.click('#pr-list [data-pr-up="c1142"]'); // Eligos first
  await g.waitForTimeout(150);
  console.log('   list:', (await g.textContent('#pr-list')).replace(/\s+/g, ' ').replace(/[▲▼✕]/g, '').trim());
  await g.click('#gl-go');
  await g.waitForFunction(() => !/Gearing /.test(document.querySelector('#gl-out').textContent), null, { timeout: 30000 });
  const gl = await g.evaluate(() => [...document.querySelectorAll('#gl-out .gl-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  for (const r of gl) console.log('   ', r.slice(0, 230));
  await ask(g, 'List test');
  await g.click('#gl-out [data-gl-act="presets"]');
  await g.waitForTimeout(400);
  const ps = await g.evaluate(() => window.GearApp.gs.presets.filter((p) => p.name === 'List test'));
  const ids = ps.flatMap((p) => Object.values(p.items));
  console.log('   presets:', ps.length, '· items', ids.length, '· used twice:', ids.length - new Set(ids).size, '· remembered target kept after reload:', await g.evaluate(() => JSON.stringify(window.GearStore.load().targets.c1142)));
  console.log('errors:', errs);
  await b.close();
})();
