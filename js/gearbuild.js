/*
 * A hero's stats with a set of items, moving gear between heroes, gear presets (DEVLOG #79). Pure (Node + browser).
 * Browser: window.E7GearBuild.
 *
 * Stats are added up the way the RexQian fork of the Fribbels optimizer does (backend StatCalculator.java):
 *   attack / health / defense = base × (1 + gear % + set %) + flat gear
 *   speed = base × (1 + Speed 25 % / Revenge 12 % / Reversal 15 % / Weakening 15 % (4 pieces)) + flat speed (rounded down)
 *   crit chance (≤ 100), crit damage (≤ 350), effectiveness, resistance = base + gear + set
 *   sets: Health / Defense +20 % base per 2 pieces, Attack +45 % (4), Critical +12 per 2, Hit / Resist +20 per 2,
 *   Destruction +60 crit damage (4), Warfare +20 % health (4), Torrent −10 % health per 2.
 * base = the hero's level-60 six-star awakened stats (fribbels-data). With an Aria Importer file (DEVLOG #153) the
 * hero's artifact, exclusive equipment and imprint are added too (withExtras: base.extra, entries like gear stats); a
 * Fribbels gear.txt doesn't give them, so those numbers stay close, not the game's exact ones.
 *
 *   SLOTS                                    the six slots in the game's order
 *   heroStats(base, items)                   -> { atk, hp, def, spd, chc, chd, eff, efr, sets: [{ set, n }] } | null
 *   diff(a, b)                               -> { atk: b-a, … }
 *   withItem(items, item)                    -> the items with `item` in its slot (the old one out)
 *   movesFor(hero, wanted, wearerOf)         -> [{ item, from, to }]  what to do in the game so `hero` wears `wanted`
 *                                               (wanted: { slot: item }, wearerOf(item) -> hero code | null)
 *   conflicts(presets, preset)               -> [{ item, preset }]   items this preset shares with other presets
 *   extras(unit, base)                       -> [{ type, value, from }] what an Aria unit's artifact (its attack /
 *                                               health × (1 + 0.4 × level)), exclusive equipment and imprint add
 *   withExtras(base, unit)                   -> the base with `extra` (and `xv`, the same as a vector for E7GearAuto)
 */
