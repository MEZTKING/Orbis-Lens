// Vision core: event bus (delivery, log, request/reply) and the repeat gate.
const test = require('node:test');
const assert = require('node:assert');
const { createBus, repeatGate, brightMask, maskDiff, LOG_KEY, LOG_MAX } = require('../js/vision/core.js');

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
/** Fake BroadcastChannel network: messages go to every other channel. */
function network() {
  const chans = [];
  return () => {
    const c = { onmessage: null, postMessage: (msg) => chans.filter((x) => x !== c).forEach((x) => x.onmessage && x.onmessage({ data: JSON.parse(JSON.stringify(msg)) })) };
    chans.push(c);
    return c;
  };
}

test('publish reaches listeners in this window and other windows', () => {
  const net = network();
  const a = createBus({ channel: net() });
  const b = createBus({ channel: net() });
  const gotA = [];
  const gotB = [];
  a.on('gear:*', (d) => gotA.push(d.n));
  b.on(['gear:item', 'screen:changed'], (d) => gotB.push(d.n));
  a.publish('gear:item', { n: 1 });
  b.publish('screen:changed', { n: 2 });
  a.publish('guild:name-read', { n: 3 });
  assert.deepStrictEqual(gotA, [1]);
  assert.deepStrictEqual(gotB, [1, 2]);
});

test('facts are logged (capped), status/commands/replies are not', () => {
  const storage = memStorage();
  const bus = createBus({ storage });
  bus.publish('vision:status', { watching: true });
  bus.publish('cmd:start', null);
  for (let i = 0; i < LOG_MAX + 5; i++) bus.publish('gear:item', { i });
  const log = bus.log();
  assert.strictEqual(log.length, LOG_MAX);
  assert.ok(log.every((e) => e.type === 'gear:item'));
  assert.strictEqual(log[log.length - 1].data.i, LOG_MAX + 4);
  assert.ok(storage.getItem(LOG_KEY));
});

test('request/reply across windows, errors and timeouts', async () => {
  const net = network();
  const watcher = createBus({ channel: net() });
  const page = createBus({ channel: net() });
  watcher.handle('snapshot', (d) => ({ w: 1280, h: 720, asked: d.why }));
  watcher.handle('teach', () => {
    throw new Error('not watching');
  });
  assert.deepStrictEqual(await page.request('snapshot', { why: 'calibrate' }), { w: 1280, h: 720, asked: 'calibrate' });
  await assert.rejects(page.request('teach', {}), /not watching/);
  await assert.rejects(page.request('nobody-answers', {}, 50), /timeout/);
});

test('request works inside the watcher window itself', async () => {
  const bus = createBus();
  bus.handle('status', () => 'ok');
  assert.strictEqual(await bus.request('status'), 'ok');
});

test('repeat gate lets a value through once, on the n-th repeat', () => {
  const g = repeatGate(2);
  assert.deepStrictEqual(['a', 'a', 'a', 'b', 'b', null, 'b', 'b'].map((v) => g.push(v)), [false, true, false, false, true, false, false, true]);
  g.reset();
  assert.strictEqual(g.push('a'), false);
});

test('repeatGate.peek: would the next push pass, without changing anything (#149)', () => {
  const g = repeatGate(2);
  assert.equal(g.peek('a'), false);
  g.push('a');
  assert.equal(g.peek('b'), false);
  assert.equal(g.peek('a'), true);
  assert.equal(g.peek('a'), true); // (nothing changed)
  assert.equal(g.push('a'), true);
  assert.equal(g.peek('a'), false);
});

test('"the same picture?" for a panel of text: a changed digit is different, the same picture is not (#149)', () => {
  const W = 40, H = 10;
  // a dark panel with bright "text": pixels listed as [x, y]
  const pic = (px) => {
    const d = new Uint8ClampedArray(W * H * 4).fill(30);
    for (const [x, y] of px) d.set([240, 240, 240, 255], (y * W + x) * 4);
    return brightMask(d, W * H);
  };
  const text = [];
  for (let x = 2; x < 30; x += 3) for (let y = 2; y < 8; y++) text.push([x, y]);
  const a = pic(text);
  assert.equal(a.count, text.length);
  assert.equal(maskDiff(a, pic(text)), 0);
  // a digit drawn elsewhere: a dozen pixels
  const other = pic([...text.filter(([x]) => x !== 26), ...[2, 3, 4, 5, 6, 7].map((y) => [35, y])]);
  assert.equal(maskDiff(a, other), 12);
  assert.equal(maskDiff(a, other, 3), Infinity); // counted up to `stop` only
  assert.ok(maskDiff(a, pic([...text, [38, 1]]), 3) <= 3); // a stray pixel or two is still the same picture
  // yellow text counts as bright, a dark red panel does not
  const y = new Uint8ClampedArray(8).fill(0);
  y.set([230, 200, 60, 255], 0);
  y.set([120, 20, 20, 255], 4);
  assert.deepEqual([...brightMask(y, 2).bits], [1, 0]);
  // other sizes, or nothing to compare with
  assert.equal(maskDiff(a, brightMask(new Uint8ClampedArray(16), 4)), Infinity);
  assert.equal(maskDiff(a, null), Infinity);
});
