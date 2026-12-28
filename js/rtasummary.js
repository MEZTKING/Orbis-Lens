/*
 * RTA: the reviews of many matches added up (DEVLOG #118). Pure (Node + browser). Browser: window.E7RtaSummary.
 * js/rtareview.js looks at one match; this counts what keeps happening over a period: how many losses were behind
 * already after the draft, which of my heroes are costly picks again and again, which enemy heroes I keep picking
 * into or get answered by, which hero the model keeps preferring, how often my ban was the model's. Source of every
 * number: the model fitted on top players' games ('top players'), applied to my own recorded matches.
 *
 *   summary(matches, reviewOf, { from, to, min = 2 }) -> {
 *     games, wins, losses, reviewed, judged (reviewed with the pick order known),
 *     draft: { ahead: { n, wins }, even: { n, wins }, behind: { n, wins } }, avgPlayed (mean win chance after bans),
 *     lostInDraft, lostInBattle (losses with the draft behind / ahead),
 *     costly:   [{ code, picks, costly, avgCost, losses }]     my heroes that were costly picks (>= min times)
 *     slots:    [{ slot, n, avgCost }]                          which pick of the five costs most
 *     into:     [{ code, n, avgPp, losses }]                    enemy heroes on the board that I picked into
 *     answered: [{ code, n, avgPp, losses }]                    enemy heroes picked after mine that answer it
 *     wanted:   [{ code, n, avgPp }]                            heroes the model preferred to my pick, most often
 *     bans: { n, best, avgCost, wanted: [{ code, n }] },
 *     lines: [text]
 *   }
 * matches: the RTA Helper's match records ({ date, result, fun, ... }); reviewOf(match) -> a js/rtareview.js review or null.
 * week(now) -> { from, to } of the last 7 days; `prev` = the 7 days before (for "this week against last week").
 */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const r1 = (x) => Math.round(x * 10) / 10;
  const week = (now = Date.now(), back = 0) => ({ from: now - (back + 1) * 7 * DAY, to: now - back * 7 * DAY });

  function summary(matches, reviewOf, { from = -Infinity, to = Infinity, min = 2 } = {}) {
    const ms = (matches || []).filter((m) => {
      if (!m || m.fun) return false;
      const t = m.date ? Date.parse(m.date) : NaN;
      return (from === -Infinity && to === Infinity) || (t >= from && t < to);
    });
    const out = {
      games: ms.length, wins: ms.filter((m) => m.result === 'win').length, losses: 0, reviewed: 0, judged: 0,
      draft: { ahead: { n: 0, wins: 0 }, even: { n: 0, wins: 0 }, behind: { n: 0, wins: 0 } }, avgPlayed: null,
      pickOrder: { first: { n: 0, wins: 0 }, second: { n: 0, wins: 0 } },
      lostInDraft: 0, lostInBattle: 0, costly: [], slots: [], into: [], answered: [], wanted: [],
      bans: { n: 0, best: 0, avgCost: 0, wanted: [] }, lines: [],
    };
    out.losses = out.games - out.wins;
    for (const m of ms) {
      const won = m.result === 'win';
      if (m.firstPick === 'me') { out.pickOrder.first.n++; if (won) out.pickOrder.first.wins++; }
      else if (m.firstPick === 'opp') { out.pickOrder.second.n++; if (won) out.pickOrder.second.wins++; }
    }
    const hero = new Map(); const into = new Map(); const ans = new Map(); const want = new Map(); const banWant = new Map();
    const slots = [1, 2, 3, 4, 5].map((slot) => ({ slot, n: 0, sum: 0 }));
    const bump = (map, code, pp, lost) => {
      const e = map.get(code) || { code, n: 0, sum: 0, losses: 0 };
      e.n++; e.sum += pp; if (lost) e.losses++;
      map.set(code, e);
    };
    let played = 0; let banCost = 0;
    for (const m of ms) {
      const r = reviewOf(m);
      if (!r) continue;
      const won = m.result === 'win';
      out.reviewed++;
      played += r.wrPlayed;
      const d = out.draft[r.verdict === 'draft-ahead' ? 'ahead' : r.verdict === 'draft-behind' ? 'behind' : 'even'];
      d.n++; if (won) d.wins++;
      if (!won && r.verdict === 'draft-behind') out.lostInDraft++;
      if (!won && r.verdict === 'draft-ahead') out.lostInBattle++;
      if (r.picks.length) out.judged++;
      for (const p of r.picks) {
        if (p.known) {
          const h = hero.get(p.code) || { code: p.code, picks: 0, costly: 0, sum: 0, losses: 0 };
          h.picks++; h.sum += p.cost;
          if (p.verdict === 'costly') { h.costly++; if (!won) h.losses++; }
          hero.set(p.code, h);
          slots[p.slot - 1].n++; slots[p.slot - 1].sum += p.cost;
          if (p.verdict === 'costly' && p.better[0]) bump(want, p.better[0].code, p.better[0].pp, !won);
        }
        for (const e of p.into) bump(into, e.code, e.pp, !won);
        for (const e of p.answeredBy) bump(ans, e.code, e.pp, !won);
      }
      if (r.ban) {
        out.bans.n++; banCost += r.ban.cost;
        if (r.ban.verdict === 'best') out.bans.best++;
        else bump(banWant, r.ban.best.code, r.ban.best.pp, !won);
      }
    }
    if (out.reviewed) out.avgPlayed = played / out.reviewed;
    out.bans.avgCost = out.bans.n ? r1(banCost / out.bans.n) : 0;
    const list = (map) => [...map.values()].filter((e) => e.n >= min).sort((a, b) => b.n - a.n || a.sum - b.sum).slice(0, 6).map((e) => ({ code: e.code, n: e.n, avgPp: r1(e.sum / e.n), losses: e.losses }));
    out.costly = [...hero.values()].filter((h) => h.costly >= min).sort((a, b) => b.costly - a.costly || b.sum - a.sum).slice(0, 6).map((h) => ({ code: h.code, picks: h.picks, costly: h.costly, avgCost: r1(h.sum / h.picks), losses: h.losses }));
    out.slots = slots.filter((s) => s.n).map((s) => ({ slot: s.slot, n: s.n, avgCost: r1(s.sum / s.n) }));
    out.into = list(into);
    out.answered = list(ans);
    out.wanted = [...want.values()].filter((e) => e.n >= min).sort((a, b) => b.n - a.n || b.sum - a.sum).slice(0, 6).map((e) => ({ code: e.code, n: e.n, avgPp: r1(e.sum / e.n) }));
    out.bans.wanted = [...banWant.values()].filter((e) => e.n >= min).sort((a, b) => b.n - a.n).slice(0, 4).map((e) => ({ code: e.code, n: e.n }));

    const L = out.lines;
    if (!out.reviewed) return out;
    L.push(`${out.reviewed} match${out.reviewed === 1 ? '' : 'es'} reviewed: the model gave you ${Math.round(out.avgPlayed * 100)}% on average after the draft and bans.`);
    if (out.losses) {
      if (out.lostInDraft || out.lostInBattle) L.push(`Of ${out.losses} loss${out.losses === 1 ? '' : 'es'}, ${out.lostInDraft} were behind after the draft and ${out.lostInBattle} were ahead (lost in the battle: gear, turn order or play).`);
      else L.push(`All ${out.losses} loss${out.losses === 1 ? '' : 'es'} came from even drafts: nothing in the picks decided them.`);
    }
    const worstSlot = out.slots.slice().sort((a, b) => b.avgCost - a.avgCost)[0];
    if (worstSlot && worstSlot.avgCost >= 2.5 && out.judged >= 3) L.push(`Pick ${worstSlot.slot} costs you most: about ${worstSlot.avgCost} points of win chance on average.`);
    if (out.bans.n >= 3) L.push(`Your ban was the model's ban in ${out.bans.best} of ${out.bans.n} matches.`);
    return out;
  }

  /**
   * Playstyle analysis (inspired by Epic7Coach): classifies matches by turn count when recorded
   * (Speed <=8, Tempo 9-15, Standard 16-25, Takedown 26+), or by opener/knight composition when turns are absent.
   */
  function playstyle(matches, { roleOf = () => '', openerOf = () => null } = {}) {
    const ms = (matches || []).filter((m) => m && !m.fun);
    const buckets = {
      speed: { id: 'speed', label: 'Speed / Cleave', hint: '≤ 8 turns', n: 0, wins: 0 },
      tempo: { id: 'tempo', label: 'Tempo', hint: '9–15 turns', n: 0, wins: 0 },
      standard: { id: 'standard', label: 'Standard', hint: '16–25 turns', n: 0, wins: 0 },
      takedown: { id: 'takedown', label: 'Tank-down', hint: '26+ turns', n: 0, wins: 0 },
    };
    let byTurns = 0;
    for (const m of ms) {
      const won = m.result === 'win';
      const turns = Number(m.turns || m.turnCount || 0);
      let key = '';
      if (turns > 0) {
        byTurns++;
        key = turns <= 8 ? 'speed' : turns <= 15 ? 'tempo' : turns <= 25 ? 'standard' : 'takedown';
      } else {
        const myPicks = (m.myPicks || (m.picks && m.picks.me) || []).filter(Boolean);
        if (!myPicks.length) continue;
        const openers = myPicks.filter((c) => { const op = openerOf(c); return op && op.fastest >= 20; }).length;
        const tanks = myPicks.filter((c) => roleOf(c) === 'knight' || roleOf(c) === 'manauser').length;
        key = openers >= 2 ? 'speed' : openers >= 1 && tanks <= 1 ? 'tempo' : tanks >= 3 ? 'takedown' : 'standard';
      }
      buckets[key].n++;
      if (won) buckets[key].wins++;
    }
    const total = Object.values(buckets).reduce((a, b) => a + b.n, 0);
    const list = Object.values(buckets).map((b) => ({
      ...b,
      share: total ? Math.round((b.n / total) * 100) : 0,
      winRate: b.n ? Math.round((b.wins / b.n) * 100) : 0,
    }));
    const top = list.slice().sort((a, b) => b.n - a.n)[0];
    const dominant = total >= 3 && top && top.share >= 45 ? top.label : total ? 'Mixed' : '';
    return { total, byTurns, dominant, buckets: list };
  }

  const api = { summary, playstyle, week, DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7RtaSummary = api;
})(typeof self !== 'undefined' ? self : this);
