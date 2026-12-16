/*
 * The roster board's plan (DEVLOG #147): gearing every hero on your list together, in the manner of e7rtabot.com's
 * "Maid Cecilia's Inventory" (their idea and flow; this is Orbis Lens' own code, look and optimizer). Pure (Node +
 * browser). Browser: window.E7GearPlan.
 *
 * A hero's target: { order: [{ k, min, cap }], set4, set2: [], lock }
 *   order = the stats that matter, most important first (k: spd atk hp def chc chd eff efr); min = at least this much
 *   (a build that misses a minimum is only offered when nothing reaches it); cap = more than this is worth nothing;
 *   lock = this hero keeps the gear they wear (DEVLOG #148): a run does not change it and nobody takes from them.
 *
 *   STATS                         [{ k, name, short, unit }]
 *   defaultOrder(role)            stat keys by class
 *   target(saved, role, now)      a full target: the saved one, else by class with "not slower and no less crit chance than now"
 *   toOpts(target)                -> options for E7GearAuto.optimize ({ order, min, cap, set4, set2 })
 *   setRows(list, targetOf, size) -> [{ set, heroes: [code] }] which heroes ask for which 4-piece (size 4) / 2-piece set
 *   autoArrange(heroes)           heroes: [{ code, sets: [worn full sets], score }] -> { order: [code], sets: { code: { set4, set2 } } }
 *   meets(target, stats)          does a hero with these stats reach every minimum of the target
 *   SWAPS                         [{ v, name }] how freely a run swaps: points an item kept is worth (E7GearAuto `keep.bonus`)
 *   summary(results, nowOf)       -> { heroes, geared, met, kept, swaps, fromBag, fromHeroes }
 *   journey(results, nowOf, wornBy) -> [{ code, steps: [{ slot, on, off, from }] }] what to change in the game, hero by hero
 *   progress(journey, done)       -> { total, done }
 */
