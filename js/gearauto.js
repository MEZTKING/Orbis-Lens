/*
 * Auto-gear a hero (DEVLOG #92): the best six items for a hero from your items, for a goal, with minimum stats and
 * the sets you want. Pure (Node + browser). Browser: window.E7GearAuto. Stats as js/gearbuild.js adds them up (the
 * RexQian fork's formula; base = level-60 six-star awakened, no artifact / exclusive equipment / imprint), so the
 * numbers are close to the game's, not exact.
 *
 * How: every item becomes a small vector (attack %, flat attack, …, its set). Per slot only the most promising items
 * are kept (by the goal's weights; the wanted sets get places of their own), about 11 per slot, so at most ~2 million
 * combinations are tried, each in a few dozen additions. Same idea as the Fribbels optimizer, much smaller.
 *
 *   GOALS                                   { damage, speed, tank, bruiser }: name + what it maximises
 *   optimize(base, items, opts)             -> { builds: [{ items: {slot: item}, stats, score, meets }], tried, kept, exact }
 *     opts: { goal: 'damage', min: { spd, chc, chd, eff, efr, hp, def, atk }, set4: 'SpeedSet' | '', set2: ['CriticalSet'],
 *             top: 5, perSlot: 11 }
 *     or, in place of a goal (DEVLOG #147, the roster board): order: ['spd', 'hp', …] the stats that matter, most
 *     important first, and cap: { chc: 100, … } "more than this is worth nothing". The score is then each of those
 *     stats in gear-score points (1 speed = 2, 1 % crit chance = 1.6, 1 % of the base attack / health / defense = 1),
 *     weighted 1, 0.8, 0.6, 0.45, … down the list.
 *     keep: { ids: [item id], bonus } (DEVLOG #148): "change as little as possible". The hero's own items are always
 *     among the candidates and each one kept is worth `bonus` score points when builds are compared, so an item is
 *     only swapped for a gain bigger than that (meant for `order`, whose points are gear-score points). A build says
 *     how many it kept (`own`); its `score` is the plain one, without the bonus.
 *     exact = false when no combination meets every minimum: then the closest ones are given (meets = false)
 *   planAll(entries, items, { wornBy, allowed })  a whole list of heroes, most important first, no item twice (#95)
 *   goalForRole(role)                       a default goal for a hero class
 */
