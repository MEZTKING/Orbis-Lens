const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../js/forgebot.js');

test('amounts and counters as the forge shows them', () => {
  assert.equal(F.amount('98.86M'), 98860000);
  assert.equal(F.amount('5.94B'), 5940000000);
  assert.equal(F.amount('595.34K/s'), 595340);
  assert.equal(F.amount('1,850'), 1850);
  assert.equal(F.amount(' 270.10M '), 270100000);
  assert.equal(F.amount('2O0.5M'), 200500000, 'an O read for a zero');
  assert.equal(F.amount('abc'), null);
  assert.deepEqual(F.ratio('1790/1790'), { n: 1790, of: 1790 });
  assert.deepEqual(F.ratio('1060 / 1060'), { n: 1060, of: 1060 });
  assert.deepEqual(F.ratio('Condition (4/4)'), { n: 4, of: 4 });
  assert.equal(F.ratio('9999/10'), null, 'not a believable counter');
  assert.equal(F.short(5940000000), '5.94B');
});

test('the forge screens told apart by their words', () => {
  const tap = 'X Tap to close.';
  assert.equal(F.classify({ title: "Artena's Idle Forge", upgradeBtn: 'Upgrade' }), 'main');
  assert.equal(F.classify({ dlgTitle: 'Storage', button: 'Sell All', tap }), 'storage');
  assert.equal(F.classify({ midTitle: 'Promotion Rewards', button: 'Challenge', tap }), 'promotion');
  assert.equal(F.classify({ midTitle: 'Crafting Info', tap }), 'info');
  assert.equal(F.classify({ midTitle: 'Something new', tap }), 'popup');
  assert.equal(F.classify({ title: "Artena's Idle Forge", sheetTitle: 'Upgrade' }), 'upgrade');
  assert.equal(F.classify({ confirm: 'Cancel Confirm' }), 'confirm');
  assert.equal(F.classify({ title: 'Lobby' }), 'other');
});

test('settings: tidied, and anything wrong is an error', () => {
  const ok = F.check({});
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.settings, { sell: true, upgrade: true, challenge: true, sellAt: 100, keep: 0, delay: 0.5, jitter: 0.05, minutes: 120, stopKey: 'esc', order: 'cheapest' });
  assert.equal(F.check({ delay: 0.1 }).ok, false, 'never faster than the Secret Shop engine allows');
  assert.equal(F.check({ delay: 0.4, jitter: 0.3 }).ok, false);
  assert.equal(F.check({ sell: false, upgrade: false, challenge: false }).ok, false);
  assert.equal(F.check({ sellAt: 20 }).ok, false);
  assert.equal(F.check({ keep: '1e9' }).ok, false, 'no number tricks');
  assert.equal(F.check({ stopKey: 'F1' }).ok, false);
  assert.equal(F.check({ sell: 'yes' }).ok, false);
  assert.equal(F.check({ keep: '500000000' }).settings.keep, 500000000);
});

const P = (fx, fy) => ({ fx, fy });
const MAIN = (o = {}) => ({ kind: 'main', t: 0, silver: 98860000, storage: { n: 100, of: 1790 }, full: false, level: { n: 500, of: 1060 }, at: { storage: P(0.69, 0.87), challenge: P(0.5, 0.18), upgrade: P(0.05, 0.63) }, ...o });
const CARDS = [270.1e6, 304.7e6, 275.3e6, 289.65e6, 160.2e6].map((cost, i) => ({ i, name: ['Fierce Strike', 'Spicy Snack', 'Single Point Breakthrough', 'Light Feet', 'Spacious Pouch'][i], cost, at: P(0.11 + i * 0.167, 0.87) }));
function run(st, screen, now) {
  const r = F.decide(st, { ...screen, t: now }, now);
  let s = r.state;
  if (r.step.act === 'click' || r.step.act === 'back') s = F.done(s, true, now);
  return { s, step: r.step };
}

