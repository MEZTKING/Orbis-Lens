/*
 * Epic Seven Homework Checklist (Daily / Weekly / 3-Week / Monthly) with automatic period resets and live countdowns.
 * Inspired by Epic7Coach 2.0's homework checklist. Pure (Node + browser). Browser: window.E7Homework.
 *
 *   SERVERS                             server reset hours (UTC)
 *   PERIODS                             ['daily', 'weekly', 'triweekly', 'monthly']
 *   DEFAULT_TASKS                       built-in recurring tasks (essential + optional)
 *   periodKey(period, nowMs, server)    stable key for the current reset period (auto-resets ticks on rollover)
 *   nextReset(period, nowMs, server)    epoch ms of the next reset
 *   formatCountdown(ms)                 'HH:MM:SS' (or 'Xd HHh' when >= 24h)
 *   normalize(saved)                    clean stored state
 *   tasks(state, nowMs)                 visible tasks with { ...t, checked }
 *   summary(state, nowMs)               counts (essential & all, per period, nextDailyMs)
 *   toggle(state, id, nowMs)            returns updated state with task toggled
 *   addCustom(state, task)              returns updated state with a new custom task
 *   removeTask(state, id)               deletes a custom task or hides a built-in one
 */
(function (root) {
  'use strict';
  const KEY = 'e7-homework';
  const HOUR = 3600000;
  const DAY = 86400000;
  const SERVERS = {
    global: { name: 'Global', resetHourUtc: 10 },
    europe: { name: 'Europe', resetHourUtc: 3 },
    asia: { name: 'Asia', resetHourUtc: 18 },
    korea: { name: 'Korea', resetHourUtc: 18 },
    japan: { name: 'Japan', resetHourUtc: 18 },
  };
  const PERIODS = [
    { id: 'daily', label: 'Daily' },
    { id: 'weekly', label: 'Weekly' },
    { id: 'triweekly', label: 'Rotation (2–3w)' },
    { id: 'monthly', label: 'Monthly' },
  ];
  const PERIOD_IDS = PERIODS.map((p) => p.id);

  const DEFAULT_TASKS = [
    { id: 'd-summon', period: 'daily', title: 'Free daily Covenant & Pet summon', essential: true },
    { id: 'd-shop', period: 'daily', title: 'Daily shop: Energy, Arena flags & free daily item', essential: true },
    { id: 'd-guild', period: 'daily', title: 'Guild check-in, gold donation & Aid', essential: true },
    { id: 'd-arena', period: 'daily', title: 'Use Arena flags / NPC battles', essential: true },
    { id: 'd-sanctuary', period: 'daily', title: 'Sanctuary (Heart of Orbis, Forest, Alchemist charms)', essential: true },
    { id: 'd-reputation', period: 'daily', title: 'Daily reputation quests', essential: true },
    { id: 'd-web', period: 'daily', title: 'Web event energy & daily missions', essential: false },
    { id: 'w-guild-shop', period: 'weekly', title: 'Guild Shop: Molagora Seed, Conversion Gem & Mystics', essential: true },
    { id: 'w-transmit', period: 'weekly', title: 'Silver Transmit Shop: Molagora & Conversion Chest', essential: true },
    { id: 'w-arena', period: 'weekly', title: 'Arena weekly reward & Molagora Seed', essential: true },
    { id: 'w-reputation', period: 'weekly', title: 'Weekly reputation rewards', essential: true },
    { id: 'w-steeple', period: 'weekly', title: 'Alchemist\'s Steeple Equipment Conversion', essential: false },
    { id: 't-automaton', period: 'triweekly', title: 'Automaton Tower (2-week rotation)', essential: true },
    { id: 't-hall', period: 'triweekly', title: 'Hall of Trials (2-week rotation)', essential: true },
    { id: 't-gw', period: 'triweekly', title: 'Guild War & Armband shop check', essential: false },
    { id: 'm-powder', period: 'monthly', title: 'Powder of Knowledge shop rotation', essential: true },
    { id: 'm-coin', period: 'monthly', title: 'Covenant / Galaxy Coin Shop check', essential: true },
    { id: 'm-expedition', period: 'monthly', title: 'Monthly Expedition Depot rewards', essential: true },
  ];

  const resetHour = (server) => (SERVERS[server] ? SERVERS[server].resetHourUtc : SERVERS.global.resetHourUtc);
  const pad2 = (n) => String(n).padStart(2, '0');

  /** Shift timestamp back by the server reset hour so the game-day boundary aligns with 00:00 UTC. */
  function shiftedDate(nowMs, server) {
    return new Date(nowMs - resetHour(server) * HOUR);
  }

  function periodKey(period, nowMs = Date.now(), server = 'global') {
    const d = shiftedDate(nowMs, server);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    if (period === 'daily') return `D-${y}-${pad2(m)}-${pad2(day)}`;
    if (period === 'monthly') return `M-${y}-${pad2(m)}`;
    // Monday-anchored week start in shifted UTC
    const dow = (d.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
    const monMs = Date.UTC(y, m - 1, day) - dow * DAY;
    if (period === 'weekly') {
      const md = new Date(monMs);
      return `W-${md.getUTCFullYear()}-${pad2(md.getUTCMonth() + 1)}-${pad2(md.getUTCDate())}`;
    }
    // 2-week (14-day) rotation anchor on a known Monday (2025-01-06 UTC)
    const anchor = Date.UTC(2025, 0, 6);
    const rot = Math.floor((monMs - anchor) / (14 * DAY));
    return `R-${rot}`;
  }

  function nextReset(period, nowMs = Date.now(), server = 'global') {
    const h = resetHour(server);
    const d = shiftedDate(nowMs, server);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const day = d.getUTCDate();
    if (period === 'daily') {
      return Date.UTC(y, m, day + 1, h, 0, 0);
    }
    if (period === 'monthly') {
      return Date.UTC(y, m + 1, 1, h, 0, 0);
    }
    const dow = (d.getUTCDay() + 6) % 7;
    const monStart = Date.UTC(y, m, day) - dow * DAY;
    if (period === 'weekly') {
      return monStart + 7 * DAY + h * HOUR;
    }
    const anchor = Date.UTC(2025, 0, 6);
    const rot = Math.floor((monStart - anchor) / (14 * DAY));
    return anchor + (rot + 1) * 14 * DAY + h * HOUR;
  }

  function formatCountdown(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(s / 86400);
    const hrs = Math.floor((s % 86400) / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (days > 0) return `${days}d ${pad2(hrs)}h ${pad2(mins)}m`;
    return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`;
  }

  function normalize(saved) {
    const s = saved && typeof saved === 'object' ? saved : {};
    const server = SERVERS[s.server] ? s.server : 'global';
    const done = s.done && typeof s.done === 'object' ? { ...s.done } : {};
    const hidden = Array.isArray(s.hidden) ? s.hidden.filter((x) => typeof x === 'string') : [];
    const custom = Array.isArray(s.custom)
      ? s.custom
          .filter((c) => c && typeof c.title === 'string' && c.title.trim() && PERIOD_IDS.includes(c.period))
          .map((c, i) => ({ id: String(c.id || `c-${i}`), period: c.period, title: c.title.trim().slice(0, 120), essential: c.essential !== false, custom: true }))
      : [];
    return { server, done, hidden, custom };
  }

  function tasks(state, nowMs = Date.now()) {
    const st = normalize(state);
    const hid = new Set(st.hidden);
    const all = [...DEFAULT_TASKS.filter((t) => !hid.has(t.id)), ...st.custom];
    return all.map((t) => {
      const pk = periodKey(t.period, nowMs, st.server);
      return { ...t, periodKey: pk, checked: st.done[t.id] === pk };
    });
  }

  function summary(state, nowMs = Date.now()) {
    const st = normalize(state);
    const list = tasks(st, nowMs);
    const ess = list.filter((t) => t.essential);
    const byPeriod = {};
    for (const p of PERIODS) {
      const sub = list.filter((t) => t.period === p.id);
      byPeriod[p.id] = {
        done: sub.filter((t) => t.checked).length,
        total: sub.length,
        left: sub.filter((t) => !t.checked).length,
        nextMs: Math.max(0, nextReset(p.id, nowMs, st.server) - nowMs),
      };
    }
    return {
      server: st.server,
      essentialDone: ess.filter((t) => t.checked).length,
      essentialTotal: ess.length,
      totalDone: list.filter((t) => t.checked).length,
      total: list.length,
      left: list.filter((t) => !t.checked).length,
      byPeriod,
      nextDailyMs: byPeriod.daily.nextMs,
    };
  }

  function toggle(state, id, nowMs = Date.now()) {
    const st = normalize(state);
    const item = tasks(st, nowMs).find((t) => t.id === id);
    if (!item) return st;
    const done = { ...st.done };
    if (item.checked) delete done[id];
    else done[id] = item.periodKey;
    return { ...st, done };
  }

  function addCustom(state, { period = 'daily', title = '', essential = true } = {}) {
    const st = normalize(state);
    const clean = String(title || '').trim().slice(0, 120);
    if (!clean || !PERIOD_IDS.includes(period)) return st;
    const id = 'c-' + Date.now().toString(36) + '-' + st.custom.length;
    return { ...st, custom: [...st.custom, { id, period, title: clean, essential: !!essential, custom: true }] };
  }

  function removeTask(state, id) {
    const st = normalize(state);
    const isCustom = st.custom.some((c) => c.id === id);
    const done = { ...st.done };
    delete done[id];
    if (isCustom) return { ...st, done, custom: st.custom.filter((c) => c.id !== id) };
    if (DEFAULT_TASKS.some((t) => t.id === id) && !st.hidden.includes(id)) return { ...st, done, hidden: [...st.hidden, id] };
    return st;
  }

  const api = { KEY, SERVERS, PERIODS, DEFAULT_TASKS, periodKey, nextReset, formatCountdown, normalize, tasks, summary, toggle, addCustom, removeTask };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7Homework = api;
})(typeof self !== 'undefined' ? self : this);
