// Packaged desktop app (DEVLOG #144): the Secret Shop refresher through the real bridge (preload → main → desktop/shopbot.js).
//   xvfb-run -a bash tests/desktop/withwm.sh tests/desktop/shop.js <packaged app>
// 1st launch, with a stand-in engine (E7_SHOP_TEST → tests/fixtures/shop/fake-engine.js; no game, no administrator
//   question): Start is locked until a test run passed and the risk is ticked; a run to the end of its budget with the
//   counters on the page; a run stopped with the Stop button; what the engine was asked; the run kept on disk.
// 2nd launch, no stand-in (this is Linux): the card says Windows only and nothing can be started; the run that ended
//   before is still known.
const { _electron } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'e7ud-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ capture: { mode: 'screen', id: 'screen:0:0', name: 'Screen 1' } }));
  const argsOut = path.join(userData, 'engine-args.json');
  const testFile = path.join(userData, 'shop-test.json');
  fs.writeFileSync(testFile, JSON.stringify({ engine: process.execPath, args: [path.join(__dirname, '..', 'fixtures', 'shop', 'fake-engine.js')], dir: userData }));
  const errs = [];
  const expect = (ok, what) => { if (!ok) errs.push('FAILED: ' + what); };
  const launch = async (env) => {
    const app = await _electron.launch({ executablePath: process.argv[2], args: ['--no-sandbox', `--user-data-dir=${userData}`], env: { ...process.env, ...env } });
    await new Promise((r) => setTimeout(r, 2500));
    const main = app.windows().find((w) => w.url().endsWith('index.html'));
    main.on('pageerror', (e) => errs.push(e.message));
    main.on('dialog', (d) => d.accept());
    await main.goto('e7://app/summon.html');
    await main.waitForSelector('#shop-engine p');
    return { app, main };
  };
  const txt = (p, q) => p.$eval(q, (e) => e.textContent.replace(/\s+/g, ' ').trim());
  const usable = (p, id) => p.$eval('#shop-' + id, (e) => !e.disabled);

  // ---- 1st launch: the stand-in engine
  let { app, main } = await launch({ E7_SHOP_TEST: testFile, FAKE_ARGS_OUT: argsOut, FAKE_STEP: '120' });
  console.log('1) engine:', await txt(main, '#shop-engine'));
  console.log('   before a test run: Test', await usable(main, 'test'), '· Start', await usable(main, 'start'));
  expect(!(await usable(main, 'start')), 'Start locked before a test run');
  await main.click('#shop-test');
  await main.waitForSelector('.shop-run.ended', { timeout: 15000 });
  console.log('   test run:', await txt(main, '.shop-head'));
  expect(/Test passed/.test(await txt(main, '.shop-head')), 'the test run passed');
  expect(JSON.parse(fs.readFileSync(argsOut, 'utf8')).argv.includes('--dry-run'), 'the test run asked for a dry run');
  expect(!(await usable(main, 'start')), 'Start locked until the risk is ticked');
  await main.check('#shop-agree');
  await main.fill('#shop-budget', '15');
  await main.fill('#shop-gold', '2000000');
  expect(await usable(main, 'start'), 'Start usable after the test run and the tick');
  await main.click('#shop-start');
  await main.waitForSelector('.shop-run.live .shop-tiles', { timeout: 15000 });
  console.log('   running: Stop usable', await usable(main, 'stop'), '· form locked', await main.$eval('#shop-budget', (e) => e.disabled));
  await main.waitForSelector('.shop-run.ended', { timeout: 20000 });
  console.log('   ended:', await txt(main, '.shop-head'), '·', await txt(main, '.shop-tiles'));
  const asked = JSON.parse(fs.readFileSync(argsOut, 'utf8'));
  console.log('   the engine was asked:', asked.argv.join(' '));
  expect(asked.argv.join(' ') === '--background-session --budget 15 --delay 0.3 --stop-key esc --random-offset yes --tap-jitter 0.03 --gold-cap 2000000', 'the arguments');
  expect(/budget is used/.test(await txt(main, '.shop-head')), 'ended on the budget');
  expect(/Refreshes5Skystones15of 15Covenant buys210 bookmarks/.test(await txt(main, '.shop-tiles')), 'the counters');
  console.log('   history:', await txt(main, '.shop-hist summary'));
  // a long run, stopped with the button
  await main.fill('#shop-budget', '3000');
  await main.click('#shop-start');
  await main.waitForFunction(() => Number((document.querySelector('.shop-run.live .shop-tile .stat') || {}).textContent) >= 2, null, { timeout: 15000 });
  await main.click('#shop-stop');
  await main.waitForSelector('.shop-run.ended', { timeout: 15000 });
  console.log('   stopped:', await txt(main, '.shop-head'));
  expect(/^Last run Stopped by you/.test(await txt(main, '.shop-head')), 'stopped by the button');
  const last = JSON.parse(fs.readFileSync(path.join(userData, 'shop', 'last-run.json'), 'utf8'));
  expect(last.phase === 'done' && last.refreshes >= 2 && last.refreshes < 1000, 'the stopped run is kept on disk');
  // closing the app ends a run that is going on
  await main.click('#shop-start');
  await main.waitForSelector('.shop-run.live .shop-tiles', { timeout: 15000 });
  await app.close();
  const after = JSON.parse(fs.readFileSync(path.join(userData, 'shop', 'last-run.json'), 'utf8'));
  console.log('   app closed during a run → the run ended:', after.phase, '·', after.reason);
  expect(after.phase === 'done' && after.startedAt > last.startedAt, 'closing the app stopped the run');

  // ---- 2nd launch: no stand-in (Linux)
  ({ app, main } = await launch({}));
  console.log('2) on Linux, no engine:', await txt(main, '#shop-engine'), '· Test', await usable(main, 'test'), '· Start', await usable(main, 'start'));
  expect(/Windows only/.test(await txt(main, '#shop-engine')), 'says Windows only');
  expect(!(await usable(main, 'test')) && !(await usable(main, 'start')), 'nothing can be started');
  const st = await main.evaluate(() => window.E7Desktop.shop.status());
  expect(st.last && st.last.phase === 'done', 'the last run is still known');
  const refused = await main.evaluate(() => window.E7Desktop.shop.start({ budget: 30 }).then(() => 'started', (e) => String(e.message)));
  console.log('   asking the app directly:', refused.replace(/^Error invoking remote method '[^']*': Error: /, ''));
  expect(/Windows desktop app only/.test(refused), 'the app refuses too');
  await app.close();
  console.log('errors:', errs);
})().catch((e) => { console.log('errors:', [String(e && e.stack || e)]); process.exit(1); });
