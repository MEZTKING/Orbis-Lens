const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/shopbot.js');

test('settings: tidied, and anything wrong is an error instead of a guess', () => {
  const ok = S.check({ budget: ' 300 ', goldCap: '', stopKey: 'Q' });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.settings, { budget: 300, goldCap: null, covenant: true, mystic: true, friendship: false, stopKey: 'q', delay: 0.3, jitter: 0.03, random: true });
  assert.equal(S.check({ budget: 2 }).ok, false);
  assert.equal(S.check({ budget: '30.5' }).ok, false);
  assert.equal(S.check({ budget: '3e2' }).ok, false, 'no number tricks');
  assert.equal(S.check({ budget: -30 }).ok, false);
  assert.equal(S.check({ budget: 100000 }).ok, false);
  assert.equal(S.check({ budget: 30, goldCap: 'lots' }).ok, false);
  assert.equal(S.check({ budget: 30, goldCap: 0 }).settings.goldCap, 0, 'a gold budget of 0 is a limit, not "no limit"');
  assert.match(S.check({ budget: 30, covenant: false, mystic: false }).error, /at least one/);
  assert.equal(S.check({ budget: 30, covenant: 'yes' }).ok, false);
  assert.equal(S.check({ budget: 30, stopKey: 'f1' }).ok, false);
  assert.equal(S.check({ budget: 30, stopKey: '"' }).ok, false);
  assert.equal(S.check({ budget: 30, delay: 0.3, jitter: 0.2 }).ok, false);
  assert.equal(S.check({ budget: 30, delay: 0.2 }).ok, false, 'not faster than the engine allows');
});

test('the engine arguments are the engine\'s own names, and a wrong setting never reaches it', () => {
  assert.deepEqual(S.args({ budget: 300 }), ['--background-session', '--budget', '300', '--delay', '0.3', '--stop-key', 'esc', '--random-offset', 'yes', '--tap-jitter', '0.03']);
  const a = S.args({ budget: 90, goldCap: 2000000, covenant: false, friendship: true, random: false, stopKey: ';' }, { dryRun: true });
  assert.deepEqual(a.slice(-5), ['--gold-cap', '2000000', '--buy-friendship', '--skip-covenant', '--dry-run']);
  assert.ok(a.includes('no') && a.includes(';') && !a.includes('--skip-mystic'));
  assert.throws(() => S.args({ budget: 1 }));
  assert.equal(S.commandLine(['--stop-key', "'", '--x', 'a b', 'q"r', 'end\\']), `--stop-key ' --x "a b" "q\\"r" end\\`);
  assert.equal(S.commandLine(['C:\\My Folder\\']), '"C:\\My Folder\\\\"');
});

test('what the engine says it can do', () => {
  const line = 'E7 engine: live counters v1; verified shop navigation v3; item choice v1; gold limit v1; background session v1; imports OK';
  assert.deepEqual(S.capabilities('noise\n' + line + '\n').missing, []);
  assert.equal(S.capabilities(line).ok, true);
  const old = S.capabilities('E7 engine: live counters v1; item choice v1');
  assert.equal(old.ok, false);
  assert.deepEqual(old.missing, ['background session v1', 'gold limit v1']);
  assert.equal(S.capabilities('something else').ok, false);
});

