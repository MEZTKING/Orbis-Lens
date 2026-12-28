/*
 * Guild War Discord Scout Reporter & Weekly Fortress Defense Rotation Planner (DEVLOG #156).
 * Pure (Node + browser). Browser: window.E7GWTools.
 *
 * Inspired by Apen/epicseven (formatted Discord GW scout reports) and Hanro0812/e7-gw-rotation-bot (MIT;
 * conveyor-belt weekly fortress defense rotations: Small Towers -> Defense Towers (2w) -> Stronghold (1w)).
 *
 *   formatDiscordReport(target, opts)     -> clean Discord markdown for one enemy defense (or whole war)
 *   formatWarSummary(war, opts)           -> Discord markdown summary of all scouted targets in a war
 *   normalizeRotation(saved)              -> { forts: [{ name, members }], bench: [], week: 1, history: [] }
 *   lineupFor(state, offsetWeeks)         -> [{ name, stronghold, defenseTowers, smallTowers }]
 *   advanceRotation(state)                -> next week's conveyor-belt state (returns new state)
 *   formatRotationDiscord(state, offset)  -> copy-pasteable Discord announcement for the fortress lineup
 */
(function (root) {
  'use strict';

  const DEFAULT_FORTS = ['Domino', 'Crown', 'Log'];

  function fmtTeam(team, nameOf, speeds = {}, notes = '') {
    const list = (team || []).filter(Boolean).map((code) => {
      const nm = nameOf ? nameOf(code) : code;
      const spd = speeds && speeds[code] ? ` (${speeds[code]} spd)` : '';
      return `${nm}${spd}`;
    });
    return (list.length ? list.join(' / ') : '*(unknown)*') + (notes ? ` — ${notes}` : '');
  }

  /** Format a single scouted enemy tower/stronghold into Discord markdown (copy/paste ready). */
  function formatDiscordReport(target, { nameOf, counters = [], warName = '' } = {}) {
    if (!target) return '';
    const head = `**${target.fort ? `[${target.fort}] ` : ''}${target.enemy || target.name || 'Enemy'}**${target.stronghold ? ' (Stronghold)' : ''}${warName ? ` · *${warName}*` : ''}`;
    const lines = [head];
    const t1 = target.teams ? target.teams[0] : target.team1 || [];
    const t2 = target.teams ? target.teams[1] : target.team2 || [];
    const sp1 = (target.speeds && target.speeds[0]) || target.speeds || {};
    const sp2 = (target.speeds && target.speeds[1]) || target.speeds || {};
    lines.push(`• **R1:** ${fmtTeam(t1, nameOf, sp1, target.note1 || '')}`);
    lines.push(`• **R2:** ${fmtTeam(t2, nameOf, sp2, target.note2 || '')}`);
    if (target.note) lines.push(`• **Notes:** ${target.note}`);
    if (counters && counters.length) {
      const cText = counters.slice(0, 2).map((c) => {
        const heroes = (c.team || c.heroes || []).map((x) => (nameOf ? nameOf(x) : x)).join(' / ');
        return `${heroes}${c.rate != null ? ` (${Math.round(c.rate * 100)}%)` : ''}`;
      }).join(' | ');
      if (cText) lines.push(`• **Suggested counters:** ${cText}`);
    }
    return lines.join('\n');
  }

  /** Format an entire war's scouted towers into a compact Discord war brief. */
  function formatWarSummary(war, { targets = [], nameOf } = {}) {
    const title = `**Guild War Scout Report${war && war.enemyGuild ? ` vs ${war.enemyGuild}` : ''}**`;
    const body = (targets || []).map((t) => formatDiscordReport(t, { nameOf })).filter(Boolean);
    if (!body.length) return `${title}\n*(No enemy defenses scouted yet.)*`;
    return `${title}\n\n${body.join('\n\n')}`;
  }

  // ---- Weekly Fortress Defense Rotation Planner (conveyor-belt: Stronghold 1w, Defense Towers 2w, Small Towers rest) ----

  function normalizeRotation(saved) {
    const s = saved && typeof saved === 'object' ? saved : {};
    const forts = [0, 1, 2].map((i) => {
      const f = Array.isArray(s.forts) && s.forts[i] ? s.forts[i] : {};
      const members = Array.isArray(f.members)
        ? [...new Set(f.members.map((m) => String(m || '').trim()).filter(Boolean))]
        : [];
      return { name: String(f.name || DEFAULT_FORTS[i]).trim() || DEFAULT_FORTS[i], members };
    });
    const bench = Array.isArray(s.bench) ? [...new Set(s.bench.map((m) => String(m || '').trim()).filter(Boolean))] : [];
    const week = Math.max(1, Math.floor(Number(s.week) || 1));
    return { forts, bench, week };
  }

  function rotateArr(arr, offset) {
    if (!arr.length) return [];
    const n = arr.length;
    const k = ((offset % n) + n) % n;
    return arr.slice(k).concat(arr.slice(0, k));
  }

  /** Compute active fortress assignments for `week + offsetWeeks` without mutating state. */
  function lineupFor(saved, offsetWeeks = 0) {
    const st = normalizeRotation(saved);
    const benchSet = new Set(st.bench.map((x) => x.toLowerCase()));
    return st.forts.map((f) => {
      const active = f.members.filter((m) => !benchSet.has(m.toLowerCase()));
      const shifted = rotateArr(active, offsetWeeks);
      return {
        name: f.name,
        stronghold: shifted[0] || '',
        defenseTowers: shifted.slice(1, 3),
        smallTowers: shifted.slice(3),
        activeCount: active.length,
      };
    });
  }

  /** Advance the conveyor belt by 1 week (previous Stronghold moves to back of Small Towers). */
  function advanceRotation(saved) {
    const st = normalizeRotation(saved);
    const benchSet = new Set(st.bench.map((x) => x.toLowerCase()));
    const forts = st.forts.map((f) => {
      const active = f.members.filter((m) => !benchSet.has(m.toLowerCase()));
      const benched = f.members.filter((m) => benchSet.has(m.toLowerCase()));
      const nextActive = rotateArr(active, 1);
      return { ...f, members: [...nextActive, ...benched] };
    });
    return { ...st, forts, week: st.week + 1 };
  }

  function formatRotationDiscord(saved, offsetWeeks = 0) {
    const st = normalizeRotation(saved);
    const wk = st.week + offsetWeeks;
    const rows = lineupFor(st, offsetWeeks);
    const lines = [`**Guild War Fortress Rotation — Week ${wk}${offsetWeeks > 0 ? ' (Preview)' : ''}**`];
    for (const r of rows) {
      lines.push(`\n__**${r.name}**__`);
      lines.push(`🏰 **Stronghold:** ${r.stronghold || '—'}`);
      lines.push(`🛡️ **Defense Towers:** ${r.defenseTowers.length ? r.defenseTowers.join(', ') : '—'}`);
      lines.push(`🗼 **Small Towers:** ${r.smallTowers.length ? r.smallTowers.join(', ') : '—'}`);
    }
    if (st.bench.length) lines.push(`\n⏸️ **Bench / Vacation:** ${st.bench.join(', ')}`);
    return lines.join('\n');
  }

  const api = {
    DEFAULT_FORTS,
    formatDiscordReport,
    formatWarSummary,
    normalizeRotation,
    lineupFor,
    advanceRotation,
    formatRotationDiscord,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7GWTools = api;
})(typeof self !== 'undefined' ? self : this);