(function (root) {
  'use strict';
  const SLOTS = ['Weapon', 'Helmet', 'Armor', 'Necklace', 'Ring', 'Boots'];
  const SET_PIECES = {
    HealthSet: 2, DefenseSet: 2, AttackSet: 4, SpeedSet: 4, CriticalSet: 2, HitSet: 2, DestructionSet: 4, LifestealSet: 4, CounterSet: 4,
    ResistSet: 2, UnitySet: 2, RageSet: 4, ImmunitySet: 2, PenetrationSet: 2, RevengeSet: 4, InjurySet: 4, ProtectionSet: 4, TorrentSet: 2,
    ReversalSet: 4, RiposteSet: 4, WarfareSet: 4, PursuitSet: 2, WeakeningSet: 4, FervorSet: 2,
  };
  const num = (x) => Number(x) || 0;

  function heroStats(base, items) {
    if (!base) return null;
    const g = { atk: 0, atkP: 0, hp: 0, hpP: 0, def: 0, defP: 0, spd: 0, chc: 0, chd: 0, eff: 0, efr: 0 };
    const counts = {};
    const add = (s) => {
      if (!s) return;
      const v = num(s.value);
      const t = s.type;
      if (t === 'Attack') g.atk += v;
      else if (t === 'AttackPercent') g.atkP += v;
      else if (t === 'Health') g.hp += v;
      else if (t === 'HealthPercent') g.hpP += v;
      else if (t === 'Defense') g.def += v;
      else if (t === 'DefensePercent') g.defP += v;
      else if (t === 'Speed') g.spd += v;
      else if (t === 'CriticalHitChancePercent') g.chc += v;
      else if (t === 'CriticalHitDamagePercent') g.chd += v;
      else if (t === 'EffectivenessPercent') g.eff += v;
      else if (t === 'EffectResistancePercent') g.efr += v;
    };
    for (const x of base.extra || []) add(x); // artifact, exclusive equipment, imprint (withExtras)
    for (const it of items || []) {
      if (!it) continue;
      add(it.main);
      for (const s of it.subs || it.substats || []) add(s);
      if (it.set) counts[it.set] = (counts[it.set] || 0) + 1;
    }
    const pairs = (set) => Math.floor((counts[set] || 0) / 2);
    const four = (set) => ((counts[set] || 0) >= 4 ? 1 : 0);
    const atk = base.atk * (1 + g.atkP / 100 + 0.45 * four('AttackSet')) + g.atk;
    const hp = base.hp * (1 + g.hpP / 100 + 0.2 * pairs('HealthSet') + 0.2 * four('WarfareSet') - 0.1 * pairs('TorrentSet')) + g.hp;
    const def = base.def * (1 + g.defP / 100 + 0.2 * pairs('DefenseSet')) + g.def;
    const spdBonus = 0.25 * four('SpeedSet') + 0.12 * four('RevengeSet') + 0.15 * four('ReversalSet') + 0.15 * four('WeakeningSet');
    const spd = Math.floor(base.spd * (1 + spdBonus) + g.spd + 1e-6); // (100 × 1.15 is 114.999… in floating point)
    const chc = Math.min(100, Math.round(num(base.chc) * 100 + g.chc + 12 * pairs('CriticalSet')));
    const chd = Math.min(350, Math.round(num(base.chd) * 100 + g.chd + 60 * four('DestructionSet')));
    const eff = Math.round(num(base.eff) * 100 + g.eff + 20 * pairs('HitSet'));
    const efr = Math.round(num(base.efr) * 100 + g.efr + 20 * pairs('ResistSet'));
    const sets = Object.entries(counts)
      .map(([set, n]) => ({ set, n, full: Math.floor(n / (SET_PIECES[set] || 99)) }))
      .filter((x) => x.full > 0);
    return { atk: Math.round(atk), hp: Math.round(hp), def: Math.round(def), spd, chc, chd, eff, efr, sets };
  }
  const KEYS = ['atk', 'hp', 'def', 'spd', 'chc', 'chd', 'eff', 'efr'];
  function diff(a, b) {
    const out = {};
    for (const k of KEYS) out[k] = a && b ? b[k] - a[k] : 0;
    return out;
  }
  function withItem(items, item) {
    const out = (items || []).filter((x) => x && x.gear !== item.gear);
    out.push(item);
    return out;
  }
  function movesFor(hero, wanted, wearerOf) {
    const moves = [];
    for (const slot of SLOTS) {
      const it = wanted && wanted[slot];
      if (!it) continue;
      const from = wearerOf(it) || null;
      if (from === hero) continue;
      moves.push({ item: it, from, to: hero });
    }
    return moves;
  }
  function conflicts(presets, preset) {
    const out = [];
    for (const p of presets || []) {
      if (!p || p.id === preset.id) continue;
      for (const slot of SLOTS) {
        const id = preset.items && preset.items[slot];
        if (id && p.items && p.items[slot] === id) out.push({ item: id, preset: p });
      }
    }
    return out;
  }


  // the game's stat names (exclusive equipment, imprints) -> gear stat names; *_rate and the percent stats come as
  // fractions in the hero data (0.15) and as whole percents on exclusive equipment (15)
  const STAT_OF = { att_rate: 'AttackPercent', max_hp_rate: 'HealthPercent', def_rate: 'DefensePercent', att: 'Attack', max_hp: 'Health', def: 'Defense', speed: 'Speed', cri: 'CriticalHitChancePercent', cri_dmg: 'CriticalHitDamagePercent', acc: 'EffectivenessPercent', res: 'EffectResistancePercent' };
  const FRACTION = new Set(['att_rate', 'max_hp_rate', 'def_rate', 'cri', 'cri_dmg', 'acc', 'res']);
  // imprint grades by the hero's rarity: Aria's imprint_grade counts from the lowest (Krau 4 = SS, a 3-star's 7 = SSS)
  const GRADES = { 3: ['D', 'C', 'B', 'A', 'S', 'SS', 'SSS'], 4: ['C', 'B', 'A', 'S', 'SS', 'SSS'], 5: ['B', 'A', 'S', 'SS', 'SSS'] };
  function gradeName(grade, rarity) {
    const list = GRADES[rarity] || GRADES[5];
    const g = Math.round(num(grade));
    return g >= 1 ? list[Math.min(g, list.length) - 1] : '';
  }
  function extras(unit, base) {
    const out = [];
    if (!unit) return out;
    const a = unit.artifact;
    if (a) {
      const k = 1 + 0.4 * Math.max(0, Math.min(30, num(a.level)));
      if (num(a.att)) out.push({ type: 'Attack', value: Math.round(num(a.att) * k), from: `artifact +${num(a.level)}` });
      if (num(a.hp)) out.push({ type: 'Health', value: Math.round(num(a.hp) * k), from: `artifact +${num(a.level)}` });
    }
    const e = unit.ee;
    if (e && STAT_OF[e.stat] && num(e.value)) out.push({ type: STAT_OF[e.stat], value: num(e.value), from: 'exclusive equipment' });
    const im = base && base.imprint;
    const name = gradeName(unit.imprint, base && base.grade);
    if (im && STAT_OF[im.type] && name && im.grades && num(im.grades[name])) {
      const v = num(im.grades[name]);
      out.push({ type: STAT_OF[im.type], value: FRACTION.has(im.type) ? Math.round(v * 1000) / 10 : v, from: `imprint ${name}` });
    }
    return out;
  }
  const VEC = { Attack: 0, AttackPercent: 1, Health: 2, HealthPercent: 3, Defense: 4, DefensePercent: 5, Speed: 6, CriticalHitChancePercent: 7, CriticalHitDamagePercent: 8, EffectivenessPercent: 9, EffectResistancePercent: 10 };
  function withExtras(base, unit) {
    if (!base) return base;
    const extra = extras(unit, base);
    if (!extra.length) return base;
    const xv = new Array(11).fill(0);
    for (const x of extra) xv[VEC[x.type]] += x.value;
    return { ...base, extra, xv };
  }

  /**
   * Build Score (BS, inspired by Fribbels v1.9): measures total stat efficiency contributed by the hero's 6 gear pieces
   * relative to the hero's base stats (excluding base stats, artifact, EE, imprint, and set bonuses).
   * Higher = better stat efficiency across all 6 pieces (typical endgame builds: ~420–560+).
   */
  function buildScore(base, items) {
    if (!base || !Array.isArray(items) || !items.length) return 0;
    let pts = 0;
    const bAtk = Math.max(1, num(base.atk));
    const bHp = Math.max(1, num(base.hp));
    const bDef = Math.max(1, num(base.def));
    const addSub = (s) => {
      if (!s) return;
      const v = num(s.value);
      const t = s.type;
      if (t === 'AttackPercent' || t === 'HealthPercent' || t === 'DefensePercent' || t === 'EffectivenessPercent' || t === 'EffectResistancePercent') pts += v;
      else if (t === 'Attack') pts += (v / bAtk) * 100;
      else if (t === 'Health') pts += (v / bHp) * 100;
      else if (t === 'Defense') pts += (v / bDef) * 100;
      else if (t === 'Speed') pts += v * 2;
      else if (t === 'CriticalHitChancePercent') pts += v * 1.6;
      else if (t === 'CriticalHitDamagePercent') pts += v * (8 / 7);
    };
    for (const it of items) {
      if (!it) continue;
      for (const s of it.subs || it.substats || []) addSub(s);
    }
    return Math.round(pts);
  }

  const api = { SLOTS, SET_PIECES, KEYS, heroStats, diff, withItem, movesFor, conflicts, extras, withExtras, gradeName, buildScore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7GearBuild = api;
})(typeof self !== 'undefined' ? self : this);