test('a full storage is sold: open it, Sell All, close', () => {
  let s = F.start(F.check({}).settings, 0);
  let r = run(s, MAIN({ storage: { n: 1790, of: 1790 }, full: true }), 1000);
  assert.equal(r.step.what, 'storage');
  r = F.decide(r.s, { kind: 'storage', t: 1100, at: { sell: P(0.5, 0.86), tap: P(0.5, 0.96) }, total: 5.94e9 }, 1100);
  assert.equal(r.step.act, 'wait', 'no picture from right after the click');
  r = run(r.state, { kind: 'storage', total: 5.94e9, at: { sell: P(0.5, 0.86), tap: P(0.5, 0.96) } }, 2000);
  assert.equal(r.step.what, 'sell all');
  assert.match(r.step.why, /5\.94B/);
  r = run(r.s, { kind: 'confirm', at: { confirm: P(0.6, 0.6) } }, 3000);
  assert.equal(r.step.what, 'confirm sale');
  r = run(r.s, { kind: 'storage', at: { sell: P(0.5, 0.86), tap: P(0.5, 0.96) } }, 4000);
  assert.equal(r.step.what, 'close');
  assert.equal(r.s.counts.sold, 1);
  r = run(r.s, MAIN({ storage: { n: 0, of: 1790 }, silver: 50e6 }), 5000);
  assert.equal(r.step.what, 'upgrades');
  // a question box without a sale just before: stop, never guess
  const q = F.decide(F.start(F.check({}).settings, 0), { kind: 'confirm', t: 1, at: { confirm: P(0.6, 0.6) } }, 1);
  assert.equal(q.step.act, 'stop');
});

test('upgrades: the cheapest affordable, silver kept, close when nothing is affordable', () => {
  let s = F.start(F.check({ keep: 0 }).settings, 0);
  let r = run(s, MAIN({ silver: 400e6 }), 1000);
  assert.equal(r.step.what, 'upgrades');
  r = run(r.s, { kind: 'upgrade', silver: 400e6, cards: CARDS, at: { sheet: P(0.5, 0.4) } }, 2000);
  assert.equal(r.step.what, 'upgrade Spacious Pouch');
  // it took (silver went down): the next cheapest, and the same place may be clicked again
  r = run(r.s, { kind: 'upgrade', silver: 239.8e6, cards: CARDS.map((c) => (c.i === 4 ? { ...c, cost: 170e6 } : c)), at: { sheet: P(0.5, 0.4) } }, 3000);
  assert.equal(r.step.what, 'upgrade Spacious Pouch');
  r = run(r.s, { kind: 'upgrade', silver: 69.8e6, cards: CARDS.map((c) => (c.i === 4 ? { ...c, cost: 180e6 } : c)), at: { sheet: P(0.5, 0.4) } }, 4000);
  assert.equal(r.step.act, 'back', 'nothing affordable: back (right-click) closes the sheet');
  assert.equal(r.s.cheapest, 180e6);
  assert.equal(r.s.counts.upgrades, 2);
  // back on the forge with too little silver: no reopening
  r = run(r.s, MAIN({ silver: 69.8e6 }), 5000);
  assert.equal(r.step.act, 'wait');
  r = run(r.s, MAIN({ silver: 181e6 }), 6000);
  assert.equal(r.step.what, 'upgrades', 'enough for the cheapest again');
  // silver to keep
  const k = F.start(F.check({ keep: 300e6 }).settings, 0);
  const r2 = run(k, { kind: 'upgrade', silver: 400e6, cards: CARDS, at: { sheet: P(0.5, 0.4) } }, 1000);
  assert.equal(r2.step.act, 'back');
  // a card that never takes (silver unchanged) is left alone after two tries
  let t = F.start(F.check({}).settings, 0);
  let x;
  for (let i = 0; i < 3; i++) {
    x = run(t, { kind: 'upgrade', silver: 200e6, cards: CARDS, at: { sheet: P(0.5, 0.4) } }, 1000 + i * 1000);
    t = x.s;
  }
  assert.equal(x.step.act, 'back');
});

