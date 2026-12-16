/*
 * The GAME WATCHER (vision hub). One per app: captures the game once, keeps track of which screen is
 * showing, runs the registered readers on their own screen, and publishes what they find on E7Bus.
 * Modules never touch pixels; they listen to events (see js/vision/core.js, js/vision/client.js).
 *
 * Host page: vision.html (desktop app: a hidden window that starts with the app and keeps watching
 * whatever page you're on) or live.html in a browser (<body data-vision-host="browser">). Anywhere
 * else this file does nothing, so pages can't start a second watcher by accident.
 *
 *   E7Vision.register({ id, label, screen, every, module, ready(), hasBoxes(), read(ctx), idle(ctx) })
 *   ctx: { source, w, h, crop(rect, {minH, filter}), ocr(canvas, {line}), publish(type, data), note(text),
 *          soon(ms), freeze() -> a ctx on a kept copy of the picture, live() }
 *   ocr(canvas, { line: true }) reads ONE line of text (Tesseract page mode 7: names under icons); { psm, chars }: another
 *   page mode, only these characters (digits of a gear value)
 *   ocrWords(canvas) -> [{ text, conf, x, y }] scattered words with their centres (page mode 11: labels on a picture)
 *
 * Commands it answers (E7Bus.request): start, stop, status, snapshot, teach, save-picture, snap (a quick snap, #109).
 * Events it publishes: vision:status (every 3 s + on change), vision:started / vision:stopped,
 * vision:warning, screen:changed, plus whatever readers publish.
 * Only READS the screen; never sends anything to the game.
 */
