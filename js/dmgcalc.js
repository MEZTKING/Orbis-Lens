/*
 * Epic Seven Skill Damage Calculator, Damage Graphs & Speed Solver (DEVLOG #156).
 * Pure (Node + browser). Browser: window.E7DmgCalc.
 *
 * Uses standard public Epic Seven combat damage formulas (no third-party code copied):
 *   raw = (ATK * atkRate + flat + HP * hpScale + DEF * defScale + SPD * spdScale)
 *         * 1.871 * pow * enhanceMult * dmgMult
 *   defDiv = (targetDef * defMult * (1 - totalPen)) / 300 + 1
 *   dmg = (raw / defDiv) * hitMult * mitigationMult + fixedBonus
 *
 *   PRESETS                          curated hero skill multiplier presets (extensible + custom fallback)
 *   presetFor(heroNameOrCode)        -> { name, skills: [...] } | null
 *   calculate(opts)                  -> { crit, normal, crush, miss, ehp, killsTarget, overkill, defCurve }
 *   speedSolver(opts)                -> { safeOutspeed, safeFollow, cutSpeed, enemyMin, enemyMax, summary }
 *   skillScoreForStats(stats, code)  -> scalar damage score used by E7GearAuto 'skill' goal
 */
(function (root) {
  'use strict';

  const CONST = 1.871;

  // Publicly known game skill multipliers (approximate standard max-mola values for quick calculation;
  // users can override atkRate / pow / scaling / penetration / enhance in the UI for any hero or patch).
  const PRESETS = [
    {
      name: 'Arbiter Vildred',
      skills: [
        { id: 's3', label: 'S3 Dark Blade (AoE)', atkRate: 1.04, pow: 1.1, enhance: 1.3, single: false, pen: 0 },
        { id: 's3_sb', label: 'S3 Dark Blade (Soulburn)', atkRate: 1.29, pow: 1.1, enhance: 1.3, single: false, pen: 0 },
        { id: 's1', label: 'S1 Sweep (2 targets)', atkRate: 0.975, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Jenua',
      skills: [
        { id: 's3', label: 'S3 Crimson Fang (50% pen)', atkRate: 1.6, pow: 1.0, enhance: 1.3, single: true, pen: 0.5 },
        { id: 's1', label: 'S1 Slash', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Celine',
      skills: [
        { id: 's3', label: 'S3 Thunderclap', atkRate: 1.8, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
        { id: 's2', label: 'S2 Blink', atkRate: 1.4, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Spirit Eye Celine',
      skills: [
        { id: 's1_nimble', label: 'S1 Nimble Sword (35% pen)', atkRate: 1.2, pow: 1.0, enhance: 1.3, single: true, pen: 0.35 },
        { id: 's1', label: 'S1 Strike', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Straze',
      skills: [
        { id: 's3_100', label: 'S3 Star Extinction (100% pen highest HP)', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: false, pen: 1.0 },
        { id: 's3_30', label: 'S3 Star Extinction (30% pen AoE)', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: false, pen: 0.3 },
        { id: 's2', label: 'S2 Destructive Gaze', atkRate: 0.9, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Blood Blade Karin',
      skills: [
        { id: 's3', label: 'S3 Blood Banquet (AoE)', atkRate: 1.2, pow: 0.95, enhance: 1.3, single: false, pen: 0 },
        { id: 's3_sb', label: 'S3 Blood Banquet (Soulburn)', atkRate: 1.45, pow: 0.95, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Briar Witch Iseria',
      skills: [
        { id: 's3', label: 'S3 Curse of the Thorn (AoE)', atkRate: 0.95, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
        { id: 's1', label: 'S1 Thorned Sword', atkRate: 0.85, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Lionheart Cermia',
      skills: [
        { id: 's3', label: 'S3 For Glory! (DEF scaling AoE)', atkRate: 0.3, defScale: 1.35, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
        { id: 's1', label: 'S1 Bold Strike (DEF scaling)', atkRate: 0.5, defScale: 0.7, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Abyssal Yufine',
      skills: [
        { id: 's3', label: 'S3 Trauma (DEF scaling AoE)', atkRate: 0.4, defScale: 1.2, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
        { id: 's1', label: 'S1 Dragon Breath (DEF scaling)', atkRate: 0.5, defScale: 0.7, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Apocalypse Ravi',
      skills: [
        { id: 's3', label: 'S3 Deliverance: Soul Exchange (HP scaling)', atkRate: 1.3, hpScale: 0.2, pow: 0.95, enhance: 1.3, single: true, pen: 0 },
        { id: 's1', label: 'S1 War God\'s Might (HP scaling)', atkRate: 1.0, hpScale: 0.12, pow: 0.95, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Zahhak',
      skills: [
        { id: 's3', label: 'S3 Viper\'s Strike', atkRate: 1.9, pow: 0.95, enhance: 1.3, single: true, pen: 0 },
        { id: 's1', label: 'S1 Blade of Deceit', atkRate: 1.15, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Watcher Schuri',
      skills: [
        { id: 's3', label: 'S3 Target Elimination (100% pen)', atkRate: 0.8, pow: 1.0, enhance: 1.3, single: true, pen: 1.0 },
      ],
    },
    {
      name: 'Commander Pavel',
      skills: [
        { id: 's3', label: 'S3 Barrage (up to 70% pen)', atkRate: 1.5, pow: 1.0, enhance: 1.3, single: true, pen: 0.7 },
        { id: 's2', label: 'S2 Wind Bullet (AoE)', atkRate: 0.85, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Navy Captain Landy',
      skills: [
        { id: 's3', label: 'S3 Full Broadside (60% pen AoE)', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: false, pen: 0.6 },
        { id: 's1_salvo', label: 'S1 + Salvo', atkRate: 1.45, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Choux',
      skills: [
        { id: 's2', label: 'S2 Fwoosh! (70% pen HP scaling)', atkRate: 0.5, hpScale: 0.15, pow: 1.0, enhance: 1.3, single: true, pen: 0.7 },
        { id: 's3', label: 'S3 Help Me, Cream! (HP scaling AoE)', atkRate: 0.5, hpScale: 0.14, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Urban Shadow Choux',
      skills: [
        { id: 's3', label: 'S3 Buzz off! (HP scaling AoE)', atkRate: 0.5, hpScale: 0.14, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
        { id: 's1', label: 'S1 Whack! (HP scaling)', atkRate: 0.5, hpScale: 0.1, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Ran',
      skills: [
        { id: 's3', label: 'S3 Instant Blade (SPD scaling AoE)', atkRate: 0.8, spdMult: 0.00125, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Zio',
      skills: [
        { id: 's3', label: 'S3 Bow Before Me', atkRate: 1.5, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
        { id: 's1', label: 'S1 Imperial Sword', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Martial Artist Ken',
      skills: [
        { id: 's2', label: 'S2 Dragon Flame Counter (30% pen)', atkRate: 1.2, pow: 1.0, enhance: 1.3, single: true, pen: 0.3 },
        { id: 's3', label: 'S3 Celestial Kick (AoE)', atkRate: 1.1, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Remnant Violet',
      skills: [
        { id: 's3', label: 'S3 Massacre (50% pen)', atkRate: 1.4, pow: 1.0, enhance: 1.3, single: true, pen: 0.5 },
        { id: 's1', label: 'S1 Strike', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Little Queen Charlotte',
      skills: [
        { id: 's3', label: 'S3 Will of La Mare (50% pen)', atkRate: 1.5, pow: 1.0, enhance: 1.3, single: true, pen: 0.5 },
      ],
    },
    {
      name: 'Top Model Luluca',
      skills: [
        { id: 's3', label: 'S3 Runway Fighter (SPD scaling)', atkRate: 1.5, spdMult: 0.00125, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Karina',
      skills: [
        { id: 's3', label: 'S3 Rocket Punch (DEF scaling + splash)', atkRate: 0.5, defScale: 1.5, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      ],
    },
    {
      name: 'Dark Corvus',
      skills: [
        { id: 's3_sb', label: 'S3 Devil\'s Descent (Soulburn, 100% pen HP)', atkRate: 0, hpScale: 0.36, pow: 1.0, enhance: 1.3, single: true, pen: 1.0, noCrit: true },
        { id: 's3', label: 'S3 Devil\'s Descent (100% pen HP)', atkRate: 0, hpScale: 0.25, pow: 1.0, enhance: 1.3, single: true, pen: 1.0, noCrit: true },
      ],
    },
    {
      name: 'Afternoon Soak Flan',
      skills: [
        { id: 's1', label: 'S1 Splash Shot (guaranteed crit)', atkRate: 1.15, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
        { id: 's3', label: 'S3 Summer Finale (AoE)', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      ],
    },
    {
      name: 'Bystander Hwayoung',
      skills: [
        { id: 's3', label: 'S3 Flying Kick (70% pen)', atkRate: 1.6, pow: 1.0, enhance: 1.3, single: true, pen: 0.7 },
      ],
    },
    {
      name: 'Krau',
      skills: [
        { id: 's3_half', label: 'S3 Summon Ziegfried (50% missing HP, 100% pen)', atkRate: 0.3, hpScale: 0.267, pow: 1.0, enhance: 1.0, single: true, pen: 1.0, noCrit: true },
      ],
    },
    {
      name: 'Sigret',
      skills: [
        { id: 's3', label: 'S3 Guillotine (30%+ pen)', atkRate: 1.7, pow: 0.8, enhance: 1.3, single: true, pen: 0.5 },
      ],
    },
    {
      name: 'Cermia',
      skills: [
        { id: 's3', label: 'S3 All-In! (50% pen)', atkRate: 1.15, pow: 0.9, enhance: 1.3, single: true, pen: 0.5 },
      ],
    },
  ];

  const CUSTOM_DEFAULT = {
    name: 'Custom / Generic DPS',
    skills: [
      { id: 'st', label: 'Single-target S3 (1.5× ATK)', atkRate: 1.5, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      { id: 'aoe', label: 'AoE S3 (1.0× ATK)', atkRate: 1.0, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
      { id: 'hp', label: 'HP Bruiser (0.5× ATK + 15% HP)', atkRate: 0.5, hpScale: 0.15, pow: 1.0, enhance: 1.3, single: true, pen: 0 },
      { id: 'def', label: 'DEF Bruiser (0.4× ATK + 1.2× DEF)', atkRate: 0.4, defScale: 1.2, pow: 1.0, enhance: 1.3, single: false, pen: 0 },
    ],
  };

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const BY_NAME = new Map(PRESETS.map((p) => [norm(p.name), p]));

  function presetFor(heroName) {
    return BY_NAME.get(norm(heroName)) || null;
  }

  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : d);

  function calculate(opts = {}) {
    const atk = Math.max(0, num(opts.atk, 3500));
    const hp = Math.max(0, num(opts.hp, 10000));
    const def = Math.max(0, num(opts.def, 1000));
    const spd = Math.max(0, num(opts.spd, 200));
    const chd = Math.min(350, Math.max(150, num(opts.chd, 280)));

    const atkRate = num(opts.atkRate, 1.0);
    const hpScale = num(opts.hpScale, 0);
    const defScale = num(opts.defScale, 0);
    const spdScale = num(opts.spdScale, 0); // flat per-speed bonus
    const spdMult = num(opts.spdMult, 0); // multiplicative speed scaling (e.g. Ran 0.00125 * spd)
    const flatBonus = num(opts.flatBonus, 0);
    const pow = Math.max(0.1, num(opts.pow, 1.0));
    const enhance = Math.max(1.0, num(opts.enhance, 1.3));
    const skillPen = Math.min(1, Math.max(0, num(opts.pen, 0)));
    const penSet = !!opts.penSet && opts.single !== false;
    const torrentSets = Math.max(0, Math.min(3, Math.floor(num(opts.torrentSets, 0))));
    const noCrit = !!opts.noCrit;

    // Attacker buffs
    let atkBuff = 1.0;
    if (opts.atkBuff === 'greater') atkBuff += 0.75;
    else if (opts.atkBuff === 'atk') atkBuff += 0.5;
    if (opts.vigor) atkBuff += 0.3;
    const effAtk = atk * atkBuff;
    const effDef = def * (opts.vigor ? 1.3 : 1.0);

    // Multiplicative damage bonuses
    let dmgMult = 1.0;
    if (opts.elemAdv) dmgMult *= 1.1;
    if (opts.targetDebuff) dmgMult *= 1.15;
    if (torrentSets > 0) dmgMult *= 1 + 0.1 * torrentSets;
    const artBonusPct = num(opts.artifactDmgPct, 0);
    if (artBonusPct) dmgMult *= 1 + artBonusPct / 100;
    if (spdMult > 0) dmgMult *= 1 + spd * spdMult;

    // Target defense & mitigation
    const targetDef = Math.max(0, num(opts.targetDef, 1400));
    const targetHp = Math.max(1, num(opts.targetHp, 18000));
    let targetDefMult = 1.0;
    if (opts.defBreak) targetDefMult -= 0.7;
    if (opts.targetDefBuff) targetDefMult += 0.6;
    if (opts.targetVigor) targetDefMult += 0.3;
    targetDefMult = Math.max(0.1, targetDefMult);

    const totalPen = 1 - (1 - skillPen) * (penSet ? 0.85 : 1);
    const mitigationPct = Math.min(80, Math.max(0, num(opts.mitigationPct, 0))); // Aurius 20%, Escort 30%, Proof 15–30%, etc.
    const dmgShare = 1 - mitigationPct / 100;
    const critResistReduction = opts.adamant ? 0.84 : 1.0; // Adamant Shield -16% crit damage taken
    const fixedBonus = Math.max(0, num(opts.fixedBonus, 0));

    const baseTerm = effAtk * atkRate + flatBonus + hp * hpScale + effDef * defScale + spd * spdScale;
    const raw = baseTerm * CONST * pow * enhance * dmgMult;

    const atDef = (tDef) => {
      const defDiv = (Math.max(0, tDef) * targetDefMult * (1 - totalPen)) / 300 + 1;
      const normal = Math.round((raw / defDiv) * dmgShare + fixedBonus);
      const crit = noCrit ? normal : Math.round((raw / defDiv) * (chd / 100) * dmgShare * critResistReduction + fixedBonus);
      const crush = noCrit ? normal : Math.round((raw / defDiv) * 1.3 * dmgShare + fixedBonus);
      const miss = Math.round((raw / defDiv) * 0.75 * dmgShare + fixedBonus);
      return { def: tDef, crit, normal, crush, miss };
    };

    const res = atDef(targetDef);
    const defCurve = [600, 900, 1200, 1500, 1800, 2100, 2400].map(atDef);
    const ehp = Math.round(targetHp * ((targetDef * targetDefMult) / 300 + 1) / Math.max(0.2, dmgShare));
    const killsTarget = res.crit >= targetHp;
    const overkill = res.crit - targetHp;

    return {
      ...res,
      totalPenPct: Math.round(totalPen * 100 + 1e-9),
      ehp,
      killsTarget,
      overkill,
      defCurve,
    };
  }

  /**
   * Speed Solver (inspired by E7Calc Speed Solver):
   * - safeOutspeed: speed needed to beat enemySpeed even with worst-case 5% start-of-battle CR RNG.
   * - safeFollow: max speed for a teammate so they never cut ahead of an opener with 5% CR RNG.
   * - cutSpeed: speed needed to act before enemy given current CR% and CR pushes.
   * - enemyRange: estimated enemy speed range from an observed CR% when your unit hit 100% CR.
   */
  function speedSolver(opts = {}) {
    const crRng = Math.max(0, Math.min(10, num(opts.crRng, 5))) / 100;
    const enemySpeed = Math.max(0, num(opts.enemySpeed, 0));
    const mySpeed = Math.max(0, num(opts.mySpeed, 0));
    const myCr = Math.max(0, Math.min(99.9, num(opts.myCr, 0)));
    const enemyCr = Math.max(0, Math.min(99.9, num(opts.enemyCr, 0)));
    const myPush = num(opts.myPush, 0);
    const enemyPush = num(opts.enemyPush, 0);

    const safeOutspeed = enemySpeed > 0 ? Math.ceil(enemySpeed / (1 - crRng)) : 0;
    const safeFollow = mySpeed > 0 ? Math.floor(mySpeed * (1 - crRng)) : 0;

    // Speed needed to reach 100% CR before enemy from current CR + push
    const myRem = Math.max(0, 100 - (myCr + myPush));
    const enemyRem = Math.max(0.1, 100 - (enemyCr + enemyPush));
    const cutSpeed = enemySpeed > 0
      ? myRem <= 0
        ? 1
        : Math.ceil(enemySpeed * (myRem / enemyRem))
      : 0;

    // Observed CR inference when your hero (at mySpeed) just reached 100% CR and enemy is at enemyCr%
    let enemyMin = 0;
    let enemyMax = 0;
    if (mySpeed > 0 && enemyCr > 0) {
      // Enemy could have started at 5% CR (lower speed) or 0% CR (higher speed), and you started at 0%..5% CR
      enemyMin = Math.max(1, Math.floor((mySpeed * Math.max(0, enemyCr / 100 - crRng)) / 1.0));
      enemyMax = Math.ceil((mySpeed * (enemyCr / 100)) / (1 - crRng));
    }

    const parts = [];
    if (safeOutspeed) parts.push(`Need ${safeOutspeed}+ SPD to guarantee outspeeding ${enemySpeed} SPD (vs ${Math.round(crRng * 100)}% CR RNG).`);
    if (safeFollow) parts.push(`Keep follow-up unit ≤ ${safeFollow} SPD so it never cuts your ${mySpeed} SPD opener.`);
    if (cutSpeed && (myCr || enemyCr || myPush || enemyPush)) parts.push(`Need ${cutSpeed}+ SPD to cut before ${enemySpeed} SPD from ${myCr}% (+${myPush}%) vs ${enemyCr}% (+${enemyPush}%).`);
    if (enemyMin && enemyMax) parts.push(`If enemy is at ${enemyCr}% CR when your ${mySpeed} SPD moves: enemy is ~${enemyMin}–${enemyMax} SPD.`);

    return { safeOutspeed, safeFollow, cutSpeed, enemyMin, enemyMax, summary: parts.join(' ') };
  }

  /** Scalar skill damage score for E7GearAuto 'skill' goal. */
  function skillScoreForStats(stats, heroName, targetDef = 1400) {
    const p = presetFor(heroName);
    const sk = p && p.skills && p.skills[0] ? p.skills[0] : CUSTOM_DEFAULT.skills[0];
    const r = calculate({
      atk: stats.atk,
      hp: stats.hp,
      def: stats.def,
      spd: stats.spd,
      chd: stats.chd,
      atkRate: sk.atkRate,
      hpScale: sk.hpScale || 0,
      defScale: sk.defScale || 0,
      spdScale: sk.spdScale || 0,
      spdMult: sk.spdMult || 0,
      pow: sk.pow,
      enhance: sk.enhance,
      pen: sk.pen || 0,
      single: sk.single !== false,
      noCrit: !!sk.noCrit,
      penSet: (stats.sets || []).some((s) => s.set === 'PenetrationSet'),
      torrentSets: ((stats.sets || []).find((s) => s.set === 'TorrentSet') || {}).full || 0,
      targetDef,
    });
    const cc = sk.noCrit ? 1 : Math.min(1, Math.max(0, (stats.chc || 0) / 100));
    return Math.round(cc * r.crit + (1 - cc) * r.normal);
  }

  const api = { CONST, PRESETS, CUSTOM_DEFAULT, presetFor, calculate, speedSolver, skillScoreForStats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7DmgCalc = api;
})(typeof self !== 'undefined' ? self : this);
