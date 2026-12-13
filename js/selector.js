/*
 * Selector tickets (DEVLOG #139): which hero to take from a hero selector ("Special 5★ Covenant Hero Selector" …).
 * Pure ranking (no DOM). Browser: window.E7Selector. Node: require().
 *
 * Every hero of the selector gets points from what the app knows, each part with its SOURCE label (never merged):
 *   'top players'      the official record site's top players (js/topmodel.js stats): how often it is picked or
 *                      pre-banned, and its win rate when there are enough games
 *   'my matches'       your RTA matches (rta-helper-v2; matches played for fun are not counted): how often you pick it, how you do
 *   'arena'            your arena fights (e7-arena): how often it is in your team
 *   'my PvE setups'    your PvE setups (e7-pve): how many use it
 *   'my notes'         the tier you gave it on the RTA page
 *   'your roster'      a hero you do NOT have yet is worth more than another copy (gear.txt heroes + owned ticks)
 *   'your mark'        "imprint full": another copy adds nothing, so it goes to the bottom
 * A focus (RTA / Arena / PvE) counts its own parts fully and the others at a third.
 *
 *   rank(codes, data, opts) -> [{ code, score, parts: [{ points, text, source }], full, owned, known }] best first
 *     data: { top: { heroes: { [code]: { n, pick, wr, preban } }, games } | null,
 *             matches: [{ myPicks: [codes], result: 'win'|'loss', fun? }], arena: [{ mine: [codes], result, fun? }],
 *             pve: [{ name, heroes: [codes] }], notes: { [code]: { tier } }, owned: Set | null, full: Set | Array }
 *     opts: { focus: 'all' | 'rta' | 'arena' | 'pve' }
 *   FOCUS, KEY, normalize(saved) -> { heroes: [codes], focus, full: [codes] }
 */
