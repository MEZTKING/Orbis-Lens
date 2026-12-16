// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh
// DEVLOG #147, the roster board on the Gear page's Heroes tab (tests/e2e/fixtures/gear-codes.txt: three geared heroes):
//  1) empty board -> "Put my geared heroes on": the heroes in line, on the sets they wear, targets by class
//  2) a hero's target: a minimum, a cap, a stat added and moved up, a set from the set panel; saved in the new form and
//     shown on the old one-line list
//  3) "Run": everyone geared together, the summary, stat changes, where each new item comes from; "Now" shows today's gear
//  4) the swap checklist: steps hero by hero with what they gain, a tick, and all of it still there after a reload
//  5) "Run again" (a second run next to the first; swapping freely against "only for a clear gain", DEVLOG #148), a hero
//     who keeps their gear, Stop, a hero later in line and off the board, "clear runs"
//  6) the older "Gear them all" still works with a board target, and leaves a hero who keeps their gear alone (#151)
const __path = require('path');
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const { chromium } = require('playwright');
const { autoAsk } = require('./_ask.js');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1400, height: 950 } });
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
  const store = () => g.evaluate(() => window.GearApp.gs);
  const names = () => g.evaluate(() => [...document.querySelectorAll('.rb-strip .rb-chip')].map((x) => x.title));
  const stats = () => g.evaluate(() => [...document.querySelectorAll('.rb-stat')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  const run = async () => {
    await g.click('[data-rb-act="run"]');
    await g.waitForFunction(() => !document.querySelector('.rb-busy') && document.querySelector('.rb-summary'), null, { timeout: 60000 });
    return g.evaluate(() => document.querySelector('.rb-summary').textContent.replace(/ · [A-Z][a-z]{2} \d+.*$| · \d+ [A-Z][a-z]{2}.*$/, '').replace(/\s+/g, ' '));
  };
  // 1)
  await g.click('#gear-tabs [data-gtab="heroes"]');
  console.log('1) empty board:', await g.evaluate(() => document.querySelector('.rb-empty b').textContent), '· Run offered:', await g.evaluate(() => !document.querySelector('[data-rb-act="run"]').disabled));
  await g.click('[data-rb-act="arrange"]');
  await g.waitForTimeout(300);
  console.log('   put on:', (await names()).join(', '), '· shown:', await g.evaluate(() => document.querySelector('.rb-who').textContent.replace(/\s+/g, ' ').trim()));
  console.log('   4-piece rows asked for:', await g.evaluate(() => [...document.querySelectorAll('.rb-setrow.on')].map((r) => `${r.querySelector('.rb-setname').textContent.trim()} ×${r.querySelectorAll('.rb-chip').length}`).join(', ')),
    '· priority:', await g.evaluate(() => [...document.querySelectorAll('.rb-prow:not(.add)')].map((r) => `${r.querySelector('.rb-pname').textContent} ${r.querySelector('[data-rb-min]').value || '–'}`).join(' › ')));
  // 2) the second hero in line
  await g.click('.rb-strip .rb-chip:nth-child(2)');
  const code = await g.evaluate(() => window.GearApp.gs.priority[1]);
  await g.fill('[data-rb-min="spd"]', '230');
  await g.press('[data-rb-min="spd"]', 'Tab');
  await g.fill('[data-rb-cap="chc"]', '100');
  await g.press('[data-rb-cap="chc"]', 'Tab');
  await g.selectOption('#rb-add-stat', 'hp');
  await g.click('[data-rb-up="hp"]');
  await g.click('[data-rb-settab="2"]');
  await g.click('[data-rb-setadd="ImmunitySet"]');
  const t = (await store()).targets[code];
  console.log('2) target saved:', JSON.stringify(t), '· 2-piece row:', await g.evaluate(() => [...document.querySelectorAll('.rb-setrow.on')].map((r) => `${r.querySelector('.rb-setname').textContent.trim()} ×${r.querySelectorAll('.rb-chip').length}`).join(', ')));
  console.log('   on the one-line list:', await g.evaluate(() => document.querySelectorAll('#pr-list .pr-chip')[1].textContent.replace(/[▲▼✕]/g, '').replace(/\s+/g, ' ').trim()));
  // 3)
  console.log('3) now:', await stats());
  console.log('   run:', await run(), '· tabs:', await g.evaluate(() => [...document.querySelectorAll('.rb-runs [data-rb-view]')].map((x) => x.textContent + (x.classList.contains('primary') ? '*' : '')).join(' ')));
  console.log('   after:', await stats());
  console.log('   gear:', await g.evaluate(() => document.querySelector('.rb-gear h4').textContent), '· items:', await g.evaluate(() => document.querySelectorAll('.rb-slots .hb-slot[data-item]').length),
    '· new ones:', await g.evaluate(() => [...document.querySelectorAll('.rb-slots .rb-from')].map((x) => x.textContent).join(', ') || 'none'), '· minimum warning:', await g.evaluate(() => !!document.querySelector('.rb-sets .loses')));
  const ids = await g.evaluate(() => window.GearApp.gs.board.runs[0].heroes.flatMap((h) => Object.values(h.items)));
  console.log('   no item twice:', new Set(ids).size === ids.length, `(${ids.length} items)`);
  await g.click('[data-rb-view="cur"]');
  console.log('   "Now":', await g.evaluate(() => document.querySelector('.rb-gear h4').textContent), '· changes shown:', await g.evaluate(() => document.querySelectorAll('.rb-stat small.up, .rb-stat small.down').length));
  // 4)
  await g.click('.rb-runs [data-rb-view]:nth-child(2)');
  await g.click('[data-rb-act="journey"]');
  const steps = () => g.evaluate(() => [...document.querySelectorAll('.rb-jhero')].map((h) => `${h.querySelector('summary b').textContent} (${h.querySelector('summary .hint').textContent}; ${h.querySelector('.rb-gain').textContent.trim()})`).join(' · '));
  console.log('4) checklist:', await g.evaluate(() => document.querySelector('.rb-jhead .hint').textContent.split(' · ')[0]), '·', await steps());
  console.log('   first step:', await g.evaluate(() => document.querySelector('.rb-jstep > span').textContent.replace(/\s+/g, ' ').trim()));
  await g.check('.rb-jstep input');
  await g.reload();
  await g.waitForTimeout(500);
  await g.click('#gear-tabs [data-gtab="heroes"]');
  await g.click('.rb-runs [data-rb-view]:nth-child(2)');
  await g.click('[data-rb-act="journey"]');
  console.log('   after a tick and a reload:', await g.evaluate(() => document.querySelector('.rb-jhead .hint').textContent.split(' · ')[0]), '· ticked:', await g.evaluate(() => document.querySelectorAll('.rb-jstep.done').length),
    '· target kept:', JSON.stringify((await store()).targets[code]) === JSON.stringify(t));
  // 5)
  await g.click('[data-rb-act="heroes"]');
  await g.check('#rb-others');
  await g.selectOption('#rb-swaps', '0');
  console.log('5) again, swapping whenever it is better (before: ' + (await g.evaluate(() => document.querySelector('#rb-swaps option[value="4"]').textContent)) + '), also from heroes not on the board:', await run(), '· tabs:', await g.evaluate(() => [...document.querySelectorAll('.rb-runs [data-rb-view]')].map((x) => x.textContent + (x.classList.contains('primary') ? '*' : '')).join(' ')));
  // a hero who keeps their gear (DEVLOG #148), and Stop
  await g.click('.rb-strip .rb-chip:nth-child(3)');
  await g.click('[data-rb-act="lock"]');
  const kept = await run();
  const run3 = (await store()).board.runs[2];
  const eligos = (await store()).items.filter((x) => x.equipped === run3.heroes[2].code).map((x) => x.id);
  console.log('   Eligos keeps his gear:', kept.replace(/^.*minimum · /, ''), '· marked:', await g.evaluate(() => document.querySelectorAll('.rb-chip.locked').length), '· his items his:', Object.values(run3.heroes[2].items).every((id) => eligos.includes(id)),
    '· taken by others:', run3.heroes.slice(0, 2).flatMap((h) => Object.values(h.items)).filter((id) => eligos.includes(id)).length);
  await g.evaluate(() => { document.querySelector('[data-rb-act="run"]').click(); document.querySelector('[data-rb-act="stop"]').click(); });
  await g.waitForTimeout(500);
  console.log('   Run, then Stop:', await g.evaluate(() => `${document.querySelectorAll('.rb-runs [data-rb-view]').length - 1} runs · busy: ${!!document.querySelector('.rb-busy')} · ${document.querySelector('[data-rb-act="run"]').textContent}`));
  await g.click('[data-rb-act="lock"]');
  await g.click('.rb-strip .rb-chip:nth-child(1)');
  await g.click('[data-rb-move="1"]');
  const moved = (await names()).join(', ');
  await g.click('[data-rb-act="remove"]');
  await g.click('[data-rb-act="clear"]');
  console.log('   first hero later:', moved, '· taken off:', (await names()).join(', '), '· runs left:', (await store()).board.runs.length, '· list saved:', (await store()).priority.length);
  // 6)
  await g.click('#gl-go');
  await g.waitForFunction(() => document.querySelectorAll('#gl-out .gl-row').length > 0, null, { timeout: 60000 });
  console.log('6) "Gear them all":', await g.evaluate(() => [...document.querySelectorAll('#gl-out .gl-row')].map((r) => r.querySelector('b').textContent + ' [' + r.querySelector('small').textContent + ']').join(' · ')));
  // with "Keep this gear" on a hero (DEVLOG #151): not geared there either, and nothing taken from them
  await g.click('.rb-strip .rb-chip:nth-child(2)');
  await g.click('[data-rb-act="lock"]');
  await g.click('#gl-go');
  await g.waitForFunction(() => /keeps? their gear/.test(document.querySelector('#gl-out').textContent) && !/Gearing \d/.test(document.querySelector('#gl-out').textContent), null, { timeout: 60000 });
  console.log('   with Eligos keeping his gear:', await g.evaluate(() => [...document.querySelectorAll('#gl-out .gl-row')].map((r) => r.querySelector('b').textContent).join(' · ') + ' | ' + document.querySelector('#gl-out p.hint').textContent.split(':')[0] + ' | taken from him: ' + /from [^·]*Eligos/.test(document.querySelector('#gl-out').textContent)));
  console.log('errors:', errs);
  await b.close();
})();
