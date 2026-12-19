/*
 * Artena's Idle Forge helper (DEVLOG #152): the pure part.
 *
 * The owner's decision of 2026-12-19 ("add an application to automate artena idle forge by being able to sell all when
 * needed, auto upgrade and do challanges, use the same mouse movements from the auto ss farm"): the second part of
 * Orbis Lens that clicks in the game, only while a run the owner started is going (see CLAUDE.md).
 *
 *   reader   js/vision/readers/forge.js   reads the forge's screens (text at measured places) -> 'forge:screen'
 *   this     what is on the screen -> the ONE next step (a click at a place where the text was just seen, a
 *            right-click = the game's "back", or wait), with every safety stop
 *   clicker  desktop/forgebot.js          moves the pointer the way the Secret Shop engine does and clicks
 *   card     js/forge-app.js on pve.html
 *
 *   POS, frame(W, H)                 the measured places (on the owner's 2000 × 1070 pictures) -> picture pixels
 *   amount(text) / ratio(text)       "98.86M" -> 98860000 · "1790/1790" -> { n, of }
 *   classify(texts)                  -> 'main' | 'storage' | 'confirm' | 'upgrade' | 'promotion' | 'info' | 'popup' | 'other'
 *   check(settings)                  -> { ok, error, settings }
 *   start(settings, now) / decide(state, screen, now) -> { state, step }   step: { act: 'click'|'back'|'wait'|'stop', … }
 *   done(state, step, ok, now)       what the clicker answered
 *   glide(from, to, scale)           the pointer's path: the Secret Shop engine's movement (eased, 0.12–0.38 s)
 *   toScreen(fx, fy, rect)           a place on the game picture -> a screen pixel in the game window
 */
