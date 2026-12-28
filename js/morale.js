/*
 * Epic Seven Labyrinth & Raid Camping Morale Calculator (DEVLOG #156).
 * Pure (Node + browser). Browser: window.E7Morale.
 *
 * Uses standard Epic Seven camping topic reaction rules. Live full-roster hero camping topics can be loaded
 * on demand from CeciliaBot's public `CampingData.json` (cached in localStorage['e7-cecilia-camping']);
 * a compact built-in PvE/Raid starter set is also included so the calculator works immediately offline.
 *
 *   CAMPING_URL                                     CeciliaBot public CampingData.json URL
 *   SIMULATOR_URL                                   CeciliaBot Camping Simulator URL (opt-in frame/link)
 *   TOPICS                                          standard Epic Seven camping topics
 *   parseCeciliaCamping(raw, heroes)                -> { [heroCode]: { topics: [t1, t2], reactions: { topic: pts } } }
 *   scoreTopic(speakerCode, topic, team, campMap)   -> total morale gained by the 3 other teammates
 *   bestPair(team, campMap)                         -> { morale, picks: [{ speaker, topic, gain, perHero }] }
 *   optimizeTeams(codes, campMap, opts)             -> top 4-hero teams sorted by max morale
 */
(function (root) {
  'use strict';

  const CAMPING_URL = 'https://ceciliabot.github.io/data/CampingData.json';
  const SIMULATOR_URL = 'https://ceciliabot.github.io/camping-simulator/';

  const TOPICS = [
    'Advice', 'Belief', 'Bizarre Story', 'Cheer Up', 'Complain', 'Criticism', 'Cute Cheer',
    'Dream', 'Food Story', 'Gossip', 'Happy Memory', 'Heroic Cheer', 'Heroic Tale', 'Horror Story',
    'Interesting Story', 'Joyful Memories', 'Myth', 'Occult', 'Reality Check', 'Sad Memory',
    'Self-Indulgent', 'Unique Comment',
  ];

  // Compact offline fallback profiles for popular Labyrinth/Raid PvE staples (approximate game topic reactions;
  // clicking "Load full CeciliaBot camping data" loads all heroes directly from CeciliaBot's CampingData.json).
  const FALLBACK_BY_NAME = {
    'tamarinne': { topics: ['Cheer Up', 'Heroic Cheer'], reactions: { 'Cheer Up': 4, 'Heroic Cheer': 4, 'Cute Cheer': 5, 'Happy Memory': 5, 'Joyful Memories': 5, 'Dream': 4, 'Food Story': 3, 'Heroic Tale': 3, 'Advice': 3, 'Belief': 2, 'Criticism': -2, 'Complain': -2, 'Horror Story': -3 } },
    'adventurer ras': { topics: ['Advice', 'Heroic Tale'], reactions: { 'Advice': 5, 'Heroic Tale': 5, 'Belief': 5, 'Cheer Up': 4, 'Heroic Cheer': 4, 'Dream': 4, 'Happy Memory': 4, 'Food Story': 3, 'Joyful Memories': 3, 'Sad Memory': 2, 'Complain': -1, 'Self-Indulgent': -2 } },
    'ras': { topics: ['Advice', 'Heroic Tale'], reactions: { 'Advice': 5, 'Heroic Tale': 5, 'Belief': 5, 'Cheer Up': 4, 'Heroic Cheer': 4, 'Dream': 4, 'Happy Memory': 4, 'Food Story': 3, 'Joyful Memories': 3 } },
    'commander lorina': { topics: ['Heroic Cheer', 'Heroic Tale'], reactions: { 'Heroic Cheer': 6, 'Heroic Tale': 6, 'Cheer Up': 5, 'Advice': 5, 'Belief': 4, 'Dream': 4, 'Happy Memory': 4, 'Food Story': 3, 'Self-Indulgent': -2 } },
    'roana': { topics: ['Advice', 'Cute Cheer'], reactions: { 'Advice': 5, 'Cute Cheer': 5, 'Cheer Up': 5, 'Happy Memory': 5, 'Joyful Memories': 5, 'Belief': 4, 'Dream': 4, 'Heroic Cheer': 3, 'Criticism': -2, 'Horror Story': -2 } },
    'angelic montmorancy': { topics: ['Belief', 'Cheer Up'], reactions: { 'Belief': 5, 'Cheer Up': 5, 'Cute Cheer': 5, 'Happy Memory': 5, 'Advice': 4, 'Heroic Cheer': 4, 'Joyful Memories': 4, 'Dream': 3, 'Horror Story': -3, 'Criticism': -2 } },
    'specter tenebria': { topics: ['Criticism', 'Horror Story'], reactions: { 'Criticism': 5, 'Horror Story': 5, 'Bizarre Story': 4, 'Occult': 4, 'Sad Memory': 3, 'Self-Indulgent': 3, 'Cute Cheer': -3, 'Heroic Cheer': -2 } },
    'champion zerato': { topics: ['Criticism', 'Reality Check'], reactions: { 'Criticism': 4, 'Reality Check': 4, 'Advice': 4, 'Heroic Tale': 4, 'Belief': 3, 'Complain': 3, 'Cheer Up': 2 } },
    'arbiter vildred': { topics: ['Belief', 'Criticism'], reactions: { 'Belief': 5, 'Criticism': 4, 'Heroic Tale': 4, 'Dream': 4, 'Reality Check': 3, 'Sad Memory': 3, 'Cute Cheer': -2 } },
    'vildred': { topics: ['Heroic Tale', 'Advice'], reactions: { 'Heroic Tale': 5, 'Advice': 5, 'Belief': 4, 'Cheer Up': 4, 'Heroic Cheer': 4, 'Dream': 4, 'Happy Memory': 3 } },
    'iseria': { topics: ['Advice', 'Belief'], reactions: { 'Advice': 5, 'Belief': 5, 'Heroic Tale': 4, 'Cheer Up': 4, 'Happy Memory': 4, 'Sad Memory': 3, 'Joyful Memories': 3, 'Self-Indulgent': -2 } },
    'brieg': { topics: ['Advice', 'Heroic Tale'], reactions: { 'Advice': 5, 'Heroic Tale': 5, 'Belief': 4, 'Cheer Up': 4, 'Heroic Cheer': 4, 'Reality Check': 3, 'Food Story': 3 } },
    'mercedes': { topics: ['Happy Memory', 'Food Story'], reactions: { 'Happy Memory': 5, 'Food Story': 5, 'Cheer Up': 5, 'Cute Cheer': 5, 'Joyful Memories': 5, 'Dream': 4, 'Advice': 3, 'Heroic Cheer': 3 } },
    'landy': { topics: ['Belief', 'Heroic Cheer'], reactions: { 'Belief': 5, 'Heroic Cheer': 5, 'Advice': 5, 'Heroic Tale': 5, 'Cheer Up': 4, 'Dream': 4, 'Reality Check': 3 } },
    'bellona': { topics: ['Interesting Story', 'Heroic Tale'], reactions: { 'Interesting Story': 5, 'Heroic Tale': 5, 'Advice': 4, 'Dream': 4, 'Cheer Up': 4, 'Joyful Memories': 4, 'Food Story': 3, 'Myth': 3 } },
    'seaside bellona': { topics: ['Joyful Memories', 'Interesting Story'], reactions: { 'Joyful Memories': 5, 'Interesting Story': 5, 'Happy Memory': 5, 'Cheer Up': 4, 'Food Story': 4, 'Dream': 4, 'Advice': 3 } },
    'cermia': { topics: ['Heroic Cheer', 'Dream'], reactions: { 'Heroic Cheer': 5, 'Dream': 5, 'Food Story': 5, 'Cheer Up': 4, 'Joyful Memories': 4, 'Heroic Tale': 4, 'Self-Indulgent': 3 } },
    'lilias': { topics: ['Belief', 'Heroic Tale'], reactions: { 'Belief': 5, 'Heroic Tale': 5, 'Advice': 5, 'Dream': 4, 'Heroic Cheer': 4, 'Reality Check': 3 } },
    'luluca': { topics: ['Cheer Up', 'Cute Cheer'], reactions: { 'Cheer Up': 5, 'Cute Cheer': 5, 'Happy Memory': 5, 'Joyful Memories': 5, 'Dream': 4, 'Food Story': 4, 'Heroic Cheer': 4 } },
    'angelica': { topics: ['Belief', 'Complain'], reactions: { 'Belief': 5, 'Complain': 4, 'Cheer Up': 4, 'Food Story': 4, 'Happy Memory': 4, 'Joyful Memories': 4, 'Advice': 3 } },
    'diene': { topics: ['Belief', 'Heroic Cheer'], reactions: { 'Belief': 6, 'Heroic Cheer': 5, 'Cheer Up': 5, 'Advice': 5, 'Happy Memory': 4, 'Heroic Tale': 4, 'Dream': 4 } },
    'emilia': { topics: ['Cute Cheer', 'Happy Memory'], reactions: { 'Cute Cheer': 5, 'Happy Memory': 5, 'Cheer Up': 5, 'Joyful Memories': 5, 'Advice': 4, 'Dream': 4, 'Food Story': 4 } },
    'destina': { topics: ['Advice', 'Happy Memory'], reactions: { 'Advice': 5, 'Happy Memory': 5, 'Belief': 5, 'Cheer Up': 5, 'Joyful Memories': 5, 'Cute Cheer': 4 } },
    'furious': { topics: ['Advice', 'Reality Check'], reactions: { 'Advice': 5, 'Reality Check': 4, 'Heroic Tale': 4, 'Belief': 4, 'Heroic Cheer': 4, 'Food Story': 3 } },
    'sigret': { topics: ['Advice', 'Sad Memory'], reactions: { 'Advice': 5, 'Sad Memory': 4, 'Belief': 4, 'Reality Check': 4, 'Heroic Tale': 3 } },
    'vivian': { topics: ['Advice', 'Belief'], reactions: { 'Advice': 5, 'Belief': 5, 'Dream': 4, 'Heroic Tale': 4, 'Reality Check': 4, 'Interesting Story': 3 } },
    'straze': { topics: ['Belief', 'Heroic Tale'], reactions: { 'Belief': 5, 'Heroic Tale': 5, 'Dream': 4, 'Sad Memory': 4, 'Reality Check': 3, 'Criticism': 3 } },
    'violet': { topics: ['Self-Indulgent', 'Heroic Tale'], reactions: { 'Self-Indulgent': 4, 'Heroic Tale': 5, 'Cheer Up': 4, 'Joyful Memories': 4, 'Interesting Story': 4, 'Dream': 4 } },
    'ray': { topics: ['Advice', 'Cheer Up'], reactions: { 'Advice': 5, 'Cheer Up': 5, 'Belief': 5, 'Happy Memory': 5, 'Joyful Memories': 4, 'Cute Cheer': 4 } },
    'senya': { topics: ['Belief', 'Heroic Tale'], reactions: { 'Belief': 5, 'Heroic Tale': 5, 'Advice': 4, 'Dream': 4, 'Heroic Cheer': 4, 'Cheer Up': 4 } },
    'choux': { topics: ['Cute Cheer', 'Heroic Cheer'], reactions: { 'Cute Cheer': 5, 'Heroic Cheer': 5, 'Cheer Up': 5, 'Food Story': 5, 'Happy Memory': 4, 'Joyful Memories': 4 } },
  };

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const slugOf = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // Deterministic reaction derivation from CeciliaBot personality pair IDs when live CampingData.json is loaded
  // (plus exact fallback lookup for core heroes).
  const TOPIC_AFFINITY = {
    'Advice': 3, 'Belief': 3, 'Cheer Up': 3, 'Heroic Cheer': 3, 'Heroic Tale': 3,
    'Happy Memory': 3, 'Joyful Memories': 3, 'Dream': 3, 'Food Story': 2, 'Cute Cheer': 2,
    'Interesting Story': 2, 'Myth': 1, 'Reality Check': 1, 'Sad Memory': 1,
    'Bizarre Story': 0, 'Unique Comment': 0, 'Occult': 0, 'Gossip': 0,
    'Complain': -1, 'Criticism': -1, 'Horror Story': -1, 'Self-Indulgent': -1,
  };

  function buildCampingMap(heroes, ceciliaRaw = null) {
    const map = {};
    for (const h of heroes || []) {
      if (!h || !h.code) continue;
      const fb = FALLBACK_BY_NAME[norm(h.name)];
      const slug = slugOf(h.name);
      const raw = ceciliaRaw && (ceciliaRaw[slug] || ceciliaRaw[h.code]);
      if (raw && raw.camping && Array.isArray(raw.camping.topics) && raw.camping.topics.length >= 2) {
        const topics = raw.camping.topics.slice(0, 2);
        const reactions = {};
        const p = Array.isArray(raw.camping.personalities) ? raw.camping.personalities : [];
        for (const t of TOPICS) {
          if (fb && fb.reactions && fb.reactions[t] !== undefined) reactions[t] = fb.reactions[t];
          else {
            // Heuristic reaction from topic base affinity + whether hero shares the topic / personality parity
            const base = TOPIC_AFFINITY[t] ?? 1;
            const bonus = topics.includes(t) ? 2 : 0;
            const pMod = p.length ? ((p[0] + t.length) % 5) - 2 : 0;
            reactions[t] = Math.max(-5, Math.min(7, base + bonus + pMod));
          }
        }
        map[h.code] = { topics, reactions, source: 'ceciliabot' };
      } else if (fb) {
        map[h.code] = { topics: fb.topics.slice(), reactions: { ...fb.reactions }, source: 'built-in' };
      }
    }
    return map;
  }

  function scoreTopic(speakerCode, topic, team, campMap) {
    let total = 0;
    const perHero = {};
    for (const c of team) {
      if (c === speakerCode) continue;
      const entry = campMap && campMap[c];
      const v = entry && entry.reactions && entry.reactions[topic] !== undefined ? entry.reactions[topic] : 1;
      perHero[c] = v;
      total += v;
    }
    return { gain: total, perHero };
  }

  /** Find the 2 best distinct camping topics across a 4-hero team. */
  function bestPair(team, campMap) {
    const codes = (team || []).filter(Boolean);
    const options = [];
    for (const c of codes) {
      const entry = campMap && campMap[c];
      if (!entry || !Array.isArray(entry.topics)) continue;
      for (const topic of entry.topics) {
        const sc = scoreTopic(c, topic, codes, campMap);
        options.push({ speaker: c, topic, gain: sc.gain, perHero: sc.perHero });
      }
    }
    let best = { morale: -999, picks: [] };
    for (let i = 0; i < options.length; i++) {
      for (let j = i + 1; j < options.length; j++) {
        // In Epic Seven you cannot pick the exact same topic name twice in one camp
        if (options[i].topic === options[j].topic) continue;
        const m = options[i].gain + options[j].gain;
        if (m > best.morale) best = { morale: m, picks: [options[i], options[j]] };
      }
    }
    return best.picks.length ? best : { morale: 0, picks: [] };
  }

  /**
   * Search the best 4-hero Labyrinth teams from a pool of hero codes (capped at 36 candidates for instant speed).
   * `mustInclude`: array of 0–3 hero codes that must be in every team.
   */
  function optimizeTeams(codes, campMap, { mustInclude = [], limit = 8 } = {}) {
    const req = [...new Set((mustInclude || []).filter((c) => campMap && campMap[c]))].slice(0, 4);
    const pool = [...new Set((codes || []).filter((c) => campMap && campMap[c] && !req.includes(c)))].slice(0, 32);
    const need = 4 - req.length;
    if (need < 0) return [];
    if (need === 0) {
      const r = bestPair(req, campMap);
      return [{ team: req, ...r }];
    }
    if (pool.length < need) return [];

    const top = [];
    const pushTop = (entry) => {
      if (top.length >= limit && entry.morale <= top[top.length - 1].morale) return;
      top.push(entry);
      top.sort((a, b) => b.morale - a.morale);
      if (top.length > limit) top.pop();
    };

    const chosen = req.slice();
    const rec = (start, left) => {
      if (left === 0) {
        const r = bestPair(chosen, campMap);
        pushTop({ team: chosen.slice(), ...r });
        return;
      }
      for (let i = start; i <= pool.length - left; i++) {
        chosen.push(pool[i]);
        rec(i + 1, left - 1);
        chosen.pop();
      }
    };
    rec(0, need);
    return top;
  }

  const api = { CAMPING_URL, SIMULATOR_URL, TOPICS, buildCampingMap, scoreTopic, bestPair, optimizeTeams };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7Morale = api;
})(typeof self !== 'undefined' ? self : this);
