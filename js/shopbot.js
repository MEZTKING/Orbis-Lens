/*
 * Secret Shop refresher (DEVLOG #144): the pure part.
 *
 * The owner's decision of 2026-12-15: Orbis Lens may refresh the Secret Shop and buy bookmarks by itself. The clicking
 * is NOT done by Orbis Lens' own code: the desktop app starts a separate, already tested program, the engine of
 * "E7 Secret Shop Refresh" by Blue Natto (GPL-3.0, github.com/NitrogenSulfide/Epic-Seven-E7-Secret-Shop-Refresh),
 * downloaded from that project's own release and checked against the fingerprint below. This file knows how to ask the
 * engine for a run and how to read what it reports; desktop/shopbot.js starts and stops it; js/shopbot-app.js is the
 * card on the Summon page. Nothing of the engine's code is in this repository.
 *
 *   ENGINE                      the one release this app works with (address, size, SHA-256, the program inside)
 *   ITEMS, REFRESH_COST, RATES  what the shop sells for how much; buys per skystone (source: the engine's own estimate)
 *   check(settings)             -> { ok, error, settings } a run's settings, tidied and checked
 *   args(settings, { dryRun })  -> the engine's command-line arguments;  commandLine(list) -> one Windows command line
 *   capabilities(text)          -> { ok, missing } from the engine's "--verify" line
 *   parseLine(line)             -> { type, ... } one line the engine (or the app's own starter) wrote
 *   start(settings, opts) / reduce(state, event, now) -> the state of a run (phase, counters, gold, why it ended)
 *   estimate(settings)          -> what a budget should buy on average
 *   row(state) / addRow(list, row) / totals(list) -> the history of runs
 */