test('lines of a run', () => {
  assert.deepEqual(S.parseLine('E7GUI_STARTED\r\n'), { type: 'started' });
  assert.deepEqual(S.parseLine('E7GUI_STATS {"refreshes": 4, "skystone_spent": 12, "covenant": 1, "mystic": 0, "friendship": 2}'), { type: 'stats', refreshes: 4, skystones: 12, covenant: 1, mystic: 0, friendship: 2 });
  assert.deepEqual(S.parseLine('E7GUI_STATS not json'), { type: 'stats', refreshes: 0, skystones: 0, covenant: 0, mystic: 0, friendship: 0 });
  assert.deepEqual(S.parseLine('E7GUI_MOUSE_STOPPED {"reason": "Unexpected dialog. No input sent."}'), { type: 'stopped', reason: 'Unexpected dialog. No input sent.' });
  assert.equal(S.parseLine('E7GUI_MOUSE_PAUSED {"reason": "covered"}').type, 'paused');
  assert.equal(S.parseLine('E7GUI_MOUSE_RESUMED').type, 'resumed');
  assert.deepEqual(S.parseLine('E7LENS_EXIT 0'), { type: 'exit', code: 0 });
  assert.deepEqual(S.parseLine('E7LENS_EXIT -1'), { type: 'exit', code: -1 });
  assert.deepEqual(S.parseLine('E7LENS_ERROR The file was not found'), { type: 'error', reason: 'The file was not found' });
  assert.deepEqual(S.parseLine('Game window: 1920 x 1080'), { type: 'log', text: 'Game window: 1920 x 1080' });
  assert.equal(S.parseLine('').type, 'empty');
  assert.equal(S.parseLine('E7GUI_SOMETHING_NEW {"a":1}').type, 'other');
});

const run = (settings, lines, opts = {}) => {
  let s = S.start(settings, { now: 1000, ...opts });
  let t = 1000;
  for (const l of lines) s = S.reduce(s, typeof l === 'string' ? S.parseLine(l) : l, (t += 1000));
  return s;
};

test('a run that uses its budget', () => {
  const s = run({ budget: 9 }, [
    'E7LENS_WRAPPER_STARTED', 'E7GUI_STARTED', 'Game window: 1920 x 1080',
    'E7GUI_STATS {"refreshes": 1, "skystone_spent": 3, "covenant": 0, "mystic": 0, "friendship": 0}',
    'E7GUI_STATS {"refreshes": 2, "skystone_spent": 6, "covenant": 1, "mystic": 0, "friendship": 0}',
    'E7GUI_STATS {"refreshes": 3, "skystone_spent": 9, "covenant": 1, "mystic": 1, "friendship": 0}',
    'E7LENS_EXIT 0',
  ]);
  assert.equal(s.phase, 'done');
  assert.equal(s.ok, true);
  assert.match(s.reason, /budget is used/);
  assert.deepEqual([s.refreshes, s.skystones, s.covenant, s.mystic, s.gold], [3, 9, 1, 1, 184000 + 280000]);
  assert.deepEqual(S.row(s), { at: 1000, seconds: 7, refreshes: 3, skystones: 9, covenant: 1, mystic: 1, friendship: 0, gold: 464000, ok: true, why: 'Finished: the skystone budget is used.' });
  // nothing changes a finished run
  assert.equal(S.reduce(s, S.parseLine('E7GUI_STATS {"refreshes": 99, "skystone_spent": 297}')), s);
});

test('stopped by the engine, by me, paused, and a counter that goes backwards', () => {
  const bad = run({ budget: 300 }, ['E7GUI_STARTED', 'E7GUI_STATS {"refreshes": 5, "skystone_spent": 15, "covenant": 0, "mystic": 0, "friendship": 0}', 'E7GUI_MOUSE_STOPPED {"reason": "The shop was not recognised. No input sent."}', 'E7LENS_EXIT 0']);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'The shop was not recognised. No input sent.');
  const mine = run({ budget: 300 }, ['E7GUI_STARTED', { type: 'asked-stop' }, 'E7GUI_MOUSE_STOPPED {"reason": "Stopped."}', 'E7LENS_EXIT 0']);
  assert.equal(mine.ok, true);
  assert.match(mine.reason, /^Stopped by you/);
  let s = run({ budget: 300 }, ['E7GUI_STARTED', 'E7GUI_MOUSE_PAUSED {"reason": "The game window is minimised."}']);
  assert.equal(s.phase, 'paused');
  assert.equal(s.pausedWhy, 'The game window is minimised.');
  s = S.reduce(s, S.parseLine('E7GUI_MOUSE_RESUMED'));
  assert.equal(s.phase, 'running');
  s = S.reduce(s, S.parseLine('E7GUI_STATS {"refreshes": 7, "skystone_spent": 21, "covenant": 2}'));
  s = S.reduce(s, S.parseLine('E7GUI_STATS {"refreshes": 3, "skystone_spent": 9, "covenant": 0}'));
  assert.deepEqual([s.refreshes, s.skystones, s.covenant], [7, 21, 2]);
  const crash = run({ budget: 300 }, ['E7LENS_ERROR The engine was not found.', 'E7LENS_EXIT -1']);
  assert.equal(crash.ok, false);
  assert.equal(crash.reason, 'The engine was not found.');
  assert.equal(S.row(crash), null, 'a run that never got going is not history');
  const silent = run({ budget: 300 }, ['E7GUI_STARTED', 'E7LENS_EXIT 3']);
  assert.match(silent.reason, /code 3/);
});

