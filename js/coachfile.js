/*
 * Epic7Coach Tool's inventory file (Epic7Coach.json) and pinned Windows scanner release.
 * Pure (Node + browser). Browser: window.E7CoachFile.
 *
 * Epic7Coach Tool (github.com/Epic7Coach/Epic7CoachTool, closed Windows program; none of its code is in this repo)
 * scans Epic Seven at login (Npcap with automatic built-in Windows receiver fallback since v1.0.8, plus Gear Storage
 * when opened in the game) and writes Epic7Coach.json. Orbis Lens only downloads the pinned release when asked, starts
 * it when asked, and reads the saved JSON file locally.
 *
 * The exact Epic7Coach.json schema is not publicly documented and no real file has been inspected yet, so the reader
 * is forgiving about field names (top-level or nested inventory, items/gears/equipment + optional storage arrays,
 * snake_case or camelCase stat/set names, heroes/units with artifacts, exclusive equipment and memory imprints).
 *
 *   TOOL                         pinned release (URL, bytes, SHA-256, file names)
 *   is(data)                     does this parsed JSON look like an Epic7Coach.json export?
 *   version(data)                tool version string if present, else ''
 *   toGearFile(data)             -> { heroes, items, coach: { version, units, coverage } }
 *   coverageOf(items, units)     -> { total, equipped, spare, storage, heroes, withArtifact, withEE, withImprint }
 *   read(text)                   -> { data, text, coach } (coach = null when not an Epic7Coach file)
 */