(function (root) {
  'use strict';
  const B = typeof module !== 'undefined' && module.exports ? require('./gearbuild.js') : root.E7GearBuild;
  const SLOTS = B.SLOTS;
  // the vector: 0 atk, 1 atkP, 2 hp, 3 hpP, 4 def, 5 defP, 6 spd, 7 chc, 8 chd, 9 eff, 10 efr
  const IDX = { Attack: 0, AttackPercent: 1, Health: 2, HealthPercent: 3, Defense: 4, DefensePercent: 5, Speed: 6, CriticalHitChancePercent: 7, CriticalHitDamagePercent: 8, EffectivenessPercent: 9, EffectResistancePercent: 10 };
  const SET_LIST = Object.keys(B.SET_PIECES);
  const SET_ID = Object.fromEntries(SET_LIST.map((s, i) => [s, i]));
  const num = (x) => Number(x) || 0;

  /** final stats from summed gear + set counts: the same as E7GearBuild.heroStats (checked in the tests) */
  function finish(base, g, counts) {
    // the hero's artifact, exclusive equipment and imprint (E7GearBuild.withExtras, DEVLOG #153)
    return calc(base, base.xv ? g.map((v, i) => v + base.xv[i]) : g, counts);
  }
  // (the search adds base.xv into its running sums once, so this is all a tried combination costs)
  function calc(base, g, counts) {
    const c = (s) => counts[SET_ID[s]] || 0;
    const pairs = (s) => Math.floor(c(s) / 2);
    const four = (s) => Math.floor(c(s) / 4);
    const atk = base.atk * (1 + g[1] / 100 + 0.45 * four('AttackSet')) + g[0];
    const hp = base.hp * (1 + g[3] / 100 + 0.2 * pairs('HealthSet') + 0.2 * four('WarfareSet') - 0.1 * pairs('TorrentSet')) + g[2];
    const def = base.def * (1 + g[5] / 100 + 0.2 * pairs('DefenseSet')) + g[4];
    const spdBonus = 0.25 * four('SpeedSet') + 0.12 * four('RevengeSet') + 0.15 * four('ReversalSet') + 0.15 * four('WeakeningSet');
    const spd = Math.floor(base.spd * (1 + spdBonus) + g[6] + 1e-6);
    const chc = Math.min(100, Math.round(num(base.chc) * 100 + g[7] + 12 * pairs('CriticalSet')));
    const chd = Math.min(350, Math.round(num(base.chd) * 100 + g[8] + 60 * four('DestructionSet')));
    const eff = Math.round(num(base.eff) * 100 + g[9] + 20 * pairs('HitSet'));
    const efr = Math.round(num(base.efr) * 100 + g[10] + 20 * pairs('ResistSet'));
    return { atk: Math.round(atk), hp: Math.round(hp), def: Math.round(def), spd, chc, chd, eff, efr };
  }

  const D = typeof module !== 'undefined' && module.exports ? require('./dmgcalc.js') : root.E7DmgCalc;
  const dmg = (s) => s.atk * (1 + (Math.min(100, s.chc) / 100) * (s.chd / 100 - 1));
  const ehp = (s) => s.hp * (1 + s.def / 300);
  const GOALS = {
    damage: { name: 'Damage (attack × crits)', score: dmg },
    skill: { name: 'Skill damage (hero multipliers)', score: dmg },
    speed: { name: 'Speed (then damage and health)', score: (s) => s.spd * 1e6 + Math.sqrt(dmg(s) * ehp(s)) },
    tank: { name: 'Tankiness (health × defense)', score: ehp },
    bruiser: { name: 'Bruiser (damage and tankiness)', score: (s) => Math.sqrt(dmg(s) * ehp(s)) },
  };
  // Typical mid-roll Greater Mod Gem values (1-roll replacement) and slot restrictions
  const MOD_VAL = { AttackPercent: 8, HealthPercent: 8, DefensePercent: 8, Speed: 4, CriticalHitChancePercent: 5, CriticalHitDamagePercent: 8, EffectivenessPercent: 8, EffectResistancePercent: 8 };
  const SLOT_FORBID = { Weapon: new Set(['Defense', 'DefensePercent']), Armor: new Set(['Attack', 'AttackPercent']) };
  function bestModFor(it, w) {
    const subs = it && (it.subs || it.substats);
    if (!Array.isArray(subs) || subs.length < 4 || subs.some((s) => s.modified)) return null;
    const forbid = SLOT_FORBID[it.gear] || new Set();
    const present = new Set([it.main && it.main.type, ...subs.map((s) => s.type)].filter(Boolean));
    let bestTo = null;
    let bestToScore = 0;
    for (const [stat, val] of Object.entries(MOD_VAL)) {
      if (present.has(stat) || forbid.has(stat)) continue;
      const sc = val * (w[IDX[stat]] || 0);
      if (sc > bestToScore) { bestToScore = sc; bestTo = { type: stat, value: val, score: sc }; }
    }
    if (!bestTo) return null;
    let worst = null;
    let worstScore = Infinity;
    for (const s of subs) {
      const sc = num(s.value) * (w[IDX[s.type]] || 0);
      if (sc < worstScore) { worstScore = sc; worst = s; }
    }
    if (!worst || bestTo.score <= worstScore + 1.5) return null;
    return { from: worst.type, fromVal: num(worst.value), to: bestTo.type, toVal: bestTo.value, gain: Math.round((bestTo.score - worstScore) * 10) / 10 };
  }
  // rough worth of one point of each vector entry for picking candidates (relative to the base stats)
  function weights(base, goal, min, heroName) {
    const w = new Array(11).fill(0);
    const pa = 100 / Math.max(1, base.atk);
    const ph = 100 / Math.max(1, base.hp);
    const pd = 100 / Math.max(1, base.def);
    const sk = goal === 'skill' && D && heroName && D.presetFor(heroName) ? D.presetFor(heroName).skills[0] : null;
    if (goal === 'damage' || goal === 'skill' || goal === 'bruiser' || goal === 'speed') {
      w[0] = pa; w[1] = 1; w[7] = 1.2; w[8] = 0.9;
    }
    if (sk && sk.hpScale) { w[2] = Math.max(w[2], ph * 1.4); w[3] = Math.max(w[3], 1.4); }
    if (sk && sk.defScale) { w[4] = Math.max(w[4], pd * 1.4); w[5] = Math.max(w[5], 1.4); }
    if (sk && sk.spdMult) { w[6] = Math.max(w[6], 4); }
    if (goal === 'tank' || goal === 'bruiser' || goal === 'speed') {
      w[2] = Math.max(w[2], ph); w[3] = Math.max(w[3], 1); w[4] = Math.max(w[4], pd); w[5] = Math.max(w[5], 1);
    }
    w[6] = Math.max(w[6], goal === 'speed' ? 8 : 2);
    // a minimum asked for makes its stat count when choosing candidates
    if (min.spd) w[6] = Math.max(w[6], 4);
    if (min.chc) w[7] = Math.max(w[7], 1.5);
    if (min.chd) w[8] = Math.max(w[8], 1);
    if (min.eff) w[9] = 1.5;
    if (min.efr) w[10] = 1.5;
    if (min.hp) { w[2] = Math.max(w[2], ph); w[3] = Math.max(w[3], 1); }
    if (min.def) { w[4] = Math.max(w[4], pd); w[5] = Math.max(w[5], 1); }
    if (min.atk) { w[0] = Math.max(w[0], pa); w[1] = Math.max(w[1], 1); }
    return w;
  }
  // the roster board's "stats that matter, in order" (DEVLOG #147): one final-stat point in gear-score points
  const RANK_W = [1, 0.8, 0.6, 0.45, 0.35, 0.25, 0.2, 0.15];
  const unitOf = (base) => ({ spd: 2, chc: 1.6, chd: 8 / 7, eff: 1, efr: 1, atk: 100 / Math.max(1, base.atk), hp: 100 / Math.max(1, base.hp), def: 100 / Math.max(1, base.def) });
  function orderWeights(base, order, min) {
    const w = weights(base, 'none', min); // (only what the minimums ask for)
    w[6] = min.spd ? 4 : 0;
    const add = (i, v) => (w[i] = Math.max(w[i], v));
    order.forEach((k, n) => {
      const r = RANK_W[n] || 0.1;
      if (k === 'spd') add(6, 2 * r);
      else if (k === 'chc') add(7, 1.6 * r);
      else if (k === 'chd') add(8, (8 / 7) * r);
      else if (k === 'eff') add(9, r);
      else if (k === 'efr') add(10, r);
      else if (k === 'atk') { add(1, r); add(0, (100 / Math.max(1, base.atk)) * r); }
      else if (k === 'hp') { add(3, r); add(2, (100 / Math.max(1, base.hp)) * r); }
      else if (k === 'def') { add(5, r); add(4, (100 / Math.max(1, base.def)) * r); }
    });
    return w;
  }
  function vec(it) {
    const v = new Array(11).fill(0);
    for (const s of [it.main, ...(it.subs || it.substats || [])]) if (s && IDX[s.type] !== undefined) v[IDX[s.type]] += num(s.value);
    return v;
  }

  // ---- Rust/WebAssembly accelerator (DEVLOG #157, rust/gearopt -> js/wasm/gearopt.wasm) ---------------------------
  const WASM_MAX_PER_SLOT = 64;
  const WASM_ITEM_STRIDE = 16;
  const WASM_OUT_HEADER = 4;
  const WASM_OUT_STRIDE = 20;
  const STAT_KEYS = ['atk', 'hp', 'def', 'spd', 'chc', 'chd', 'eff', 'efr'];
  const SPECIAL_SETS = [
    'AttackSet', 'HealthSet', 'WarfareSet', 'TorrentSet', 'DefenseSet', 'SpeedSet', 'RevengeSet',
    'ReversalSet', 'WeakeningSet', 'CriticalSet', 'DestructionSet', 'HitSet', 'ResistSet', 'PenetrationSet',
  ];
  let wasmInst = null;
  let wasmPromise = null;

  function initWasmFromBytes(bytes) {
    const mod = new WebAssembly.Module(bytes);
    const inst = new WebAssembly.Instance(mod, {});
    if (inst.exports && typeof inst.exports.run_optimize === 'function') wasmInst = inst;
    return wasmInst;
  }

  function loadWasm(url = 'js/wasm/gearopt.wasm') {
    if (wasmInst) return Promise.resolve(true);
    if (wasmPromise) return wasmPromise;
    if (typeof WebAssembly === 'undefined') return Promise.resolve(false);
    if (typeof module !== 'undefined' && module.exports) {
      try {
        const fs = require('fs');
        const path = require('path');
        const file = path.join(__dirname, 'wasm', 'gearopt.wasm');
        if (fs.existsSync(file)) initWasmFromBytes(fs.readFileSync(file));
      } catch (_) { /* fall back to JS */ }
      return Promise.resolve(!!wasmInst);
    }
    if (typeof fetch !== 'function') return Promise.resolve(false);
    wasmPromise = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => (buf ? WebAssembly.instantiate(buf, {}) : null))
      .then((res) => {
        if (res && res.instance && res.instance.exports && typeof res.instance.exports.run_optimize === 'function') {
          wasmInst = res.instance;
          return true;
        }
        return false;
      })
      .catch(() => false);
    return wasmPromise;
  }

  // Load synchronously in Node (zero startup lag for unit tests) or asynchronously in browsers/Electron.
  if (typeof module !== 'undefined' && module.exports) {
    try {
      const fs = require('fs');
      const path = require('path');
      const file = path.join(__dirname, 'wasm', 'gearopt.wasm');
      if (typeof WebAssembly !== 'undefined' && fs.existsSync(file)) initWasmFromBytes(fs.readFileSync(file));
    } catch (_) { /* fall back to JS */ }
  } else if (typeof fetch === 'function' && typeof WebAssembly !== 'undefined') {
    loadWasm();
  }

  function runWasm(base, lists, { goal, heroName, order, U, cap, min, max, strict, needSets, top, ownBonus, allowMod, ownIds }) {
    if (!wasmInst || top > 32 || lists.some((l) => l.length > WASM_MAX_PER_SLOT)) return null;
    const ex = wasmInst.exports;
    const mem = ex.memory.buffer;
    const itemsView = new Float64Array(mem, ex.get_items_ptr(), 6 * WASM_MAX_PER_SLOT * WASM_ITEM_STRIDE);
    const cfgView = new Float64Array(mem, ex.get_cfg_ptr(), 128);
    const outView = new Float64Array(mem, ex.get_out_ptr(), WASM_OUT_HEADER + 32 * WASM_OUT_STRIDE);

    cfgView.fill(0);
    cfgView[0] = num(base.atk);
    cfgView[1] = num(base.hp);
    cfgView[2] = num(base.def);
    cfgView[3] = num(base.spd);
    cfgView[4] = num(base.chc) * 100;
    cfgView[5] = num(base.chd) * 100;
    cfgView[6] = num(base.eff) * 100;
    cfgView[7] = num(base.efr) * 100;
    if (base.xv) for (let k = 0; k < 11; k++) cfgView[8 + k] = num(base.xv[k]);
    for (let s = 0; s < 6; s++) {
      cfgView[19 + s] = lists[s].length;
      const slotBase = s * WASM_MAX_PER_SLOT * WASM_ITEM_STRIDE;
      for (let i = 0; i < lists[s].length; i++) {
        const c = lists[s][i];
        const off = slotBase + i * WASM_ITEM_STRIDE;
        for (let k = 0; k < 11; k++) itemsView[off + k] = c.v[k];
        itemsView[off + 11] = c.set;
        itemsView[off + 12] = c.own;
      }
    }
    for (let k = 0; k < 8; k++) {
      const key = STAT_KEYS[k];
      cfgView[25 + k] = num(min[key]);
      cfgView[33 + k] = num(max[key]);
    }
    for (const sid in needSets) {
      const idx = Number(sid);
      if (idx >= 0 && idx < 32) cfgView[41 + idx] = needSets[sid];
    }
    const mode = order.length
      ? 4
      : goal === 'skill' && D
        ? 5
        : { damage: 0, speed: 1, tank: 2, bruiser: 3 }[goal] ?? 0;
    cfgView[73] = mode;
    cfgView[74] = strict ? 1 : 0;
    cfgView[75] = Math.max(1, Math.min(32, top));
    cfgView[76] = ownBonus;
    if (order.length) {
      order.forEach((key, n) => {
        const k = STAT_KEYS.indexOf(key);
        if (k >= 0) {
          cfgView[77 + k] = (RANK_W[n] || 0.1) * U[key];
          cfgView[85 + k] = num(cap[key]);
        }
      });
    }
    for (let i = 0; i < SPECIAL_SETS.length; i++) {
      const id = SET_ID[SPECIAL_SETS[i]];
      cfgView[93 + i] = id !== undefined ? id : -1;
    }
    if (mode === 5 && D) {
      const p = D.presetFor(heroName);
      const sk = (p && p.skills && p.skills[0]) || D.CUSTOM_DEFAULT.skills[0];
      cfgView[107] = num(sk.atkRate);
      cfgView[108] = num(sk.hpScale);
      cfgView[109] = num(sk.defScale);
      cfgView[110] = num(sk.spdScale);
      cfgView[111] = num(sk.spdMult);
      cfgView[112] = num(sk.pow) || 1.0;
      cfgView[113] = num(sk.enhance) || 1.3;
      cfgView[114] = num(sk.pen);
      cfgView[115] = sk.single !== false ? 1 : 0;
      cfgView[116] = sk.noCrit ? 1 : 0;
      cfgView[117] = 1400;
    }

    const nOut = ex.run_optimize();
    const exact = outView[1] >= 0.5;
    const tried = Math.round(outView[2]);
    const builds = [];
    for (let i = 0; i < nOut; i++) {
      const o = WASM_OUT_HEADER + i * WASM_OUT_STRIDE;
      const its = {};
      const mods = [];
      for (let s = 0; s < 6; s++) {
        const cand = lists[s][outView[o + s] | 0];
        if (cand && cand.it) {
          its[SLOTS[s]] = cand.it;
          if (allowMod && cand.mod) mods.push({ slot: SLOTS[s], itemId: cand.it.id, ...cand.mod });
        }
      }
      const st = {
        atk: outView[o + 6],
        hp: outView[o + 7],
        def: outView[o + 8],
        spd: outView[o + 9],
        chc: outView[o + 10],
        chd: outView[o + 11],
        eff: outView[o + 12],
        efr: outView[o + 13],
      };
      const rawScore = outView[o + 14];
      const bOwn = Math.round(outView[o + 15]);
      const miss = outView[o + 16];
      const baseSt = B.heroStats(base, Object.values(its));
      builds.push({
        items: its,
        stats: { ...st, sets: baseSt ? baseSt.sets : [] },
        buildScore: B.buildScore ? B.buildScore(base, Object.values(its)) : 0,
        ...(mods.length ? { mods } : {}),
        score: Math.round(rawScore - ownBonus * bOwn),
        ...(ownIds.size ? { own: bOwn } : {}),
        meets: exact,
        ...(miss ? { miss } : {}),
      });
    }
    return { builds, tried, kept: lists.reduce((a, l) => a + l.length, 0), exact, engine: 'rust-wasm' };
  }

  function optimize(base, items, opts = {}) {
    const goal = GOALS[opts.goal] ? opts.goal : 'damage';
    const heroName = opts.heroName || '';
    const allowMod = !!opts.allowMod;
    const min = opts.min || {};
    const max = opts.max || {};
    const strict = !!opts.strict;
    const set4 = opts.set4 || '';
    const set2 = (opts.set2 || []).filter(Boolean);
    const want = [...(set4 ? [set4] : []), ...set2];
    const top = opts.top || 5;
    const perSlot = opts.perSlot || 11;
    if (!base) return { builds: [], tried: 0, kept: 0, exact: false, engine: 'js' };
    const U = unitOf(base);
    const order = Array.isArray(opts.order) ? opts.order.filter((k, i, a) => U[k] && a.indexOf(k) === i) : [];
    const cap = opts.cap || {};
    const w = order.length ? orderWeights(base, order, min) : weights(base, goal, min, heroName);
    if (num(max.spd) > 0 && num(max.spd) < base.spd + 90) w[6] = Math.min(w[6], 0.5);
    const ownIds = new Set((opts.keep && opts.keep.ids) || []);
    const ownBonus = ownIds.size ? Math.max(0, num(opts.keep.bonus)) : 0;
    // candidates per slot: the best by the weights, plus the best of each wanted set, plus "nothing" when a slot has none
    const lists = SLOTS.map((slot) => {
      const all = (items || []).filter((it) => it && it.gear === slot).map((it) => {
        const v = vec(it);
        let mod = null;
        if (allowMod) {
          mod = bestModFor(it, w);
          if (mod) {
            if (IDX[mod.from] !== undefined) v[IDX[mod.from]] = Math.max(0, v[IDX[mod.from]] - mod.fromVal);
            if (IDX[mod.to] !== undefined) v[IDX[mod.to]] += mod.toVal;
          }
        }
        return { it, v, mod, set: SET_ID[it.set] ?? -1, own: ownIds.has(it.id) ? 1 : 0, value: v.reduce((a, x, i) => a + x * w[i], 0) + (want.includes(it.set) ? 15 : 0) };
      });
      all.sort((a, b) => b.value - a.value);
      const pick = all.slice(0, Math.max(3, perSlot - want.length * 2));
      for (const st of want) for (const c of all.filter((x) => x.it.set === st).slice(0, 3)) if (!pick.includes(c)) pick.push(c);
      // if a max Speed ceiling is set, also keep up to 2 slower pieces so speed-tuning below an opener can succeed
      if (num(max.spd) > 0) {
        const slow = all.filter((x) => !pick.includes(x)).sort((a, b) => a.v[6] - b.v[6] || b.value - a.value).slice(0, 2);
        for (const c of slow) pick.push(c);
      }
      let list = pick.slice(0, perSlot + want.length * 3 + (num(max.spd) > 0 ? 2 : 0));
      if (ownBonus > 0) {
        // what the hero wears can always stay: it takes the place of the last candidate (the search stays as big)
        const mine = all.filter((c) => c.own && !list.includes(c));
        if (mine.length) list = [...list.slice(0, Math.max(1, list.length - mine.length)), ...mine];
      }
      return list.length ? list : [{ it: null, v: new Array(11).fill(0), mod: null, set: -1, own: 0, value: 0 }];
    });
    const needSets = {};
    for (const s of want) needSets[SET_ID[s]] = (needSets[SET_ID[s]] || 0) + B.SET_PIECES[s];

    if (opts.engine !== 'js' && wasmInst) {
      const wr = runWasm(base, lists, { goal, heroName, order, U, cap, min, max, strict, needSets, top, ownBonus, allowMod, ownIds });
      if (wr) return wr;
    }

    const score = order.length
      ? (s) => order.reduce((a, k, n) => a + (RANK_W[n] || 0.1) * U[k] * (num(cap[k]) > 0 ? Math.min(s[k], num(cap[k])) : s[k]), 0)
      : goal === 'skill' && D
        ? (s, cts) => {
            const pen = (cts[SET_ID.PenetrationSet] || 0) >= 2;
            const tor = Math.floor((cts[SET_ID.TorrentSet] || 0) / 2);
            const sets = [...(pen ? [{ set: 'PenetrationSet', full: 1 }] : []), ...(tor ? [{ set: 'TorrentSet', full: tor }] : [])];
            return D.skillScoreForStats({ ...s, sets }, heroName);
          }
        : GOALS[goal].score;
    const MIN_KEYS = Object.keys(min).filter((k) => num(min[k]) > 0);
    const MAX_KEYS = Object.keys(max).filter((k) => num(max[k]) > 0);
    const short = (st) =>
      MIN_KEYS.reduce((a, k) => a + Math.max(0, (num(min[k]) - st[k]) / Math.max(1, num(min[k]))), 0) +
      MAX_KEYS.reduce((a, k) => a + Math.max(0, (st[k] - num(max[k])) / Math.max(1, num(max[k]))), 0);
    let best = []; // meets everything, by score
    let near = []; // closest when nothing meets: by shortfall, then score
    let tried = 0;
    const g = base.xv ? base.xv.slice() : new Array(11).fill(0);
    const counts = new Array(SET_LIST.length).fill(0);
    const chosen = new Array(6);
    const chosenMods = new Array(6);
    let own = 0;
    const keep = (arr, entry, better) => {
      if (arr.length >= top && !better(entry, arr[arr.length - 1])) return arr;
      arr.push(entry);
      arr.sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
      if (arr.length > top) arr.pop();
      return arr;
    };
    const rec = (i) => {
      if (i === 6) {
        tried++;
        for (const k in needSets) if (counts[k] < needSets[k]) return;
        const st = calc(base, g, counts);
        const sc = score(st, counts) + ownBonus * own;
        const miss = short(st);
        if (miss === 0) best = keep(best, { pick: chosen.slice(), mods: allowMod ? chosenMods.slice() : null, stats: st, score: sc, own }, (a, b) => a.score > b.score);
        else if (!best.length && !strict) near = keep(near, { pick: chosen.slice(), mods: allowMod ? chosenMods.slice() : null, stats: st, score: sc, own, miss }, (a, b) => a.miss < b.miss || (a.miss === b.miss && a.score > b.score));
        return;
      }
      for (const c of lists[i]) {
        chosen[i] = c.it;
        chosenMods[i] = c.mod;
        for (let k = 0; k < 11; k++) g[k] += c.v[k];
        if (c.set >= 0) counts[c.set]++;
        own += c.own;
        rec(i + 1);
        own -= c.own;
        for (let k = 0; k < 11; k++) g[k] -= c.v[k];
        if (c.set >= 0) counts[c.set]--;
      }
    };
    rec(0);
    const exact = best.length > 0;
    const out = (exact ? best : strict ? [] : near).map((b) => {
      const its = {};
      const mods = [];
      b.pick.forEach((it, i) => {
        if (it) its[SLOTS[i]] = it;
        if (b.mods && b.mods[i] && it) mods.push({ slot: SLOTS[i], itemId: it.id, ...b.mods[i] });
      });
      const baseSt = B.heroStats(base, Object.values(its));
      return {
        items: its,
        stats: { ...b.stats, sets: baseSt ? baseSt.sets : [] },
        buildScore: B.buildScore ? B.buildScore(base, Object.values(its)) : 0,
        ...(mods.length ? { mods } : {}),
        score: Math.round(b.score - ownBonus * b.own),
        ...(ownIds.size ? { own: b.own } : {}),
        meets: exact,
        ...(b.miss ? { miss: b.miss } : {}),
      };
    });
    return { builds: out, tried, kept: lists.reduce((a, l) => a + l.length, 0), exact, engine: 'js' };
  }

  /**
   * Gear a whole list of heroes (DEVLOG #95), most important first: each hero gets the best build from what is left,
   * so no item is used twice. entries: [{ code, base, opts }] in order; wornBy(item) -> hero code | null;
   * allowed(item, code) -> may this hero take this item (besides the items taken already). Items worn by a hero later
   * in the list may be taken by an earlier one (that is what "most important first" means); that hero then gears from
   * what is left.
   *   -> [{ code, build | null, exact, taken: [{ item, from }] }]
   */
  function planAll(entries, items, { wornBy = () => null, allowed = () => true } = {}) {
    const used = new Set();
    const out = [];
    for (const e of entries || []) {
      const pool = (items || []).filter((it) => !used.has(it.id) && allowed(it, e.code));
      const r = e.base ? optimize(e.base, pool, { ...(e.opts || {}), top: 1 }) : { builds: [], exact: false };
      const b = r.builds[0] || null;
      if (b) for (const it of Object.values(b.items)) used.add(it.id);
      const taken = b ? Object.values(b.items).map((it) => ({ item: it, from: wornBy(it) })).filter((x) => x.from && x.from !== e.code) : [];
      out.push({ code: e.code, build: b, exact: !!r.exact, taken });
    }
    return out;
  }
  /** A goal for a hero without a target of their own: by class (knights tank, soul weavers speed, the rest damage). */
  const goalForRole = (role) => ({ knight: 'tank', manauser: 'speed' }[role] || 'damage');

  const api = { GOALS, optimize, finish, vec, planAll, goalForRole, loadWasm, wasmReady: () => !!wasmInst };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7GearAuto = api;
})(typeof self !== 'undefined' ? self : this);