test('a test run: passed only when the engine says the dry run is complete; never history', () => {
  const ok = run({ budget: 300 }, ['E7GUI_STARTED', 'Dry run: Covenant bookmark recognized and its Buy button found; skipped.', 'E7GUI_MOUSE_STOPPED {"reason": "Dry run complete: home, shop, both pages and the Refresh button were recognized. Stopped before Refresh; nothing was spent."}', 'E7LENS_EXIT 0'], { dryRun: true });
  assert.equal(ok.ok, true);
  assert.match(ok.reason, /^Test passed/);
  assert.equal(S.row(ok), null);
  const no = run({ budget: 300 }, ['E7GUI_STARTED', 'E7GUI_MOUSE_STOPPED {"reason": "Home screen not recognised. No input sent."}', 'E7LENS_EXIT 0'], { dryRun: true });
  assert.equal(no.ok, false);
  const quiet = run({ budget: 3 }, ['E7GUI_STARTED', 'E7LENS_EXIT 0'], { dryRun: true });
  assert.equal(quiet.reason, 'Finished.', 'a test run with no report is not called "budget used"');
});

test('estimate and history', () => {
  const e = S.estimate({ budget: 3000 });
  assert.equal(e.refreshes, 1000);
  assert.ok(Math.abs(e.covenant - 19.81) < 0.01 && Math.abs(e.mystic - 5.1) < 0.01, `${e.covenant} ${e.mystic}`);
  assert.ok(Math.abs(e.bookmarks - 99.04) < 0.05);
  assert.ok(Math.abs(e.gold - (e.covenant * 184000 + e.mystic * 280000)) < 1);
  assert.equal(S.estimate({ budget: 3000, goldCap: 1000000 }).goldShort, true);
  assert.equal(S.estimate({ budget: 3000, mystic: false }).mystic, 0);
  assert.equal(S.estimate({ budget: 1 }), null);
  assert.equal(S.estimate({ budget: 10 }).skystones, 9, 'only whole refreshes');
  let list = [];
  list = S.addRow(list, { at: 1, refreshes: 10, skystones: 30, covenant: 1, mystic: 0, friendship: 0, gold: 184000 });
  list = S.addRow(list, null);
  list = S.addRow(list, { at: 2, refreshes: 20, skystones: 60, covenant: 0, mystic: 1, friendship: 3, gold: 334000 });
  assert.equal(list[0].at, 2);
  const t = S.totals(list);
  assert.deepEqual([t.runs, t.refreshes, t.skystones, t.covenant, t.mystic, t.friendship, t.gold, t.bookmarks, t.medals], [2, 30, 90, 1, 1, 3, 518000, 5, 50]);
  assert.equal(S.totals(null).runs, 0);
  assert.equal(S.ENGINE.sha256.length, 64);
  assert.ok(S.ENGINE.url.endsWith(`E7ShopRefresh-${S.ENGINE.version}.zip`));
});