(function (root) {
  'use strict';
  const B = typeof module !== 'undefined' && module.exports ? require('./gearbuild.js') : root.E7GearBuild;
  const STATS = [
    { k: 'spd', name: 'Speed', short: 'Spd', unit: '' },
    { k: 'atk', name: 'Attack', short: 'Atk', unit: '' },
    { k: 'hp', name: 'Health', short: 'HP', unit: '' },
    { k: 'def', name: 'Defense', short: 'Def', unit: '' },
    { k: 'chc', name: 'Crit Chance', short: 'CC', unit: '%' },
    { k: 'chd', name: 'Crit Damage', short: 'CD', unit: '%' },
    { k: 'eff', name: 'Effectiveness', short: 'Eff', unit: '%' },
    { k: 'efr', name: 'Effect Resistance', short: 'Res', unit: '%' },
  ];
  const KEYS = STATS.map((s) => s.k);
  const ORDER = {
    warrior: ['atk', 'chc', 'chd', 'spd', 'hp'],
    assassin: ['spd', 'atk', 'chc', 'chd'],
    ranger: ['spd', 'atk', 'chc', 'chd'],
    mage: ['spd', 'atk', 'chc', 'chd', 'eff'],
    knight: ['hp', 'def', 'spd', 'efr'],
    manauser: ['spd', 'hp', 'def', 'efr'],
  };
  const defaultOrder = (role) => (ORDER[role] || ORDER.warrior).slice();
  const num = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0);

  /** A clean target from whatever was saved (also the older { goal, min, set4, set2 } of DEVLOG #95). */
  function target(saved, role, now) {
    const t = saved && typeof saved === 'object' ? saved : null;
    let order = [];
    if (t && Array.isArray(t.order) && t.order.length) {
      const seen = new Set();
      for (const o of t.order) {
        if (!o || !KEYS.includes(o.k) || seen.has(o.k)) continue;
        seen.add(o.k);
        order.push({ k: o.k, min: num(o.min), cap: num(o.cap) });
      }
    } else {
      // by class (or the older goal), with the older minimums; never slower than now without a speed minimum
      const goalOrder = { damage: ['atk', 'chc', 'chd', 'spd'], speed: ['spd', 'hp', 'atk'], tank: ['hp', 'def', 'spd'], bruiser: ['atk', 'hp', 'chc', 'chd', 'def'] };
      const keys = t && goalOrder[t.goal] ? goalOrder[t.goal].slice() : defaultOrder(role);
      const min = (t && t.min) || {};
      for (const k of Object.keys(min)) if (KEYS.includes(k) && num(min[k]) && !keys.includes(k)) keys.push(k);
      order = keys.map((k) => ({ k, min: num(min[k]), cap: 0 }));
      const spd = order.find((o) => o.k === 'spd');
      if (!t && now && now.spd > 0) {
        if (spd) spd.min = Math.floor(now.spd * 0.97);
        else order.push({ k: 'spd', min: Math.floor(now.spd * 0.97), cap: 0 });
      }
      // and a hero who hits with crits keeps their crit chance (stats in a list add up; damage multiplies them)
      const chc = order.find((o) => o.k === 'chc');
      if (!t && chc && now && now.chc > 0) chc.min = Math.min(100, Math.round(now.chc));
    }
    return { order, set4: (t && t.set4) || '', set2: ((t && t.set2) || []).filter(Boolean).slice(0, 3), ...(t && t.lock ? { lock: true } : {}), ...(t ? {} : { byClass: true }) };
  }

  function toOpts(t) {
    const min = {};
    const cap = {};
    for (const o of t.order) {
      if (o.min) min[o.k] = o.min;
      if (o.cap) cap[o.k] = o.cap;
    }
    return { order: t.order.map((o) => o.k), min, cap, set4: t.set4 || '', set2: (t.set2 || []).slice() };
  }

  function setRows(list, targetOf, size) {
    const sets = Object.keys(B.SET_PIECES).filter((s) => B.SET_PIECES[s] === size);
    const rows = sets.map((set) => ({ set, heroes: [] }));
    const by = new Map(rows.map((r) => [r.set, r]));
    for (const code of list || []) {
      const t = targetOf(code);
      const mine = size === 4 ? [t.set4] : t.set2 || [];
      for (const s of new Set(mine)) if (by.has(s)) by.get(s).heroes.push(code);
    }
    // rows somebody asks for first, then the rest in the game's order
    return rows.sort((a, b) => (b.heroes.length > 0) - (a.heroes.length > 0));
  }

  /** Everybody with full gear on the sets they wear now; the best-geared first (after the heroes already in line). */
  function autoArrange(heroes, keep = []) {
    const known = new Set((heroes || []).map((h) => h.code));
    const first = keep.filter((c) => known.has(c));
    const rest = (heroes || []).filter((h) => !first.includes(h.code)).sort((a, b) => (b.score || 0) - (a.score || 0)).map((h) => h.code);
    const sets = {};
    for (const h of heroes || []) {
      const full = (h.sets || []).filter((s) => B.SET_PIECES[s]);
      const set4 = full.find((s) => B.SET_PIECES[s] === 4) || '';
      // a 2-piece set worn twice or three times counts as often
      const set2 = full.filter((s) => B.SET_PIECES[s] === 2).slice(0, set4 ? 1 : 3);
      sets[h.code] = { set4, set2 };
    }
    return { order: [...first, ...rest], sets };
  }

  const meets = (t, stats) => !!stats && (t.order || []).every((o) => !o.min || stats[o.k] >= o.min);
  // one point = one gear-score point of the hero's most important stat (half a speed, or 1 % of the base attack)
  const SWAPS = [
    { v: 0, name: 'whenever it is better' },
    { v: 4, name: 'only for a clear gain' },
    { v: 10, name: 'only for a big gain' },
  ];
  const idsOf = (items) => new Set((items || []).filter(Boolean).map((x) => x.id));
  function summary(results, nowOf) {
    let geared = 0, met = 0, kept = 0, swaps = 0, fromBag = 0, fromHeroes = 0;
    for (const r of results || []) {
      if (r.lock) kept++;
      if (!r.build) continue;
      geared++;
      if (r.exact) met++;
      const now = idsOf(nowOf(r.code));
      for (const it of Object.values(r.build.items)) {
        if (!it || now.has(it.id)) continue;
        swaps++;
        if ((r.taken || []).some((t) => t.item.id === it.id)) fromHeroes++;
        else fromBag++;
      }
    }
    return { heroes: (results || []).length, geared, met, kept, swaps, fromBag, fromHeroes };
  }

  function journey(results, nowOf, wornBy) {
    const out = [];
    for (const r of results || []) {
      if (!r.build) continue;
      const now = nowOf(r.code) || [];
      const steps = [];
      for (const slot of B.SLOTS) {
        const on = r.build.items[slot];
        if (!on) continue;
        const off = now.find((x) => x && x.gear === slot) || null;
        if (off && off.id === on.id) continue;
        const from = wornBy(on);
        steps.push({ slot, on, off, from: from && from !== r.code ? from : null });
      }
      if (steps.length) out.push({ code: r.code, steps });
    }
    return out;
  }
  function progress(j, done) {
    let total = 0, n = 0;
    for (const h of j || []) for (const s of h.steps) {
      total++;
      if (done && done[s.on.id]) n++;
    }
    return { total, done: n };
  }

  const api = { STATS, KEYS, SWAPS, defaultOrder, target, toOpts, meets, setRows, autoArrange, summary, journey, progress };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7GearPlan = api;
})(typeof self !== 'undefined' ? self : this);