test('the challenge: only with a full level bar and all conditions met', () => {
  let s = F.start(F.check({ upgrade: false }).settings, 0);
  let r = run(s, MAIN({ level: { n: 1060, of: 1060 } }), 1000);
  assert.equal(r.step.what, 'challenge');
  r = run(r.s, { kind: 'promotion', cond: { n: 4, of: 4 }, at: { button: P(0.5, 0.88), tap: P(0.5, 0.96) } }, 2000);
  assert.equal(r.step.what, 'start challenge');
  assert.equal(r.s.counts.challenges, 1);
  r = run(r.s, { kind: 'popup', at: { tap: P(0.5, 0.96) } }, 3000);
  assert.equal(r.step.what, 'close');
  const n = F.start(F.check({ upgrade: false }).settings, 0);
  const c = run(n, { kind: 'promotion', cond: { n: 3, of: 4 }, at: { button: P(0.5, 0.88), tap: P(0.5, 0.96) } }, 1000);
  assert.equal(c.step.what, 'close');
  assert.match(c.step.why, /3\/4/);
  const back = run(c.s, MAIN({ level: { n: 1060, of: 1060 } }), 2000);
  assert.equal(back.step.act, 'wait', 'not reopened for five minutes');
});

test('safety: stops when the game does not react, leaves the forge, time is up or a click fails', () => {
  let s = F.start(F.check({}).settings, 0);
  let r;
  for (let i = 0; i < 5; i++) {
    r = run(s, { kind: 'popup', at: { tap: P(0.5, 0.96) } }, 1000 + i * 1000);
    s = r.s;
  }
  assert.equal(r.step.act, 'stop');
  assert.match(r.step.why, /did not react/);
  s = F.start(F.check({}).settings, 0);
  r = run(s, { kind: 'other' }, 1000);
  assert.equal(r.step.act, 'wait');
  r = run(r.s, { kind: 'other' }, 17000);
  assert.equal(r.step.act, 'stop');
  s = F.start(F.check({ minutes: 1 }).settings, 0);
  assert.equal(run(s, MAIN(), 61000).step.act, 'stop');
  s = F.start(F.check({}).settings, 0);
  const d = F.decide(s, { ...MAIN({ storage: { n: 1790, of: 1790 } }), t: 5 }, 5);
  const after = F.done(d.state, false, 6, 'stopped with the stop key');
  assert.equal(after.phase, 'stopped');
  assert.equal(after.why, 'stopped with the stop key');
  assert.equal(F.decide(s, { kind: 'popup', t: 1, at: { tap: { fx: 2, fy: 0.5 } } }, 1).step.act, 'stop', 'never a place outside the game');
});

test('the pointer path: eased, 0.12–0.38 s, ends exactly on the target', () => {
  const p = F.glide({ x: 0, y: 0 }, { x: 960, y: 540 }, 1);
  const last = p[p.length - 1];
  assert.deepEqual([last.x, last.y], [960, 540]);
  assert.ok(last.ms >= 120 && last.ms <= 380);
  assert.ok(p[1].x - p[0].x < p[Math.floor(p.length / 2)].x - p[Math.floor(p.length / 2) - 1].x, 'slow start, fast middle');
  assert.equal(F.glide({ x: 0, y: 0 }, { x: 5000, y: 0 }).slice(-1)[0].ms, 380);
  assert.equal(F.glide({ x: 10, y: 10 }, { x: 11, y: 10 }).length, 1);
  assert.deepEqual(F.toScreen(0.5, 0.5, { x: 100, y: 50, w: 1921, h: 1081 }), { x: 1060, y: 590 });
  assert.equal(F.toScreen(1.2, 0.5, { x: 0, y: 0, w: 100, h: 100 }), null);
  const n = F.nudge({ fx: 0.5, fy: 0.5 }, 0.01, () => 0.999);
  assert.ok(Math.abs(n.fy - 0.5) <= 0.01 && Math.abs(n.fx - 0.5) <= 0.01);
});

test('measured places follow the game in a 16:9 window', () => {
  const f = F.frame(1920, 1080);
  assert.ok(Math.abs(f.pt({ x: 1000, y: 535, a: 'c' }).x - 960) < 1, 'the middle stays the middle');
  assert.ok(f.pt({ x: 0, y: 0, a: 'l' }).x === 0 && Math.abs(f.pt({ x: 2000, y: 0, a: 'r' }).x - 1920) < 1e-9);
  const o = F.frame(2000, 1070);
  assert.ok(Math.abs(o.pt({ x: 222, y: 934, a: 'c' }).x - 222) < 0.5, 'the owner\'s pictures are the measure');
});
