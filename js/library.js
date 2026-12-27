/*
 * Hero Library, Artifact Library and Tier List (pure, Node + browser). Browser: window.E7Library.
 * Inspired by Epic7CoachTool & Epic7Coach 2.0:
 *   - Hero Library: color-coded multi-role borders, search by skill effect / mechanic, compare separate builds side-by-side
 *   - Artifact Library: inline "Show effects", group artifacts with identical effects, who uses each artifact
 *   - Tier List: default RTA tier list from top players / E7DaT knowledge, custom tiers, drag/move heroes
 */
(function (root) {
  'use strict';
  const ROLE_COLORS = {
    opener: { id: 'opener', label: 'Opener / Speed', color: '#f2b84b' },
    dps: { id: 'dps', label: 'DPS / Cleave', color: '#e05858' },
    bruiser: { id: 'bruiser', label: 'Bruiser', color: '#4e9af1' },
    mitigation: { id: 'mitigation', label: 'Ally Protection / Tank', color: '#36c2a5' },
    support: { id: 'support', label: 'Support / Cleanse', color: '#6ec96e' },
    control: { id: 'control', label: 'Debuffer / Control', color: '#b078f0' },
  };
  const ROLE_ORDER = ['opener', 'dps', 'bruiser', 'mitigation', 'support', 'control'];
  const DEFAULT_TIER_DEFS = [
    { id: 'sp', name: 'S+', color: '#e05858' },
    { id: 's', name: 'S', color: '#e69138' },
    { id: 'a', name: 'A', color: '#d4b846' },
    { id: 'b', name: 'B', color: '#58b368' },
    { id: 'c', name: 'C', color: '#5c8bd6' },
  ];

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  /**
   * Determine 1..2 color-coded role archetypes for a hero from its tags, E7DaT mechanics, opener stats, and class.
   * Returns array of ROLE_COLORS entries (1 or 2 entries so dual-role heroes get a two-color border).
   */
  function heroRoles(hero, { tags = [], mechanics = [], opener = null } = {}) {
    const scores = { opener: 0, dps: 0, bruiser: 0, mitigation: 0, support: 0, control: 0 };
    const all = [
      ...(tags || []).map((t) => norm(typeof t === 'string' ? t : t.tag)),
      ...(mechanics || []).map((m) => norm(typeof m === 'string' ? m : `${m.tag || ''} ${m.label || ''}`)),
    ].join(' ');

    if (opener && opener.fastest >= 18) scores.opener += 3;
    if (/\b(opener|cr push|speed buff|first turn|speed)\b/.test(all)) scores.opener += 2;
    if (/\b(dps|cleave|nuker|penetration|extra turn|extinction|ignore damage|crit|aoe)\b/.test(all)) scores.dps += 2;
    if (/\b(bruiser|counter|injury|lifesteal|fighting spirit|focus|hp scal|def scal)\b/.test(all)) scores.bruiser += 2.2;
    if (/\b(mitigation|knight|barrier|escort|damage sharing|ally protect|revive|invincible|immortal|stealth|aurius|adamant)\b/.test(all)) scores.mitigation += 2.2;
    if (/\b(heal|cleanse|immunity|support|revive|soul weaver|manauser)\b/.test(all)) scores.support += 2;
    if (/\b(debuffer|control|stun|sleep|provoke|silence|dispel|strip|seal|unbuffable|unhealable|cr reduce|defense break|cooldown)\b/.test(all)) scores.control += 2.1;

    const r = hero && hero.role;
    if (r === 'knight') scores.mitigation += 1.4;
    else if (r === 'manauser') scores.support += 1.5;
    else if (r === 'warrior') { scores.bruiser += 1.2; scores.dps += 0.6; }
    else if (r === 'assassin') { scores.dps += 1.3; scores.opener += 0.5; }
    else if (r === 'ranger') { scores.opener += 0.9; scores.dps += 0.9; scores.control += 0.5; }
    else if (r === 'mage') { scores.control += 1.0; scores.dps += 1.0; }

    const sorted = ROLE_ORDER.slice().sort((a, b) => scores[b] - scores[a]);
    const picked = [sorted[0] || 'dps'];
    if (sorted[1] && scores[sorted[1]] >= 2.2) picked.push(sorted[1]);
    return picked.map((k) => ROLE_COLORS[k]);
  }

  /** Filter heroes by name OR skill effect / mechanic / tag, element, class, role archetype, or owned status. */
  function filterHeroes(heroes, { q = '', element = '', role = '', roleTag = '', ownedOnly = false, ownedSet = null, tagsOf = () => [], mechOf = () => [], rolesOf = null } = {}) {
    const query = norm(q);
    const terms = query ? query.split(' ').filter(Boolean) : [];
    return (heroes || []).filter((h) => {
      if (!h) return false;
      if (element && h.element !== element) return false;
      if (role && h.role !== role) return false;
      if (ownedOnly && ownedSet && !ownedSet.has(h.code)) return false;
      const tags = tagsOf(h.code) || [];
      const mechs = mechOf(h.code) || [];
      const rList = rolesOf ? rolesOf(h) : heroRoles(h, { tags, mechanics: mechs });
      if (roleTag && !rList.some((x) => x.id === roleTag)) return false;
      if (!terms.length) return true;
      const hay = norm([
        h.name,
        h.code,
        h.element,
        h.role,
        ...tags.map((t) => (typeof t === 'string' ? t : t.tag)),
        ...mechs.map((m) => (typeof m === 'string' ? m : `${m.tag || ''} ${m.label || ''} ${m.artifact || ''}`)),
        ...rList.map((x) => x.label),
      ].join(' '));
      return terms.every((t) => hay.includes(t));
    });
  }

  /**
   * Collect separate build variants for a hero (never blending two builds together).
   * Returns [{ id, label, source, sets, artifact, share, startCR, stats }]
   */
  function heroBuilds(code, { knowledge = null, topBuilds = null, myBuild = null, base = null } = {}) {
    const out = [];
    if (myBuild && myBuild.stats) {
      out.push({
        id: 'mine',
        label: 'Your equipped build',
        source: myBuild.source || 'your build',
        sets: myBuild.sets || [],
        artifact: myBuild.artifact || '',
        share: null,
        startCR: null,
        stats: myBuild.stats,
        avgScore: myBuild.avgScore || null,
      });
    }
    const seen = new Set();
    const addVariant = (v, idx, source) => {
      const sets = Array.isArray(v.sets) ? v.sets.filter(Boolean) : [];
      const art = v.artifact || '';
      const key = `${sets.join('+')}|${art}`.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      // Estimate speed band from base speed, Speed set, and observed Start CR (purely indicative, clearly labeled)
      let estSpeed = null;
      if (base && base.spd) {
        const hasSpd = sets.some((s) => /^speed/i.test(s));
        const cr = Number(v.startCR) || 0;
        const speedTier = cr >= 95 ? 165 : cr >= 85 ? 140 : cr >= 75 ? 115 : cr >= 65 ? 90 : cr > 0 ? 60 : hasSpd ? 110 : 65;
        estSpeed = Math.round(base.spd * (hasSpd ? 1.25 : 1) + speedTier);
      }
      out.push({
        id: `${source}-${idx}`,
        label: sets.length ? sets.join(' / ') : `Build ${idx + 1}`,
        source,
        sets,
        artifact: art,
        share: v.share != null ? v.share : null,
        startCR: v.startCR != null ? v.startCR : null,
        estSpeed,
        stats: v.stats || null,
      });
    };
    if (Array.isArray(topBuilds)) topBuilds.forEach((v, i) => addVariant(v, i, 'top players'));
    if (knowledge && typeof knowledge.builds === 'function') {
      (knowledge.builds(code) || []).forEach((v, i) => addVariant(v, i, knowledge.SOURCE || 'E7DaT knowledge'));
    }
    return out;
  }

  // ---- Artifact Library -------------------------------------------------------------------------------------------
  const normEffect = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/\{\{\s*variable\s*\}\}/g, '#')
      .replace(/\*\*|\+\+|--/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  /** Build artifact usage map { normalizedArtifactName -> [{ code, share, sets }] } from E7Knowledge. */
  function artifactUsage(knowledge, heroes) {
    const map = {};
    if (!knowledge || typeof knowledge.builds !== 'function') return map;
    for (const h of heroes || []) {
      const bs = knowledge.builds(h.code) || [];
      for (const b of bs) {
        if (!b.artifact) continue;
        const k = norm(b.artifact);
        if (!map[k]) map[k] = [];
        map[k].push({ code: h.code, share: b.share || 0, sets: b.sets || [] });
      }
    }
    for (const k of Object.keys(map)) map[k].sort((a, b) => b.share - a.share);
    return map;
  }

  /**
   * Group artifacts that share identical effect descriptions into a single entry (like Epic7Coach 2.0).
   * Artifacts without effect text stay individual entries.
   */
  function groupIdenticalArtifacts(artifacts) {
    const byEff = new Map();
    const out = [];
    for (const a of artifacts || []) {
      const key = normEffect(a.effect || a.description || '');
      if (!key) {
        out.push({ ...a, clones: [] });
        continue;
      }
      const existing = byEff.get(key);
      if (existing) {
        existing.clones.push(a);
        // merge hero usage across twin artifacts
        const seen = new Set((existing.users || []).map((u) => u.code));
        for (const u of a.users || []) if (!seen.has(u.code)) existing.users.push(u);
      } else {
        const entry = { ...a, users: (a.users || []).slice(), clones: [] };
        byEff.set(key, entry);
        out.push(entry);
      }
    }
    return out;
  }

  function filterArtifacts(artifacts, { q = '', role = '', rarity = 0, usedOnly = false } = {}) {
    const query = norm(q);
    const terms = query ? query.split(' ').filter(Boolean) : [];
    return (artifacts || []).filter((a) => {
      if (role && a.role !== role) return false;
      if (rarity && Number(a.rarity) !== Number(rarity)) return false;
      if (usedOnly && !(a.users && a.users.length)) return false;
      if (!terms.length) return true;
      const hay = norm([
        a.name,
        a.code,
        a.role,
        a.effect || '',
        ...(a.clones || []).map((c) => c.name),
      ].join(' '));
      return terms.every((t) => hay.includes(t));
    });
  }

  // ---- Tier List --------------------------------------------------------------------------------------------------
  /**
   * Generate a default RTA tier list from live top-player rows (pick/preban/win rates) or E7DaT knowledge.
   * Returns { source, tiers: [{ id, name, color, heroes: [code] }] }.
   */
  function defaultTiers(heroes, { topRows = null, knowledge = null } = {}) {
    const tiers = DEFAULT_TIER_DEFS.map((t) => ({ ...t, heroes: [] }));
    const byId = Object.fromEntries(tiers.map((t) => [t.id, t]));
    const scores = [];
    let source = 'E7DaT knowledge';

    if (Array.isArray(topRows) && topRows.length >= 20) {
      source = 'top players';
      for (const r of topRows) {
        if (!r || !r.code) continue;
        const presence = (Number(r.pickRate) || 0) + (Number(r.prebanRate) || 0);
        const wr = Number(r.winRate) || 50;
        const val = presence * 1.4 + (wr - 50) * 1.2;
        if (presence >= 1.5 || (Number(r.games) || 0) >= 15) scores.push({ code: r.code, val });
      }
    } else if (knowledge && typeof knowledge.builds === 'function') {
      source = knowledge.SOURCE || 'E7DaT knowledge';
      for (const h of heroes || []) {
        const bs = knowledge.builds(h.code) || [];
        const op = knowledge.opener ? knowledge.opener(h.code) : null;
        const mechs = knowledge.mechanics ? knowledge.mechanics(h.code) : [];
        if (!bs.length && !op) continue;
        const val = bs.length * 10 + (op ? op.fastest * 0.6 + (op.available || 0) * 0.4 : 0) + mechs.length * 1.5;
        scores.push({ code: h.code, val });
      }
    }

    scores.sort((a, b) => b.val - a.val);
    const n = scores.length;
    scores.forEach((s, i) => {
      const p = n ? i / n : 1;
      const tid = p < 0.08 ? 'sp' : p < 0.24 ? 's' : p < 0.50 ? 'a' : p < 0.78 ? 'b' : 'c';
      byId[tid].heroes.push(s.code);
    });
    return { source, tiers };
  }

  function normalizeBoard(saved, fallback) {
    if (!saved || !Array.isArray(saved.tiers) || !saved.tiers.length) return fallback;
    const seen = new Set();
    const tiers = saved.tiers
      .filter((t) => t && typeof t.name === 'string' && t.name.trim())
      .map((t, i) => ({
        id: String(t.id || `t${i}`),
        name: t.name.trim().slice(0, 24),
        color: typeof t.color === 'string' && /^#[0-9a-f]{3,6}$/i.test(t.color) ? t.color : '#5c8bd6',
        heroes: (Array.isArray(t.heroes) ? t.heroes : []).filter((c) => typeof c === 'string' && !seen.has(c) && (seen.add(c), true)),
      }));
    return tiers.length ? { source: saved.source || 'my tier list', tiers } : fallback;
  }

  function moveHero(board, code, toTierId) {
    if (!board || !Array.isArray(board.tiers) || !code) return board;
    const tiers = board.tiers.map((t) => ({
      ...t,
      heroes: t.heroes.filter((c) => c !== code),
    }));
    const target = tiers.find((t) => t.id === toTierId);
    if (target) target.heroes.push(code);
    return { ...board, source: 'my tier list', tiers };
  }

  const api = {
    ROLE_COLORS,
    ROLE_ORDER,
    DEFAULT_TIER_DEFS,
    heroRoles,
    filterHeroes,
    heroBuilds,
    normEffect,
    artifactUsage,
    groupIdenticalArtifacts,
    filterArtifacts,
    defaultTiers,
    normalizeBoard,
    moveHero,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7Library = api;
})(typeof self !== 'undefined' ? self : this);
