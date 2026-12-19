// A stand-in for the forge clicker (desktop/forgebot.js CLICKER) for tests: the same files, no mouse.
// FAKE_FORGE_ANSWER=moved makes the second click "you moved the mouse" (the run ends); every click is recorded in
// <dir>/clicks.json.
const fs = require('fs');
const path = require('path');
const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const say = (l) => fs.appendFileSync(job.log, l + '\n');
const clicks = [];
let at = 0;
let rest = '';
say('E7FORGE_READY');
const timer = setInterval(() => {
  const end = (why) => {
    clearInterval(timer);
    say('E7FORGE_END ' + JSON.stringify({ why }));
  };
  if (fs.existsSync(job.stop)) return end('stopped in Orbis Lens');
  const buf = fs.readFileSync(job.cmd);
  if (buf.length <= at) return;
  const lines = (rest + buf.slice(at).toString('utf8')).split('\n');
  at = buf.length;
  rest = lines.pop();
  for (const l of lines) {
    if (!l.trim()) continue;
    const c = JSON.parse(l);
    clicks.push(c);
    fs.writeFileSync(path.join(path.dirname(job.log), 'clicks.json'), JSON.stringify({ job, clicks }));
    if (process.env.FAKE_FORGE_ANSWER === 'moved' && clicks.length === 2) {
      say('E7FORGE_DONE ' + JSON.stringify({ id: c.id, ok: false, why: 'you moved the mouse' }));
      return end('you moved the mouse');
    }
    say('E7FORGE_DONE ' + JSON.stringify({ id: c.id, ok: true, why: '' }));
  }
}, 20);
