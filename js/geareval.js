/*
 * Gear Evaluator v2.1 & Bulk Enhancement / Mod-Gem Analysis (DEVLOG #156).
 * Pure (Node + browser). Browser: window.E7GearEval.
 *
 * Original implementation inspired by features from Dearnees' Gear Evaluator v2.1 (Reset Stone check,
 * Scarcity protection, Stat Check for any stat, Hero Roll-Budget Planner with leftover roll reinvestment)
 * and E7 Enhancement Helper (Bulk 16-piece evaluation & Mod-Gem qualification tags).
 *
 *   DEFAULT_STAT_CHECKS                    default thresholds for single-stat protection
 *   statCheck(item, checks)                -> { hit, stat, value, threshold, label } | null
 *   resetCandidate(item, opts)             -> { worthReset, reason, synergyScore } (for +15 lv85/90 low-roll pieces)
 *   scarcityFlags(results, opts)           -> Map(itemId -> { bucket, keepAfter, minKeep, warn })
 *   modQualify(item, rules)                -> { qualifies, from, fromVal, to, toRange, newWss, label } | null
 *   bulkEvaluate(items, opts)              -> [{ item, verdict: 'KEEP'|'CONTINUE'|'BORDERLINE'|'MOD'|'STOP', chance, reason, mod }]
 *   rollPlanner(base, opts)                -> { feasible, difficulty, totalRolls, maxRolls, spareRolls, breakdown, reinvested, notes }
 */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' && module.exports ? require('./gearsort.js') : root.RTAGearSort;
  const GC = typeof module !== 'undefined' && module.exports ? require('./gearcoach.js') : root.E7GearCoach;
  const B = typeof module !== 'undefined' && module.exports ? require('./gearbuild.js') : root.E7GearBuild;

  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : d);

  const DEFAULT_STAT_CHECKS = {
    Speed: 15,
    AttackPercent: 28,
    HealthPercent: 28,
    DefensePercent: 28,
    CriticalHitChancePercent: 18,
    CriticalHitDamagePercent: 24,
    EffectivenessPercent: 26,
    EffectResistancePercent: 26,
  };

  /**
   * Stat Check (Dearnees Gear Evaluator v2.1): extends Speed Check to ANY substat.
   * If a piece hits a configured standout single-stat roll threshold, protect it from mass extract/sell.
   */
  function statCheck(item, checks = DEFAULT_STAT_CHECKS) {
    if (!item || !checks) return null;
    const subs = item.subs || item.substats || [];
    for (const s of subs) {
      const th = num(checks[s.type], 0);
      if (th > 0 && num(s.value) >= th) {
        const name = (S && S.STATS && S.STATS[s.type]) || s.type;
        return { hit: true, stat: s.type, value: num(s.value), threshold: th, label: `Stat check: ${name} ${s.value} (≥ ${th})` };
      }
    }
    return null;
  }

  /**
   * Equipment Reset Stone check (Dearnees Gear Evaluator v2.1):
   * Flags +15 lv85/90 Epic (red) pieces that rolled poorly (low gear score) YET have strong synergistic
   * substats + desirable main stat — meaning a Reset Stone is better than extracting/selling.
   */
  function resetCandidate(item, { keepWss = 56, resetBelow = 52 } = {}) {
    if (!item) return { worthReset: false, reason: '' };
    const enh = num(item.enhance, 0);
    const lvl = num(item.level, 0);
    if (enh < 12 || lvl < 85 || item.rank !== 'Epic') return { worthReset: false, reason: '' };
    const subs = item.subs || item.substats || [];
    const wss = S ? S.wss(subs) : 0;
    const refWss = lvl === 90 ? wss : S ? S.wss(S.reforgedSubs(item)) : wss;
    // Good pieces don't need resetting
    if (wss >= keepWss || refWss >= keepWss + 8) return { worthReset: false, reason: '' };
    // Avoid flat mains on right-side (except Speed boots)
    const rightSide = item.gear === 'Necklace' || item.gear === 'Ring' || item.gear === 'Boots';
    const mainType = item.main && item.main.type;
    if (rightSide && (mainType === 'Attack' || mainType === 'Health' || mainType === 'Defense')) {
      return { worthReset: false, reason: 'Flat right-side main stat: not worth a Reset Stone.' };
    }
    const coh = GC ? GC.coherence(item) : { score: 85, verdict: 'focused', archetype: 'synergistic' };
    const hasSpd = subs.some((s) => s.type === 'Speed');
    const badFlats = subs.filter((s) => s.type === 'Attack' || s.type === 'Health' || s.type === 'Defense').length;
    const focused = coh.verdict === 'focused' || coh.score >= 78;
    if (wss <= resetBelow && focused && badFlats === 0 && (hasSpd || subs.length === 4)) {
      return {
        worthReset: true,
        synergyScore: coh.score,
        reason: `RESET candidate: Epic lv${lvl} +${enh} rolled low (score ${wss}), but has ${coh.score}% ${coh.archetype} synergy${hasSpd ? ' + Speed' : ''} — consider an Equipment Reset Stone.`,
      };
    }
    return { worthReset: false, reason: '' };
  }

  /**
   * Scarcity protection (Dearnees Gear Evaluator v2.1):
   * Checks every (set, slot, mainStat) bucket. If extracting/selling the items marked extract/sell would leave
   * fewer than `minKeep` items in that bucket, flags them with `SELL E` (Scarcity warning).
   */
  function scarcityFlags(results, { minKeep = 3 } = {}) {
    const flags = new Map();
    if (!Array.isArray(results) || !results.length || minKeep <= 0) return flags;
    const buckets = new Map();
    for (const r of results) {
      const it = r.item || r;
      if (!it || !it.id) continue;
      const right = it.gear === 'Necklace' || it.gear === 'Ring' || it.gear === 'Boots';
      const key = `${it.set || 'Any'}|${it.gear}|${right ? (it.main && it.main.type) || '' : 'fixed'}`;
      if (!buckets.has(key)) buckets.set(key, { kept: 0, sell: [] });
      const b = buckets.get(key);
      const isSell = r.verdict === 'extract' || r.verdict === 'sell';
      if (isSell) b.sell.push(r);
      else b.kept++;
    }
    for (const [bucket, b] of buckets.entries()) {
      if (b.kept < minKeep && b.sell.length > 0) {
        for (const r of b.sell) {
          const it = r.item || r;
          flags.set(it.id, {
            bucket,
            keepAfter: b.kept,
            minKeep,
            badge: 'SELL E',
            warn: `Scarcity warning: only ${b.kept} kept in ${bucket.replace(/\|/g, ' · ')} (target ≥ ${minKeep})`,
          });
        }
      }
    }
    return flags;
  }

  const MOD_RANGE = {
    AttackPercent: [7, 11],
    HealthPercent: [7, 11],
    DefensePercent: [7, 11],
    Speed: [3, 5],
    CriticalHitChancePercent: [4, 7],
    CriticalHitDamagePercent: [6, 10],
    EffectivenessPercent: [7, 11],
    EffectResistancePercent: [7, 11],
  };
  const SLOT_FORBID = { Weapon: new Set(['Defense', 'DefensePercent']), Armor: new Set(['Attack', 'AttackPercent']) };

  /**
   * Mod-Gem qualification (inspired by E7 Enhancement Helper & Fribbels):
   * Checks if swapping one dead/flat substat via a Greater Mod Gem pushes a borderline piece over `keepWss`
   * or fixes split synergy.
   */
  function modQualify(item, rules = {}) {
    if (!item || !S) return null;
    const subs = item.subs || item.substats || [];
    if (subs.length < 4 || subs.some((s) => s.modified)) return null;
    const keepWss = num(rules.keepWss, 56);
    const curWss = S.wss(subs);
    const forbid = SLOT_FORBID[item.gear] || new Set();
    const present = new Set([item.main && item.main.type, ...subs.map((s) => s.type)].filter(Boolean));
    const coh = GC ? GC.coherence(item) : { verdict: 'focused', archetype: 'Crit DPS' };

    // Identify weakest / off-profile substat
    const isFlat = (t) => t === 'Attack' || t === 'Health' || t === 'Defense';
    const subWss = (s) => num(s.value) * (S.WSS_WEIGHT[s.type] || 0);
    const sorted = subs.slice().sort((a, b) => {
      const fa = isFlat(a.type) ? -10 : 0;
      const fb = isFlat(b.type) ? -10 : 0;
      return (fa + subWss(a)) - (fb + subWss(b));
    });
    const worst = sorted[0];
    if (!worst) return null;

    // Candidate replacement stats preferred for this piece's profile
    const arch = String(coh.archetype || '');
    const pref = /Support|Tank|ER/i.test(arch)
      ? ['HealthPercent', 'DefensePercent', 'Speed', 'EffectResistancePercent']
      : /Debuffer|Control/i.test(arch)
        ? ['Speed', 'EffectivenessPercent', 'HealthPercent', 'DefensePercent']
        : ['CriticalHitChancePercent', 'CriticalHitDamagePercent', 'AttackPercent', 'Speed', 'HealthPercent'];
    const targetStat = pref.find((t) => !present.has(t) && !forbid.has(t));
    if (!targetStat || !MOD_RANGE[targetStat]) return null;

    const [lo, hi] = MOD_RANGE[targetStat];
    const mid = (lo + hi) / 2;
    const gainWss = mid * (S.WSS_WEIGHT[targetStat] || 1) - subWss(worst);
    const newWss = Math.round((curWss + gainWss) * 10) / 10;
    const fixesSplit = coh.verdict === 'split' && (isFlat(worst.type) || subWss(worst) <= 10);
    const pushesKeep = curWss < keepWss && newWss >= keepWss - 1;
    if (!fixesSplit && !pushesKeep && gainWss < 4) return null;

    const fromName = S.STATS[worst.type] || worst.type;
    const toName = S.STATS[targetStat] || targetStat;
    return {
      qualifies: true,
      from: worst.type,
      fromVal: num(worst.value),
      to: targetStat,
      toRange: [lo, hi],
      newWss,
      gain: Math.round(gainWss * 10) / 10,
      label: `Mod gem: ${fromName} ${worst.value} → ${toName} (+${lo}–${hi}) · est. score ${newWss}`,
    };
  }

  /**
   * Bulk 16-piece enhancement evaluator (inspired by E7 Enhancement Helper v1.0):
   * Classifies up to 16 items at once into KEEP / CONTINUE / BORDERLINE / MOD / STOP.
   */
  function bulkEvaluate(items, { rules = {}, targetWss = 56, statChecks = DEFAULT_STAT_CHECKS } = {}) {
    const out = [];
    for (const it of (items || []).slice(0, 16)) {
      if (!it) continue;
      const sc = statCheck(it, statChecks);
      const ea = GC ? GC.enhanceAssist(it, { targetWss, rules, runs: 500 }) : null;
      const mod = modQualify(it, { keepWss: targetWss });
      const enh = num(it.enhance, 0);
      let verdict = 'STOP';
      let reason = ea ? ea.reason : 'Low potential.';

      if (enh >= 15) {
        if ((ea && ea.nowWss >= targetWss) || sc) {
          verdict = 'KEEP';
          reason = sc ? sc.label : `Meets +15 target (${ea.nowWss}).`;
        } else if (mod) {
          verdict = 'MOD';
          reason = mod.label;
        } else {
          const rst = resetCandidate(it, { keepWss: targetWss });
          verdict = rst.worthReset ? 'BORDERLINE' : 'STOP';
          reason = rst.worthReset ? rst.reason : `Below +15 target (${ea ? ea.nowWss : 0} < ${targetWss}).`;
        }
      } else {
        if (sc || (ea && ea.recommendation === 'keep_rolling')) {
          verdict = 'CONTINUE';
          reason = sc ? sc.label : ea.reason;
        } else if (ea && ea.recommendation === 'caution') {
          verdict = mod ? 'MOD' : 'BORDERLINE';
          reason = mod ? `${ea.reason} (${mod.label})` : ea.reason;
        } else if (mod && ea && ea.chanceAfterReforge >= 30) {
          verdict = 'MOD';
          reason = mod.label;
        } else {
          verdict = 'STOP';
        }
      }
      out.push({
        item: it,
        verdict,
        chance: ea ? ea.chancePreReforge : 0,
        nowWss: ea ? ea.nowWss : 0,
        mod,
        statCheck: sc,
        reason,
      });
    }
    return out;
  }

  // Average lv90 reforged substat roll value per roll (1 base + bonus rolls)
  const ROLL_UNIT = {
    atkP: 7.5, // ~7.5% avg roll at lv90
    hpP: 7.5,
    defP: 7.5,
    spd: 3.4, // ~3.4 avg speed per roll (with reforge)
    chc: 4.5,
    chd: 6.2,
    eff: 7.5,
    efr: 7.5,
  };
  // Typical lv90 right-side main stat values
  const RIGHT_MAIN = {
    Boots: { spd: 45, atkP: 65, hpP: 65, defP: 65 },
    Ring: { atkP: 65, hpP: 65, defP: 65, eff: 65, efr: 65 },
    Necklace: { chc: 60, chd: 70, atkP: 65, hpP: 65, defP: 65 },
  };
  const LEFT_FLAT = { Weapon: { atk: 525 }, Helmet: { hp: 2835 }, Armor: { def: 310 } };

  /**
   * Hero Roll-Budget Planner (inspired by Dearnees Gear Evaluator v2.1 Hero Planner):
   * Works even WITHOUT a gear file! Given hero base stats, chosen sets (set4, set2), right-side mains,
   * target stats, and an optional `reinvest` overflow stat, computes exact bonus rolls required across
   * 6 lv90 Epic pieces (54 total roll slots = 24 base lines + 30 enhance rolls) and reinvests spare rolls.
   */
  function rollPlanner(base, opts = {}) {
    if (!base) return null;
    const set4 = opts.set4 || 'SpeedSet';
    const set2 = opts.set2 || 'CriticalSet';
    const neck = opts.neck || 'chd';
    const ring = opts.ring || 'atkP';
    const boots = opts.boots || 'spd';
    const target = opts.target || {};
    const reinvest = opts.reinvest || 'hpP';
    const maxRolls = num(opts.maxRolls, 54); // 6 lv90 Epic pieces × 9 total rolls (4 initial + 5 enhance)

    // Baseline stats from hero + lv90 left-side flat mains + chosen sets + chosen right-side mains
    const setCounts = {};
    if (set4) setCounts[set4] = 4;
    if (set2) setCounts[set2] = (setCounts[set2] || 0) + 2;
    const four = (s) => ((setCounts[s] || 0) >= 4 ? 1 : 0);
    const pairs = (s) => Math.floor((setCounts[s] || 0) / 2);

    let atkP = 45 * four('AttackSet');
    let hpP = 20 * pairs('HealthSet') + 20 * four('WarfareSet') - 10 * pairs('TorrentSet');
    let defP = 20 * pairs('DefenseSet');
    let spd = Math.floor(base.spd * (1 + 0.25 * four('SpeedSet') + 0.12 * four('RevengeSet') + 0.15 * four('ReversalSet') + 0.15 * four('WeakeningSet')));
    let chc = Math.round(num(base.chc) * 100) + 12 * pairs('CriticalSet');
    let chd = Math.round(num(base.chd) * 100) + 60 * four('DestructionSet');
    let eff = Math.round(num(base.eff) * 100) + 20 * pairs('HitSet');
    let efr = Math.round(num(base.efr) * 100) + 20 * pairs('ResistSet');

    const applyMain = (slot, m) => {
      const v = (RIGHT_MAIN[slot] || {})[m] || 0;
      if (m === 'atkP') atkP += v;
      else if (m === 'hpP') hpP += v;
      else if (m === 'defP') defP += v;
      else if (m === 'spd') spd += v;
      else if (m === 'chc') chc += v;
      else if (m === 'chd') chd += v;
      else if (m === 'eff') eff += v;
      else if (m === 'efr') efr += v;
    };
    applyMain('Necklace', neck);
    applyMain('Ring', ring);
    applyMain('Boots', boots);

    const baseAtk = base.atk * (1 + atkP / 100) + LEFT_FLAT.Weapon.atk;
    const baseHp = base.hp * (1 + hpP / 100) + LEFT_FLAT.Helmet.hp;
    const baseDef = base.def * (1 + defP / 100) + LEFT_FLAT.Armor.def;

    const need = {
      atkP: Math.max(0, ((num(target.atk, 0) - baseAtk) / Math.max(1, base.atk)) * 100),
      hpP: Math.max(0, ((num(target.hp, 0) - baseHp) / Math.max(1, base.hp)) * 100),
      defP: Math.max(0, ((num(target.def, 0) - baseDef) / Math.max(1, base.def)) * 100),
      spd: Math.max(0, num(target.spd, 0) - spd),
      chc: Math.max(0, Math.min(100, num(target.chc, 0)) - chc),
      chd: Math.max(0, Math.min(350, num(target.chd, 0)) - chd),
      eff: Math.max(0, num(target.eff, 0) - eff),
      efr: Math.max(0, num(target.efr, 0) - efr),
    };

    const LABELS = { atkP: 'ATK%', hpP: 'HP%', defP: 'DEF%', spd: 'SPD', chc: 'Crit%', chd: 'CritD%', eff: 'EFF%', efr: 'ER%' };
    const breakdown = [];
    let totalRolls = 0;
    for (const [k, missing] of Object.entries(need)) {
      if (missing <= 0.1) continue;
      const rolls = Math.ceil((missing / ROLL_UNIT[k]) * 10) / 10;
      totalRolls += rolls;
      breakdown.push({ stat: k, label: LABELS[k], missing: Math.round(missing * 10) / 10, rolls, perPiece: Math.round((rolls / 6) * 10) / 10 });
    }
    totalRolls = Math.round(totalRolls * 10) / 10;
    const spareRolls = Math.round((maxRolls - totalRolls) * 10) / 10;
    const feasible = spareRolls >= 0;
    const difficulty = !feasible ? 'Impossible (needs higher rolls or different mains/sets)' : spareRolls >= 16 ? 'Easy' : spareRolls >= 8 ? 'Moderate' : 'Tight (high-roll endgame gear)';

    // Reinvest leftover rolls into chosen overflow stat
    let reinvested = null;
    if (spareRolls > 0 && ROLL_UNIT[reinvest]) {
      const extraVal = Math.round(spareRolls * ROLL_UNIT[reinvest] * 0.85); // realistic ~85% efficiency on overflow rolls
      const finalProjected = {
        atk: Math.round(Math.max(baseAtk, num(target.atk, baseAtk)) + (reinvest === 'atkP' ? (base.atk * extraVal) / 100 : 0)),
        hp: Math.round(Math.max(baseHp, num(target.hp, baseHp)) + (reinvest === 'hpP' ? (base.hp * extraVal) / 100 : 0)),
        def: Math.round(Math.max(baseDef, num(target.def, baseDef)) + (reinvest === 'defP' ? (base.def * extraVal) / 100 : 0)),
        spd: Math.round(Math.max(spd, num(target.spd, spd)) + (reinvest === 'spd' ? extraVal : 0)),
        chc: Math.min(100, Math.round(Math.max(chc, num(target.chc, chc)) + (reinvest === 'chc' ? extraVal : 0))),
        chd: Math.min(350, Math.round(Math.max(chd, num(target.chd, chd)) + (reinvest === 'chd' ? extraVal : 0))),
        eff: Math.round(Math.max(eff, num(target.eff, eff)) + (reinvest === 'eff' ? extraVal : 0)),
        efr: Math.round(Math.max(efr, num(target.efr, efr)) + (reinvest === 'efr' ? extraVal : 0)),
      };
      reinvested = { stat: reinvest, label: LABELS[reinvest], spareRolls, extraVal, finalProjected };
    }

    const notes = [];
    if (need.chc > 35 && neck === 'chd') notes.push('Tip: switching Necklace to Crit Chance saves ~2–3 bonus rolls if Crit% is tight.');
    if (need.spd > 85 && set4 !== 'SpeedSet') notes.push('Tip: switching 4-piece to Speed set saves ~7–9 Speed rolls.');

    return { feasible, difficulty, totalRolls, maxRolls, spareRolls, breakdown, reinvested, notes };
  }

  const api = { DEFAULT_STAT_CHECKS, statCheck, resetCandidate, scarcityFlags, modQualify, bulkEvaluate, rollPlanner };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7GearEval = api;
})(typeof self !== 'undefined' ? self : this);