(function (root) {
  'use strict';
  const KEY = 'e7-selector';
  const FOCUS = { all: 'Everything', rta: 'RTA', arena: 'Arena', pve: 'PvE' };
  const TIER = { S: 10, A: 6, B: 3, C: 0 };
  const MIN_TOP_GAMES = 30; // a win rate from fewer games says little
  const MIN_MY_GAMES = 8;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const r1 = (x) => Math.round(x * 10) / 10;

  function normalize(s) {
    const o = s && typeof s === 'object' ? s : {};
    const codes = (a) => [...new Set((Array.isArray(a) ? a : []).filter((c) => typeof c === 'string' && c))];
    return { heroes: codes(o.heroes), focus: FOCUS[o.focus] ? o.focus : 'all', full: codes(o.full) };
  }

  /** The parts of one hero, before the focus weights: [{ points, text, source, kind }]. */
  function partsOf(code, d, ctx) {
    const out = [];
    const t = d.top && d.top.heroes && d.top.heroes[code];
    if (t) {
      const pick = t.pick || 0;
      const pre = t.preban || 0;
      if (pick + pre > 0) out.push({ kind: 'rta', points: Math.min(40, (pick + pre / 2) * 100), text: `Top players pick it in ${pct(pick)} of games${pre >= 0.01 ? ` and pre-ban it in ${pct(pre)}` : ''}`, source: 'top players' });
      if (t.wr !== null && t.wr !== undefined && (t.n || 0) >= MIN_TOP_GAMES) {
        const p = Math.max(-10, Math.min(10, (t.wr - 0.5) * 100));
        out.push({ kind: 'rta', points: p, text: `Top players win ${pct(t.wr)} of ${t.n} games with it`, source: 'top players' });
      }
    }
    if (ctx.myTotal) {
      const mine = ctx.myGames.get(code);
      if (mine) {
        out.push({ kind: 'rta', points: Math.min(25, (mine.n / ctx.myTotal) * 60), text: `You picked it in ${mine.n} of your ${ctx.myTotal} RTA matches`, source: 'my matches' });
        if (mine.n >= MIN_MY_GAMES) out.push({ kind: 'rta', points: Math.max(-8, Math.min(8, (mine.w / mine.n - 0.5) * 30)), text: `You won ${mine.w} of those ${mine.n}`, source: 'my matches' });
      }
    }
    if (ctx.arenaTotal) {
      const a = ctx.arenaGames.get(code);
      if (a) out.push({ kind: 'arena', points: Math.min(15, (a / ctx.arenaTotal) * 30), text: `In your team in ${a} of ${ctx.arenaTotal} arena fights`, source: 'arena' });
    }
    const setups = ctx.pveUse.get(code);
    if (setups && setups.length) out.push({ kind: 'pve', points: Math.min(15, 5 * setups.length), text: `In ${setups.length} of your PvE setups (${setups.slice(0, 3).join(', ')}${setups.length > 3 ? ', …' : ''})`, source: 'my PvE setups' });
    const tier = d.notes && d.notes[code] && d.notes[code].tier;
    if (tier && TIER[tier]) out.push({ kind: 'any', points: TIER[tier], text: `Tier ${tier}`, source: 'my notes' });
    if (d.owned && !d.owned.has(code)) out.push({ kind: 'any', points: 30, text: "You don't have it yet: a new hero, not just another copy", source: 'your roster' });
    return out;
  }

  function context(d) {
    const myGames = new Map();
    let myTotal = 0;
    for (const m of d.matches || []) {
      if (!m || m.fun || !Array.isArray(m.myPicks)) continue;
      myTotal++;
      for (const c of new Set(m.myPicks.filter(Boolean))) {
        const g = myGames.get(c) || { n: 0, w: 0 };
        g.n++;
        if (m.result === 'win') g.w++;
        myGames.set(c, g);
      }
    }
    const arenaGames = new Map();
    let arenaTotal = 0;
    for (const f of d.arena || []) {
      const mine = ((f && f.mine) || []).filter(Boolean);
      if (!f || f.fun || !mine.length) continue;
      arenaTotal++;
      for (const c of new Set(mine)) arenaGames.set(c, (arenaGames.get(c) || 0) + 1);
    }
    const pveUse = new Map();
    for (const s of d.pve || []) for (const c of new Set((s && s.heroes) || [])) if (c) pveUse.set(c, [...(pveUse.get(c) || []), s.name || 'setup']);
    return { myGames, myTotal, arenaGames, arenaTotal, pveUse };
  }

  function rank(codes, data = {}, opts = {}) {
    const d = data || {};
    const focus = FOCUS[opts.focus] ? opts.focus : 'all';
    const full = new Set(d.full || []);
    const ctx = context(d);
    const weight = (kind) => (focus === 'all' || kind === 'any' || kind === focus ? 1 : 1 / 3);
    const rows = [...new Set((codes || []).filter(Boolean))].map((code) => {
      const parts = partsOf(code, d, ctx).map((p) => ({ points: r1(p.points * weight(p.kind)), text: p.text, source: p.source }));
      let score = parts.reduce((a, p) => a + p.points, 0);
      const isFull = full.has(code);
      if (isFull) {
        parts.push({ points: r1(-score * 0.9), text: 'Imprint already full: another copy adds nothing', source: 'your mark' });
        score *= 0.1;
      }
      return { code, score: r1(score), parts, full: isFull, owned: d.owned ? d.owned.has(code) : null, known: parts.some((p) => p.source !== 'your mark') };
    });
    // a full imprint always last: another copy of it adds nothing, even next to a weak hero
    return rows.sort((a, b) => a.full - b.full || b.score - a.score || a.code.localeCompare(b.code));
  }

  const api = { KEY, FOCUS, TIER, MIN_TOP_GAMES, MIN_MY_GAMES, normalize, rank };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7Selector = api;
})(typeof window !== 'undefined' ? window : globalThis);