(function (root) {
  'use strict';

  const ENGINE = {
    name: 'E7 Secret Shop Refresh',
    by: 'Blue Natto (NitrogenSulfide), based on Solunium\'s engine',
    license: 'GPL-3.0',
    page: 'https://github.com/NitrogenSulfide/Epic-Seven-E7-Secret-Shop-Refresh',
    version: '0.3.0',
    url: 'https://github.com/NitrogenSulfide/Epic-Seven-E7-Secret-Shop-Refresh/releases/download/v0.3.0/E7ShopRefresh-0.3.0.zip',
    bytes: 112091257,
    // as published in that release's SHA256SUMS.txt and as downloaded on 2026-12-15
    sha256: 'c66084f2dd26f4ed7304e1aeb1f93fd5626479955a2dd7550cd97f34f7b080b9',
    exe: ['runtime', 'E7ADBShopRefresh.exe'],
    // what the engine must say it can do ("--verify") before the app starts a run with it
    needs: ['background session v1', 'live counters v1', 'item choice v1', 'gold limit v1'],
  };

  // What the Secret Shop sells (the game's prices; Friendship Points since the update of 2026-02-19).
  const ITEMS = {
    covenant: { name: 'Covenant Bookmarks', each: 5, gold: 184000, engine: 'covenant' },
    mystic: { name: 'Mystic Medals', each: 50, gold: 280000, engine: 'mystic' },
    friendship: { name: 'Friendship Points', each: 50, gold: 18000, engine: 'friendship' },
  };
  const REFRESH_COST = 3; // skystones
  // buys per skystone spent on refreshing, as the engine's own estimate uses them (community-measured)
  const RATES = { covenant: 0.006602509, mystic: 0.001700646, source: 'E7 Secret Shop Refresh' };
  const LIMITS = { minBudget: 3, maxBudget: 99999, maxGold: 999999999, minDelay: 0.3, maxDelay: 2, maxJitter: 0.1 }; // the engine's own limits (faster clicks get ignored by the game)
  const STOP_KEYS = "0123456789abcdefghijklmnopqrstuvwxyz/.,';[]`";
  const DEFAULTS = { budget: 300, goldCap: null, covenant: true, mystic: true, friendship: false, stopKey: 'esc', delay: 0.3, jitter: 0.03, random: true };

  const whole = (v) => (/^\d+$/.test(String(v === null || v === undefined ? '' : v).trim()) ? Number(String(v).trim()) : NaN);

  /** A run's settings, tidied and checked. Nothing is guessed: a wrong value is an error, not a default. */
  function check(input) {
    const s = { ...DEFAULTS, ...(input || {}) };
    const bad = (error) => ({ ok: false, error, settings: null });
    const budget = whole(s.budget);
    if (!Number.isFinite(budget) || budget < LIMITS.minBudget) return bad(`The skystone budget must be a whole number of at least ${LIMITS.minBudget}.`);
    if (budget > LIMITS.maxBudget) return bad(`The skystone budget can be at most ${LIMITS.maxBudget.toLocaleString('en-US')}.`);
    let goldCap = null;
    if (!(s.goldCap === null || s.goldCap === undefined || String(s.goldCap).trim() === '')) {
      goldCap = whole(s.goldCap);
      if (!Number.isFinite(goldCap) || goldCap > LIMITS.maxGold) return bad(`The gold budget must be a whole number up to ${LIMITS.maxGold.toLocaleString('en-US')}, or empty for no limit.`);
    }
    for (const k of ['covenant', 'mystic', 'friendship', 'random']) if (typeof s[k] !== 'boolean') return bad('The switches must be on or off.');
    if (!s.covenant && !s.mystic && !s.friendship) return bad('Choose at least one thing to buy.');
    const stopKey = String(s.stopKey || '').trim().toLowerCase() || 'esc';
    if (stopKey !== 'esc' && !(stopKey.length === 1 && STOP_KEYS.includes(stopKey))) return bad("The stop key must be Esc or one letter, number or one of / . , ' ; [ ] `");
    const delay = Number(s.delay);
    if (!Number.isFinite(delay) || delay < LIMITS.minDelay || delay > LIMITS.maxDelay) return bad(`The click delay must be between ${LIMITS.minDelay} and ${LIMITS.maxDelay} seconds.`);
    const jitter = Number(s.jitter);
    if (!Number.isFinite(jitter) || jitter < 0 || jitter > LIMITS.maxJitter || jitter > delay / 2) return bad(`The timing variation must be between 0 and ${LIMITS.maxJitter} seconds and at most half the click delay.`);
    return { ok: true, error: '', settings: { budget, goldCap, covenant: s.covenant, mystic: s.mystic, friendship: s.friendship, stopKey, delay, jitter, random: s.random } };
  }

  /**
   * The engine's arguments for a background run: its own names, as release 0.3.0 reads them (checked in that
   * release's runtime/e7_background_refresh.py; it stops on an argument it does not know, so nothing newer is sent).
   * "--dry-run" recognises everything and clicks nothing that spends.
   */
  function args(settings, { dryRun = false } = {}) {
    const c = check(settings);
    if (!c.ok) throw new Error(c.error);
    const s = c.settings;
    const a = ['--background-session', '--budget', String(s.budget), '--delay', String(s.delay), '--stop-key', s.stopKey, '--random-offset', s.random ? 'yes' : 'no', '--tap-jitter', String(s.jitter)];
    if (s.goldCap !== null) a.push('--gold-cap', String(s.goldCap));
    if (s.friendship) a.push('--buy-friendship');
    if (!s.covenant) a.push('--skip-covenant');
    if (!s.mystic) a.push('--skip-mystic');
    if (dryRun) a.push('--dry-run');
    return a;
  }

  /** One Windows command line from arguments (the rules CreateProcess / the C runtime read them back with). */
  function commandLine(list) {
    return (list || [])
      .map((x) => {
        const v = String(x);
        if (v !== '' && !/[\s"]/.test(v)) return v;
        return '"' + v.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
      })
      .join(' ');
  }

  /** Does this engine say it can do what the app asks of it? `text` = what "--verify" printed. */
  function capabilities(text) {
    const line = String(text || '').split(/\r?\n/).find((l) => /^E7 engine:/.test(l.trim())) || '';
    const have = line.replace(/^.*?E7 engine:/, '').split(';').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const missing = ENGINE.needs.filter((n) => !have.includes(n));
    return { ok: !!line && !missing.length, missing: line ? missing : ENGINE.needs.slice(), have };
  }

  const json = (text) => {
    try {
      const v = JSON.parse(text);
      return v && typeof v === 'object' ? v : null;
    } catch (_) {
      return null;
    }
  };
  const count = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);

  /**
   * One line of a run. The engine's own lines start with E7GUI_, the app's starter (desktop/shopbot.js) writes E7LENS_.
   * Everything else is the engine talking ("log").
   */
  function parseLine(raw) {
    const line = String(raw === null || raw === undefined ? '' : raw).replace(/[\r\n]+$/, '');
    const m = /^(E7GUI_[A-Z_]+|E7LENS_[A-Z_]+)(?: (.*))?$/.exec(line.trim());
    if (!m) return line.trim() ? { type: 'log', text: line.trim() } : { type: 'empty' };
    const [, tag, rest = ''] = m;
    const data = json(rest) || {};
    switch (tag) {
      case 'E7GUI_STARTED': return { type: 'started' };
      case 'E7GUI_STATS': return { type: 'stats', refreshes: count(data.refreshes), skystones: count(data.skystone_spent), covenant: count(data.covenant), mystic: count(data.mystic), friendship: count(data.friendship) };
      case 'E7GUI_MOUSE_STOPPED': return { type: 'stopped', reason: String(data.reason || '').trim() };
      case 'E7GUI_MOUSE_PAUSED': return { type: 'paused', reason: String(data.reason || '').trim() };
      case 'E7GUI_MOUSE_RESUMED': return { type: 'resumed' };
      case 'E7GUI_STOP_KEY': return { type: 'stopkey', key: String(data.key || ''), status: String(data.status || ''), reason: String(data.reason || '') };
      case 'E7GUI_MOUSE_INPUT': return { type: 'input', action: String(data.action || '') };
      case 'E7LENS_WRAPPER_STARTED': return { type: 'wrapper' };
      case 'E7LENS_ENGINE_PID': return { type: 'pid', pid: count(rest) };
      case 'E7LENS_STOP_SENT': return { type: 'stopsent' };
      case 'E7LENS_STOP_FORCED': return { type: 'log', text: 'The engine did not stop by itself and was ended.' };
      case 'E7LENS_STDERR': return { type: 'log', text: rest.trim(), stderr: true };
      case 'E7LENS_ERROR': return { type: 'error', reason: rest.trim() };
      case 'E7LENS_EXIT': return { type: 'exit', code: /^-?\d+$/.test(rest.trim()) ? Number(rest.trim()) : null };
      default: return { type: 'other', tag };
    }
  }

  const goldOf = (s) => s.covenant * ITEMS.covenant.gold + s.mystic * ITEMS.mystic.gold + s.friendship * ITEMS.friendship.gold;
  const LOG_KEEP = 60;

  /** A run that was just asked for. */
  function start(settings, { dryRun = false, now = Date.now() } = {}) {
    const c = check(settings);
    if (!c.ok) throw new Error(c.error);
    return { phase: 'starting', dryRun: !!dryRun, settings: c.settings, startedAt: now, endedAt: null, refreshes: 0, skystones: 0, covenant: 0, mystic: 0, friendship: 0, gold: 0, pausedWhy: '', stopAsked: false, reason: '', ok: null, exit: null, log: [] };
  }

  const DRY_OK = /^Dry run complete/i;
  /** Why a run ended, in the app's words. `ok` = it ended the way it was meant to. */
  function ending(s) {
    if (s.reason) {
      if (s.dryRun && DRY_OK.test(s.reason)) return { ok: true, text: 'Test passed: the home screen, the shop, both pages and the Refresh button were recognised. Nothing was clicked that spends anything.' };
      if (s.stopAsked) return { ok: true, text: 'Stopped by you.' + (/^stopped\b/i.test(s.reason) ? '' : ' (' + s.reason + ')') };
      return { ok: false, text: s.reason };
    }
    if (s.stopAsked) return { ok: true, text: 'Stopped by you.' };
    if (s.exit !== 0 && s.exit !== null) return { ok: false, text: `The engine ended with an error (code ${s.exit}).` };
    if (!s.dryRun && s.skystones + REFRESH_COST > s.settings.budget) return { ok: true, text: 'Finished: the skystone budget is used.' };
    if (s.exit === 0) return { ok: true, text: 'Finished.' };
    return { ok: false, text: 'The engine ended without saying why.' };
  }

  /** The run after one more line. Never counts on its own: the counters are the engine's reports. */
  function reduce(state, ev, now = Date.now()) {
    if (!state || !ev || state.phase === 'done') return state;
    const s = { ...state };
    const note = (text) => { s.log = [...s.log, text].slice(-LOG_KEEP); };
    switch (ev.type) {
      case 'started':
        if (s.phase === 'starting') s.phase = 'running';
        break;
      case 'stats':
        // counters only go up within a run; a smaller report is ignored rather than believed
        for (const k of ['refreshes', 'skystones', 'covenant', 'mystic', 'friendship']) s[k] = Math.max(s[k], ev[k]);
        s.gold = goldOf(s);
        if (s.phase === 'starting') s.phase = 'running';
        break;
      case 'paused':
        if (s.phase !== 'stopping') s.phase = 'paused';
        s.pausedWhy = ev.reason;
        note('Paused: ' + ev.reason);
        break;
      case 'resumed':
        if (s.phase === 'paused') s.phase = 'running';
        s.pausedWhy = '';
        note('Going on.');
        break;
      case 'stopped':
        s.reason = ev.reason;
        note(ev.reason);
        break;
      case 'stopkey':
        if (ev.status === 'failed') note(`The stop key "${ev.key}" could not be set up: ${ev.reason}`);
        break;
      case 'asked-stop': // the Stop button (not a line of the engine)
        s.stopAsked = true;
        if (s.phase !== 'done') s.phase = 'stopping';
        break;
      case 'error':
        s.reason = s.reason || ev.reason;
        note(ev.reason);
        break;
      case 'log':
        note(ev.text);
        break;
      case 'exit': {
        s.exit = ev.code;
        s.phase = 'done';
        s.endedAt = now;
        const e = ending(s);
        s.ok = e.ok;
        s.reason = e.text;
        break;
      }
      default:
        break;
    }
    return s;
  }

  /** What a budget buys on average (the engine's rates; the game's prices). */
  function estimate(settings) {
    const c = check(settings);
    if (!c.ok) return null;
    const s = c.settings;
    const refreshes = Math.floor(s.budget / REFRESH_COST);
    const sky = refreshes * REFRESH_COST;
    const covenant = s.covenant ? sky * RATES.covenant : 0;
    const mystic = s.mystic ? sky * RATES.mystic : 0;
    const gold = covenant * ITEMS.covenant.gold + mystic * ITEMS.mystic.gold;
    return { refreshes, skystones: sky, covenant, mystic, bookmarks: covenant * ITEMS.covenant.each, medals: mystic * ITEMS.mystic.each, gold, goldShort: s.goldCap !== null && gold > s.goldCap, source: RATES.source };
  }

  /** A finished run as a history row (nothing for a test run, or a run that never got going). */
  function row(state) {
    if (!state || state.phase !== 'done' || state.dryRun) return null;
    if (!state.refreshes && !state.covenant && !state.mystic && !state.friendship) return null;
    return { at: state.startedAt, seconds: Math.max(0, Math.round(((state.endedAt || state.startedAt) - state.startedAt) / 1000)), refreshes: state.refreshes, skystones: state.skystones, covenant: state.covenant, mystic: state.mystic, friendship: state.friendship, gold: state.gold, ok: !!state.ok, why: String(state.reason || '').slice(0, 200) };
  }
  const HISTORY_KEEP = 300;
  function addRow(list, r) {
    const l = Array.isArray(list) ? list.slice() : [];
    if (r) l.unshift(r);
    return l.slice(0, HISTORY_KEEP);
  }
  function totals(list) {
    const t = { runs: 0, refreshes: 0, skystones: 0, covenant: 0, mystic: 0, friendship: 0, gold: 0, bookmarks: 0, medals: 0 };
    for (const r of Array.isArray(list) ? list : []) {
      t.runs++;
      for (const k of ['refreshes', 'skystones', 'covenant', 'mystic', 'friendship', 'gold']) t[k] += count(r[k]);
    }
    t.bookmarks = t.covenant * ITEMS.covenant.each;
    t.medals = t.mystic * ITEMS.mystic.each;
    // what the refreshing itself gave, next to what the rates promise for the skystones spent
    t.expectedCovenant = t.skystones * RATES.covenant;
    t.expectedMystic = t.skystones * RATES.mystic;
    return t;
  }

  const api = { ENGINE, ITEMS, REFRESH_COST, RATES, LIMITS, DEFAULTS, STOP_KEYS, check, args, commandLine, capabilities, parseLine, start, reduce, ending, estimate, row, addRow, totals, goldOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7ShopBot = api;
})(typeof self !== 'undefined' ? self : this);
