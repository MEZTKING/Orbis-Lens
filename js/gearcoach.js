/*
 * Gear Lab helpers inspired by Epic7Coach 2.0 (Enhance Assist, Gear Owner Finder, Farming Priorities).
 * Pure (Node + browser). Browser: window.E7GearCoach.
 * Uses RTAGearSort (js/gearsort.js), E7GearSim (js/gearsim.js), and E7GearBuild (js/gearbuild.js).
 *
 *   ARCHETYPES                               build archetypes for stat-synergy / roll-coherence checks
 *   SET_SOURCE                               where each gear set is farmed (Hunt / Rift)
 *   coherence(item)                          -> { score, archetype, fitWss, deadWss, conflicts, verdict, summary }
 *   enhanceAssist(item, opts)                -> { nowWss, nowGame, reforgedWss, reforgedGame, targetWss, targetGame,
 *                                                 rollsLeft, nextBreak, out, chancePreReforge, chanceAfterReforge,
 *                                                 projected90, coherence, nextRoll, recommendation, reason }
 *   ownerFinder(item, heroes, opts)          -> [{ code, score, setMatch, delta, target, budget, lines, source }]
 *   farmingPriorities(items, heroes, opts)   -> { sets: [{ set, hunt, pieces, demand, heroes, have15, slots, shortSlots,
 *                                                          gap, sources }], hunts: [{ hunt, gap, sets }] }
 */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' && module.exports ? require('./gearsort.js') : root.RTAGearSort;
  const SIM = typeof module !== 'undefined' && module.exports ? require('./gearsim.js') : root.E7GearSim;
  const B = typeof module !== 'undefined' && module.exports ? require('./gearbuild.js') : root.E7GearBuild;

  const SLOTS = (B && B.SLOTS) || ['Weapon', 'Helmet', 'Armor', 'Necklace', 'Ring', 'Boots'];
  const SET_PIECES = (B && B.SET_PIECES) || {};
  const num = (x) => Number(x) || 0;
  const r1 = (x) => Math.round(x * 10) / 10;

  const ARCHETYPES = [
    { id: 'crit-dps', name: 'Crit DPS', stats: { AttackPercent: 1, CriticalHitChancePercent: 1, CriticalHitDamagePercent: 1, Speed: 1, Attack: 0.7 }, mains: { Necklace: ['CriticalHitDamagePercent', 'CriticalHitChancePercent'], Ring: ['AttackPercent'], Boots: ['Speed', 'AttackPercent'] } },
    { id: 'hp-bruiser', name: 'HP Bruiser', stats: { HealthPercent: 1, CriticalHitChancePercent: 1, CriticalHitDamagePercent: 1, Speed: 1, DefensePercent: 0.85, Health: 0.7 }, mains: { Necklace: ['CriticalHitDamagePercent', 'CriticalHitChancePercent', 'HealthPercent'], Ring: ['HealthPercent'], Boots: ['Speed', 'HealthPercent'] } },
    { id: 'def-bruiser', name: 'Def Bruiser', stats: { DefensePercent: 1, CriticalHitChancePercent: 1, CriticalHitDamagePercent: 1, Speed: 1, HealthPercent: 0.85, Defense: 0.7 }, mains: { Necklace: ['CriticalHitDamagePercent', 'CriticalHitChancePercent', 'DefensePercent'], Ring: ['DefensePercent'], Boots: ['Speed', 'DefensePercent'] } },
    { id: 'atk-burn', name: 'Attack / Burn DPS', stats: { AttackPercent: 1, Speed: 1, EffectivenessPercent: 0.9, HealthPercent: 0.8, DefensePercent: 0.7, Attack: 0.8 }, mains: { Necklace: ['AttackPercent', 'HealthPercent'], Ring: ['AttackPercent', 'EffectivenessPercent'], Boots: ['Speed', 'AttackPercent'] } },
    { id: 'opener', name: 'Speed / Opener', stats: { Speed: 1, EffectivenessPercent: 0.9, CriticalHitChancePercent: 0.8, HealthPercent: 0.8, AttackPercent: 0.75, DefensePercent: 0.7 }, mains: { Necklace: ['CriticalHitChancePercent', 'HealthPercent', 'CriticalHitDamagePercent'], Ring: ['EffectivenessPercent', 'AttackPercent', 'HealthPercent'], Boots: ['Speed'] } },
    { id: 'debuffer', name: 'Debuffer / Control', stats: { Speed: 1, EffectivenessPercent: 1, HealthPercent: 0.95, DefensePercent: 0.9, Health: 0.65, Defense: 0.65 }, mains: { Necklace: ['HealthPercent', 'DefensePercent'], Ring: ['EffectivenessPercent', 'HealthPercent'], Boots: ['Speed'] } },
    { id: 'er-support', name: 'High-ER Support / Tank', stats: { EffectResistancePercent: 1, HealthPercent: 1, DefensePercent: 1, Speed: 1, Health: 0.7, Defense: 0.7 }, mains: { Necklace: ['HealthPercent', 'DefensePercent'], Ring: ['EffectResistancePercent', 'HealthPercent', 'DefensePercent'], Boots: ['Speed', 'HealthPercent'] } },
  ];

  const SET_SOURCE = {
    SpeedSet: 'Wyvern', CriticalSet: 'Wyvern', HitSet: 'Wyvern',
    DestructionSet: 'Banshee', CounterSet: 'Banshee', LifestealSet: 'Banshee', ResistSet: 'Banshee',
    AttackSet: 'Golem', HealthSet: 'Golem', DefenseSet: 'Golem', ProtectionSet: 'Golem',
    ImmunitySet: 'Azimanak', RageSet: 'Azimanak', UnitySet: 'Azimanak',
    PenetrationSet: 'Caides', TorrentSet: 'Caides', RevengeSet: 'Caides', InjurySet: 'Caides',
    ReversalSet: 'Rift / Otherworldly', RiposteSet: 'Rift / Otherworldly', PursuitSet: 'Rift / Otherworldly',
    WarfareSet: 'Rift / Otherworldly', WeakeningSet: 'Rift / Otherworldly', FervorSet: 'Rift / Otherworldly',
  };

  /** Check whether an item's substats and main stat pull in the same build direction. */
  function coherence(item) {
    const subs = (item && item.subs) || [];
    const totalWss = subs.reduce((a, s) => a + num(s.value) * (S.WSS_WEIGHT[s.type] || 0), 0);
    if (!subs.length || totalWss <= 0) {
      return { score: 0, archetype: 'Unknown', fitWss: 0, deadWss: 0, conflicts: [], verdict: 'split', summary: 'No substats entered yet.' };
    }
    const rightSide = ['Necklace', 'Ring', 'Boots'].includes(item.gear);
    const mt = item.main && item.main.type;
    let best = null;
    for (const arch of ARCHETYPES) {
      let fitWss = 0;
      for (const s of subs) {
        const w = arch.stats[s.type] || 0;
        fitWss += num(s.value) * (S.WSS_WEIGHT[s.type] || 0) * w;
      }
      const mainPenalty = rightSide && mt && arch.mains[item.gear] && !arch.mains[item.gear].includes(mt) ? 0.72 : 1;
      const effShare = (fitWss / totalWss) * mainPenalty;
      if (!best || effShare > best.effShare) best = { arch, fitWss, effShare, mainOk: mainPenalty === 1 };
    }
    const types = new Set(subs.map((s) => s.type));
    const conflicts = [];
    if (types.has('EffectResistancePercent') && (types.has('CriticalHitDamagePercent') || types.has('CriticalHitChancePercent'))) {
      conflicts.push('Effect Resistance clashes with Crit stats');
    }
    if (types.has('EffectResistancePercent') && types.has('EffectivenessPercent')) {
      conflicts.push('Effectiveness and Effect Resistance rarely stack on one hero');
    }
    if (types.has('EffectivenessPercent') && types.has('CriticalHitDamagePercent') && !types.has('Speed')) {
      conflicts.push('Effectiveness + Crit Damage without Speed narrows who can wear it');
    }
    if (rightSide && mt && !best.mainOk) {
      conflicts.push(`${S.STATS[mt] || mt} main stat clashes with ${best.arch.name} substats`);
    }
    const score = Math.max(0, Math.min(100, Math.round(best.effShare * 100 - conflicts.length * 6)));
    const verdict = score >= 78 && !conflicts.length ? 'focused' : score >= 62 ? 'usable' : 'split';
    const deadWss = Math.max(0, Math.round(totalWss - best.fitWss));
    const summary =
      verdict === 'focused'
        ? `Focused rolls for ${best.arch.name} (${score}% synergy).`
        : verdict === 'usable'
          ? `Usable for ${best.arch.name} (${score}% synergy${conflicts.length ? `; ${conflicts[0]}` : ''}).`
          : `Split rolls (${score}% synergy, closest to ${best.arch.name}${conflicts.length ? `: ${conflicts[0]}` : ''}) — high score alone may not fit a hero.`;
    return { score, archetype: best.arch.name, fitWss: Math.round(best.fitWss), deadWss, conflicts, verdict, summary };
  }

  /** Project a piece to level 90 (reforged) if level 85, returning reforged substats + scores. */
  function project90(item) {
    const subs = S.reforgedSubs(item);
    const wss = S.wss(subs);
    const baseGame = S.gameScore(item);
    const nowWss = S.wss(item.subs);
    const game = baseGame + (wss - nowWss);
    const speed = subs.filter((s) => s.type === 'Speed').reduce((a, s) => a + num(s.value), 0);
    return { subs, wss, game, speed, gain: wss - nowWss };
  }

  /**
   * Simulate what happens at the next +3 breakpoint for a low, average, or high roll into a substat.
   * Demonstrates why a low roll raises current score while dropping the probability of hitting the +15 target.
   */
  function nextRollImpact(item, { targetWss, runs = 400, seed = 9001, speedKeep = 12 } = {}) {
    const enh = num(item.enhance);
    if (enh >= 15 || !(item.subs && item.subs.length)) return null;
    const nextAt = SIM.STEPS.find((x) => x > enh) || 15;
    // pick the best existing substat (preferring Speed or % stat) to illustrate a low vs avg vs high roll
    const pref = item.subs.find((s) => /Percent$/.test(s.type)) || item.subs.find((s) => s.type === 'Speed') || item.subs[0];
    const range = SIM.ROLL[pref.type];
    if (!range) return null;
    const [lo, hi] = range;
    const mid = Math.round((lo + hi) / 2);
    const runOne = (add, off) => {
      const subs = item.subs.map((s) => (s === pref ? { ...s, value: num(s.value) + add, rolls: S.rollsOf(s) + 1 } : { ...s }));
      const nextItem = { ...item, enhance: nextAt, subs };
      const out = SIM.outcomes(nextItem, { runs, rng: SIM.rngFrom(seed + off), keep: targetWss, speedKeep });
      return {
        add,
        wss: S.wss(subs),
        game: S.gameScore(nextItem),
        chancePreReforge: r1(out.chanceAt15 * 100),
        chanceAfterReforge: r1(out.chanceKeep * 100),
      };
    };
    return {
      at: nextAt,
      stat: pref.type,
      low: runOne(lo, 1),
      avg: runOne(mid, 2),
      high: runOne(hi, 3),
    };
  }

  /**
   * Full Enhance Assist analysis for one item.
   * targetWss = pre-reforge enhancement score target at +15 (default: rules.keepWss or 60).
   */
  function enhanceAssist(item, { targetWss = null, rules = S.DEFAULT_RULES, runs = 1000, rng = null } = {}) {
    const R = { ...S.DEFAULT_RULES, ...rules };
    const tgt = num(targetWss) > 0 ? num(targetWss) : num(R.keepWss) || 60;
    const enh = num(item.enhance);
    const nowWss = S.wss(item.subs);
    const nowGame = S.gameScore(item);
    const p90 = project90(item);
    const coh = coherence(item);
    const rollsLeft = S.rollsLeft(item);
    const nextBreak = SIM.STEPS.find((x) => x > enh) || 15;
    const out = SIM.outcomes(item, { runs, rng: rng || SIM.rngFrom(12345), keep: tgt, speedKeep: R.speedKeep });
    const chancePreReforge = r1(out.chanceAt15 * 100);
    const chanceAfterReforge = r1(out.chanceKeep * 100);
    const sr = S.speedRoll(item, R);
    const nextRoll = enh < 15 ? nextRollImpact(item, { targetWss: tgt, runs: Math.min(400, runs), speedKeep: R.speedKeep }) : null;

    let recommendation = 'done';
    let reason = '';
    if (enh >= 15) {
      if (nowWss >= tgt || p90.wss >= tgt) {
        if (coh.verdict === 'split') {
          recommendation = 'caution';
          reason = `Score ${nowWss} (${p90.wss} at lv90) meets your target (${tgt}), but rolls are split (${coh.summary}). Check who can use it before reforging.`;
        } else {
          recommendation = 'done';
          reason = `Finished at ${nowWss} pre-reforge (${nowGame} Equipment Score${p90.gain > 0 ? `, projects to ${p90.wss} / ${p90.game} at lv90` : ''}) with ${coh.archetype} synergy.`;
        }
      } else if (S.speedOf(item) >= R.speedKeep) {
        recommendation = 'done';
        reason = `Keep for speed (${S.speedOf(item)} Spd${p90.speed > S.speedOf(item) ? ` → ${p90.speed} at lv90` : ''}).`;
      } else {
        recommendation = 'stop';
        reason = `Finished at ${nowWss} (${p90.wss} at lv90), below your ${tgt} target.`;
      }
    } else if (sr && chancePreReforge < 20) {
      recommendation = 'keep_rolling';
      reason = `Speed-check to +${nextBreak}: ${sr.speed} Spd on a ${sr.color} piece (${Math.round(out.speed.chance * 100)}% to finish at ${out.speed.keep}+ Spd), even though score odds are low (${chancePreReforge}%).`;
    } else if (chancePreReforge >= 45 && coh.verdict !== 'split') {
      recommendation = 'keep_rolling';
      reason = `Keep rolling to +${nextBreak}: ${chancePreReforge}% chance to reach ${tgt}+ before reforge${Number(item.level) === 85 ? ` (${chanceAfterReforge}% after lv90 reforge)` : ''}, with ${coh.archetype} synergy.`;
    } else if (chancePreReforge >= 35 && coh.verdict === 'split') {
      recommendation = 'caution';
      reason = `Caution despite ${chancePreReforge}% score odds: ${coh.summary}`;
    } else if (chanceAfterReforge >= 35 || chancePreReforge >= 20) {
      recommendation = 'caution';
      reason = `Borderline at +${enh}: ${chancePreReforge}% to hit ${tgt}+ pre-reforge${Number(item.level) === 85 ? ` (${chanceAfterReforge}% after reforge)` : ''}. Only push to +${nextBreak} if you need ${item.set ? item.set.replace(/Set$/, '') : 'this'} ${item.gear}.`;
    } else {
      recommendation = 'stop';
      reason = `Stop rolling: only ${chancePreReforge}% to reach ${tgt}+ pre-reforge${Number(item.level) === 85 ? ` (${chanceAfterReforge}% after reforge)` : ''} with ${rollsLeft} roll${rollsLeft === 1 ? '' : 's'} left.`;
    }

    return {
      nowWss,
      nowGame,
      reforgedWss: p90.wss,
      reforgedGame: p90.game,
      targetWss: tgt,
      targetGame: S.gameAt15(tgt),
      rollsLeft,
      nextBreak,
      out,
      chancePreReforge,
      chanceAfterReforge,
      projected90: { low: out.reforged.low, mid: out.reforged.mid, high: out.reforged.high, speed: p90.speed },
      coherence: coh,
      nextRoll,
      recommendation,
      reason,
    };
  }

  /**
   * Gear Owner Finder: ranks heroes who can use `item` and breaks down the exact remaining stat budget
   * across the other 4-5 pieces to reach each hero's target build (like Epic7Coach's Gear Owner Finder).
   */
  const SPEED_SET_BONUS = { SpeedSet: 0.25, RevengeSet: 0.12, ReversalSet: 0.15, WeakeningSet: 0.15 };
  function ownerFinder(item, heroes, { baseOf = () => null, targetOf = () => null, wearingOf = () => [], profiles = [], limit = 8 } = {}) {
    if (!item || !Array.isArray(heroes)) return [];
    const proj = num(item.enhance) >= 15 && S.isReforgeable(item) ? { ...item, subs: S.reforgedSubs(item) } : item;
    const pSpeed = (proj.gear === 'Boots' && proj.main && proj.main.type === 'Speed' ? num(proj.main.value) : 0) + S.speedOf(proj);
    const pSub = (t) => (proj.subs || []).filter((s) => s.type === t).reduce((a, s) => a + num(s.value), 0) + (proj.main && proj.main.type === t ? num(proj.main.value) : 0);
    const profByCode = new Map((profiles || []).map((p) => [p.code, p]));
    const out = [];

    for (const h of heroes) {
      const base = baseOf(h.code);
      if (!base) continue;
      const nowItems = wearingOf(h.code) || [];
      const curStats = nowItems.length ? B.heroStats(base, nowItems) : null;
      const savedTarget = targetOf(h.code);
      // Determine target stats: saved target minimums, else current equipped stats as a baseline
      const min = {};
      if (savedTarget && Array.isArray(savedTarget.order)) {
        for (const o of savedTarget.order) if (o && num(o.min) > 0) min[o.k] = num(o.min);
      } else if (savedTarget && savedTarget.min) {
        for (const [k, v] of Object.entries(savedTarget.min)) if (num(v) > 0) min[k] = num(v);
      }
      const targetSpd = min.spd || (curStats && curStats.spd) || 0;
      const targetChc = min.chc || (curStats && curStats.chc >= 80 ? curStats.chc : 0);
      const targetChd = min.chd || (curStats && curStats.chd >= 240 ? curStats.chd : 0);
      const set4 = (savedTarget && savedTarget.set4) || '';
      const set2 = (savedTarget && savedTarget.set2) || [];
      const wantedSets = [set4, ...set2].filter(Boolean);
      const wornSets = curStats ? curStats.sets.filter((x) => x.full > 0).map((x) => x.set) : [];
      const setsUsed = wantedSets.length ? wantedSets : wornSets;
      const setMatch = !!(item.set && setsUsed.includes(item.set));

      const prof = profByCode.get(h.code) || S.heroProfile(h.code, h.role, nowItems);
      const fitScore = S.fit(proj, prof);
      const curSlot = nowItems.find((x) => x.gear === item.gear);
      const curFit = curSlot ? S.fit(curSlot, prof) : 0;
      const delta = r1(fitScore - curFit);

      // Compute exact Speed budget across remaining pieces
      const lines = [];
      const budget = {};
      if (targetSpd > 0) {
        const bonusSet = setsUsed.find((s) => SPEED_SET_BONUS[s]) || (item.set && SPEED_SET_BONUS[item.set] ? item.set : '');
        const setAdd = bonusSet ? Math.floor(base.spd * SPEED_SET_BONUS[bonusSet]) : 0;
        const assumedBoots = item.gear === 'Boots' ? 0 : targetSpd >= base.spd + setAdd + 40 ? 45 : 0;
        const fromHere = base.spd + setAdd + assumedBoots + pSpeed;
        const need = Math.max(0, targetSpd - fromHere);
        const otherPieces = item.gear === 'Boots' ? 5 : assumedBoots ? 4 : 5;
        const perPiece = otherPieces ? r1(need / otherPieces) : 0;
        budget.speed = { target: targetSpd, base: base.spd, setAdd, boots: assumedBoots, piece: pSpeed, totalSoFar: fromHere, need, otherPieces, perPiece };
        if (need === 0) {
          lines.push(`Speed: ${base.spd} base${setAdd ? ` + ${setAdd} set` : ''}${assumedBoots ? ` + ${assumedBoots} boots` : ''} + ${pSpeed} piece = ${fromHere} (already meets ${targetSpd})`);
        } else {
          lines.push(`Speed: ${base.spd} base${setAdd ? ` + ${setAdd} set` : ''}${assumedBoots ? ` + ${assumedBoots} boots` : ''} + ${pSpeed} piece = ${fromHere} → need ${need} across ${otherPieces} other pieces (~${perPiece}/piece)`);
        }
      }
      if (targetChc > 0 && pSub('CriticalHitChancePercent') > 0) {
        const baseChc = Math.round(num(base.chc) * 100) + (setsUsed.includes('CriticalSet') ? 12 : 0);
        const needCc = Math.max(0, targetChc - baseChc - pSub('CriticalHitChancePercent'));
        budget.chc = { target: targetChc, piece: pSub('CriticalHitChancePercent'), need: needCc };
        lines.push(`Crit Chance: +${pSub('CriticalHitChancePercent')}% here → need ${needCc}% more across the other 5 pieces`);
      }
      if (targetChd > 0 && pSub('CriticalHitDamagePercent') > 0) {
        const baseChd = Math.round(num(base.chd) * 100) + (setsUsed.includes('DestructionSet') ? 60 : 0);
        const needCd = Math.max(0, targetChd - baseChd - pSub('CriticalHitDamagePercent'));
        budget.chd = { target: targetChd, piece: pSub('CriticalHitDamagePercent'), need: needCd };
        lines.push(`Crit Damage: +${pSub('CriticalHitDamagePercent')}% here → need ${needCd}% more across the other 5 pieces`);
      }

      // Feasible bonus: reasonable per-piece speed requirement (<18/piece) boosts practical owners
      const speedBonus = budget.speed ? (budget.speed.perPiece <= 12 ? 4 : budget.speed.perPiece <= 17 ? 1 : -4) : 0;
      const totalScore = r1(fitScore + (setMatch ? 6 : 0) + (delta > 0 ? Math.min(8, delta * 0.4) : 0) + speedBonus);
      if (totalScore <= 10 && !setMatch && delta <= 0) continue;
      out.push({
        code: h.code,
        score: totalScore,
        fit: fitScore,
        delta,
        setMatch,
        setsUsed,
        target: { spd: targetSpd, chc: targetChc, chd: targetChd },
        budget,
        lines,
        source: savedTarget && !savedTarget.byClass ? 'my target' : curStats ? 'your build' : 'class default',
      });
    }
    return out.sort((a, b) => b.score - a.score || b.delta - a.delta).slice(0, limit);
  }

  /**
   * Farming Priorities: compare your +15 pieces against the target sets of heroes on your gearing list
   * (and optionally top-picked RTA heroes) slot by slot to show exactly which sets & slots to farm next.
   */
  function farmingPriorities(items, heroes, { targetOf = null, priority = [], topBuilds = null, minPicks = 100 } = {}) {
    const plus15 = (items || []).filter((it) => it && num(it.enhance) >= 15 && it.set);
    // Count +15 pieces per set and slot
    const have = {};
    for (const it of plus15) {
      if (!have[it.set]) have[it.set] = Object.fromEntries(SLOTS.map((s) => [s, 0]));
      if (have[it.set][it.gear] !== undefined) have[it.set][it.gear]++;
    }

    // Collect set demand: set -> { heroes: Set, sources: Set, demandPieces }
    const demand = {};
    const addDemand = (set, code, source) => {
      if (!set || !SET_PIECES[set]) return;
      if (!demand[set]) demand[set] = { set, heroes: new Set(), sources: new Set() };
      demand[set].heroes.add(code);
      demand[set].sources.add(source);
    };

    const list = (priority || []).length ? priority : (heroes || []).map((h) => h.code);
    if (targetOf) {
      for (const code of list) {
        const t = targetOf(code);
        if (!t) continue;
        const src = t.byClass ? 'your builds' : 'my list';
        if (t.set4) addDemand(t.set4, code, src);
        for (const s2 of t.set2 || []) if (s2) addDemand(s2, code, src);
      }
    }
    // Optional top-player meta demand (heroes with >= minPicks RTA picks this season)
    if (Array.isArray(topBuilds)) {
      for (const tb of topBuilds) {
        if (!tb || !tb.code || num(tb.picks) < minPicks) continue;
        for (const s of tb.sets || []) addDemand(s, tb.code, tb.source || 'top players');
      }
    }

    const sets = [];
    for (const d of Object.values(demand)) {
      const pieces = SET_PIECES[d.set] || 2;
      const heroCount = d.heroes.size;
      const slotCounts = have[d.set] || Object.fromEntries(SLOTS.map((s) => [s, 0]));
      const have15 = SLOTS.reduce((a, s) => a + slotCounts[s], 0);
      // For a 4-piece set, you typically need at least ~0.7x heroCount pieces per slot; for 2-piece, ~0.4x heroCount (min 1)
      const targetPerSlot = Math.max(1, Math.ceil(heroCount * (pieces / 6)));
      const slots = SLOTS.map((slot) => {
        const count = slotCounts[slot] || 0;
        const missing = Math.max(0, targetPerSlot - count);
        return { slot, have: count, target: targetPerSlot, missing };
      });
      const shortSlots = slots.filter((x) => x.missing > 0).sort((a, b) => b.missing - a.missing || a.have - b.have);
      const totalNeeded = heroCount * pieces;
      const gap = Math.max(0, totalNeeded - have15);
      sets.push({
        set: d.set,
        hunt: SET_SOURCE[d.set] || 'Other',
        pieces,
        demand: totalNeeded,
        heroes: [...d.heroes],
        have15,
        slots,
        shortSlots,
        gap,
        sources: [...d.sources],
      });
    }
    sets.sort((a, b) => b.gap - a.gap || b.shortSlots.length - a.shortSlots.length || b.heroes.length - a.heroes.length);

    const huntMap = {};
    for (const s of sets) {
      if (!huntMap[s.hunt]) huntMap[s.hunt] = { hunt: s.hunt, gap: 0, sets: [] };
      huntMap[s.hunt].gap += s.gap;
      if (s.gap > 0 || s.shortSlots.length > 0) huntMap[s.hunt].sets.push(s.set);
    }
    const hunts = Object.values(huntMap).sort((a, b) => b.gap - a.gap);
    return { sets, hunts, totalPlus15: plus15.length };
  }

  const api = { ARCHETYPES, SET_SOURCE, coherence, project90, nextRollImpact, enhanceAssist, ownerFinder, farmingPriorities };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7GearCoach = api;
})(typeof self !== 'undefined' ? self : this);
