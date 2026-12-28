/*
 * Pinned external Epic Seven tools & integration helpers (DEVLOG #156).
 * Pure (Node + browser). Browser: window.E7ExtTools.
 *
 * Separate programs downloaded ONLY when the user ticks the risk notice and clicks Download:
 *   - EAB (Epic7 Assist Bot v1.9.2, pelierze/EAB, GPL-3.0): Secret Shop (+ Free Refresh Only 15-min mode),
 *     Penguin Shop, Dimensional Exploration, Artena's Idle Forge on STOVE PC or ADB emulator.
 *   - GEAR_PLANNER (E7 Gear Planner v3.10, thejufowup-oss/e7-auto-equip-and-gear-planner, MIT):
 *     Fribbels-compatible batch gear planner + in-game auto-equip clicker (supports Gear Storage & safety guard).
 *   - E7CODEX (Aikiooo/e7codex, e7codex.com): web-only live hero model, skin & animation viewer (opt-in sandboxed frame).
 *
 *   TOOLS                          { eab, gearPlanner } pinned release URL, bytes, SHA-256, launcher file
 *   E7CODEX                        { name, site, repo, heroUrl(name) }
 *   exportFribbelsPlan(opts)       -> Fribbels-compatible JSON object ready for E7 Gear Planner (Fribbels mode)
 */
(function (root) {
  'use strict';

  const TOOLS = {
    eab: {
      slug: 'eab',
      name: 'Epic7 Assist Bot (EAB)',
      by: 'pelierze',
      license: 'GPL-3.0',
      page: 'https://github.com/pelierze/EAB',
      releases: 'https://github.com/pelierze/EAB/releases',
      version: '1.9.2',
      url: 'https://github.com/pelierze/EAB/releases/download/v1.9.2/EAB-v1.9.2.zip',
      bytes: 209291867,
      sha256: '3c971b70a8bfd3c1de30a9308cc599f707566a33ec7521f87507da2bd02731ed',
      exe: 'EAB.exe',
      modes: ['Secret Shop (+ Free Refresh Only 15m)', 'Penguin Shop', 'Dimensional Exploration', 'Artena\'s Idle Forge'],
    },
    gearPlanner: {
      slug: 'gearplanner',
      name: 'E7 Gear Planner (Auto-Equip)',
      by: 'thejufowup-oss',
      license: 'MIT',
      page: 'https://github.com/thejufowup-oss/e7-auto-equip-and-gear-planner',
      releases: 'https://github.com/thejufowup-oss/e7-auto-equip-and-gear-planner/releases',
      version: '3.10',
      url: 'https://github.com/thejufowup-oss/e7-auto-equip-and-gear-planner/releases/download/v3.10/E7-Gear-Planner-3.10.zip',
      bytes: 85066735,
      sha256: 'a32e12aec0f0b361d0801f7b076bbfb3902c65af89185d7414b4697f28c19a61',
      exe: 'Start E7 planner.bat',
      modes: ['Batch Auto-Equip (Fribbels mode)', 'Gear Storage auto-pull', 'Safety guard (never sells/unlocks/extracts)'],
    },
  };

  const E7CODEX = {
    name: 'E7 Codex',
    by: 'Aikiooo',
    site: 'https://e7codex.com/',
    repo: 'https://github.com/Aikiooo/e7codex',
    heroUrl(name) {
      const slug = String(name || '')
        .toLowerCase()
        .replace(/&/g, 'and')
        .replace(/['’]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      return slug ? `https://e7codex.com/characters/${slug}` : 'https://e7codex.com/';
    },
  };

  /**
   * Build a Fribbels-compatible optimizer JSON from Orbis Lens's items + planned Roster Board run
   * so the user can drop it directly into E7 Gear Planner (Fribbels mode) or Fribbels Optimizer.
   */
  function exportFribbelsPlan({ items = [], heroes = [], assignments = {} } = {}) {
    // assignments: { heroCode: { Weapon: itemId, Helmet: itemId, ... } }
    const itemToHero = new Map();
    for (const [code, slots] of Object.entries(assignments || {})) {
      for (const id of Object.values(slots || {})) if (id) itemToHero.set(id, code);
    }
    const heroByCode = new Map((heroes || []).map((h) => [h.code, h]));
    const outItems = (items || []).map((it) => {
      const assigned = itemToHero.get(it.id) || it.equipped || '';
      const h = assigned ? heroByCode.get(assigned) : null;
      return {
        id: it.id,
        gear: it.gear,
        rank: it.rank,
        set: it.set,
        level: it.level,
        enhance: it.enhance,
        main: it.main,
        substats: it.subs || it.substats || [],
        locked: !!it.locked,
        equippedById: assigned || undefined,
        equippedByName: h ? h.name : undefined,
      };
    });
    const outHeroes = [...new Set([...Object.keys(assignments || {}), ...outItems.map((i) => i.equippedById).filter(Boolean)])]
      .map((code) => {
        const h = heroByCode.get(code) || { code, name: code };
        const eq = {};
        for (const it of outItems) if (it.equippedById === code) eq[it.gear] = it.id;
        return { id: code, code, name: h.name, equipment: eq };
      });
    return {
      source: 'Orbis-Lens',
      exportedAt: new Date().toISOString(),
      heroes: outHeroes,
      items: outItems,
    };
  }

  function say(tool, status) {
    if (!status) return 'Desktop app only (Windows).';
    if (!status.supported) return `${tool.name} runs on Windows only.`;
    if (status.installing) return `Downloading ${tool.name} v${tool.version}…`;
    if (status.present) return `${tool.name} v${status.version} is installed on this PC.`;
    return `Not downloaded yet (v${tool.version}, ~${Math.round(tool.bytes / 1048576)} MB from GitHub).`;
  }

  const api = { TOOLS, E7CODEX, exportFribbelsPlan, say };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.E7ExtTools = api;
})(typeof self !== 'undefined' ? self : this);
