// A stand-in for the Secret Shop engine in tests (DEVLOG #144): speaks the same lines (E7GUI_…), understands the same
// arguments and stops on "STOP" (or when its input closes), but touches nothing. Never part of the app.
//   FAKE_STEP (ms per refresh, 40) · FAKE_ARGS_OUT (a file that gets the arguments) · --fake-fail (stops like a
//   screen that is not recognised) · --fake-pause (pauses once and goes on) · --fake-deaf (does not listen to STOP)
const fs = require('fs');
const argv = process.argv.slice(2);
if (process.env.FAKE_ARGS_OUT) fs.writeFileSync(process.env.FAKE_ARGS_OUT, JSON.stringify({ argv, cwd: process.cwd() }));
const say = (l) => process.stdout.write(l + '\n');
if (argv.includes('--verify')) {
  say('E7 engine: live counters v1; verified shop navigation v3; item choice v1; gold limit v1; background session v1; imports OK');
  process.exit(0);
}
const val = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
const budget = Number(val('--budget'));
const step = Number(process.env.FAKE_STEP || 40);
const stats = { refreshes: 0, skystone_spent: 0, covenant: 0, mystic: 0, friendship: 0 };
const report = () => say('E7GUI_STATS ' + JSON.stringify(stats));
let over = false;
const end = (reason, code = 0) => {
  if (over) return;
  over = true;
  if (reason) say('E7GUI_MOUSE_STOPPED ' + JSON.stringify({ reason }));
  clearInterval(timer);
  // (leave once the last line is out: the starter keeps this program's input open)
  process.stdout.write('E7GUI_STATS ' + JSON.stringify(stats) + '\n', () => process.exit(code));
};
let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  if (buf.split(/\r?\n/).some((l) => l.trim() === 'STOP') && !argv.includes('--fake-deaf')) end('Stopped.');
});
process.stdin.on('end', () => !argv.includes('--fake-deaf') && end('Stopped: the controlling program went away.'));
say('E7GUI_STARTED');
say('Game window: 1920 x 1080');
let ticks = 0;
const timer = setInterval(() => {
  ticks++;
  if (argv.includes('--fake-fail') && ticks === 2) return end('The shop was not recognised. No input sent.');
  if (argv.includes('--dry-run')) {
    say('Dry run: Covenant bookmark recognized and its Buy button found; skipped.');
    return end('Dry run complete: home, shop, both pages and the Refresh button were recognized. Stopped before Refresh; nothing was spent.');
  }
  if (argv.includes('--fake-pause') && ticks === 2) return say('E7GUI_MOUSE_PAUSED ' + JSON.stringify({ reason: 'The game window is minimised.' }));
  if (argv.includes('--fake-pause') && ticks === 3) return say('E7GUI_MOUSE_RESUMED');
  if (stats.skystone_spent + 3 > budget) return end('');
  // what is in the shop before this refresh: every 2nd time bookmarks, every 5th medals, friendship when asked
  const n = stats.refreshes + 1;
  if (n % 2 === 0 && !argv.includes('--skip-covenant')) stats.covenant++;
  if (n % 5 === 0 && !argv.includes('--skip-mystic')) stats.mystic++;
  if (n % 3 === 0 && argv.includes('--buy-friendship')) stats.friendship++;
  stats.refreshes++;
  stats.skystone_spent += 3;
  report();
}, step);