(function (root) {
  'use strict';
  const TOOL = {
    name: 'Epic7Coach Tool',
    slug: 'coach',
    by: 'Epic7Coach',
    page: 'https://github.com/Epic7Coach/Epic7CoachTool',
    releases: 'https://github.com/Epic7Coach/Epic7CoachTool/releases',
    site: 'https://epic7coach.com/',
    version: '1.0.8',
    url: 'https://github.com/Epic7Coach/Epic7CoachTool/releases/download/v1.0.8/Epic7CoachTool.exe',
    file: 'Epic7CoachTool.exe',
    bytes: 16391328,
    sha256: '2daef3cf6418d69d75ff3a3d3cedb7677bab79b8c1d69335b1819a0d63e849ae',
    folder: '', // saved by the user (typically Downloads or Documents)
    files: ['Epic7Coach.json', 'epic7coach.json'],
  };

  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const idOf = (x) => (typeof x === 'number' && Number.isFinite(x) && x !== 0 ? String(x) : typeof x === 'string' && x.trim() && !/^(undefined|null|0)$/i.test(x.trim()) ? x.trim() : '');
  const num = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : d);
  const cap = (s) => String(s || '').trim().toLowerCase().replace(/^./, (c) => c.toUpperCase());

  const GEARS = ['Weapon', 'Helmet', 'Armor', 'Necklace', 'Ring', 'Boots'];
  const GEAR_ALIAS = {
    weapon: 'Weapon', sword: 'Weapon', wpn: 'Weapon',
    helmet: 'Helmet', helm: 'Helmet', head: 'Helmet',
    armor: 'Armor', chest: 'Armor', body: 'Armor',
    necklace: 'Necklace', neck: 'Necklace',
    ring: 'Ring',
    boots: 'Boots', boot: 'Boots', shoe: 'Boots', shoes: 'Boots',
  };
  const RANKS = ['Epic', 'Heroic', 'Rare', 'Good', 'Normal'];
  const RANK_ALIAS = { epic: 'Epic', red: 'Epic', heroic: 'Heroic', purple: 'Heroic', rare: 'Rare', blue: 'Rare', good: 'Good', green: 'Good', normal: 'Normal', common: 'Normal' };

  const STAT_ALIAS = {
    attackpercent: 'AttackPercent', atkpercent: 'AttackPercent', atkpct: 'AttackPercent', atk_pct: 'AttackPercent', att_rate: 'AttackPercent', attack_percent: 'AttackPercent', 'atk%': 'AttackPercent',
    healthpercent: 'HealthPercent', hppercent: 'HealthPercent', hppct: 'HealthPercent', hp_pct: 'HealthPercent', max_hp_rate: 'HealthPercent', health_percent: 'HealthPercent', 'hp%': 'HealthPercent',
    defensepercent: 'DefensePercent', defpercent: 'DefensePercent', defpct: 'DefensePercent', def_pct: 'DefensePercent', def_rate: 'DefensePercent', defense_percent: 'DefensePercent', 'def%': 'DefensePercent',
    attack: 'Attack', atk: 'Attack', att: 'Attack', flatattack: 'Attack', flat_attack: 'Attack',
    health: 'Health', hp: 'Health', max_hp: 'Health', flathealth: 'Health', flat_health: 'Health',
    defense: 'Defense', def: 'Defense', flatdefense: 'Defense', flat_defense: 'Defense',
    speed: 'Speed', spd: 'Speed',
    criticalhitchancepercent: 'CriticalHitChancePercent', critchance: 'CriticalHitChancePercent', crit_chance: 'CriticalHitChancePercent', chc: 'CriticalHitChancePercent', cc: 'CriticalHitChancePercent', cri: 'CriticalHitChancePercent', crit: 'CriticalHitChancePercent',
    criticalhitdamagepercent: 'CriticalHitDamagePercent', critdamage: 'CriticalHitDamagePercent', crit_damage: 'CriticalHitDamagePercent', chd: 'CriticalHitDamagePercent', cd: 'CriticalHitDamagePercent', cri_dmg: 'CriticalHitDamagePercent', cdmg: 'CriticalHitDamagePercent',
    effectivenesspercent: 'EffectivenessPercent', effectiveness: 'EffectivenessPercent', eff: 'EffectivenessPercent', acc: 'EffectivenessPercent',
    effectresistancepercent: 'EffectResistancePercent', effectresistance: 'EffectResistancePercent', resistance: 'EffectResistancePercent', resist: 'EffectResistancePercent', efr: 'EffectResistancePercent', er: 'EffectResistancePercent', res: 'EffectResistancePercent',
    dualattackchancepercent: 'DualAttackChancePercent', dual: 'DualAttackChancePercent', coop: 'DualAttackChancePercent',
  };

  function statType(t) {
    if (typeof t !== 'string') return '';
    const raw = t.trim();
    if (!raw) return '';
    const key = raw.toLowerCase().replace(/[\s-]+/g, '_');
    const compact = raw.toLowerCase().replace(/[^a-z0-9%]+/g, '');
    return STAT_ALIAS[key] || STAT_ALIAS[compact] || raw;
  }

  function setName(s) {
    let t = String(s || '').trim();
    if (!t) return '';
    t = t.replace(/^set[_-]/i, '').replace(/[_-\s]+/g, '');
    if (!/Set$/i.test(t)) t = t.replace(/^./, (c) => c.toUpperCase()) + 'Set';
    else t = t.replace(/^./, (c) => c.toUpperCase()).replace(/set$/i, 'Set');
    const alias = { ShieldSet: 'ProtectionSet', CritSet: 'CriticalSet', DefSet: 'DefenseSet', HpSet: 'HealthSet', AtkSet: 'AttackSet', SpdSet: 'SpeedSet', DestSet: 'DestructionSet', ResSet: 'ResistSet', EffSet: 'HitSet', PenSet: 'PenetrationSet', ImmSet: 'ImmunitySet', LsSet: 'LifestealSet' };
    return alias[t] || t;
  }

  function unwrap(data) {
    if (!isObj(data)) return null;
    if (isObj(data.inventory)) return { ...data, ...data.inventory };
    if (isObj(data.account)) return { ...data, ...data.account };
    return data;
  }

  function rawItemsOf(d) {
    const base = Array.isArray(d.items) ? d.items : Array.isArray(d.gears) ? d.gears : Array.isArray(d.equipment) ? d.equipment : null;
    const stored = Array.isArray(d.storageItems) ? d.storageItems : Array.isArray(d.storage_items) ? d.storage_items : Array.isArray(d.gearStorage) ? d.gearStorage : Array.isArray(d.storage) ? d.storage : [];
    if (!base && !stored.length) return null;
    return [
      ...(base || []).map((x) => ({ x, stored: !!(x && (x.stored || x.inStorage || x.in_storage || x.storage === true)) })),
      ...stored.map((x) => ({ x, stored: true })),
    ];
  }

  function rawHeroesOf(d) {
    return Array.isArray(d.heroes) ? d.heroes : Array.isArray(d.units) ? d.units : [];
  }

  function is(data) {
    if (!isObj(data)) return false;
    if (data.schema === 'e7rb_inventory/1') return false; // Aria Importer handles its own schema
    const d = unwrap(data);
    if (!d) return false;
    const rawItems = rawItemsOf(d);
    if (!rawItems) return false;
    const tag = [data.source, data.tool, data.generator, data.schema, data.format, data.app].filter(Boolean).join(' ');
    if (/epic7coach|e7coach/i.test(tag)) return true;
    // Storage arrays or non-Fribbels field names (gears/equipment/units)
    if (Array.isArray(d.storageItems) || Array.isArray(d.storage_items) || Array.isArray(d.gearStorage) || Array.isArray(d.storage)) return true;
    if (Array.isArray(d.gears) || Array.isArray(d.equipment) || Array.isArray(d.units) || isObj(data.inventory) || isObj(data.account)) return true;
    return false;
  }

  function version(data) {
    if (!isObj(data)) return '';
    const v = data.version || data.toolVersion || data.tool_version || '';
    if (typeof v === 'string' && /\d+\.\d+/.test(v)) return v.replace(/^v/i, '');
    const tag = String(data.source || data.tool || data.generator || '');
    const m = /(\d+\.\d+\.\d+)/.exec(tag);
    return m ? m[1] : '';
  }

  function parseStat(st) {
    if (!isObj(st)) return null;
    const type = statType(st.type || st.stat || st.name || st.key);
    if (!type) return null;
    const value = num(st.value ?? st.val ?? st.amount, 0);
    const rolls = num(st.rolls ?? st.rollCount ?? st.roll_count, 0);
    const modified = st.modified === true || st.mod === true || st.isModified === true;
    return { type, value, ...(rolls > 0 ? { rolls } : {}), ...(modified ? { modified: true } : {}) };
  }

  function parseItem(entry, i) {
    const it = entry.x;
    if (!isObj(it)) return null;
    const rawGear = String(it.gear || it.slot || it.type || '').trim().toLowerCase();
    const gear = GEAR_ALIAS[rawGear] || GEARS.find((g) => g.toLowerCase() === rawGear);
    if (!gear) return null;
    const main = parseStat(it.main || it.mainStat || it.main_stat || (it.mainType ? { type: it.mainType, value: it.mainValue } : null));
    if (!main) return null;
    const rawRank = String(it.rank || it.rarity || it.grade || '').trim().toLowerCase();
    const rank = RANK_ALIAS[rawRank] || RANKS.find((r) => r.toLowerCase() === rawRank) || 'Epic';
    const level = num(it.level ?? it.ilvl ?? it.itemLevel, null);
    const uid = idOf(it.equipped_unit_id ?? it.equippedUnitId ?? it.ingameEquippedId ?? it.equippedById ?? it.heroId ?? it.unitId ?? it.unit_id);
    const id = idOf(it.id ?? it.ingameId ?? it.item_id ?? it.uid) || `coach-${i}`;
    const subsRaw = Array.isArray(it.substats) ? it.substats : Array.isArray(it.subs) ? it.subs : Array.isArray(it.sub_stats) ? it.sub_stats : [];
    const substats = subsRaw.map(parseStat).filter(Boolean);
    const equippedByName = typeof it.equippedByName === 'string' ? it.equippedByName : typeof it.heroName === 'string' ? it.heroName : undefined;
    return {
      id,
      ingameId: id,
      ...(typeof it.code === 'string' && it.code ? { code: it.code } : {}),
      ...(typeof it.name === 'string' && it.name ? { name: it.name } : {}),
      gear,
      set: setName(it.set || it.setId || it.set_id),
      rank,
      level: level === null ? 88 : level,
      ...(level === null ? { levelGuessed: true } : {}),
      enhance: Math.max(0, Math.min(15, num(it.enhance ?? it.enhanceLevel ?? it.plus, 15))),
      main: { type: main.type, value: main.value },
      substats,
      ingameEquippedId: uid || '0',
      ...(equippedByName ? { equippedByName } : {}),
      ...(it.locked === true || it.lock === true || it.l === true ? { l: true } : {}),
      ...(entry.stored ? { stored: true } : {}),
    };
  }

  function parseHero(h, i) {
    if (!isObj(h)) return null;
    const code = typeof h.code === 'string' ? h.code.trim() : typeof h.heroCode === 'string' ? h.heroCode.trim() : typeof h.hero_code === 'string' ? h.hero_code.trim() : '';
    const name = typeof h.name === 'string' ? h.name.trim() : '';
    if (!code && !name) return null;
    const uid = idOf(h.unit_id ?? h.unitId ?? h.ingameId ?? h.id) || `ch-${i}`;
    const rawArt = isObj(h.artifact) ? h.artifact : null;
    const artCode = rawArt ? (rawArt.code || rawArt.id || rawArt.artifactCode || '') : (typeof h.artifactCode === 'string' ? h.artifactCode : '');
    const artifact = artCode
      ? {
          code: String(artCode),
          level: Math.max(0, Math.min(30, Math.round(num(rawArt ? (rawArt.level ?? rawArt.enhance) : h.artifactLevel, 0)))),
          ...(rawArt && num(rawArt.att ?? rawArt.atk ?? rawArt.attack, null) !== null ? { att: num(rawArt.att ?? rawArt.atk ?? rawArt.attack, 0) } : {}),
          ...(rawArt && num(rawArt.max_hp ?? rawArt.hp ?? rawArt.health, null) !== null ? { hp: num(rawArt.max_hp ?? rawArt.hp ?? rawArt.health, 0) } : {}),
        }
      : null;
    const rawEe = isObj(h.ee) ? h.ee : isObj(h.exclusiveEquipment) ? h.exclusiveEquipment : isObj(h.exclusive_equipment) ? h.exclusive_equipment : null;
    const eeStat = rawEe && typeof (rawEe.stat || rawEe.type) === 'string' ? String(rawEe.stat || rawEe.type) : '';
    const eeVal = rawEe ? num(rawEe.value ?? rawEe.val, null) : null;
    const ee = eeStat && eeVal !== null ? { ...(typeof rawEe.code === 'string' ? { code: rawEe.code } : {}), stat: eeStat, value: eeVal } : null;
    const imprint = Math.max(0, Math.round(num(h.imprint_grade ?? h.imprintGrade ?? h.imprint ?? h.devotion, 0)));
    const stars = num(h.stars ?? h.grade, 0);
    const awaken = num(h.awaken ?? h.awakening, 0);
    return {
      uid,
      hero: { id: uid, ingameId: uid, ...(code ? { code } : {}), ...(name ? { name } : {}), stars, awaken },
      unit: { code, stars, awaken, imprint, ...(artifact ? { artifact } : {}), ...(ee ? { ee } : {}) },
    };
  }

  function coverageOf(items, units) {
    const list = Array.isArray(items) ? items : [];
    const uList = isObj(units) ? Object.values(units) : [];
    let equipped = 0;
    let spare = 0;
    let storage = 0;
    for (const it of list) {
      if (!it) continue;
      if (it.equipped || (it.ingameEquippedId && it.ingameEquippedId !== '0')) equipped++;
      else if (it.stored) storage++;
      else spare++;
    }
    return {
      total: list.length,
      equipped,
      spare,
      storage,
      heroes: uList.length,
      withArtifact: uList.filter((u) => u && u.artifact && u.artifact.code).length,
      withEE: uList.filter((u) => u && u.ee && u.ee.stat).length,
      withImprint: uList.filter((u) => u && Number(u.imprint) > 0).length,
    };
  }

  function toGearFile(data) {
    if (!is(data)) throw new Error('This is not an Epic7Coach.json file.');
    const d = unwrap(data);
    const heroes = [];
    const units = {};
    rawHeroesOf(d).forEach((h, i) => {
      const p = parseHero(h, i);
      if (!p) return;
      heroes.push(p.hero);
      if (p.unit.code) units[p.uid] = p.unit;
    });
    const items = (rawItemsOf(d) || []).map(parseItem).filter(Boolean);
    return { heroes, items, coach: { version: version(data), units, coverage: coverageOf(items, units) } };
  }

  function read(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      throw new Error('This file is not valid JSON.');
    }
    if (!is(data)) return { data, text, coach: null };
    const g = toGearFile(data);
    return { data: g, text: JSON.stringify({ heroes: g.heroes, items: g.items }), coach: g.coach };
  }

  const api = { TOOL, is, version, toGearFile, coverageOf, read, statType, setName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7CoachFile = api;
})(typeof self !== 'undefined' ? self : this);