(function () {
  'use strict';
  const mode = document.body && document.body.dataset.visionHost;
  const isHost = mode === 'always' || (mode === 'browser' && !window.E7Desktop);
  const bus = window.E7Bus;
  const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const readers = [];
  let stream = null;
  let video = null;
  let source = null;
  let timer = null;
  let beat = null;
  let since = null;
  let captureName = '';
  let lastScreen = null;

  const wOf = (src) => (src ? src.videoWidth || src.width : 0);
  const hOf = (src) => (src ? src.videoHeight || src.height : 0);
  const w = () => wOf(source);
  const h = () => hOf(source);
  // A pass every quarter second (DEVLOG #149; half a second before). A pass with nothing to read costs a few
  // milliseconds (which screen is it; a reader's quick look), and the readers keep their own pace (`every`): this only
  // shortens the wait before a new screen or a newly opened item is first looked at.
  const TICK = 250;
  let gen = 0; // bumped on every stop / start: a snap run from before then must not touch the new source (DEVLOG #111)

  function register(r) {
    if (!isHost) return;
    readers.push({ every: 1500, last: 0, busy: false, note: '', ready: () => true, hasBoxes: () => false, ...r });
    status();
  }

  // ------------------------------------------------------------- shared tools for readers
  function crop(rect, { minH = 48, filter = 'grayscale(1) contrast(1.6)' } = {}, from = source) {
    const bw = rect.w * wOf(from);
    const bh = rect.h * hOf(from);
    const scale = Math.max(1, minH / Math.max(1, bh));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bw * scale));
    cv.height = Math.max(1, Math.round(bh * scale));
    const cx = cv.getContext('2d');
    if (filter) cx.filter = filter;
    cx.drawImage(from, rect.x * wOf(from), rect.y * hOf(from), bw, bh, 0, 0, cv.width, cv.height);
    return cv;
  }
  // Text readers by language. English is the default; names of players on the Japanese / Korean / Asian servers need
  // that script's data ('jpn', 'kor', 'chi_tra'; loaded from the same CDN the first time, a few MB each; DEVLOG #55).
  // English has a small pool (DEVLOG #91): up to 4 readers working at once (one fewer than the PC's cores), so the
  // inventory's 16 items (about 80 readings) are read side by side instead of one after another.
  const POOL = Math.max(1, Math.min(4, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2) - 1));
  const pools = {}; // lang -> [{ wk: Promise<worker>, chain: Promise, pending: number }]
  async function loadLib() {
    if (window.Tesseract) return;
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = TESSERACT_URL;
      s.onload = res;
      s.onerror = () => rej(new Error('Could not load the text reader.'));
      document.head.appendChild(s);
    });
  }
  /** The least busy reader for a language (a new one while the pool isn't full and all are busy). */
  function slotFor(lang) {
    const list = pools[lang] || (pools[lang] = []);
    const size = lang === 'eng' ? POOL : 1;
    const free = list.slice().sort((a, b) => a.pending - b.pending)[0];
    if (free && (free.pending === 0 || list.length >= size)) return free;
    const slot = { wk: loadLib().then(() => window.Tesseract.createWorker(lang)), chain: Promise.resolve(), pending: 0 };
    slot.wk.catch(() => {
      // failed to start: forget it, the next job tries again
      const i = list.indexOf(slot);
      if (i >= 0) list.splice(i, 1);
    });
    list.push(slot);
    return slot;
  }
  function onSlot(lang, fn) {
    const slot = slotFor(lang);
    slot.pending++;
    const job = slot.chain.then(async () => fn(await slot.wk));
    slot.chain = job.catch(() => {}).finally(() => slot.pending--);
    return job;
  }
  function ocr(canvas, opts = {}) {
    return onSlot(opts.lang || 'eng', async (wk) => {
      // opts.psm: another page mode (e.g. '8' one word); opts.chars: only these characters (reset for every other job)
      await wk.setParameters({ tessedit_pageseg_mode: opts.psm || (opts.line ? '7' : '3'), tessedit_char_whitelist: opts.chars || '' });
      const { data } = await wk.recognize(canvas);
      // opts.lines: keep one line per row of text (a column of numbers)
      const text = opts.lines ? ((data && data.text) || '').split(/\n/).map((l) => l.trim()).filter(Boolean).join('\n') : ((data && data.text) || '').replace(/\n+/g, ' ').trim();
      // opts.full: also how sure the reader is (0–100) and which language data was used
      return opts.full ? { text, conf: Math.round((data && data.confidence) || 0), lang: opts.lang || 'eng' } : text;
    });
  }

  function ocrWords(canvas) {
    return onSlot('eng', async (wk) => {
      await wk.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
      const { data } = await wk.recognize(canvas);
      return ((data && data.words) || []).map((w) => ({ text: w.text, conf: w.confidence, x: (w.bbox.x0 + w.bbox.x1) / 2, y: (w.bbox.y0 + w.bbox.y1) / 2 }));
    });
  }

  // ------------------------------------------------------------- status
  function status() {
    if (!isHost) return null;
    const SW = window.E7Screens;
    const s = {
      watching: !!source,
      name: captureName,
      since,
      screen: SW ? SW.current() : null,
      screenLabel: SW && SW.current() ? SW.label(SW.current()) : '',
      readers: readers.map((r) => ({ id: r.id, label: r.label || r.id, ready: !!r.ready(), note: r.note || '' })),
      desktop: !!window.E7Desktop,
    };
    bus.publish('vision:status', s);
    return s;
  }
  function warnStaleBoxes() {
    const GA = window.GameArea;
    if (!GA || !GA.isStale) return;
    for (const r of readers) {
      if (r.module && r.hasBoxes() && GA.isStale(r.module, source)) bus.publish('vision:warning', { reader: r.id, module: r.module, text: `${r.label || r.id}: the boxes were drawn on a different picture (before the game window / game area changed). Draw them again.` });
    }
  }

  // ------------------------------------------------------------- capture
  let starting = null;
  /** Start watching (one capture; a second call while starting waits for the first). */
  function start() {
    if (source) return Promise.resolve(status());
    if (!starting) starting = doStart().finally(() => (starting = null));
    return starting;
  }
  /** The game window / screen choice changed: watch the new one. */
  async function restart() {
    if (starting) return starting;
    stop();
    return start();
  }
  async function doStart() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error('This browser cannot capture the screen. Use Chrome or Edge on PC, or the desktop app.');
    let s;
    try {
      s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false });
    } catch (_) {
      throw new Error(window.E7Desktop ? 'No game window to watch (not chosen, or not found). Choose it in the menu: Game window → Pick the game window…' : 'Capture was cancelled.');
    }
    stream = s;
    const v = document.createElement('video');
    v.muted = true;
    v.srcObject = s;
    await v.play();
    s.getVideoTracks()[0].addEventListener('ended', stop);
    const src = window.GameArea ? await window.GameArea.wrap(v) : v;
    if (stream !== s) return status(); // stopped meanwhile
    if (!src) {
      stop();
      throw new Error('No game area chosen.');
    }
    video = v;
    source = src;
    gen++;
    const dc = window.E7Desktop && window.E7Desktop.capture();
    captureName = (dc && dc.name) || s.getVideoTracks()[0].label || 'screen';
    since = new Date().toISOString();
    timer = setInterval(() => !snapping && tick(), TICK); // (snaps being read: they have the readers, DEVLOG #111)
    // one text reader ready before the first thing to read (DEVLOG #149): starting it took the first reading a second
    // or more. The others of the pool still start when several lines are read at once.
    try { slotFor('eng').wk.catch(() => {}); } catch (_) { /* no text reader: readers say so when they need it */ }
    startRing();
    bus.publish('vision:started', { name: captureName });
    if (window.E7Diag) window.E7Diag.log('watcher', `started watching "${captureName}"`, { size: [w(), h()], frameKey: window.GameArea ? window.GameArea.frameKey(source) : 'full' });
    warnStaleBoxes();
    return status();
  }
  function stop() {
    const was = !!source;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (source && source.stopGameArea) source.stopGameArea();
    stream = video = source = null;
    gen++;
    snaps.length = 0; // (snaps of the old picture are not read after the next start)
    liveSource = null;
    stopRing();
    clearInterval(timer);
    timer = null;
    clearTimeout(nudgeTimer);
    nudgeTimer = null;
    since = null;
    for (const k of Object.keys(working)) {
      if (working[k].timer) clearTimeout(working[k].timer);
      delete working[k];
    }
    if (window.E7Overlay) ['gear', 'guild', 'busy'].forEach((l) => window.E7Overlay.clear(l));
    if (was) bus.publish('vision:stopped', {});
    return status();
  }

  // ------------------------------------------------------------- "working…" on the game (DEVLOG #56)
  // A reader that needs a while (reading names in several languages) or needs the user says so: ctx.busy(text) shows a
  // small card with a spinner at the top of the game, ctx.done(text) turns it into a result line that leaves after 8 s
  // (ctx.done(text, { ask: true }): the app needs the user, e.g. names to check; stays 15 s). A reader that ends
  // without saying done just takes its card away. Also on the bus: vision:busy { reader, text, done, ask }.
  const working = {}; // reader id -> { text, done, ask, timer }
  function showWorking() {
    if (!window.E7Overlay) return;
    window.E7Overlay.post('busy', Object.values(working).map((w) => ({ kind: 'busy', x: 0.5, y: 0.085, title: w.text, done: !!w.done, ask: !!w.ask })));
  }
  function setWorking(r, text, opts) {
    const was = working[r.id];
    if (was && was.timer) clearTimeout(was.timer);
    if (!text) {
      if (!was) return;
      delete working[r.id];
    } else {
      const o = opts || {};
      working[r.id] = { text: String(text), done: !!o.done, ask: !!o.ask, timer: o.done ? setTimeout(() => setWorking(r, ''), o.ask ? 15000 : 8000) : null };
      if (was && was.text === working[r.id].text && was.done === working[r.id].done) return;
    }
    bus.publish('vision:busy', { reader: r.id, text: text ? String(text) : '', done: !!(opts && opts.done), ask: !!(opts && opts.ask) });
    showWorking();
  }

  // ------------------------------------------------------------- the loop
  // the picture is pinned for the whole read (DEVLOG #111): a reader that is still reading text when a snap (or the live
  // picture again) comes in finishes on the picture it started with, never half of one and half of another
  const ctxFor = (r, src = source) => ({
    // look again soon (0.4 s), not after the reader's whole interval: the picture just changed (a list scrolling),
    // DEVLOG #91
    // soon(ms): sooner still (a reader waiting for the picture to hold still), with a pass of its own after `ms`
    // instead of the next half-second one (DEVLOG #149)
    soon: (ms) => {
      r.soon = Math.max(50, Math.min(400, Number(ms) || 400));
      if (ms && src === source && !snapping) nudge(r.soon);
    },
    // the picture as it is now, kept: everything read from the returned ctx is of ONE picture, however long the
    // reading takes and whatever the game shows meanwhile (DEVLOG #149)
    freeze: () => {
      const c = document.createElement('canvas');
      c.width = wOf(src);
      c.height = hOf(src);
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      for (const k of ['areaKey', 'isGameArea', 'snapId']) if (src && src[k] !== undefined) c[k] = src[k];
      return ctxFor(r, c);
    },
    /** Is this ctx's picture the one being watched right now (false for a frozen copy or a snap that is over)? */
    live: () => src === source,
    busy: (text) => setWorking(r, text),
    done: (text, opts) => setWorking(r, text, { done: true, ask: !!(opts && opts.ask) }),
    get source() {
      return src;
    },
    w: () => wOf(src),
    h: () => hOf(src),
    crop: (rect, o) => crop(rect, o, src),
    ocr,
    ocrWords,
    // read from a quick snap: the event says which (`snap`), so a page can put together what belongs to one picture
    // (a player's name and their defense, DEVLOG #114)
    publish: (type, data) => bus.publish(type, src && src.snapId && data && typeof data === 'object' ? { ...data, snap: src.snapId } : data),
    note: (t) => {
      if (r.note !== t) {
        r.note = t;
        status();
      }
    },
  });
  // ------------------------------------------------------------- developer tool: collect screenshots
  // Desktop menu Developer → Collect screenshots automatically. Saves the game picture (PNG) whenever the scene
  // changes and stays changed for 2 passes (not mid-animation), at most every 2 s, and once a minute otherwise.
  // Next to it: what the watcher thought (screen, reader notes), so readers can be checked against the picture.
  const devOn = () => !!(window.E7Desktop && window.E7Desktop.dev && window.E7Desktop.dev().on);
  let dev = { on: false, fp: null, cand: null, candN: 0, at: 0 };
  const fpCanvas = document.createElement('canvas');
  function fingerprint() {
    const S = window.RTAScreens;
    fpCanvas.width = S.W;
    fpCanvas.height = S.H;
    const c = fpCanvas.getContext('2d', { willReadFrequently: true });
    c.drawImage(source, ...S.refCrop(w(), h()), 0, 0, S.W, S.H); // middle 16:9 part (any window shape)
    return S.fingerprint(c.getImageData(0, 0, S.W, S.H).data);
  }
  function devShot(reason) {
    const cv = document.createElement('canvas');
    cv.width = w();
    cv.height = h();
    cv.getContext('2d').drawImage(source, 0, 0);
    const SW = window.E7Screens;
    const meta = { at: new Date().toISOString(), reason, capture: captureName, size: [cv.width, cv.height], screen: SW && SW.current(), screenLabel: SW && SW.current() ? SW.label(SW.current()) : '', readers: readers.map((r) => ({ id: r.id, ready: !!r.ready(), note: r.note || '' })), frameKey: window.GameArea ? window.GameArea.frameKey(source) : 'full' };
    window.E7Desktop.saveDevShot(cv.toDataURL('image/png'), meta);
    dev.at = Date.now();
  }
  function devTick() {
    if (!devOn() || !window.RTAScreens) return;
    const fp = fingerprint();
    const S = window.RTAScreens;
    const now = Date.now();
    if (!dev.fp) {
      dev.fp = fp;
      return devShot('first picture');
    }
    if (S.similarity(fp, dev.fp) < 0.93) {
      // the scene changed: wait until it holds still for a moment
      if (dev.cand && S.similarity(fp, dev.cand) > 0.98) dev.candN++;
      else {
        dev.cand = fp;
        dev.candN = 1;
      }
      if (dev.candN >= 2 && now - dev.at > 2000) {
        dev.fp = fp;
        dev.cand = null;
        devShot('scene changed');
      }
    } else if (now - dev.at > 60000) devShot('once a minute');
  }

  // a pass of its own for a reader that asked to look again very soon (ctx.soon(ms)): one at a time
  let nudgeTimer = null;
  function nudge(ms) {
    if (nudgeTimer || !timer) return;
    nudgeTimer = setTimeout(() => {
      nudgeTimer = null;
      if (source && !snapping) tick();
    }, ms + 5);
  }
  /** One pass: screen detection, then each due reader. `force` ignores reader intervals (tests). */
  async function tick(force) {
    if (!source) return;
    try {
      devTick();
    } catch (_) { /* never let the dev tool break reading */ }
    const SW = window.E7Screens;
    if (SW) {
      SW.update(source);
      if (SW.current() !== lastScreen) {
        lastScreen = SW.current();
        bus.publish('screen:changed', { screen: lastScreen, label: lastScreen ? SW.label(lastScreen) : '' });
        status();
      }
    }
    const now = Date.now();
    const jobs = [];
    // reading speed (DEVLOG #83): fastest ×0.25 (#91), fast ×0.5, normal ×1, slow ×2 of each reader's own interval
    const pace = window.E7VisionSpeed ? window.E7VisionSpeed.factor() : 1;
    for (const r of readers) {
      if (r.busy || (!force && now - r.last < (r.soon ? Math.min(r.soon === true ? 400 : r.soon, r.every * pace) : r.every * pace)) || !r.ready()) continue;
      r.soon = false;
      const ctx = ctxFor(r);
      if (r.screen && SW && !SW.allowed(r.screen)) {
        if (r.idle) r.idle(ctx);
        continue;
      }
      r.busy = true;
      r.last = now;
      jobs.push(
        Promise.resolve()
          .then(() => r.read(ctx))
          .catch((e) => ctx.note('Error: ' + ((e && e.message) || e)))
          .finally(() => {
            r.busy = false;
            if (working[r.id] && !working[r.id].done) setWorking(r, ''); // ended without a result: no card left behind
          }),
      );
    }
    await Promise.all(jobs);
  }

  // ------------------------------------------------------------- commands
  if (isHost) {
    bus.handle('start', () => start());
    bus.handle('stop', () => stop());
    bus.handle('status', () => status());
    bus.handle('snapshot', () => {
      if (!source) throw new Error('The game watcher is not watching. Start it first.');
      const cv = document.createElement('canvas');
      cv.width = w();
      cv.height = h();
      cv.getContext('2d').drawImage(source, 0, 0);
      return { url: cv.toDataURL('image/jpeg', 0.92), w: cv.width, h: cv.height, frameKey: window.GameArea ? window.GameArea.frameKey(source) : 'full' };
    });
    bus.handle('snap', () => ({ ok: snap(), left: snaps.length + (reading ? 1 : 0) }));
    bus.handle('save-picture', async (d) => {
      if (!source) throw new Error('The game watcher is not watching, so there is no game picture to save.');
      const pic = await window.E7Pictures.capture(source, (d && d.note) || 'saved by hand');
      bus.publish('picture:saved', { id: pic.id, at: pic.at, note: pic.note });
      return { id: pic.id };
    });
    bus.handle('teach', (d) => {
      if (!source) throw new Error('The game watcher is not watching. Start it first.');
      window.E7Screens.teach(source, d.screen);
      return { screen: d.screen, examples: window.E7Screens.refs().filter((x) => x.screen === d.screen).length };
    });
    beat = setInterval(status, 3000);
    setTimeout(status, 0);
  }

  // ------------------------------------------------------------- quick snaps (DEVLOG #109)
  // A hotkey (desktop: Ctrl+Shift+D) keeps the game picture as it is right now; the snaps are read one after another
  // (every reader, as if that picture stood still on the screen), then live reading goes on. So the owner can flick
  // through defenses and battle windows without waiting for each reading.
  const snaps = [];
  let snapping = false;
  let reading = false; // a snap is being read now
  let liveSource = null; // the live picture while snaps are read (a snap taken then is of the game, not of a snap)
  const SNAP_MAX = 40; // (right-click snaps, DEVLOG #110: many clicks in a row; the oldest unread ones go)
  const SNAP_CARD = { id: 'snaps', label: 'Quick snaps' };
  const showSnaps = (n) => setWorking(SNAP_CARD, n ? `📸 Reading snaps: ${n} left` : '');
  // Recent pictures (DEVLOG #111): a right-click is seen a few dozen ms after it happened, and the app may be busy a
  // moment longer; meanwhile the game may already be going back. So the last few pictures are kept (one every 100 ms,
  // desktop only) and a snap `at` a time takes the newest one from before then.
  const RING = 5; // (half a second)
  let ring = [];
  let ringTimer = null;
  function startRing(force) {
    stopRing();
    if (!window.E7Desktop && !force) return;
    ringTimer = setInterval(() => {
      const from = (snapping && liveSource) || source;
      const fw = wOf(from);
      const fh = hOf(from);
      if (!fw || !fh) return;
      const e = ring.length >= RING ? ring.shift() : { c: document.createElement('canvas') };
      if (e.c.width !== fw || e.c.height !== fh) {
        e.c.width = fw;
        e.c.height = fh;
      }
      try {
        e.c.getContext('2d').drawImage(from, 0, 0, fw, fh);
        e.t = Date.now();
        ring.push(e);
      } catch (_) { /* a frame not ready yet */ }
    }, 100);
  }
  function stopRing() {
    clearInterval(ringTimer);
    ringTimer = null;
    ring = [];
  }
  let lastSnap = { fp: null, t: 0 };
  let snapSeq = 0;
  const smallFp = (c) => {
    const S = window.RTAScreens;
    if (!S) return null;
    const k = document.createElement('canvas');
    k.width = S.W;
    k.height = S.H;
    const cx = k.getContext('2d', { willReadFrequently: true });
    cx.drawImage(c, ...S.refCrop(c.width, c.height), 0, 0, S.W, S.H);
    return S.fingerprint(cx.getImageData(0, 0, S.W, S.H).data);
  };
  /** snap(pic, { at }) -> true | 'same' | false. pic: a given picture (tests); at: when (ms) the click happened. */
  function snap(pic, { at = 0 } = {}) {
    const live = (snapping && liveSource) || source;
    let from = pic || live;
    if (!source || !from) return false;
    if (!pic && at && ring.length) {
      const before = ring.filter((e) => e.t <= at);
      from = (before.length ? before[before.length - 1] : ring[0]).c;
    }
    const c = document.createElement('canvas');
    c.width = from.videoWidth || from.width;
    c.height = from.videoHeight || from.height;
    if (!c.width || !c.height) return false;
    c.getContext('2d').drawImage(from, 0, 0, c.width, c.height);
    // the picture's frame (window / area) for the readers' calibration checks, like the live one
    if (live) {
      c.areaKey = live.areaKey;
      c.isGameArea = live.isGameArea;
    }
    // the same screen as the snap just before (two right-clicks on one screen within 5 s): once is enough. Two different
    // battle windows of one layout measure about 0.93 (the owner's pictures), the same screen again 0.99+.
    let fp = null;
    try {
      fp = smallFp(c);
    } catch (_) { /* no screen data: keep it */ }
    const now = Date.now();
    if (!pic && fp && lastSnap.fp && now - lastSnap.t < 5000 && window.RTAScreens.similarity(fp, lastSnap.fp) > 0.99) return 'same';
    lastSnap = { fp, t: now };
    c.snapId = ++snapSeq;
    snaps.push(c);
    if (snaps.length > SNAP_MAX) snaps.splice(0, snaps.length - SNAP_MAX);
    showSnaps(snaps.length + (reading ? 1 : 0));
    runSnaps();
    return true;
  }
  const busyReaders = () => readers.some((r) => r.busy);
  /** wait until no reader is in the middle of a read (at most `ms`), so every reader reads the next picture */
  async function idle(ms = 15000) {
    const t0 = Date.now();
    while (busyReaders() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 50));
  }
  async function runSnaps() {
    if (snapping) return;
    snapping = true;
    const g = gen;
    const live = (liveSource = source);
    let cur = null;
    try {
      while (snaps.length && source && gen === g) {
        await idle(); // reads of the picture before (live or the last snap) finish first
        if (gen !== g || !source) break;
        const c = snaps.shift();
        if (!c) break;
        showSnaps(snaps.length + 1);
        reading = true;
        source = cur = c;
        // the same picture a few times: the readers' "stood still" checks pass, then each reads it once
        for (let i = 0; i < 6 && source === c && gen === g; i++) {
          await tick(true);
          await new Promise((r) => setTimeout(r, 120));
        }
        if (gen === g) bus.publish('vision:snap-read', { snap: c.snapId }); // every reader has had this picture
      }
    } finally {
      // back to the live picture, unless watching stopped or started again meanwhile (then the new one stays)
      if (gen === g && source && source === cur) source = live;
      snapping = reading = false;
      if (gen === g) liveSource = null;
      showSnaps(0);
      bus.publish('vision:snaps-done', {});
    }
  }
  window.E7Vision = { isHost, register, start, restart, stop, tick, status, snap, snapsLeft: () => snaps.length + (reading ? 1 : 0), isWatching: () => !!source, _useSource: (s) => ((source = s), (captureName = captureName || 'test'), status()), _readers: readers, _startRing: () => startRing(true), _loop: (on) => { clearInterval(timer); timer = on ? setInterval(() => !snapping && tick(), TICK) : null; } };
})();