(function (root) {
  'use strict';

  // Places measured on the owner's pictures (2000 × 1070). a: how the game keeps it when the window is narrower:
  // 'c' with the middle (dialogs, the counters under the anvil), 'l' / 'r' with the left / right edge (the title, the
  // silver, the round buttons). Text boxes are a little larger than the text so either way still finds it.
  const POS = {
    title: { x: 20, y: 18, w: 560, h: 66, a: 'l' }, // "Artena's Idle Forge"
    silver: { x: 1725, y: 28, w: 125, h: 46, a: 'r' }, // 98.86M
    level: { x: 932, y: 120, w: 136, h: 34, a: 'c' }, // "1060 / 1060" in the level ring
    challenge: { x: 820, y: 166, w: 360, h: 60, a: 'c' }, // the "Challenge" button above the forge
    upgradeBtn: { x: 0, y: 690, w: 230, h: 70, a: 'l' }, // the label under the round Upgrade button
    full: { x: 1340, y: 845, w: 190, h: 55, a: 'c' }, // the red "Full" tag
    storage: { x: 1290, y: 898, w: 210, h: 62, a: 'c' }, // "1790/1790"
    dlgTitle: { x: 820, y: 122, w: 360, h: 62, a: 'c' }, // "Storage"
    midTitle: { x: 760, y: 222, w: 480, h: 50, a: 'c' }, // "Promotion Rewards" / "Crafting Info"
    cond: { x: 780, y: 500, w: 440, h: 46, a: 'c' }, // "Promotion Challenge Condition (4/4)"
    sheetTitle: { x: 820, y: 402, w: 360, h: 54, a: 'c' }, // "Upgrade" (the bottom sheet)
    button: { x: 860, y: 898, w: 280, h: 62, a: 'c' }, // "Sell All" / "Challenge" in a dialog
    tap: { x: 840, y: 1008, w: 320, h: 50, a: 'c' }, // "Tap to close."
    confirm: { x: 500, y: 560, w: 1000, h: 300, a: 'c' }, // the buttons of a question box (not seen yet)
  };
  // The upgrade sheet's cards (five fully in view): name, cost on the button, the button's middle.
  const CARDS = [222, 556, 890, 1224, 1558].map((cx) => ({
    name: { x: cx - 135, y: 550, w: 270, h: 44, a: 'c' },
    cost: { x: cx - 70, y: 912, w: 175, h: 46, a: 'c' },
    at: { x: cx, y: 934, a: 'c' },
  }));

  /** The measured places on a picture of W × H: the game keeps 16:9 in the middle (as js/vision/readers/craft-result.js). */
  function frame(W, H) {
    const k = H / 1070;
    const off = (W - (H * 16) / 9) / 2;
    const X = (x, a) => (a === 'l' ? x * k : a === 'r' ? W - (2000 - x) * k : off + (x - 49) * k);
    const box = (r) => ({ x: Math.max(0, X(r.x, r.a)), y: r.y * k, w: Math.min(W, r.w * k), h: r.h * k });
    const pt = (r) => ({ x: X(r.x, r.a), y: r.y * k });
    return { k, X, box, pt, W, H };
  }

  const MULT = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
  /** "98.86M" -> 98860000; "1,850" -> 1850; null if it isn't one clean amount. */
  function amount(text) {
    const t = String(text == null ? '' : text).replace(/\s+/g, '').replace(/[Oo](?=[\d.,]*[KMBT]?$)/g, '0');
    const m = t.match(/(\d[\d,]*(?:\.\d+)?)([KMBT])?(?:\/s)?$/i);
    if (!m) return null;
    const n = Number(m[1].replace(/,/g, '')) * (m[2] ? MULT[m[2].toUpperCase()] : 1);
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  /** "1790/1790" or "1060 / 1060" -> { n: 1790, of: 1790 } (null when it doesn't read as one). */
  function ratio(text) {
    const m = String(text || '').replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').match(/(\d[\d,]*)\s*\/\s*(\d[\d,]*)/);
    if (!m) return null;
    const n = Number(m[1].replace(/,/g, ''));
    const of = Number(m[2].replace(/,/g, ''));
    return of > 0 && n <= of * 1.5 ? { n, of } : null;
  }

  const has = (t, re) => re.test(String(t || ''));
  /**
   * Which forge screen this is, from the text read at the measured places.
   * texts: { title, dlgTitle, midTitle, sheetTitle, tap, button, upgradeBtn, confirm }
   */
  function classify(t) {
    const tap = has(t.tap, /tap\s*to\s*close/i);
    if (tap && has(t.dlgTitle, /storage/i) && has(t.button, /sell/i)) return 'storage';
    if (tap && has(t.midTitle, /promotion/i)) return 'promotion';
    if (tap && has(t.midTitle, /crafting\s*info/i)) return 'info';
    if (tap) return 'popup';
    if (has(t.sheetTitle, /upgrade/i)) return 'upgrade';
    if (has(t.title, /idle\s*forge/i) && has(t.upgradeBtn, /upgrade/i)) return 'main';
    if (has(t.confirm, /\b(confirm|ok|yes)\b/i) || has(t.button, /\b(confirm|ok|yes)\b/i)) return 'confirm';
    return 'other';
  }

  const LIMITS = { delay: [0.3, 2], jitter: [0, 0.1], keep: [0, 1e13], sellAt: [50, 100], minutes: [1, 24 * 60] };
  const DEFAULTS = { sell: true, sellAt: 100, upgrade: true, keep: 0, challenge: true, delay: 0.5, jitter: 0.05, minutes: 120, stopKey: 'esc', order: 'cheapest' };
  const STOP_KEYS = /^(esc|[a-z0-9])$/;
  function num(v, [lo, hi], name, int) {
    if (typeof v === 'string' && !/^\s*\d+(\.\d+)?\s*$/.test(v)) return { error: `${name}: not a number.` };
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi || (int && !Number.isInteger(n))) return { error: `${name}: between ${lo} and ${hi}.` };
    return { n };
  }
  /** A run's settings, tidied; anything wrong is an error, never a guess. */
  function check(raw) {
    const s = { ...DEFAULTS, ...(raw || {}) };
    for (const k of ['sell', 'upgrade', 'challenge']) if (typeof s[k] !== 'boolean') return { ok: false, error: `${k}: on or off.` };
    if (!s.sell && !s.upgrade && !s.challenge) return { ok: false, error: 'Choose at least one thing to do.' };
    const out = { sell: s.sell, upgrade: s.upgrade, challenge: s.challenge };
    for (const [k, name, int] of [['sellAt', 'Sell when storage is this full (%)', true], ['keep', 'Silver to keep', false], ['delay', 'Pause between clicks (s)', false], ['jitter', 'Variation (s)', false], ['minutes', 'Stop after (minutes)', true]]) {
      const r = num(s[k] === '' || s[k] == null ? DEFAULTS[k] : s[k], LIMITS[k], name, int);
      if (r.error) return { ok: false, error: r.error };
      out[k] = r.n;
    }
    if (out.jitter > out.delay / 2) return { ok: false, error: 'Variation: at most half the pause.' };
    const key = String(s.stopKey || '').trim().toLowerCase();
    if (!STOP_KEYS.test(key)) return { ok: false, error: 'Stop key: Esc, or one letter or number.' };
    out.stopKey = key;
    if (!['cheapest', 'left'].includes(s.order)) return { ok: false, error: 'Upgrade order: cheapest first or left to right.' };
    out.order = s.order;
    return { ok: true, settings: out };
  }

  // timings (ms)
  const SETTLE = 700; // after a click, wait this long before trusting a picture
  const UPGRADE_AGAIN = 60 * 1000; // all too dear: look again after a minute (or when silver passes the cheapest)
  const CHALLENGE_AGAIN = 5 * 60 * 1000; // conditions not met / challenge didn't take
  const LOST = 15 * 1000; // not on the forge this long -> stop
  const SAME = 4; // the same click this many times with nothing changing -> stop
  const MAX_UPGRADE_TRIES = 2; // one card clicked this often without the silver going down -> leave it alone

  function start(settings, now) {
    return {
      phase: 'running',
      settings,
      startedAt: now,
      endsAt: now + settings.minutes * 60000,
      busyUntil: 0, // no picture from before this counts (the last click's effect may not show yet)
      pending: null, // a step sent to the clicker, not answered yet
      last: null, // { what, key, n } the last click and how often in a row
      lostSince: null,
      want: null, // 'sell' while the storage was opened to sell
      cheapest: null, // the cheapest upgrade cost seen when none was affordable
      upgradeAgain: 0,
      challengeAgain: 0,
      tries: {}, // upgrade card name -> clicks without the silver going down
      lastSilver: null,
      counts: { sold: 0, upgrades: 0, challenges: 0, clicks: 0 },
      log: [],
      why: '',
    };
  }

  const note = (st, now, text) => {
    st.log = [...st.log.slice(-49), { at: now, text }];
  };
  const stop = (st, now, why) => {
    const s = { ...st, phase: 'stopped', why, pending: null };
    note(s, now, 'Stopped: ' + why);
    return { state: s, step: { act: 'stop', why } };
  };
  const wait = (st, ms, why) => ({ state: st, step: { act: 'wait', ms, why } });
  function click(st, now, what, at, why, button = 'left') {
    if (!at || !Number.isFinite(at.fx) || !Number.isFinite(at.fy) || at.fx < 0 || at.fx > 1 || at.fy < 0 || at.fy > 1) return stop(st, now, `no place to click for "${what}"`);
    const key = `${what}@${Math.round(at.fx * 100)},${Math.round(at.fy * 100)}`;
    const n = st.last && st.last.key === key ? st.last.n + 1 : 1;
    if (n > SAME) return stop(st, now, `the game did not react to "${what}" (${SAME} times)`);
    const s = { ...st, last: { what, key, n }, pending: { what, at, button }, lostSince: null };
    note(s, now, why);
    return { state: s, step: { act: button === 'right' ? 'back' : 'click', what, fx: at.fx, fy: at.fy, why } };
  }

  /**
   * The one next step for what is on the screen now.
   * screen: { kind, t (when the picture was taken), silver, storage {n, of}, full, level {n, of}, cond {n, of},
   *           at: { storage, challenge, upgrade, sell, button, tap, confirm, sheet } ({fx, fy}), cards: [{ name, cost, at }] }
   */
  function decide(state, screen, now) {
    let st = state;
    if (st.phase !== 'running') return { state: st, step: { act: 'stop', why: st.why } };
    if (st.pending) return wait(st, 100, 'waiting for the click');
    if (now >= st.endsAt) return stop(st, now, 'time is up');
    if (!screen || (screen.t || 0) < st.busyUntil) return wait(st, 150, 'waiting for a fresh picture');
    const S = st.settings;
    const at = screen.at || {};
    if (screen.kind === 'other') {
      const since = st.lostSince == null ? now : st.lostSince;
      if (now - since >= LOST) return stop({ ...st, lostSince: since }, now, 'the forge is not on the screen');
      return wait({ ...st, lostSince: since }, 1000, 'not on the forge');
    }
    st = { ...st, lostSince: null };
    if (Number.isFinite(screen.silver)) {
      // silver went down after an upgrade click: it took
      // (and the same card may be clicked again: it is not "the game did not react")
      if (st.last && /^upgrade /.test(st.last.what) && st.lastSilver != null && screen.silver < st.lastSilver) st = { ...st, tries: {}, last: null };
      st = { ...st, lastSilver: screen.silver };
    }
    switch (screen.kind) {
      case 'main': {
        const st0 = screen.storage;
        const fill = st0 ? st0.n / st0.of : 0;
        if (S.sell && (screen.full || (st0 && fill * 100 >= S.sellAt)) && at.storage) return click({ ...st, want: 'sell' }, now, 'storage', at.storage, `Storage ${st0 ? `${st0.n}/${st0.of}` : 'full'}: open it to sell`);
        const lv = screen.level;
        if (S.challenge && lv && lv.n >= lv.of && at.challenge && now >= st.challengeAgain) return click(st, now, 'challenge', at.challenge, `Level bar full (${lv.n}/${lv.of}): open the challenge`);
        const spare = Number.isFinite(screen.silver) ? screen.silver - S.keep : null;
        const worth = spare != null && (st.cheapest == null || spare >= st.cheapest);
        if (S.upgrade && at.upgrade && worth && (now >= st.upgradeAgain || (st.cheapest != null && spare >= st.cheapest))) return click({ ...st, upgradeAgain: now + UPGRADE_AGAIN, cheapest: null }, now, 'upgrades', at.upgrade, 'Open the upgrades');
        return wait({ ...st, last: null }, 3000, 'nothing to do yet');
      }
      case 'storage':
        if (S.sell && st.want === 'sell' && at.sell) {
          const s = { ...st, want: 'sold' };
          s.counts = { ...s.counts, sold: s.counts.sold + 1 };
          return click(s, now, 'sell all', at.sell, `Sell all${Number.isFinite(screen.total) ? ` (${short(screen.total)})` : ''}`);
        }
        return click({ ...st, want: null }, now, 'close', at.tap, 'Close the storage');
      case 'confirm':
        if (st.want === 'sold' && at.confirm) return click({ ...st, want: null }, now, 'confirm sale', at.confirm, 'Confirm the sale');
        return stop(st, now, 'a question box Orbis Lens does not know');
      case 'upgrade': {
        const spare = Number.isFinite(screen.silver) ? screen.silver - S.keep : null;
        const cards = (screen.cards || []).filter((c) => c && Number.isFinite(c.cost) && c.at);
        if (spare == null || !cards.length) return click(st, now, 'close upgrades', at.sheet, 'Could not read the upgrades: close', 'right');
        const can = cards.filter((c) => c.cost <= spare && (st.tries[c.name || c.i] || 0) < MAX_UPGRADE_TRIES);
        if (S.upgrade && can.length) {
          const pick = S.order === 'left' ? can[0] : can.slice().sort((a, b) => a.cost - b.cost)[0];
          const id = pick.name || pick.i;
          const s = { ...st, tries: { ...st.tries, [id]: (st.tries[id] || 0) + 1 } };
          s.counts = { ...s.counts, upgrades: s.counts.upgrades + 1 };
          return click(s, now, 'upgrade ' + id, pick.at, `Upgrade ${pick.name || 'card ' + (pick.i + 1)} for ${short(pick.cost)}`);
        }
        const cheapest = Math.min(...cards.map((c) => c.cost));
        return click({ ...st, cheapest, upgradeAgain: now + UPGRADE_AGAIN, tries: {} }, now, 'close upgrades', at.sheet, `Nothing affordable (cheapest ${short(cheapest)}): close`, 'right');
      }
      case 'promotion': {
        const c = screen.cond;
        if (S.challenge && c && c.n >= c.of && at.button && !(st.last && st.last.what === 'start challenge')) {
          const s = { ...st, challengeAgain: now + 30000 };
          s.counts = { ...s.counts, challenges: s.counts.challenges + 1 };
          return click(s, now, 'start challenge', at.button, `Conditions ${c.n}/${c.of}: challenge`);
        }
        return click({ ...st, challengeAgain: now + CHALLENGE_AGAIN }, now, 'close', at.tap, c && c.n < c.of ? `Conditions ${c.n}/${c.of}: not yet, close` : 'Close the challenge');
      }
      case 'info':
      case 'popup':
        return click(st, now, 'close', at.tap, 'Close the window');
      default:
        return stop(st, now, 'unknown screen');
    }
  }

  /** The clicker's answer to the pending step. ok=false: why is its reason (paused, stopped by key, …). */
  function done(state, ok, now, why, { delay = 0 } = {}) {
    const st = { ...state, pending: null, busyUntil: now + SETTLE + delay };
    if (ok) {
      st.counts = { ...st.counts, clicks: st.counts.clicks + 1 };
      return st;
    }
    return stop(st, now, why || 'the click was not sent').state;
  }

  function short(n) {
    if (!Number.isFinite(n)) return '?';
    for (const [u, v] of [['B', 1e9], ['M', 1e6], ['K', 1e3]]) if (n >= v) return (n / v).toFixed(2).replace(/\.?0+$/, '') + u;
    return String(n);
  }

  /**
   * The pointer's path (the Secret Shop engine's movement, e7_native_mouse.py pointer_glide, rewritten here): from
   * `from` to `to` in screen pixels, eased in and out (smootherstep), 0.12–0.38 s depending on the distance at the
   * game's size (scale = game width / 1920), a point every 16 ms. -> [{ x, y, ms }]
   */
  function glide(from, to, scale = 1) {
    const d = Math.hypot(to.x - from.x, to.y - from.y) / Math.max(scale, 0.1);
    if (d < 2) return [{ x: Math.round(to.x), y: Math.round(to.y), ms: 0 }];
    const dur = Math.min(0.38, Math.max(0.12, d / 3500));
    const steps = Math.ceil(dur / 0.016);
    const out = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const e = t * t * t * (10 + t * (-15 + 6 * t));
      out.push({ x: Math.round(from.x + (to.x - from.x) * e), y: Math.round(from.y + (to.y - from.y) * e), ms: Math.round(dur * t * 1000) });
    }
    return out;
  }

  /** A place on the game picture (fractions) -> a screen pixel inside the game window rect { x, y, w, h }. */
  function toScreen(fx, fy, rect) {
    if (!rect || !(rect.w > 1) || !(rect.h > 1) || !(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return null;
    return { x: Math.round(rect.x + fx * (rect.w - 1)), y: Math.round(rect.y + fy * (rect.h - 1)) };
  }

  /** A little randomness inside a button: at most `r` (fraction of the picture's height) from its middle. */
  function nudge(at, r, rnd = Math.random, aspect = 16 / 9) {
    const a = rnd() * 2 * Math.PI;
    const d = Math.sqrt(rnd()) * r;
    return { fx: at.fx + (Math.cos(a) * d) / aspect, fy: at.fy + Math.sin(a) * d };
  }

  const api = { POS, CARDS, frame, amount, ratio, classify, LIMITS, DEFAULTS, check, start, decide, done, glide, toScreen, nudge, short, SETTLE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7ForgeBot = api;
})(typeof self !== 'undefined' ? self : this);
