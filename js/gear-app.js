/* Gear Sorter page. Uses RTARoster, RTAGear, RTAGearSort. */
(function () {
  'use strict';
  const R = window.RTARoster;
  const G = window.RTAGear;
  const S = window.RTAGearSort;
  const HEROES = window.RTASources.allHeroes || window.RTASources.officialSnapshot.heroes; // official + newest heroes (fribbels-data)
  const GS = window.GearStore; // shared with the game watcher's gear consumer (storage key 'rta-gear-v1')
  const MAIN_KEY = 'rta-helper-v2'; // the RTA Helper's store (we only update its `fribbels` roster)
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const byCode = new Map(HEROES.map((h) => [h.code, h]));
  const nameOf = (c) => (byCode.get(c) || {}).name || c;
  const portrait = (c) => (byCode.get(c) ? `<img class="pt sm" loading="lazy" alt="" src="${esc(R.PORTRAIT_URL(c))}" onerror="this.classList.add('broken')" />` : '');
  const setLabel = (s) => (G.SETS[s] ? G.SETS[s][0] : String(s || '').replace(/Set$/, ''));

  let gs = GS.load();
  // Tabs (DEVLOG #117): the page was one long scroll. The tab is remembered; with no gear yet it opens on "Import & rules".
  const TAB_KEY = 'e7-gear-tab';
  function showTab(name) {
    if (!document.querySelector(`.gtab[data-gtab="${name}"]`)) name = 'items';
    document.querySelectorAll('.gtab').forEach((p) => p.classList.toggle('active', p.dataset.gtab === name));
    document.querySelectorAll('#gear-tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.gtab === name));
    try { localStorage.setItem(TAB_KEY, name); } catch (e) { /* private mode */ }
    if (name === 'upgrades' && upStale) renderUpTab();
  }
  // The two lists of the Upgrades tab are only drawn while that tab shows (DEVLOG #142): with ~2,000 items they took
  // most of every click on the other tabs. Hidden, they are marked old and drawn when the tab opens.
  const EV = window.E7GearEval;
  const DMG = window.E7DmgCalc;
  const EXT = window.E7ExtTools;
  let upStale = false;
  const tabShowing = (name) => { const p = document.querySelector(`.gtab[data-gtab="${name}"]`); return !!p && p.classList.contains('active'); };
  function renderUpTab() {
    upStale = false;
    renderUpgrades();
    renderBulk();
    renderFarming();
    renderClean();
  }
  /** Show the tab an element lives in (a link from one tab to something in another). */
  function revealTab(el) {
    const p = el && el.closest('.gtab');
    if (p && !p.classList.contains('active')) showTab(p.dataset.gtab);
    return el;
  }
  document.getElementById('gear-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-gtab]'); if (b) showTab(b.dataset.gtab); });
  let evald = { profiles: [], results: [] };
  let shown = 150;

  const load = () => GS.load();
  function save() {
    try {
      GS.save(gs);
    } catch (e) {
      alert('Could not save (browser storage full?): ' + e.message);
    }
  }

  // your set tier lists (DEVLOG #132, js/settiers.js; the "Set tiers" tab)
  const ST = window.E7SetTiers;
  const tiersMap = () => (ST ? ST.sortMap(ST.load(), setLabel) : null);
  /** ★ next to a hero whose set tier lists rate this item's set (the reason in the tooltip). */
  const tierMark = (b) => (b.tier ? ` <small class="tier-mark${b.tierBonus < 0 ? ' bad' : ''}" title="${esc(b.tier)}">${b.tierBonus < 0 ? '✗' : '★'}</small>` : '');
  function recompute() {
    evald = S.evaluateAll(allItems(), HEROES, gs.overrides, gs.rules, { only: gs.priority, skip: gs.skip, tiers: tiersMap() });
    const useStatCheck = gs.rules.statCheck !== false;
    // screen items a hero wears (the tile shows the portrait, not who): keep, whatever the score (DEVLOG #78)
    for (const r of evald.results) {
      if (r.item.worn && r.verdict !== 'keep') {
        r.verdict = 'keep';
        r.reason = 'One of your heroes wears it';
      }
      if (EV) {
        r._statCheck = useStatCheck ? EV.statCheck(r.item) : null;
        if (r._statCheck && (r.verdict === 'extract' || r.verdict === 'sell')) {
          r.verdict = 'keep';
          r.reason = r._statCheck.label;
        }
        r._reset = EV.resetCandidate(r.item, { keepWss: gs.rules.keepWss });
        r._mod = r.verdict !== 'keep' ? EV.modQualify(r.item, gs.rules) : null;
      }
    }
    if (EV) {
      const minKeep = gs.rules.scarcityMin === undefined ? 3 : Number(gs.rules.scarcityMin) || 0;
      const scMap = EV.scarcityFlags(evald.results, { minKeep });
      for (const r of evald.results) r._scarcity = scMap.get(r.item.id) || null;
    }
  }
  // ---- pictures of items as the game showed them (IndexedDB 'e7-gear-pics', js/gearpics.js; DEVLOG #78)
  let pics = new Map();
  // designs by name + slot (DEVLOG #80): a gear.txt item (it has its name) gets the picture of the design the game
  // watcher learned with that name
  let designByName = new Map();
  const nameKey = (name, gear) => `${String(name || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}|${gear || ''}`;
  function indexDesigns() {
    let arts = [];
    try {
      arts = JSON.parse(localStorage.getItem('e7-gear-arts') || '[]') || [];
    } catch (_) { /* none */ }
    designByName = new Map(arts.filter((a) => a.name && a.name.length > 2).map((a) => [nameKey(a.name, a.gear), a.id]));
    // by the game's design code (gear.txt from the auto importer has codes, not names), DEVLOG #88
    designByCode = new Map();
    for (const a of arts) for (const c of Object.keys(a.codes || {})) designByCode.set(c, a.id);
  }
  let designByCode = new Map();
  function loadPics() {
    if (!window.E7GearPics) return;
    indexDesigns();
    window.E7GearPics.all().then((all) => {
      pics = new Map(all.map((x) => [x.id, x]));
      render();
    });
  }
  /** The design picture for an item without its own: its design (screen items) or a design of the same name and slot. */
  function designPic(it) {
    const id = it.art || (it.design && designByCode.get(it.design)) || (it.name && it.name.length > 2 ? designByName.get(nameKey(it.name, it.gear)) : null);
    const p = id ? pics.get('art:' + id) : null;
    return p && p.icon ? p : null;
  }
  /** gear.txt items + screen-read items (kept as separate sources; screen items aren't linked to a hero). */
  const allItems = () => GS.allItems(gs);

  // ------------------------------------------------------------------ import
  $('#gs-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      // shared with the re-import by itself (js/gearfile.js, DEVLOG #94); the RTA Helper's roster follows
      window.E7GearFile.importText(await file.text(), file.name, { heroes: HEROES });
      gs = load();
      recompute();
      render();
      showTab('items');
    } catch (err) {
      alert('Could not import: ' + err.message);
    }
  });
  // ---- re-import by itself (desktop, DEVLOG #94): the game watcher re-imports; this page shows and sets the file -----
  const DF = window.E7Desktop && window.E7Desktop.gearFile;
  function renderGearFile(info) {
    if (!DF || !info) return;
    $('#gf-box').classList.remove('hidden');
    const when = gs.importedAt ? new Date(gs.importedAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    $('#gf-state').textContent = info.path
      ? info.missing
        ? info.aria
          ? `waiting for Aria Importer to write ${info.path}: it is imported as soon as it is there.`
          : info.coach
            ? `waiting for Epic7Coach Tool to write ${info.path}: it is imported as soon as it is there.`
            : `${info.path} is not there any more.`
        : `watching ${info.path}${gs.filePath === info.path && when ? ` · last re-import ${when}` : ''}`
      : info.suggest
        ? 'off. Use Aria Importer\'s file, Epic7Coach.json, or the Fribbels optimizer\'s autosave, or your gear.txt.'
        : 'off. Use Aria Importer\'s file, Epic7Coach.json, or choose your gear.txt (or the Fribbels optimizer\'s autosave.json): every new version is imported by itself.';
    $('#gf-auto').classList.toggle('hidden', !(info.suggest && !info.path));
    $('#gf-aria').classList.toggle('hidden', !!(info.path && info.aria));
    if ($('#gf-coach')) $('#gf-coach').classList.toggle('hidden', !!(info.path && info.coach));
    $('#gf-stop').classList.toggle('hidden', !info.path);
  }
  // ---- Aria Importer, the gear exporter (DEVLOG #146): a separate program; the desktop app downloads the pinned
  // release and starts it when asked, and its file is the gear file that is re-imported by itself
  const DA = window.E7Desktop && window.E7Desktop.aria;
  const ARIA = window.E7AriaFile ? window.E7AriaFile.TOOL : null;
  function renderAria(st) {
    if (!ARIA) return;
    const el = $('#aria-state');
    if (!DA || !st) {
      el.textContent = `· get ${ARIA.file} from its page, run it as described, then import Documents\\${ARIA.folder}\\${ARIA.files[0]} here.`;
      return;
    }
    const mb = (n) => Math.round(n / 1048576);
    el.textContent = !st.supported
      ? '· works on Windows only.'
      : st.installing
        ? `· downloading… ${mb(st.installing.got)} MB of ${mb(st.installing.total || ARIA.bytes)} MB`
        : st.error
          ? `· ${st.error}`
          : st.present
            ? `· version ${st.tool.version} is on this PC${st.exportFile ? ` · its file: ${st.exportFile.name}, written ${new Date(st.exportFile.mtime).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ' · no file written yet'}.`
            : `· not on this PC yet (${mb(ARIA.bytes)} MB, version ${ARIA.version}, checked against its published fingerprint).`;
    el.classList.toggle('bad', !!st.error);
    $('#aria-get').classList.toggle('hidden', !st.supported || st.present);
    $('#aria-get').disabled = !!st.installing;
    $('#aria-start').classList.toggle('hidden', !st.supported || !st.present);
    $('#aria-remove').classList.toggle('hidden', !st.present);
  }
  renderAria(null);
  if (DA) {
    const act = (fn) => () => fn().then(renderAria, (e) => renderAria({ supported: true, error: e.message, tool: ARIA, present: false }));
    $('#aria-get').addEventListener('click', act(() => DA.install()));
    // started: its file is the one to re-import from now on (watched until it is written)
    $('#aria-start').addEventListener('click', act(async () => {
      const st = await DA.start();
      if (!st.error && DF) DF.useAria().then(renderGearFile);
      return st;
    }));
    $('#aria-remove').addEventListener('click', act(() => DA.remove()));
    DA.onChanged(renderAria);
    DA.status().then(renderAria);
  }
  // ---- Epic7Coach Tool (github.com/Epic7Coach/Epic7CoachTool): separate Windows scanner, pinned release
  const DC = window.E7Desktop && window.E7Desktop.coach;
  const COACH = window.E7CoachFile ? window.E7CoachFile.TOOL : null;
  function renderCoach(st) {
    if (!COACH || !$('#coach-state')) return;
    const el = $('#coach-state');
    if (!DC || !st) {
      el.textContent = `· get ${COACH.file} (v${COACH.version}) from its page, scan in game, save ${COACH.files[0]}, and import it here.`;
      return;
    }
    const mb = (n) => Math.round(n / 1048576);
    el.textContent = !st.supported
      ? '· works on Windows only.'
      : st.installing
        ? `· downloading… ${mb(st.installing.got)} MB of ${mb(st.installing.total || COACH.bytes)} MB`
        : st.error
          ? `· ${st.error}`
          : st.present
            ? `· version ${st.tool.version} is on this PC${st.exportFile ? ` · found ${st.exportFile.name}, saved ${new Date(st.exportFile.mtime).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ' · save Epic7Coach.json after scanning'}.`
            : `· not on this PC yet (${mb(COACH.bytes)} MB, version ${COACH.version}, checked against its published fingerprint).`;
    el.classList.toggle('bad', !!st.error);
    $('#coach-get').classList.toggle('hidden', !st.supported || st.present);
    $('#coach-get').disabled = !!st.installing;
    $('#coach-start').classList.toggle('hidden', !st.supported || !st.present);
    $('#coach-remove').classList.toggle('hidden', !st.present);
  }
  renderCoach(null);
  if (DC && $('#coach-get')) {
    const act = (fn) => () => fn().then(renderCoach, (e) => renderCoach({ supported: true, error: e.message, tool: COACH, present: false }));
    $('#coach-get').addEventListener('click', act(() => DC.install()));
    $('#coach-start').addEventListener('click', act(async () => {
      const st = await DC.start();
      if (!st.error && DF && DF.useCoach) DF.useCoach().then(renderGearFile);
      return st;
    }));
    $('#coach-remove').addEventListener('click', act(() => DC.remove()));
    DC.onChanged(renderCoach);
    DC.status().then(renderCoach);
  }
  if (DF) {
    const refresh = () => DF.info().then(renderGearFile);
    $('#gf-choose').addEventListener('click', () => DF.choose().then(renderGearFile));
    $('#gf-auto').addEventListener('click', () => DF.useAutosave().then(renderGearFile));
    $('#gf-aria').addEventListener('click', () => DF.useAria().then(renderGearFile));
    if ($('#gf-coach') && DF.useCoach) $('#gf-coach').addEventListener('click', () => DF.useCoach().then(renderGearFile));
    $('#gf-stop').addEventListener('click', () => DF.stop().then(renderGearFile));
    DF.onChanged(() => setTimeout(refresh, 1500));
    addEventListener('storage', (e) => e.key === GS.KEY && refresh());
    refresh();
  }

  // ------------------------------------------------------------------- rules
  const RULE_INPUTS = { '#r-keep': 'keepWss', '#r-reforge': 'reforgeWss', '#r-speed': 'speedKeep', '#r-margin': 'upgradeMargin', '#r-spd-red': 'speedRollEpic', '#r-spd-other': 'speedRollOther' };
  // keep / reforge lines are shown in the chosen score (stored in gear score)
  const SHIFTED = { keepWss: true, reforgeWss: true };
  for (const [sel, k] of Object.entries(RULE_INPUTS)) {
    $(sel).addEventListener('change', (e) => {
      gs.rules[k] = (Number(e.target.value) || 0) - (SHIFTED[k] ? RULE_OFF() : 0);
      save();
      recompute();
      render();
    });
  }
  if ($('#r-scarcity')) {
    $('#r-scarcity').addEventListener('change', (e) => {
      gs.rules.scarcityMin = Math.max(0, Math.min(20, Math.floor(Number(e.target.value) || 0)));
      save();
      recompute();
      render();
    });
  }
  if ($('#r-statcheck')) {
    $('#r-statcheck').addEventListener('change', (e) => {
      gs.rules.statCheck = !!e.target.checked;
      save();
      recompute();
      render();
    });
  }

  $('#r-score').addEventListener('change', (e) => {
    gs.rules.scoreMode = e.target.value;
    save();
    recompute();
    render();
  });
  // ------------------------------------------------------------------ render
  const fmtSub = (s) => `${S.STATS[s.type] || s.type} ${s.value}${/Percent/.test(s.type) ? '%' : ''}${s.rolls > 1 ? `<sup>${s.rolls}</sup>` : ''}`;
  const VERDICT_LABEL = { keep: 'Keep', enhance: 'Enhance', reforge: 'Reforge', extract: 'Extract', sell: 'Sell' };

  // ---- card view (looks like the game's inventory; the game's own picture of an item read from the screen (DEVLOG #78),
  // else our own symbols)
  const STAT_ICON = { Attack: '⚔', AttackPercent: '⚔', Health: '♥', HealthPercent: '♥', Defense: '⛨', DefensePercent: '⛨', Speed: '»', CriticalHitChancePercent: '✦', CriticalHitDamagePercent: '✸', EffectivenessPercent: '◎', EffectResistancePercent: '✚', DualAttackChancePercent: '⇄' };
  const STAT_NAME = { Attack: 'Attack', AttackPercent: 'Attack', Health: 'Health', HealthPercent: 'Health', Defense: 'Defense', DefensePercent: 'Defense', Speed: 'Speed', CriticalHitChancePercent: 'Critical Hit Chance', CriticalHitDamagePercent: 'Critical Hit Damage', EffectivenessPercent: 'Effectiveness', EffectResistancePercent: 'Effect Resistance', DualAttackChancePercent: 'Dual Attack Chance' };
  const SLOT_ICON = { Weapon: '🗡', Helmet: '⛑', Armor: '🛡', Necklace: '📿', Ring: '💍', Boots: '👢' };
  const SET_COLOR = { SpeedSet: '#2f8f5b', AttackSet: '#b33a3a', DestructionSet: '#a3452a', LifestealSet: '#8a2d5c', CounterSet: '#2f5fa8', RageSet: '#a32a2a', RevengeSet: '#7a3aa8', InjurySet: '#8a5a2a', HealthSet: '#3a8a3a', DefenseSet: '#3a6a8a', CriticalSet: '#a8842a', HitSet: '#2a8a8a', ResistSet: '#5a5aa8', UnitySet: '#5a8a2a', ImmunitySet: '#2a7a6a', PenetrationSet: '#6a6a6a', ProtectionSet: '#4a7aa8', TorrentSet: '#a85a2a', ReversalSet: '#6a3a8a', RiposteSet: '#3a4a8a', PursuitSet: '#8a3a3a', WarfareSet: '#8a6a2a', WeakeningSet: '#5a3a5a', FervorSet: '#a8432a' };
  const pct = (t) => /Percent/.test(t);
  const val = (s) => `${s.value}${pct(s.type) ? '%' : ''}`;
  const ICONS = window.E7GearIcons; // original SVG drawings (js/gear-icons.js); emoji/letters if missing
  const setBadge = (set) =>
    ICONS && ICONS.set(set)
      ? `<span class="setb setb-svg" title="${esc(setLabel(set))} set">${ICONS.set(set)}</span>`
      : `<span class="setb" style="--set:${SET_COLOR[set] || '#555'}" title="${esc(setLabel(set))} set">${esc(setLabel(set).slice(0, 2))}</span>`;
  const slotArt = (g) => (ICONS && ICONS.slot(g) ? `<span class="gt-art">${ICONS.slot(g)}</span>` : esc(SLOT_ICON[g] || '?'));
  const rankCls = (rank) => `rk-${['Epic', 'Heroic', 'Rare', 'Good', 'Normal'].includes(rank) ? rank : 'Epic'}`;
  // ---- which score is shown (DEVLOG #83): Epic Seven's Equipment Score (default; read from the screen, else estimated)
  // or the Fribbels gear score. The rules are kept in gear score inside; in the game's score they read +25 (the main stat
  // at +15).
  const gameMode = () => (gs.rules.scoreMode || 'game') !== 'wss';
  const SC = (r) => (gameMode() ? S.gameScore(r.item) : r.wss);
  const SCref = (r) => SC(r) + (r.reforgedWss - r.wss);
  const SC15 = (w) => (gameMode() ? S.gameAt15(w) : w);
  const SCN = () => (gameMode() ? 'Score' : 'Gear score');
  const SCT = () => (gameMode() ? "Epic Seven's Equipment Score (read from the game, else estimated)" : 'Fribbels/RexQian WSS: substats only');
  const RULE_OFF = () => (gameMode() ? S.gameAt15(0) : 0);
  const showFor = (r) => ({ label: gameMode() ? 'score' : 'gear score', now: SC(r), after: SCref(r), at15: SC15 });
  // a gear.txt item read from the screen too: that reading's own picture (DEVLOG #88)
  let twins = { gs: null, n: -1, m: new Map() };
  const twinPic = (it) => {
    if (it.source === 'screen') return null;
    if (twins.gs !== gs || twins.n !== gs.scanned.length) twins = { gs, n: gs.scanned.length, m: new Map(gs.scanned.filter((x) => x.fileId).map((x) => [x.fileId, x.id])) };
    const tw = twins.m.get(it.id);
    return tw ? pics.get(tw) : null;
  };
  function iconBox(it) {
    const pic = pics.get(it.id) || twinPic(it);
    if (pic && pic.icon) return `<div class="gt-icon gt-pic" title="As the game showed it"><img alt="" src="${pic.icon}" /></div>`;
    // the game's picture of this design, only its middle (the corners hold another copy's badges), with this item's
    // own level, enhance, set and hero on top
    const dp = designPic(it);
    if (dp) return `<div class="gt-icon gt-pic gt-design ${rankCls(it.rank)}" title="The game's picture of this design"><img alt="" src="${dp.icon}" />${it.locked ? '<span class="gt-lock" title="Locked">🔒</span>' : ''}<span class="gt-lv">${it.level || ''}</span>${it.enhance ? `<span class="gt-enh">+${it.enhance}</span>` : ''}${it.equipped ? `<span class="gt-hero" title="On ${esc(nameOf(it.equipped))}">${portrait(it.equipped)}</span>` : ''}${it.set ? setBadge(it.set) : ''}</div>`;
    return `<div class="gt-icon ${rankCls(it.rank)}">${it.locked ? '<span class="gt-lock" title="Locked">🔒</span>' : ''}<span class="gt-lv">${it.level || ''}</span>${slotArt(it.gear)}${it.enhance ? `<span class="gt-enh">+${it.enhance}</span>` : ''}${it.equipped ? `<span class="gt-hero" title="On ${esc(nameOf(it.equipped))}">${portrait(it.equipped)}</span>` : ''}${it.set ? setBadge(it.set) : ''}</div>`;
  }
  function tile(r) {
    const it = r.item;
    const line = (st, cls) => `<div class="${cls}"><span class="si">${STAT_ICON[st.type] || '·'}</span>${esc(val(st))}${cls === 'sub' && st.rolls > 1 ? `<sup>${st.rolls}</sup>` : ''}</div>`;
    const flag = r._scarcity
      ? `<span class="gt-flag warn" title="${esc(r._scarcity.warn)}">SELL E</span>`
      : r._reset && r._reset.worthReset
        ? `<span class="gt-flag info" title="${esc(r._reset.reason)}">RESET</span>`
        : r._mod && (r.verdict === 'extract' || r.verdict === 'sell')
          ? `<span class="gt-flag mod" title="${esc(r._mod.label)}">MOD</span>`
          : '';
    return `<button class="gtile vdc-${r.verdict}${selected === it.id ? ' sel' : ''}" data-item="${esc(it.id)}" title="${esc(`${it.rank} ${it.gear} · ${setLabel(it.set)} · ${VERDICT_LABEL[r.verdict]}`)}">
      <div class="gt-left">${iconBox(it)}<div class="gt-score" title="${esc(SCT())}">${SC(r)}</div>${flag}</div>
      <div class="gt-stats">${line(it.main, 'main')}${it.subs.map((x) => line(x, 'sub')).join('')}</div></button>`;
  }
  // ---- details: what to do, the game's picture, numbers you can fix, the enhance simulator (DEVLOG #78)
  const SIM = window.E7GearSim;
  let simSeed = 1;
  const EDIT_TYPES = Object.keys(S.STATS).filter((t) => t !== 'DualAttackChancePercent');
  const statLabel = (t) => `${STAT_NAME[t] || t}${pct(t) ? ' %' : ''}`;
  const snapshot = (it) => JSON.parse(JSON.stringify({ main: it.main, subs: it.subs, enhance: it.enhance, level: it.level, set: it.set }));
  /** Which numbers you changed: ['main', 'sub0', …, 'enhance', 'level', 'set'] */
  function fixedParts(it) {
    if (!it.read) return [];
    const a = it.read;
    const same = (x, y) => !!x && !!y && x.type === y.type && Number(x.value) === Number(y.value);
    const out = [];
    if (!same(a.main, it.main)) out.push('main');
    for (let k = 0; k < Math.max(a.subs.length, it.subs.length); k++) if (!same(a.subs[k], it.subs[k])) out.push('sub' + k);
    for (const f of ['enhance', 'level', 'set']) if (String(a[f]) !== String(it[f])) out.push(f);
    return out;
  }
  const readText = (st) => (st ? `${STAT_NAME[st.type] || st.type} ${val(st)}` : '—');
  function editRow(it, k, fixed) {
    const st = k === 'main' ? it.main : it.subs[Number(k.slice(3))];
    const was = it.read && (k === 'main' ? it.read.main : it.read.subs[Number(k.slice(3))]);
    const isFixed = fixed.includes(k);
    return `<div class="ed-row${k === 'main' ? ' main' : ''}${isFixed ? ' fixed' : ''}"><select data-ed="${k}:type">${(k === 'main' ? '' : '<option value="">(none)</option>') + EDIT_TYPES.map((t) => `<option value="${t}"${st && st.type === t ? ' selected' : ''}>${esc(statLabel(t))}</option>`).join('')}</select><input type="number" min="0" data-ed="${k}:value" value="${st ? esc(st.value) : ''}" />${isFixed ? `<span class="was" title="What the screen reader read">read: ${esc(readText(was))}</span>` : ''}</div>`;
  }
  const GC = window.E7GearCoach;
  function simBlock(r) {
    const it = r.item;
    if (!SIM) return '';
    const coh = GC ? GC.coherence(it) : null;
    const cohHtml = coh && coh.score > 0 ? `<div class="hint coh-${coh.verdict}"><b>Synergy:</b> ${esc(coh.summary)}</div>` : '';
    if (Number(it.enhance) >= 15) {
      if (r.reforgedWss === r.wss) return cohHtml ? `<div class="gd-block sim">${cohHtml}</div>` : '';
      const ref = S.reforgedSubs(it);
      return `<div class="gd-block sim"><b>Reforge (level 85 → 90)</b>${cohHtml}<div class="sim-subs">${ref.map((x, k) => `<span>${esc(STAT_NAME[x.type] || x.type)} ${esc(val(it.subs[k]))} → <b>${esc(val(x))}</b></span>`).join('')}</div><div>${SCN()} ${SC(r)} → <b>${SCref(r)}</b></div></div>`;
    }
    const out = SIM.outcomes(it, { runs: 1000, rng: SIM.rngFrom(12345), keep: gs.rules.keepWss, speedKeep: gs.rules.speedKeep });
    const one = SIM.simulate(it, SIM.rngFrom(simSeed * 7919));
    const steps = one.steps.map((x) => `<div class="sim-step"><span class="sim-at">+${x.at}</span> ${x.kind === 'new' ? 'new substat: ' : ''}${esc(STAT_NAME[x.type] || x.type)} <b>+${x.add}${pct(x.type) ? '%' : ''}</b></div>`).join('');
    const reforged = Number(it.level) === 85 ? ` → <b>${SC15(one.reforgedWss)}</b> after reforge` : '';
    const ea = GC ? GC.enhanceAssist(it, { targetWss: gs.rules.keepWss, rules: gs.rules, runs: 600 }) : null;
    const nr = ea && ea.nextRoll
      ? `<div class="hint">Next +${ea.nextRoll.at} roll (${esc(S.STATS[ea.nextRoll.stat] || ea.nextRoll.stat)}): low (+${ea.nextRoll.low.add}) → <b>${ea.nextRoll.low.chancePreReforge}%</b> · avg (+${ea.nextRoll.avg.add}) → <b>${ea.nextRoll.avg.chancePreReforge}%</b> · high (+${ea.nextRoll.high.add}) → <b>${ea.nextRoll.high.chancePreReforge}%</b> to hit ${ea.targetWss}+ pre-reforge</div>`
      : '';
    return `<div class="gd-block sim"><b>Simulate enhancing to +15</b>${cohHtml}
      <div class="sim-range" title="1000 simulated enhancements">Usual result: ${SCN().toLowerCase()} <b>${SC15(out.low)}–${SC15(out.high)}</b> <span class="hint">(worst ${SC15(out.worst)}, best ${SC15(out.best)}${Number(it.level) === 85 ? `; after reforge ~${SC15(out.reforged.mid)}` : ''})</span></div>
      <div class="hint">${Math.round(out.chanceKeep * 100)}% of the time it ends at ${SC15(gs.rules.keepWss)}+ (your "keep" line)${out.speed.now ? ` · speed ${out.speed.now} now, at most ${out.speed.max}: ${Math.round(out.speed.chance * 100)}% of the time it ends at ${out.speed.keep}+` : ''}</div>
      ${nr}
      <div class="sim-run"><div class="hint">One try:</div>${steps}<div>Result: ${one.item.subs.map((x) => `${esc(S.STATS[x.type] || x.type)} ${esc(val(x))}`).join(' · ')}</div><div>${SCN()} <b>${SC15(one.wss)}</b>${reforged}</div></div>
      <button class="btn" data-act="reroll">Roll again</button></div>`;
  }
  function ownerFinderBlock(it) {
    if (!GC || !evald.profiles.length) return '';
    const poolHeroes = evald.profiles.map((p) => byCode.get(p.code)).filter(Boolean);
    const owners = GC.ownerFinder(it, poolHeroes, {
      baseOf: (c) => BASE[c],
      targetOf: (c) => (gs.targets && gs.targets[c]) || null,
      wearingOf: (c) => wearing(c),
      profiles: evald.profiles,
      limit: 5,
    }).filter((o) => o.lines.length);
    if (!owners.length) return '';
    return `<details class="gd-block owner-finder"><summary><b>Gear Owner Finder</b> <span class="hint">(remaining stat budget on other pieces)</span></summary>
      ${owners.map((o) => `<div class="of-row"><div class="clickable" data-hero="${esc(o.code)}">${portrait(o.code)} <b>${esc(nameOf(o.code))}</b>${o.setMatch ? ' <span class="src notes">set match</span>' : ''} <span class="hint">${esc(o.source)}</span></div>${o.lines.map((l) => `<div class="hint small">${esc(l)}</div>`).join('')}</div>`).join('')}
    </details>`;
  }
  function detail(r) {
    const it = r.item;
    const screen = it.source === 'screen';
    const pic = pics.get(it.id) || twinPic(it);
    const fixed = screen ? fixedParts(it) : [];
    const best = (r.heroFit ? [r.heroFit] : r.best)
      .filter((b) => b.delta > 0 || b.code === it.equipped)
      .slice(0, 4)
      .map((b) => `<div class="clickable" data-hero="${esc(b.code)}">${portrait(b.code)} ${esc(nameOf(b.code))} <small class="${b.delta > gs.rules.upgradeMargin ? 'up' : 'hint'}">${b.delta > 0 ? '+' + b.delta : 'current'}</small>${tierMark(b)}</div>`)
      .join('') || '<span class="hint">Not an upgrade for anyone</span>';
    const SET_SIZE = G.SETS[it.set] ? G.SETS[it.set][1] : '';
    const out = SIM && Number(it.enhance) < 15 ? SIM.outcomes(it, { runs: 1000, rng: SIM.rngFrom(12345), keep: gs.rules.keepWss, speedKeep: gs.rules.speedKeep }) : null;
    const adv = SIM ? SIM.advice(r, { rules: gs.rules, out, nameOf, worn: !!it.worn, show: showFor(r) }) : { action: VERDICT_LABEL[r.verdict], tone: '', text: r.reason };
    const srcName = gs.fileKind === 'aria' ? 'Aria Importer' : gs.fileKind === 'coach' ? 'Epic7Coach Tool' : 'Fribbels';
    const head = `<div class="gd-head">${iconBox(it)}<div><div class="gd-rank">${esc(it.rank)} ${esc(it.gear)}</div><div class="gd-name">${esc(it.name && it.name.length > 2 ? it.name : `${setLabel(it.set)} ${it.gear}`)}</div>
        <div class="hint">Level ${it.level} · +${it.enhance}${screen ? ' · <span class="src other">screen</span>' : ` · <span class="src fribbels">${srcName}</span>`}${it.stored ? ' · storage' : ''}${it.worn ? ' · on a hero' : ''}${fixed.length ? ` · <b class="fixed-note">${fixed.length} fixed by you</b>` : ''}</div></div></div>`;
    const todo = `<div class="gd-todo tone-${adv.tone}"><span class="vd ${r.verdict}">${esc(adv.action)}</span> ${esc(adv.text)}</div>`;
    const evalNotes = [
      r._scarcity ? `<div class="ins warn"><b>${esc(r._scarcity.badge)}</b> · ${esc(r._scarcity.warn)}</div>` : '',
      r._reset && r._reset.worthReset ? `<div class="ins info"><b>Equipment Reset Stone</b> · ${esc(r._reset.reason)}</div>` : '',
      r._statCheck ? `<div class="ins good"><b>Stat Check</b> · ${esc(r._statCheck.label)}</div>` : '',
      r._mod ? `<div class="ins info"><b>Mod Gem</b> · ${esc(r._mod.label)}</div>` : '',
    ].filter(Boolean).join('');
    const shot = pic && pic.shot ? `<div class="shot-box"><img alt="The item as the game showed it" src="${pic.shot}" /></div><div class="shot-cap">What the game showed (${new Date(pic.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}). If a number below is wrong, change it.</div>` : '';
    const numbers = screen
      ? `${editRow(it, 'main', fixed)}${[0, 1, 2, 3].map((k) => (it.subs[k] || k < 4 ? editRow(it, 'sub' + k, fixed) : '')).join('')}
        <div class="ed-meta"><label${fixed.includes('enhance') ? ' class="fixed"' : ''}>Enhance<input type="number" min="0" max="15" data-ed="enhance" value="${esc(it.enhance)}" /></label><label${fixed.includes('level') ? ' class="fixed"' : ''}>Level<select data-ed="level">${[85, 88, 90, 70, 72, 75, 78].map((l) => `<option${Number(it.level) === l ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label${fixed.includes('set') ? ' class="fixed"' : ''}>Set<select data-ed="set"><option value="">?</option>${Object.entries(G.SETS).map(([k, [n]]) => `<option value="${k}"${it.set === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label></div>
        <div class="btn-row">${fixed.length ? '<button class="btn" data-act="restore">Back to what was read</button>' : ''}<button class="btn danger" data-act="delete">Delete item</button></div>`
      : `<div class="gd-main"><span><span class="si">${STAT_ICON[it.main.type] || ''}</span> ${esc(STAT_NAME[it.main.type] || it.main.type)}</span><span>${esc(val(it.main))}</span></div>
        ${it.subs.map((x) => `<div class="gd-sub"><span>${esc(STAT_NAME[x.type] || x.type)}${x.rolls > 1 ? ` <small class="hint">×${x.rolls}</small>` : ''}</span><span>${esc(val(x))}</span></div>`).join('')}`;
    return `${head}${todo}${evalNotes}${shot}${numbers}
      <div class="gd-score"><span title="${esc(SCT())}">${SCN()}${gameMode() && !(Number(r.item.gameScore) > 0) ? ' <small class="hint">(estimated)</small>' : ''}</span><span>${SC(r)}</span></div>
      ${r.reforgedWss !== r.wss ? `<div class="gd-sub"><span>After reforge</span><span>${SCref(r)}</span></div>` : ''}
      ${simBlock(r)}
      ${tryOnBlock(r)}
      ${it.set && !screen ? `<div class="gd-set">${setBadge(it.set)} ${esc(setLabel(it.set))} Set ${SET_SIZE ? `<span class="hint">(${SET_SIZE} pieces)</span>` : ''}</div>` : ''}
      ${it.wornBy && !it.equipped ? `<div class="gd-block">On <span class="clickable" data-hero="${esc(it.wornBy)}">${portrait(it.wornBy)} ${esc(nameOf(it.wornBy))}</span> <span class="hint">(seen on their equipment screen)</span></div>` : ''}
      ${it.equipped ? `<div class="gd-block">Equipped on <span class="clickable" data-hero="${esc(it.equipped)}">${portrait(it.equipped)} ${esc(nameOf(it.equipped))}</span></div>` : ''}
      <div class="gd-block"><b>Best for</b>${best}</div>
      ${ownerFinderBlock(it)}`;
  }
  /** A number changed in the details panel (screen items only); the reading is kept in item.read to go back. */
  function editItem(id, field, value) {
    const it = gs.scanned.find((x) => x.id === id);
    if (!it) return;
    if (!it.read) it.read = snapshot(it);
    const [k, prop] = field.split(':');
    if (k === 'enhance') it.enhance = Math.max(0, Math.min(15, Number(value) || 0));
    else if (k === 'level') it.level = Number(value) || 85;
    else if (k === 'set') it.set = value;
    else if (k === 'main') it.main = { ...it.main, [prop]: prop === 'value' ? Number(value) || 0 : value };
    else {
      const n = Number(k.slice(3));
      const subs = it.subs.slice();
      if (prop === 'type' && !value) subs.splice(n, 1);
      else if (subs[n]) subs[n] = { ...subs[n], [prop]: prop === 'value' ? Number(value) || 0 : value, rolls: undefined };
      else if (prop === 'type') subs.push({ type: value, value: 0 });
      it.subs = subs.filter(Boolean);
    }
    if (!fixedParts(it).length) delete it.read;
    save();
    recompute();
    render();
  }
  $('#gs-detail').addEventListener('change', (e) => {
    const f = e.target.dataset.ed;
    if (f && selected) editItem(selected, f, e.target.value);
  });
  $('#gs-detail').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a || !selected) return;
    const it = gs.scanned.find((x) => x.id === selected);
    if (a.dataset.act === 'reroll') {
      simSeed++;
      return render();
    }
    if (!it) return;
    if (a.dataset.act === 'restore' && it.read) {
      Object.assign(it, it.read);
      delete it.read;
    } else if (a.dataset.act === 'delete') {
      if (!confirm('Delete this item (read from the screen)?')) return;
      gs.scanned = gs.scanned.filter((x) => x.id !== it.id);
      if (window.E7GearPics) window.E7GearPics.remove(it.id);
      selected = null;
    } else return;
    save();
    recompute();
    render();
  });
  /** One row per hero: their 6 slots in order, active sets, gear score total & average per piece. */
  function heroRows() {
    const q = $('#f-hero').value.trim();
    const stFilter = $('#f-set').value;
    const qh = q ? HEROES.find((h) => R.normName(h.name) === R.normName(q)) : null;
    const byHero = new Map();
    for (const r of evald.results) {
      const c = r.item.equipped;
      if (!c || (qh && c !== qh.code)) continue;
      if (!byHero.has(c)) byHero.set(c, {});
      byHero.get(c)[r.item.gear] = r;
    }
    if (!byHero.size) return `<p class="hint">${gs.items.length ? 'No equipped gear found (import a gear.txt that includes your heroes).' : 'Import gear.txt to start.'}</p>`;
    const rows = [...byHero.entries()]
      .filter(([, slots]) => {
        if (!stFilter) return true;
        const items = Object.values(slots);
        const need = (G.SETS[stFilter] || [0, 2])[1];
        return items.filter((r) => r.item.set === stFilter).length >= need;
      })
      .sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])))
      .map(([code, slots]) => {
        const items = Object.values(slots);
        const counts = {};
        for (const r of items) if (r.item.set) counts[r.item.set] = (counts[r.item.set] || 0) + 1;
        const sets = Object.entries(counts)
          .map(([st, n]) => {
            const need = (G.SETS[st] || [0, 2])[1];
            const full = Math.floor(n / need);
            return full ? `<span class="hg-set">${setBadge(st)} ${esc(setLabel(st))}${full > 1 ? ` ×${full}` : ''}</span>` : '';
          })
          .join('') || '<span class="hint">no full set</span>';
        const spd = items.reduce((n, r) => n + (r.item.main.type === 'Speed' ? r.item.main.value : 0) + r.item.subs.filter((x) => x.type === 'Speed').reduce((m, x) => m + x.value, 0), 0);
        const total = items.reduce((n, r) => n + SC(r), 0);
        const avg = items.length ? Math.round((total / items.length) * 10) / 10 : 0;
        const bs = B && B.buildScore && BASE[code] ? B.buildScore(BASE[code], items.map((r) => r.item)) : 0;
        return `<div class="hg-row"><div class="hg-hero clickable" data-hero="${esc(code)}">${portrait(code)}<b>${esc(nameOf(code))}</b>
            <div class="hint">${SCN().toLowerCase()} ${Math.round(total)} (avg <b>${avg}</b>)${bs ? ` · <span title="Fribbels-style Build Score">BS <b>${bs}</b></span>` : ''} · +${spd} speed from gear</div><div class="hg-sets">${sets}</div></div>
          <div class="hg-slots">${G.GEAR_SLOTS.map((g) => (slots[g] ? tile(slots[g]) : `<div class="gtile hg-empty"><span class="hint">${g}: empty</span></div>`)).join('')}</div></div>`;
      });
    return rows.join('') || '<p class="hint">No heroes wear that full set.</p>';
  }
  const VIEW_KEY = 'e7-gear-view';
  let selected = null;
  const view = () => $('#f-view').value;
  try {
    $('#f-view').value = localStorage.getItem(VIEW_KEY) || 'cards';
  } catch (_) { /* default */ }

  function filtered() {
    const v = $('#f-verdict').value;
    const g = $('#f-gear').value;
    const st = $('#f-set').value;
    const eq = $('#f-eq').value;
    const hq = $('#f-hero').value.trim();
    const hero = hq ? HEROES.find((h) => R.normName(h.name) === R.normName(hq)) : null;
    let list = evald.results.filter(
      (r) => (!v || r.verdict === v) && (!g || r.item.gear === g) && (!st || r.item.set === st) && (!eq || (eq === 'eq' ? r.item.equipped : !r.item.equipped)),
    );
    if (hero) {
      const p = evald.profiles.find((x) => x.code === hero.code);
      if (p) {
        const cur = gs.items.filter((i) => i.equipped === hero.code);
        list = list
          .filter((r) => r.item.equipped !== hero.code)
          .map((r) => {
            const c = cur.find((i) => i.gear === r.item.gear);
            const f = S.fit(r.item, p);
            return { ...r, heroFit: { code: hero.code, fit: f, delta: Math.round((f - (c ? S.fit(c, p) : 0)) * 10) / 10 } };
          })
          .filter((r) => r.heroFit.delta > 0);
      }
    }
    const sort = $('#f-sort').value;
    const speed = (r) => r.item.subs.filter((s) => s.type === 'Speed').reduce((n, s) => n + s.value, 0) + (r.item.main.type === 'Speed' ? 100 : 0);
    const key = sort === 'delta' ? (r) => (r.heroFit ? r.heroFit.delta : r.best[0] ? r.best[0].delta : -99) : sort === 'speed' ? speed : (r) => SC(r);
    return list.sort((a, b) => key(b) - key(a));
  }

  function render() {
    const kindLabel = gs.fileKind === 'aria' ? 'Aria Importer' : gs.fileKind === 'coach' ? 'Epic7Coach Tool' : 'Fribbels';
    $('#gs-kind').textContent = kindLabel; // which program wrote the file (#146)
    const cov = window.E7CoachFile && gs.items.length ? window.E7CoachFile.coverageOf(gs.items, gs.units) : null;
    $('#gs-src').innerHTML =
      (gs.items.length ? `${gs.items.length} items from <b>${esc(gs.fileName)}</b>${gs.fileKind === 'aria' || gs.fileKind === 'coach' ? ` (${kindLabel})` : ''} (${new Date(gs.importedAt).toLocaleDateString()}) · ${gs.items.filter((i) => i.equipped).length} equipped · ${evald.profiles.length} heroes with gear` : 'No gear file imported.') +
      (gs.scanned.length ? `<br>${gs.scanned.length} items read from the game screen <span class="src other">screen</span>${gs.useScanned ? '' : ' (switched off)'}` : '');
    if ($('#gs-cov')) {
      if (cov) {
        const parts = [`${cov.equipped} equipped`, `${cov.spare} in bag`];
        if (cov.storage) parts.push(`${cov.storage} in Gear Storage`);
        if (cov.withArtifact || cov.withEE || cov.withImprint) {
          parts.push(`hero extras: ${cov.withArtifact} artifacts · ${cov.withEE} EE · ${cov.withImprint} imprints`);
        }
        $('#gs-cov').textContent = `Scan coverage: ${parts.join(' · ')}`;
      } else {
        $('#gs-cov').textContent = '';
      }
    }
    for (const [sel, k] of Object.entries(RULE_INPUTS)) $(sel).value = gs.rules[k] + (SHIFTED[k] ? RULE_OFF() : 0);
    if ($('#r-scarcity')) $('#r-scarcity').value = gs.rules.scarcityMin === undefined ? 3 : gs.rules.scarcityMin;
    if ($('#r-statcheck')) $('#r-statcheck').checked = gs.rules.statCheck !== false;
    $('#r-score').value = gameMode() ? 'game' : 'wss';
    for (const el of document.querySelectorAll('[data-score-name]')) el.textContent = gameMode() ? 'score' : 'gear score';
    const counts = {};
    for (const r of evald.results) counts[r.verdict] = (counts[r.verdict] || 0) + 1;
    $('#gs-summary').innerHTML = Object.keys(VERDICT_LABEL)
      .map((v) => `<button class="vd ${v}" data-v="${v}">${VERDICT_LABEL[v]} <b>${counts[v] || 0}</b></button>`)
      .join('');
    const list = filtered();
    $('#gs-count').textContent = `${list.length} items`;
    $('#gs-rows').innerHTML =
      list
        .slice(0, shown)
        .map((r) => {
          const it = r.item;
          const best = (r.heroFit ? [r.heroFit] : r.best)
            .filter((b) => b.delta > 0 || b.code === it.equipped)
            .map((b) => `<div class="clickable" data-hero="${esc(b.code)}">${portrait(b.code)} ${esc(nameOf(b.code))} <small class="${b.delta > gs.rules.upgradeMargin ? 'up' : 'hint'}">${b.delta > 0 ? '+' + b.delta : 'current'}</small>${tierMark(b)}</div>`)
            .join('') || '<span class="hint">no upgrade</span>';
          return `<tr>
            <td><b>${esc(it.gear)}</b> · ${esc(setLabel(it.set))}${it.source === 'screen' ? ' <span class="src other" title="Read from the game screen">screen</span>' : ''}<div class="hint">${esc(it.rank)} lv${it.level} +${it.enhance}${it.locked ? ' 🔒' : ''}</div>
              <div class="hint">Main: ${fmtSub(it.main)}</div>${it.equipped ? `<div class="hint">on ${portrait(it.equipped)} ${esc(nameOf(it.equipped))}</div>` : ''}</td>
            <td class="small">${it.subs.map(fmtSub).join('<br>')}</td>
            <td><b>${SC(r)}</b>${r.reforgedWss !== r.wss ? `<div class="hint">→ ${SCref(r)} reforged</div>` : ''}${r.potential.rollsLeft ? `<div class="hint">~${SC15(r.potential.expected)} at +15</div>` : ''}</td>
            <td class="small">${best}</td>
            <td><span class="vd ${r.verdict}">${VERDICT_LABEL[r.verdict]}</span><div class="hint">${esc(r.reason)}</div></td></tr>`;
        })
        .join('') || `<tr><td colspan="5" class="hint">${gs.items.length ? 'No items match.' : 'Import gear.txt to start.'}</td></tr>`;
    const cards = view() === 'cards' || view() === 'heroes';
    $('#gs-table').classList.toggle('hidden', cards);
    $('#gs-browse').classList.toggle('hidden', !cards);
    $('#gs-cards').classList.toggle('hidden', view() !== 'cards');
    $('#gs-heroview').classList.toggle('hidden', view() !== 'heroes');
    if (view() === 'heroes') $('#gs-heroview').innerHTML = heroRows();
    if (cards) {
      if (view() === 'cards') $('#gs-cards').innerHTML = list.slice(0, shown).map(tile).join('') || `<p class="hint">${gs.items.length ? 'No items match.' : 'Import gear.txt to start.'}</p>`;
      const sel = selected && evald.results.find((r) => r.item.id === selected);
      const selR = sel && (list.find((r) => r.item.id === selected) || sel);
      $('#gs-detail').classList.toggle('hidden', !selR);
      $('#gs-browse').classList.toggle('has-detail', !!selR);
      $('#gs-detail').className = `gear-detail${selR ? '' : ' hidden'} ${selR ? rankCls(selR.item.rank) : ''}`;
      $('#gs-detail').innerHTML = selR ? detail(selR) : '';
    }
    $('#gs-more').classList.toggle('hidden', list.length <= shown);
    const sets = [...new Set(gs.items.map((i) => i.set).filter(Boolean))].sort();
    const fs = $('#f-set');
    if (fs.options.length - 1 !== sets.length) fs.innerHTML = '<option value="">All sets</option>' + sets.map((s) => `<option value="${esc(s)}">${esc(setLabel(s))}</option>`).join('');
    const withGear = evald.profiles.map((p) => p.code);
    $('#gs-heroes').innerHTML = withGear.map((c) => `<option value="${esc(nameOf(c))}"></option>`).join('');
    renderProfile();
    renderMoves();
    renderPresets();
    renderDesigns();
    renderPriority();
    renderSkip();
    if (window.GearBoard) window.GearBoard.render();
    if (tabShowing('upgrades')) renderUpTab();
    else upStale = true;
  }
  $('#gs-summary').addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    $('#f-verdict').value = $('#f-verdict').value === b.dataset.v ? '' : b.dataset.v;
    render();
  });
  $('#gs-heroview').addEventListener('click', (e) => {
    const t = e.target.closest('[data-item]');
    if (!t) return;
    simSeed = 1;
    selected = selected === t.dataset.item ? null : t.dataset.item;
    render();
    if (selected && innerWidth < 1100) revealTab($('#gs-detail')).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('#gs-cards').addEventListener('click', (e) => {
    const t = e.target.closest('[data-item]');
    if (!t) return;
    simSeed = 1;
    selected = selected === t.dataset.item ? null : t.dataset.item;
    render();
    if (selected && innerWidth < 1100) revealTab($('#gs-detail')).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('#f-view').addEventListener('change', () => {
    try {
      localStorage.setItem(VIEW_KEY, view());
    } catch (_) { /* fine */ }
  });
  ['#f-verdict', '#f-gear', '#f-set', '#f-eq', '#f-sort', '#f-hero', '#f-view'].forEach((s) =>
    $(s).addEventListener('input', () => {
      shown = 150;
      render();
    }),
  );
  $('#gs-more').addEventListener('click', () => {
    shown += 150;
    render();
  });
  $('#f-gear').innerHTML = '<option value="">All slots</option>' + G.GEAR_SLOTS.map((g) => `<option>${g}</option>`).join('');

  // ------------------------------------------------------------ hero profile
  function renderProfile() {
    const q = $('#hp-hero').value.trim();
    const hero = q ? HEROES.find((h) => R.normName(h.name) === R.normName(q)) : null;
    const box = $('#hp-out');
    if (!hero) {
      box.innerHTML = '';
      return;
    }
    const p = S.heroProfile(hero.code, hero.role, gs.items.filter((i) => i.equipped === hero.code), gs.overrides[hero.code]);
    box.innerHTML = `<div class="hint">${esc(R.ROLE_LABEL[hero.role] || hero.role)} · sets: ${p.sets.map(setLabel).join(', ') || '—'} · mains: ${Object.entries(p.mains).map(([g, t]) => `${g} ${S.STATS[t]}`).join(', ') || '—'}</div>
      <div class="weights">${Object.keys(S.WSS_WEIGHT)
        .map((t) => `<label class="wrow"><span style="width:44px">${S.STATS[t]}</span><input type="range" min="0" max="1" step="0.05" data-t="${t}" value="${p.weights[t]}" /><span>${p.weights[t].toFixed(2)}</span><small class="hint" style="width:110px">${esc(p.sources[t])}</small></label>`)
        .join('')}</div>
      <div class="btn-row"><button class="btn" id="hp-reset">Reset to automatic</button></div>`;
    box.dataset.code = hero.code;
  }
  $('#hp-hero').addEventListener('input', renderProfile);
  $('#hp-out').addEventListener('change', (e) => {
    const t = e.target.dataset.t;
    if (!t) return;
    const code = $('#hp-out').dataset.code;
    gs.overrides[code] = { ...(gs.overrides[code] || {}), [t]: Number(e.target.value) };
    save();
    recompute();
    render();
  });
  $('#hp-out').addEventListener('click', (e) => {
    if (e.target.id !== 'hp-reset') return;
    delete gs.overrides[$('#hp-out').dataset.code];
    save();
    recompute();
    render();
  });

  // -------------------------------------------------------------- shop check
  const statOpts = (extra = '') => extra + Object.entries(S.STATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('#b-gear').innerHTML = G.GEAR_SLOTS.map((g) => `<option>${g}</option>`).join('');
  $('#b-set').innerHTML = Object.entries(G.SETS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('');
  $('#b-main').innerHTML = statOpts();
  $('#b-subs').innerHTML = [1, 2, 3, 4]
    .map((i) => `<label>Sub ${i} <select data-sub="${i}">${statOpts('<option value="">—</option>')}</select></label><label>Value <input type="number" data-subv="${i}" /></label>`)
    .join('');
  $('#b-check').addEventListener('click', () => {
    const subs = [1, 2, 3, 4]
      .map((i) => ({ type: document.querySelector(`[data-sub="${i}"]`).value, value: Number(document.querySelector(`[data-subv="${i}"]`).value) || 0 }))
      .filter((s) => s.type && s.value);
    const it = { id: 'shop', gear: $('#b-gear').value, set: $('#b-set').value, rank: $('#b-rank').value, level: Number($('#b-level').value) || 85, enhance: Number($('#b-enh').value) || 0, main: { type: $('#b-main').value, value: 0 }, subs, equipped: null };
    const tgt = Number($('#b-target') && $('#b-target').value) || gs.rules.keepWss;
    const ea = GC ? GC.enhanceAssist(it, { targetWss: tgt, rules: gs.rules, runs: 800 }) : null;
    const eaHtml = ea
      ? `<div class="ins ${ea.recommendation === 'keep_rolling' || ea.recommendation === 'done' ? 'good' : ea.recommendation === 'caution' ? 'warn' : 'bad'}">
          <b>Enhance Assist:</b> ${esc(ea.reason)}
          <div class="hint">Pre-reforge score <b>${ea.nowWss}</b> (Equipment Score <b>${ea.nowGame}</b>)${Number(it.level) === 85 ? ` · lv90 projection <b>${ea.projected90.mid}</b> pre-reforge / <b>${S.gameAt15(ea.projected90.mid)}</b> Eq. Score` : ''} · +15 target ${ea.targetWss}+: <b>${ea.chancePreReforge}%</b> pre-reforge${Number(it.level) === 85 ? ` (<b>${ea.chanceAfterReforge}%</b> after reforge)` : ''}</div>
          <div class="hint"><b>Synergy:</b> ${esc(ea.coherence.summary)}</div>
          ${ea.nextRoll ? `<div class="hint">Next +${ea.nextRoll.at} roll (${esc(S.STATS[ea.nextRoll.stat] || ea.nextRoll.stat)}): low (+${ea.nextRoll.low.add}, score ${ea.nextRoll.low.wss}) → <b>${ea.nextRoll.low.chancePreReforge}%</b> · avg (+${ea.nextRoll.avg.add}, score ${ea.nextRoll.avg.wss}) → <b>${ea.nextRoll.avg.chancePreReforge}%</b> · high (+${ea.nextRoll.high.add}, score ${ea.nextRoll.high.wss}) → <b>${ea.nextRoll.high.chancePreReforge}%</b></div>` : ''}
        </div>`
      : '';
    if (!evald.profiles.length) {
      $('#b-out').innerHTML = `${eaHtml}<p class="hint">Import a gear file to also check upgrades and Gear Owner Finder against your heroes.</p>`;
      return;
    }
    const byHero = new Map();
    for (const i of gs.items) if (i.equipped) {
      if (!byHero.has(i.equipped)) byHero.set(i.equipped, {});
      byHero.get(i.equipped)[i.gear] = i;
    }
    const r = S.evaluate(it, evald.profiles, byHero, gs.rules);
    const worth = r.best[0] && r.best[0].delta > gs.rules.upgradeMargin;
    const poolHeroes = evald.profiles.map((p) => byCode.get(p.code)).filter(Boolean);
    const owners = GC
      ? GC.ownerFinder(it, poolHeroes, {
          baseOf: (c) => BASE[c],
          targetOf: (c) => (gs.targets && gs.targets[c]) || null,
          wearingOf: (c) => wearing(c),
          profiles: evald.profiles,
          limit: 6,
        })
      : [];
    const ownerHtml = owners.length
      ? `<div class="gd-block"><b>Gear Owner Finder</b> <span class="hint">(who could use it &amp; remaining stat budget)</span>${owners
          .map((o) => `<div class="of-row"><span class="clickable" data-hero="${esc(o.code)}">${portrait(o.code)} <b>${esc(nameOf(o.code))}</b></span>${o.setMatch ? ' <span class="src notes">set match</span>' : ''}${o.delta > 0 ? ` <small class="up">+${o.delta}</small>` : ''} <span class="hint">${esc(o.source)}</span>${o.lines.map((l) => `<div class="hint small">${esc(l)}</div>`).join('')}</div>`)
          .join('')}</div>`
      : '';
    $('#b-out').innerHTML = `${eaHtml}<div class="ins ${worth || r.verdict === 'enhance' ? 'good' : 'warn'}"><b>${worth ? 'Worth buying' : r.verdict === 'enhance' ? 'Maybe: good start, needs enhancing' : 'Probably skip'}</b> · ${SCN().toLowerCase()} ${SC(r)}${r.potential.rollsLeft ? ` (≈${SC15(r.potential.expected)} at +15)` : ''}
      <div>${r.best.filter((b) => b.delta > 0).map((b) => `${portrait(b.code)} ${esc(nameOf(b.code))} +${b.delta}`).join(' · ') || 'Not an upgrade for any hero right now.'}</div></div>${ownerHtml}`;
  });


  // ---- moving gear between heroes, gear presets, designs seen (DEVLOG #79) -------------------------------------
  const B = window.E7GearBuild;
  const RAW_BASE = (() => {
    const snap = ((window.RTASources && window.RTASources.fribbelsSnapshot) || {}).stats || {};
    try {
      const main = JSON.parse(localStorage.getItem(MAIN_KEY) || 'null');
      return { ...snap, ...((main && main.fribbelsData && main.fribbelsData.stats) || {}) };
    } catch (_) {
      return snap;
    }
  })();
  // With an Aria Importer file (DEVLOG #153) a hero's base also carries its artifact, exclusive equipment and imprint
  // (E7GearBuild.withExtras), so every number on this page (stats, Auto-gear, the roster board) includes them. Two
  // copies of a hero: the copy that wears the most gear (as `wearing`).
  let extraFor = { units: null, by: {} };
  function unitOf(code) {
    const units = gs.units || {};
    if (extraFor.units !== units || extraFor.items !== gs.items) {
      const worn = {};
      for (const x of gs.items) if (x.unit) worn[x.unit] = (worn[x.unit] || 0) + 1;
      const by = {};
      for (const [id, u] of Object.entries(units)) {
        if (!u || !u.code) continue;
        const was = by[u.code];
        const key = (worn[id] || 0) * 100 + (Number(u.imprint) || 0);
        if (!was || key > was.key) by[u.code] = { key, u };
      }
      extraFor = { units, items: gs.items, by, cache: {} };
    }
    return extraFor.by[code] ? extraFor.by[code].u : null;
  }
  const BASE = new Proxy(RAW_BASE, {
    get(t, code) {
      const b = t[code];
      if (!b || typeof code !== 'string') return b;
      const u = unitOf(code);
      if (!u) return b;
      return extraFor.cache[code] || (extraFor.cache[code] = B.withExtras(b, u));
    },
  });
  const codeOfName = (q) => {
    const h = q && HEROES.find((x) => R.normName(x.name) === R.normName(q));
    return h ? h.code : null;
  };
  const itemsById = () => new Map([...gs.items, ...gs.scanned].map((x) => [x.id, x]));
  /** What a hero wears now (from gear.txt). */
  // what a hero wears now: the game's hero screen (DEVLOG #84) when it was seen after the gear.txt import, else gear.txt
  const seenNow = (code) => {
    const sn = gs.heroSeen && gs.heroSeen[code];
    const imp = gs.importedAt ? Date.parse(gs.importedAt) : 0;
    return sn && sn.at > imp ? sn : null;
  };
  const wearing = (code) => {
    const sn = seenNow(code);
    if (!sn) {
      const all = gs.items.filter((x) => x.equipped === code);
      // two copies of one hero (DEVLOG #95): one copy's items, the copy with the most (then the best) gear
      const units = [...new Set(all.map((x) => x.unit).filter(Boolean))];
      if (units.length < 2) return all;
      const of = (u) => all.filter((x) => x.unit === u);
      const worth = (l) => l.length * 1000 + l.reduce((a, x) => a + S.wss(x.subs), 0);
      return of(units.sort((a, b) => worth(of(b)) - worth(of(a)))[0]);
    }
    const byId = itemsById();
    return sn.slots.map((sl) => sl.itemId && byId.get(sl.itemId)).filter(Boolean);
  };
  /** The hero's real stats from the game (artifact, exclusive equipment … included), or null. */
  const realStats = (code) => {
    const sn = gs.heroSeen && gs.heroSeen[code];
    return sn && sn.stats ? { atk: sn.stats.atk, hp: sn.stats.hp, def: sn.stats.def, spd: sn.stats.spd, chc: sn.stats.chc, chd: sn.stats.chd, eff: sn.stats.eff, efr: sn.stats.efr } : null;
  };
  /** Real stats as the start: real now, and real + (estimated change) for other items. */
  function statsPair(code, nowItems, otherItems) {
    const e0 = B.heroStats(BASE[code], nowItems);
    const e1 = B.heroStats(BASE[code], otherItems);
    const real = realStats(code);
    if (!real || !e0 || !e1) return { a: e0, b: e1, real: false };
    const b = { sets: e1.sets };
    for (const k of B.KEYS) b[k] = Math.round((real[k] + e1[k] - e0[k]) * 10) / 10;
    b.chc = Math.min(100, b.chc); // the game's caps
    b.chd = Math.min(350, b.chd);
    return { a: { ...real, sets: e0.sets }, b, real: true };
  }
  const itemLabel = (it) => `${it.name && it.name.length > 2 ? it.name : `${setLabel(it.set) || '?'} ${it.gear}`} · ${STAT_NAME[it.main.type] || it.main.type} ${val(it.main)} · +${it.enhance}`;
  const STAT_ROWS = [['atk', 'Attack', ''], ['hp', 'Health', ''], ['def', 'Defense', ''], ['spd', 'Speed', ''], ['chc', 'Crit Chance', '%'], ['chd', 'Crit Damage', '%'], ['eff', 'Effectiveness', '%'], ['efr', 'Effect Resistance', '%']];
  function cmpTable(a, b, labels = ['now', 'with it'], real = false) {
    if (!a || !b) return '<p class="hint">No base stats for this hero.</p>';
    return `<table class="cmp"><tr><td></td><td class="hint">${labels[0]}</td><td class="hint">${labels[1]}</td><td></td></tr>${STAT_ROWS.map(([k, n, u]) => {
      const d = b[k] - a[k];
      return `<tr><td>${n}</td><td>${a[k]}${u}</td><td><b>${b[k]}${u}</b></td><td class="${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d ? `${d > 0 ? '+' : ''}${d}${u}` : '—'}</td></tr>`;
    }).join('')}</table><div class="hint">Sets: ${b.sets.map((x) => `${setLabel(x.set)}${x.full > 1 ? ` ×${x.full}` : ''}`).join(' + ') || 'none complete'}${a.sets.map((x) => x.set + x.full).join() !== b.sets.map((x) => x.set + x.full).join() ? ` (now: ${a.sets.map((x) => setLabel(x.set)).join(' + ') || 'none'})` : ''} · ${real ? "from the hero's real stats (seen in the game) + the change the items make" : 'without artifact and exclusive equipment'}</div>`;
  }
  const profileOf = (code) => evald.profiles.find((p) => p.code === code) || S.heroProfile(code, (byCode.get(code) || {}).role, wearing(code), gs.overrides[code], (tiersMap() || {})[code]);
  /** The best spare item (worn by nobody) of this slot for a hero. */
  function bestSpare(code, gear, exclude) {
    const p = profileOf(code);
    return [...gs.items.filter((x) => !x.equipped), ...gs.scanned.filter((x) => !x.worn)]
      .filter((x) => x.gear === gear && x.id !== exclude)
      .map((x) => ({ x, f: S.fit(x, p) }))
      .sort((a, b) => b.f - a.f)[0];
  }
  let tryHero = null;
  function tryOnBlock(r) {
    const it = r.item;
    const heroes = evald.profiles.map((p) => p.code);
    if (!tryHero && r.best[0]) tryHero = r.best[0].code;
    const code = tryHero;
    const head = `<div class="gd-block tryon"><b>Try it on a hero</b><div class="btn-row"><input data-try="hero" list="gs-allheroes" placeholder="Hero" value="${esc(code ? nameOf(code) : '')}" autocomplete="off" />${heroes.length || Object.keys(gs.heroSeen || {}).length ? '' : '<span class="hint">import gear.txt, or open a hero\'s equipment screen in the game, to know what your heroes wear now</span>'}</div>`;
    if (!code || !BASE[code]) return head + (code ? '<p class="hint">No base stats for this hero.</p>' : '') + '</div>';
    if (it.equipped === code) return head + `<p class="hint">${esc(nameOf(code))} already wears it.</p></div>`;
    const now = wearing(code);
    const pr = statsPair(code, now, B.withItem(now, it));
    // the game showed an item in this slot that the app doesn't know: the change counts the slot as empty (DEVLOG #84)
    const sn = seenNow(code);
    const unknownSlot = sn && sn.slots.some((sl) => sl.gear === it.gear && !sl.itemId);
    const a = pr.a;
    const b = pr.b;
    let loser = '';
    let rep = null;
    if (it.equipped && BASE[it.equipped]) {
      const theirs = wearing(it.equipped);
      const lp = statsPair(it.equipped, theirs, theirs.filter((x) => x.id !== it.id));
      const la = lp.a;
      const lb = lp.b;
      rep = bestSpare(it.equipped, it.gear, it.id);
      const lc = rep ? statsPair(it.equipped, theirs, B.withItem(theirs, rep.x)).b : null;
      loser = `<div class="loses"><b>${esc(nameOf(it.equipped))}</b> would lose it: speed ${la.spd} → ${lb.spd}, attack ${la.atk} → ${lb.atk}, health ${la.hp} → ${lb.hp}.${rep ? ` Best spare ${esc(it.gear.toLowerCase())} for them: <b>${esc(itemLabel(rep.x))}</b> (speed ${lc.spd}, attack ${lc.atk}).` : ''}</div>`;
    } else if (it.worn) loser = '<div class="loses">One of your heroes wears it now (the screen doesn\'t say who): they would lose it.</div>';
    const planned = gs.moves.some((m) => m.item === it.id && m.to === code && !m.done);
    return `${head}${cmpTable(a, b, ['now', 'with it'], pr.real)}${unknownSlot ? `<div class="loses warn">The ${esc(it.gear.toLowerCase())} ${esc(nameOf(code))} wears now is not known to the app yet (open it once in the inventory): the change above counts that slot as empty, so it is too high.</div>` : ''}${loser}<div class="btn-row">${planned ? '<span class="hint">✓ planned (see "Moves to make in the game")</span>' : `<button class="btn primary" data-act="plan">Plan this move</button>${rep ? '<button class="btn" data-act="plan2">Plan both moves</button>' : ''}`}</div></div>`;
  }
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function planMove(itemId, from, to) {
    if (gs.moves.some((m) => m.item === itemId && m.to === to && !m.done)) return;
    gs.moves.push({ id: newId(), item: itemId, from: from || null, to, done: false, at: Date.now() });
  }
  $('#gs-detail').addEventListener('change', (e) => {
    if (e.target.dataset.try !== 'hero') return;
    tryHero = codeOfName(e.target.value);
    render();
  });
  $('#gs-detail').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a || !selected || !['plan', 'plan2'].includes(a.dataset.act) || !tryHero) return;
    const it = itemsById().get(selected);
    if (!it) return;
    planMove(it.id, it.equipped || (it.worn ? '?' : null), tryHero);
    if (a.dataset.act === 'plan2' && it.equipped) {
      const rep = bestSpare(it.equipped, it.gear, it.id);
      if (rep) planMove(rep.x.id, null, it.equipped);
    }
    save();
    render();
  });
  function renderMoves() {
    const byId = itemsById();
    const list = gs.moves;
    $('#gs-moves-card').classList.toggle('hidden', !list.length);
    const who = (c) => (c === '?' ? 'a hero' : c ? esc(nameOf(c)) : 'inventory');
    $('#gs-moves').innerHTML = list
      .map((m) => {
        const it = byId.get(m.item);
        return `<li class="${m.done ? 'done' : ''}"><label><input type="checkbox" data-move="${esc(m.id)}"${m.done ? ' checked' : ''} /> ${it ? esc(itemLabel(it)) : '(item no longer in your gear)'}: ${who(m.from)} → <b>${who(m.to)}</b></label> <button class="btn link" data-move-del="${esc(m.id)}" title="Remove">✕</button></li>`;
      })
      .join('');
  }
  $('#gs-moves').addEventListener('change', (e) => {
    const m = gs.moves.find((x) => x.id === e.target.dataset.move);
    if (!m) return;
    m.done = e.target.checked;
    save();
    renderMoves();
  });
  $('#gs-moves').addEventListener('click', (e) => {
    const id = e.target.dataset && e.target.dataset.moveDel;
    if (!id) return;
    gs.moves = gs.moves.filter((x) => x.id !== id);
    save();
    renderMoves();
  });
  $('#gs-moves-clear').addEventListener('click', () => {
    gs.moves = gs.moves.filter((x) => !x.done);
    save();
    renderMoves();
  });

  // presets
  let psTab = 'now';
  function presetItems(p) {
    const byId = itemsById();
    return B.SLOTS.map((g) => (p.items[g] ? byId.get(p.items[g]) : null)).filter(Boolean);
  }
  function renderPresets() {
    const code = codeOfName($('#ps-hero').value.trim());
    const box = $('#ps-out');
    if (!code) {
      box.innerHTML = '<p class="hint">Type a hero to see what they wear now and to make presets.</p>';
      return;
    }
    const mine = gs.presets.filter((p) => p.hero === code);
    if (psTab !== 'now' && !mine.some((p) => p.id === psTab)) psTab = 'now';
    const tabs = `<div class="ps-tabs"><button class="${psTab === 'now' ? 'on' : ''}" data-ps-tab="now">${seenNow(code) ? 'Now (seen in the game)' : 'Now (gear.txt)'}</button>${mine.map((p) => `<button class="${psTab === p.id ? 'on' : ''}" data-ps-tab="${esc(p.id)}">${esc(p.name)}</button>`).join('')}<button data-ps-act="new">+ New preset</button><button data-pr-toggle="${esc(code)}" class="${gs.priority.includes(code) ? 'on' : ''}" title="Suggestions only think of the heroes you are gearing">${gs.priority.includes(code) ? '★ gearing this hero' : '☆ gear this hero'}</button><button data-sk-toggle="${esc(code)}" class="${gs.skip.includes(code) ? 'on' : ''}" title="Never suggest gear for this hero">${gs.skip.includes(code) ? '⊘ left out' : "⊘ don't gear"}</button></div>`;
    const now = wearing(code);
    const base = BASE[code];
    const sNow = B.heroStats(base, now);
    const byId = itemsById();
    if (psTab === 'now') {
      const real = realStats(code);
      const when = real ? new Date(gs.heroSeen[code].at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      box.innerHTML = `${tabs}${heroBoard(code, now, real || sNow, real ? `as the game showed them ${when}` : sNow ? 'worked out from the items (no artifact / exclusive equipment)' : '')}${seenNow(code) && now.length < seenNow(code).slots.length ? `<p class="hint">${seenNow(code).slots.length - now.length} of the items on this hero are not known to the app yet: open them once in the inventory (or read the inventory in the Full format).</p>` : ''}${now.length ? '' : '<p class="hint">Nothing known for this hero yet: open their equipment screen in the game, or import gear.txt.</p>'}`;
      return;
    }
    const p = mine.find((x) => x.id === psTab);
    const items = presetItems(p);
    const sP = B.heroStats(base, items);
    const prof = profileOf(code);
    const clash = B.conflicts(gs.presets, p).map((c) => `${esc(itemLabel(byId.get(c.item) || { main: {}, subs: [] }))} is also in ${esc(nameOf(c.preset.hero))} · ${esc(c.preset.name)}`);
    const worn = items.filter((it) => it.equipped && it.equipped !== code).map((it) => `${esc(itemLabel(it))}: ${esc(nameOf(it.equipped))} wears it now`);
    const slotSel = (g) => {
      const cur = p.items[g];
      const opts = [...gs.items, ...gs.scanned]
        .filter((x) => x.gear === g)
        .map((x) => ({ x, f: S.fit(x, prof) }))
        .sort((a, b) => b.f - a.f)
        .slice(0, 60);
      if (cur && !opts.some((o) => o.x.id === cur) && byId.get(cur)) opts.unshift({ x: byId.get(cur), f: S.fit(byId.get(cur), prof) });
      return `<select data-ps-slot="${g}"><option value="">(empty)</option>${opts.map((o) => `<option value="${esc(o.x.id)}"${o.x.id === cur ? ' selected' : ''}>${esc(itemLabel(o.x))}${o.x.equipped ? ` · on ${esc(nameOf(o.x.equipped))}` : ''}</option>`).join('')}</select>`;
    };
    box.innerHTML = `${tabs}<div class="ps-slots">${B.SLOTS.map((g) => {
      const it = p.items[g] && byId.get(p.items[g]);
      return `<div class="ps-slot${clash.length && it && B.conflicts(gs.presets, p).some((c) => c.item === it.id) ? ' warn' : ''}">${it ? iconBox(it) : '<div class="gt-icon ps-empty"></div>'}<div class="hint">${esc(g)}</div>${slotSel(g)}</div>`;
    }).join('')}</div>
      ${(() => { const pp = statsPair(code, now, items); return pp.a && pp.b ? cmpTable(pp.a, pp.b, ['now', 'this preset'], pp.real) : sP ? statLine(sP) : '<p class="hint">No base stats for this hero.</p>'; })()}
      ${clash.length || worn.length ? `<div class="loses warn">${[...clash, ...worn].join('<br>')}</div>` : ''}
      <div class="btn-row"><button class="btn primary" data-ps-act="moves">Show the moves to wear this preset</button><button class="btn" data-ps-act="fill">Fill empty slots with the best items</button><button class="btn" data-ps-act="copy">Copy what they wear now</button><button class="btn" data-ps-act="rename">Rename</button><button class="btn danger" data-ps-act="delete">Delete</button></div>`;
  }
  /**
   * A hero's gear laid out like the game's equipment screen (DEVLOG #90): the hero's picture with the stats and the
   * set bonuses on the left, the six items in two columns (weapon / helmet / armor, necklace / ring / boots), each with
   * its main stat and substats. A click on an item opens it below.
   */
  const SET_SIZE = { HealthSet: 2, DefenseSet: 2, CriticalSet: 2, HitSet: 2, ResistSet: 2, UnitySet: 2, ImmunitySet: 2, PenetrationSet: 2, ProtectionSet: 2, TorrentSet: 2, PursuitSet: 2, FervorSet: 2 }; // Weakening (DEVLOG #132) and Warfare (#135) are 4-piece sets
  function heroBoard(code, items, stats, statsNote) {
    const bySlot = (g) => items.find((x) => x.gear === g);
    const counts = {};
    for (const it of items) if (it.set) counts[it.set] = (counts[it.set] || 0) + 1;
    const sets = Object.entries(counts).map(([st, n]) => ({ st, n, need: SET_SIZE[st] || 4 }));
    const slot = (g) => {
      const it = bySlot(g);
      if (!it) return `<div class="hb-slot empty"><div class="gt-icon ps-empty"></div><div><div class="hint">${esc(g)}</div><div class="hint">empty / not known</div></div></div>`;
      return `<button class="hb-slot" data-item="${esc(it.id)}" title="${esc(itemLabel(it))}">${iconBox(it)}<div class="hb-txt"><div class="hb-main">${STAT_ICON[it.main.type] || ''} ${esc(STAT_NAME[it.main.type] || it.main.type)} <b>${esc(val(it.main))}</b></div>${(it.subs || []).map((x) => `<div class="hb-sub">${esc(STAT_NAME[x.type] || x.type)} <b>${esc(val(x))}</b>${x.rolls > 1 ? `<sup>${x.rolls}</sup>` : ''}</div>`).join('')}<div class="hint">${esc(setLabel(it.set) || '')}${it.set && it.setFrom ? ' (gear.txt)' : ''}</div></div></button>`;
    };
    const wide = R.WIDE_PORTRAIT_URL ? R.WIDE_PORTRAIT_URL(code + '_l') : '';
    return `<div class="hboard">
      <div class="hb-hero"><div class="hb-art">${wide ? `<img alt="" loading="lazy" src="${esc(wide)}" onerror="this.remove()" />` : ''}<div class="hb-name">${esc(nameOf(code))}</div></div>
        ${stats ? `<div class="hb-stats">${STAT_ROWS.map(([k, n, u]) => `<div><span>${n}</span><b>${stats[k] !== undefined && stats[k] !== null ? stats[k] + u : '–'}</b></div>`).join('')}</div><p class="hint">${esc(statsNote)}</p>` : '<p class="hint">No base stats for this hero.</p>'}
        <div class="hb-sets">${sets.length ? sets.map((x) => `<span class="${x.n >= x.need ? 'on' : ''}" title="${x.n} of ${x.need} pieces">${setBadge(x.st)} ${esc(setLabel(x.st))} ${x.n}/${x.need}</span>`).join('') : '<span class="hint">No set</span>'}</div>
      </div>
      <div class="hb-gear"><div class="hb-col">${['Weapon', 'Helmet', 'Armor'].map(slot).join('')}</div><div class="hb-col">${['Necklace', 'Ring', 'Boots'].map(slot).join('')}</div></div>
    </div>`;
  }
  const statLine = (s) => `<div class="stats8">${STAT_ROWS.map(([k, n, u]) => `<span>${n} <b>${s[k]}${u}</b></span>`).join('')}</div>`;
  $('#ps-hero').addEventListener('input', () => {
    psTab = 'now';
    renderPresets();
  });
  $('#ps-out').addEventListener('change', (e) => {
    const g = e.target.dataset.psSlot;
    const p = gs.presets.find((x) => x.id === psTab);
    if (!g || !p) return;
    if (e.target.value) p.items[g] = e.target.value;
    else delete p.items[g];
    save();
    renderPresets();
  });
  $('#ps-out').addEventListener('click', async (e) => {
    const t = e.target.closest('[data-ps-tab],[data-ps-act]');
    if (!t) return;
    const code = codeOfName($('#ps-hero').value.trim());
    if (!code) return;
    if (t.dataset.psTab) {
      psTab = t.dataset.psTab;
      return renderPresets();
    }
    const act = t.dataset.psAct;
    const p = gs.presets.find((x) => x.id === psTab);
    const ask = (q, d) => window.E7Ask(q, d); // (prompt() does nothing in the desktop app: js/ask.js)
    if (act === 'new') {
      const name = await ask('Name of the preset?', `${nameOf(code)} preset ${gs.presets.filter((x) => x.hero === code).length + 1}`);
      if (!name || !name.trim()) return;
      const np = { id: newId(), hero: code, name: name.trim(), items: {} };
      for (const it of wearing(code)) np.items[it.gear] = it.id;
      gs.presets.push(np);
      psTab = np.id;
    } else if (!p) return;
    else if (act === 'rename') {
      const name = await ask('New name?', p.name);
      if (!name || !name.trim()) return;
      p.name = name.trim();
    } else if (act === 'delete') {
      if (!confirm(`Delete the preset "${p.name}"?`)) return;
      gs.presets = gs.presets.filter((x) => x.id !== p.id);
      psTab = 'now';
    } else if (act === 'copy') {
      p.items = {};
      for (const it of wearing(code)) p.items[it.gear] = it.id;
    } else if (act === 'fill') {
      const prof = profileOf(code);
      const used = new Set(gs.presets.filter((x) => x.id !== p.id).flatMap((x) => Object.values(x.items)));
      for (const g of B.SLOTS) {
        if (p.items[g]) continue;
        const best = [...gs.items, ...gs.scanned].filter((x) => x.gear === g && !used.has(x.id) && (!x.equipped || x.equipped === code)).sort((a, b) => S.fit(b, prof) - S.fit(a, prof))[0];
        if (best) p.items[g] = best.id;
      }
    } else if (act === 'moves') {
      const byId = itemsById();
      const wanted = {};
      for (const g of B.SLOTS) if (p.items[g] && byId.get(p.items[g])) wanted[g] = byId.get(p.items[g]);
      const moves = B.movesFor(code, wanted, (it) => it.equipped || (it.worn ? '?' : null));
      for (const m of moves) planMove(m.item.id, m.from, m.to);
      save();
      render();
      revealTab($('#gs-moves-card')).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    save();
    renderPresets();
  });

  // designs seen (localStorage 'e7-gear-arts', pictures 'art:<id>' in IndexedDB 'e7-gear-pics')
  const ARTS_KEY = 'e7-gear-arts';
  const loadArts = () => {
    try {
      return JSON.parse(localStorage.getItem(ARTS_KEY) || '[]') || [];
    } catch (_) {
      return [];
    }
  };
  function renderDesigns() {
    const arts = loadArts();
    $('#gs-designs-count').textContent = arts.length ? `(${arts.length}, ${arts.filter((a) => a.name).length} with a name)` : '(none yet)';
    if (!$('#gs-designs-box').open) return;
    const count = new Map();
    for (const it of gs.scanned) if (it.art) count.set(it.art, (count.get(it.art) || 0) + 1);
    $('#gs-designs').innerHTML = arts
      .slice()
      .sort((a, b) => (count.get(b.id) || 0) - (count.get(a.id) || 0) || (b.n || 0) - (a.n || 0))
      .map((a) => {
        const pic = pics.get('art:' + a.id);
        return `<div class="design">${pic ? `<img alt="" src="${pic.icon}" />` : '<div class="gt-icon"></div>'}<input data-art="${esc(a.id)}" value="${esc(a.name || '')}" placeholder="name?" /><div class="hint">${esc(a.gear || '?')} · ${count.get(a.id) || 0} item${count.get(a.id) === 1 ? '' : 's'}</div></div>`;
      })
      .join('') || '<p class="hint">Nothing seen yet.</p>';
  }
  $('#gs-designs-box').addEventListener('toggle', renderDesigns);
  $('#gs-designs').addEventListener('change', (e) => {
    const id = e.target.dataset.art;
    if (!id) return;
    const arts = loadArts();
    const a = arts.find((x) => x.id === id);
    if (!a) return;
    a.name = e.target.value.trim();
    a.named = !!a.name;
    // one design = one name (DEVLOG #85): typing the name of another design of this slot joins the two
    const merged = window.E7GearArts ? window.E7GearArts.mergeByName(arts) : { list: arts, into: {} };
    try {
      localStorage.setItem(ARTS_KEY, JSON.stringify(merged.list));
    } catch (_) { /* full */ }
    for (const it of gs.scanned) if (it.art && merged.into[it.art]) it.art = merged.into[it.art];
    // the items of this design take the name (unless you typed one for the item itself)
    for (const it of gs.scanned) if (it.art === id && !it.nameTyped) it.name = a.name;
    indexDesigns();
    save();
    recompute();
    render();
  });
  // ---- item upgrades: a separate part (DEVLOG #80) ---------------------------------------------------------------
  let upCache = { ev: null, plan: null };
  function renderUpgrades() {
    if (!$('#up-box').open || !SIM) return;
    // (simulations: once per evaluation, not on every redraw)
    if (upCache.ev !== evald) upCache = { ev: evald, plan: SIM.upgradePlan(evald.results, { rules: gs.rules }) };
    const plan = upCache.plan;
    const row = (x, text) => `<button class="up-row" data-item="${esc(x.r.item.id)}">${iconBox(x.r.item)}<span><b>${esc(itemLabel(x.r.item))}</b><br><span class="hint">${text}</span></span></button>`;
    const col = (title, hint, list, fn) => `<div class="up-col"><h4>${title}</h4><p class="hint">${hint}</p>${list.length ? list.map((x) => row(x, fn(x))).join('') : '<p class="hint">Nothing right now.</p>'}</div>`;
    $('#up-out').innerHTML =
      col('Enhance next', 'Below +15, most likely to end up good (1000s of simulated tries)', plan.enhance, (x) => `${SCN().toLowerCase()} ${SC(x.r)} → usually <b>${SC15(x.out.low)}–${SC15(x.out.high)}</b> at +15 · ${Math.round(x.out.chanceKeep * 100)}% reach ${SC15(gs.rules.keepWss)}+`) +
      col(`Roll for speed${plan.speedCount > plan.speed.length ? ` (${plan.speed.length} of ${plan.speedCount})` : ''}`, `Your speed rule: below +15 with speed from ${gs.rules.speedRollEpic || '–'} on a red piece, from ${gs.rules.speedRollOther || '–'} on any other, whatever the rest looks like`, plan.speed, (x) => `speed <b>${x.out.speed.now}</b> on a ${esc(x.r.speedRoll.color)} piece, +${Number(x.r.item.enhance) || 0} · at most ${x.out.speed.max} · ${Math.round(x.out.speed.chance * 100)}% end at ${x.out.speed.keep}+${x.r.item.equipped ? ` · on ${esc(nameOf(x.r.item.equipped))}` : ''}`) +
      col('Reforge', '+15, level 85: what reforging (to level 90) adds', plan.reforge, (x) => `${SCN().toLowerCase()} ${SC(x.r)} → <b>${SCref(x.r)}</b> (+${x.gain})${x.r.item.equipped ? ` · on ${esc(nameOf(x.r.item.equipped))}` : ''}`) +
      col('Modify a substat', 'Items you keep: the weakest substat and a better one for it (an estimate with average rolls)', plan.modify, (x) => `${esc(STAT_NAME[x.sub.type] || x.sub.type)} ${esc(val(x.sub))} → <b>${esc(STAT_NAME[x.to.type] || x.to.type)} ~${esc(val(x.to))}</b> · ${SCN().toLowerCase()} about +${x.gain}`);
  }
  $('#up-box').addEventListener('toggle', renderUpgrades);
  $('#up-out').addEventListener('click', (e) => openItem(e.target.closest('[data-item]')));
  // the hero board (DEVLOG #90): a click on an item opens it below
  $('#ps-out').addEventListener('click', (e) => openItem(e.target.closest('.hb-slot[data-item]')));
  function openItem(t) {
    if (!t) return;
    selected = t.dataset.item;
    simSeed = 1;
    // make sure the item is in the list: clear the filters that would hide it
    for (const sel of ['#f-verdict', '#f-gear', '#f-set', '#f-eq', '#f-hero']) $(sel).value = '';
    $('#f-view').value = 'cards';
    render();
    revealTab($('#gs-detail')).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // ---- Farming priorities (Epic7Coach-style +15 slot-by-slot set coverage) -------------------------------------------
  function setKeyFromName(name) {
    const low = String(name || '').trim().toLowerCase();
    for (const [k, [label]] of Object.entries(G.SETS)) if (label.toLowerCase() === low || k.toLowerCase() === low) return k;
    return '';
  }
  function renderFarming() {
    const box = $('#farm-out');
    if (!box || !GC) return;
    const items = allItems();
    if (!items.length) {
      box.innerHTML = '<p class="hint">Import a gear file first to compare your +15 pieces against your heroes\' target sets.</p>';
      return;
    }
    const useMeta = !!($('#farm-meta') && $('#farm-meta').checked);
    const topBuilds = [];
    if (useMeta && window.E7Knowledge) {
      const K = window.E7Knowledge;
      for (const h of HEROES) {
        const bs = K.builds(h.code);
        if (!bs || !bs.length) continue;
        const b0 = bs[0];
        const sets = (b0.sets || []).map(setKeyFromName).filter(Boolean);
        if (sets.length) topBuilds.push({ code: h.code, picks: 100, sets, source: 'E7DaT knowledge' });
      }
    }
    const fp = GC.farmingPriorities(items, evald.profiles.map((p) => byCode.get(p.code)).filter(Boolean), {
      targetOf: (code) => {
        const t = targetOf(code);
        if (t && (t.set4 || (t.set2 && t.set2.length))) return t;
        // fall back to full sets currently worn by this hero
        const now = wearing(code);
        const st = BASE[code] && now.length ? B.heroStats(BASE[code], now) : null;
        if (!st) return null;
        const full = st.sets.filter((x) => x.full > 0);
        const set4 = (full.find((x) => B.SET_PIECES[x.set] === 4) || {}).set || '';
        const set2 = full.filter((x) => B.SET_PIECES[x.set] === 2).map((x) => x.set);
        return set4 || set2.length ? { set4, set2, byClass: true } : null;
      },
      priority: gs.priority || [],
      topBuilds: useMeta ? topBuilds : null,
      minPicks: 100,
    });
    if (!fp.sets.length) {
      box.innerHTML = '<p class="hint">No target sets yet. Add heroes to your Roster Board (Heroes tab) or tick "Also include popular RTA builds" above.</p>';
      return;
    }
    const topHunts = fp.hunts.filter((h) => h.sets.length).slice(0, 4);
    const huntLine = topHunts.length
      ? `<div class="farm-hunts"><b>Farm first:</b> ${topHunts.map((h) => `<span class="tag">${esc(h.hunt)} (${h.sets.map(setLabel).join(', ')})</span>`).join(' ')}</div>`
      : '<p class="hint">Every target set slot is covered by your +15 gear (check stat targets in the optimizer).</p>';
    const rows = fp.sets
      .slice(0, 12)
      .map((s) => {
        const slotsHtml = s.slots
          .map((sl) => `<span class="farm-slot${sl.missing ? ' short' : ' ok'}" title="${esc(sl.slot)}: ${sl.have} of ${sl.target} +15 pieces">${esc(sl.slot.slice(0, 4))} <b>${sl.have}/${sl.target}</b></span>`)
          .join('');
        const shortTxt = s.shortSlots.length ? `Short: ${s.shortSlots.map((x) => `${x.slot} (${x.have}/${x.target})`).join(', ')}` : 'All slots covered';
        return `<div class="farm-row"><div class="farm-head">${setBadge(s.set)} <b>${esc(setLabel(s.set))}</b> <span class="hint">(${esc(s.hunt)} · ${s.heroes.length} hero${s.heroes.length === 1 ? '' : 'es'} · ${s.have15} +15 pieces)</span> <span class="src notes">${esc(s.sources.join(' + '))}</span></div>
          <div class="farm-slots">${slotsHtml}</div><div class="hint small">${esc(shortTxt)}</div></div>`;
      })
      .join('');
    box.innerHTML = `${huntLine}<div class="farm-list">${rows}</div><p class="hint small">Counted from ${fp.totalPlus15} +15 pieces. Filling all six slots is step one — check stat targets in Auto-gear or the Roster Board.</p>`;
  }
  if ($('#farm-meta')) $('#farm-meta').addEventListener('change', renderFarming);

  // ---- auto-gear a hero (DEVLOG #92) -------------------------------------------------------------------------------
  const AG = window.E7GearAuto;
  const PLAN = window.E7GearPlan;
  if (AG) {
    $('#ag-goal').innerHTML = Object.entries(AG.GOALS).map(([k, g]) => `<option value="${k}">${esc(g.name)}</option>`).join('');
    const sets = (n) => Object.entries(G.SETS).filter(([, v]) => v[1] === n).map(([k, v]) => `<option value="${k}">${esc(v[0])}</option>`).join('');
    $('#ag-set4').innerHTML = `<option value="">any</option>${sets(4)}`;
    $('#ag-set2').innerHTML = `<option value="">any</option>${sets(2)}`;
  }
  let agLast = null; // { code, res, pick }
  function agPool(code, mode) {
    const all = allItems();
    const gearing = new Set(gs.priority || []);
    const skip = new Set(gs.skip || []);
    const wornBy = (it) => it.equipped || (it.wornBy && it.worn ? it.wornBy : null) || (it.worn ? '?' : null);
    return all.filter((it) => {
      const w = wornBy(it);
      if (!w || w === code) return true;
      if (mode === 'all') return true;
      // heroes you don't gear, or (with a gearing list) heroes not on it
      return mode === 'spare' && (skip.has(w) || (gearing.size && !gearing.has(w)));
    });
  }
  function agRun() {
    const code = codeOfName($('#ag-hero').value.trim());
    const out = $('#ag-out');
    if (!code) return (out.innerHTML = '<p class="hint">Type a hero first.</p>');
    const base = BASE[code];
    if (!base) return (out.innerHTML = '<p class="hint">No base stats for this hero (Fribbels data).</p>');
    const min = {};
    for (const k of ['spd', 'chc', 'chd', 'eff', 'efr', 'hp']) {
      const v = Number($('#ag-' + k).value);
      if (v > 0) min[k] = v;
    }
    const max = {};
    const spdMax = Number($('#ag-spd-max') && $('#ag-spd-max').value);
    if (spdMax > 0) max.spd = spdMax;
    const strict = !!($('#ag-strict') && $('#ag-strict').checked);
    const allowMod = !!($('#ag-mod') && $('#ag-mod').checked);
    const pool = agPool(code, $('#ag-pool').value);
    out.innerHTML = '<p class="hint">Searching…</p>';
    setTimeout(() => {
      const t0 = performance.now();
      const perSlot = AG.wasmReady && AG.wasmReady() ? 13 : 11;
      const res = AG.optimize(base, pool, { goal: $('#ag-goal').value, heroName: nameOf(code), allowMod, perSlot, min, max, strict, set4: $('#ag-set4').value, set2: [$('#ag-set2').value].filter(Boolean) });
      agLast = { code, res, pick: 0, ms: Math.round(performance.now() - t0), pool: pool.length, strict, allowMod };
      agShow();
    }, 20);
  }
  if ($('#ag-keep-spd')) {
    $('#ag-keep-spd').addEventListener('click', () => {
      const code = codeOfName($('#ag-hero').value.trim());
      if (!code || !BASE[code]) return ($('#ag-target-msg').textContent = 'Pick a hero with base stats first.');
      const st = B.heroStats(BASE[code], wearing(code));
      if (!st || !st.spd) return ($('#ag-target-msg').textContent = 'No current build speed found for this hero.');
      $('#ag-spd').value = st.spd;
      $('#ag-target-msg').textContent = `Speed floor set to ${nameOf(code)}'s current speed (${st.spd}).`;
    });
  }
  function agShow() {
    const out = $('#ag-out');
    const { code, res, pick } = agLast;
    if (!res.builds.length) return (out.innerHTML = `<p class="hint">${agLast.strict ? 'No strict match meets every min/max target — untick "Strict matches only" to see closest builds.' : 'No combination found (no items for some slot, or the sets asked for are not there).'}</p>`);
    const b = res.builds[pick];
    const items = B.SLOTS.map((g) => b.items[g]).filter(Boolean);
    const now = wearing(code);
    const pp = statsPair(code, now, items);
    const from = items.filter((it) => it.equipped && it.equipped !== code);
    const list = res.builds
      .map((x, i) => `<button class="btn${i === pick ? ' primary' : ''}" data-ag-pick="${i}">#${i + 1}${x.buildScore ? ` · BS ${x.buildScore}` : ''} · Spd ${x.stats.spd} · CC ${x.stats.chc}% · CD ${x.stats.chd}% · Atk ${x.stats.atk} · HP ${x.stats.hp}</button>`)
      .join('');
    const modBox = b.mods && b.mods.length
      ? `<div class="ins info"><b>Suggested Mod Gems (${b.mods.length}):</b><ul>${b.mods.map((m) => `<li><b>${esc(m.slot)}</b>: replace ${esc(STAT_NAME[m.from] || m.from)} (${m.fromVal}) → <b>${esc(STAT_NAME[m.to] || m.to)} +${m.toVal}${pct(m.to) ? '%' : ''}</b></li>`).join('')}</ul></div>`
      : '';
    const engTag = res.engine === 'rust-wasm' ? ' <span class="src good" title="Accelerated by compiled Rust WebAssembly">Rust/WASM</span>' : '';
    out.innerHTML = `${res.exact ? '' : '<p class="loses warn">No combination meets every minimum/maximum: these come closest.</p>'}
      <div class="btn-row ag-list">${list}</div>
      ${modBox}
      ${heroBoard(code, items, b.stats, `worked out from the items${b.buildScore ? ` · Build Score ${b.buildScore}` : ''} (no artifact / exclusive equipment)`)}
      ${pp.a && pp.b ? cmpTable(pp.a, pp.b, ['now', 'with these'], pp.real) : ''}
      ${from.length ? `<div class="loses warn">${from.map((it) => `${esc(itemLabel(it))}: ${esc(nameOf(it.equipped))} wears it now`).join('<br>')}</div>` : ''}
      <div class="btn-row"><button class="btn primary" data-ag-act="preset">Save as a preset</button><button class="btn" data-ag-act="moves">Show the moves</button></div>
      <p class="hint">${res.tried.toLocaleString()} combinations of ${agLast.pool} items tried in ${agLast.ms} ms${engTag} (only the ${res.kept} most promising items are combined${agLast.allowMod ? '; includes 1 Greater Mod Gem swap per piece' : ''}).</p>`;
  }
  // ---- targets per hero (DEVLOG #95): what the auto-gear form says, remembered for "Gear them all" ----------------
  function agForm() {
    const min = {};
    for (const k of ['spd', 'chc', 'chd', 'eff', 'efr', 'hp']) {
      const v = Number($('#ag-' + k).value);
      if (v > 0) min[k] = v;
    }
    const max = {};
    const spdMax = Number($('#ag-spd-max') && $('#ag-spd-max').value);
    if (spdMax > 0) max.spd = spdMax;
    return { goal: $('#ag-goal').value, min, ...(Object.keys(max).length ? { max } : {}), set4: $('#ag-set4').value, set2: [$('#ag-set2').value].filter(Boolean) };
  }
  function targetOf(code) {
    const t = gs.targets && gs.targets[code];
    // the roster board's form (DEVLOG #147): the stats that matter in order, each with a minimum and a cap
    if (t && Array.isArray(t.order) && PLAN) return PLAN.toOpts(PLAN.target(t));
    if (t) return t;
    const h = HEROES.find((x) => x.code === code);
    // by class, and never slower than now (a damage goal alone gave a speed-geared support half her speed)
    const now = BASE[code] ? B.heroStats(BASE[code], wearing(code)) : null;
    const min = now && now.spd > 0 ? { spd: Math.floor(now.spd * 0.97) } : {};
    return { goal: AG ? AG.goalForRole(h && h.role) : 'damage', min, set4: '', set2: [], byClass: true };
  }
  function targetText(code) {
    const t = targetOf(code);
    const MIN = { spd: 'spd', chc: 'cc', chd: 'cd', eff: 'eff', efr: 'res', hp: 'hp', atk: 'atk', def: 'def' };
    const goal = Array.isArray(t.order) ? t.order.map((k) => MIN[k] || k).join(' › ') || 'no stat chosen' : AG && AG.GOALS[t.goal] ? AG.GOALS[t.goal].name.split(' (')[0].toLowerCase() : t.goal;
    const mins = Object.entries(t.min || {}).map(([k, v]) => `${MIN[k] || k} ${v}+`);
    const maxs = Object.entries(t.max || {}).map(([k, v]) => `${MIN[k] || k} ≤${v}`);
    const sets = [t.set4, ...(t.set2 || [])].filter(Boolean).map(setLabel);
    return `${goal}${mins.length ? ' · ' + mins.join(' ') : ''}${maxs.length ? ' · ' + maxs.join(' ') : ''}${sets.length ? ' · ' + sets.join(' + ') : ''}${t.byClass ? ' (by class)' : ''}`;
  }
  function fillForm(t) {
    if (t.goal) $('#ag-goal').value = t.goal; // (a target from the roster board has an order and no goal: the goal stays)
    for (const k of ['spd', 'chc', 'chd', 'eff', 'efr', 'hp']) $('#ag-' + k).value = (t.min || {})[k] || '';
    if ($('#ag-spd-max')) $('#ag-spd-max').value = (t.max || {}).spd || '';
    $('#ag-set4').value = t.set4 || '';
    $('#ag-set2').value = (t.set2 || [])[0] || '';
  }
  $('#ag-target').addEventListener('click', () => {
    const code = codeOfName($('#ag-hero').value.trim());
    if (!code) return ($('#ag-target-msg').textContent = 'Type a hero first.');
    gs.targets = { ...(gs.targets || {}), [code]: agForm() };
    save();
    renderPriority();
    $('#ag-target-msg').textContent = `Remembered for ${nameOf(code)}: ${targetText(code)}${gs.priority.includes(code) ? '' : ' (add them to "Heroes you are gearing" to gear them with the others)'}`;
  });
  $('#ag-hero').addEventListener('change', () => {
    const code = codeOfName($('#ag-hero').value.trim());
    if (code && gs.targets && gs.targets[code]) {
      fillForm(targetOf(code));
      $('#ag-target-msg').textContent = `${nameOf(code)}'s target filled in.`;
    } else $('#ag-target-msg').textContent = '';
    agTiers(code);
  });
  // what your set tier lists say about this hero (DEVLOG #132): a click puts the set in the form
  function agTiers(code) {
    let box = $('#ag-tiers');
    if (!box) {
      box = document.createElement('div');
      box.id = 'ag-tiers';
      box.className = 'ag-tiers';
      $('#ag-card .btn-row').after(box);
    }
    const list = code && ST ? ST.forHero(ST.load(), code).filter((x) => x.bonus > 0) : [];
    const html = list.length
      ? `<span class="hint">Set tier lists:</span> ${list.map((x) => `<button class="btn st-tag g-${x.grade}" data-ag-tset="${esc(x.set)}" title="Use this set">${esc(setLabel(x.set))} · ${esc(ST.GRADES[x.grade])}${x.use === 'any' ? '' : ' · ' + esc(ST.USES[x.use])} <span class="src notes">${esc(x.source)}</span></button>`).join(' ')}`
      : '';
    // the same again (the hero box loses focus when one of these is pressed: "change" fires once more) is left alone,
    // else the button under the mouse would be replaced and the click lost
    if (box.innerHTML !== html) box.innerHTML = html;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ag-tset]');
    if (!b) return;
    const k = b.dataset.agTset;
    const four = (G.SETS[k] || [0, 4])[1] === 4;
    $(four ? '#ag-set4' : '#ag-set2').value = k;
  });

  // ---- "Gear this team" from a PvE setup (#128) -------------------------------------------------------------------
  // pve.html links here with gear.html#autogear=<code>&pve=<setup id>&spd=…&chc=… (E7PvE.gearLink). The Heroes tab opens
  // with Auto-gear filled in: the hero, the setup's targets as minimums, the goal and sets of the hero's remembered
  // target (else the goal by class, sets "any"), and it runs at once. The PvE setup (localStorage 'e7-pve', my notes) is
  // only read, for the row of its heroes to step through; nothing is written to it.
  const PV = window.E7PvE;
  function pveSetup(id) {
    if (!PV || !id) return null;
    try {
      return PV.normalize(JSON.parse(localStorage.getItem(PV.KEY) || 'null')).setups.find((u) => u.id === id) || null;
    } catch (_) {
      return null;
    }
  }
  function fromPvE() {
    const req = PV && PV.readGearLink(location.hash);
    if (!req || !byCode.has(req.code)) return false;
    const code = req.code;
    const setup = pveSetup(req.setupId);
    const own = gs.targets && gs.targets[code];
    const t = targetOf(code);
    fillForm({ goal: t.goal || (AG ? AG.goalForRole((byCode.get(code) || {}).role) : 'damage'), min: req.min, set4: own ? t.set4 : '', set2: own ? t.set2 : [] });
    $('#ag-hero').value = nameOf(code);
    const MIN = { spd: 'speed', chc: 'crit chance', chd: 'crit damage', eff: 'effectiveness', efr: 'effect resistance', hp: 'health' };
    const mins = Object.entries(req.min).map(([k, v]) => `${MIN[k]} ${v}+`).join(', ');
    $('#ag-target-msg').textContent = `${nameOf(code)}: ${mins ? `minimums from the PvE setup (${mins})` : 'the PvE setup has no stat targets for this hero'}; goal and sets ${own ? "from this hero's remembered target" : 'by class'}.`;
    const box = $('#ag-pve');
    if (setup) {
      const i = setup.heroes.indexOf(code);
      const next = i >= 0 ? setup.heroes[i + 1] : null;
      box.innerHTML = `<span class="hint">PvE setup <b>${esc(setup.name)}</b>${setup.stage ? ` · ${esc(setup.stage)}` : ''} <span class="src notes">my notes</span>:</span>
        ${setup.heroes.map((c) => `<a class="btn${c === code ? ' primary' : ''}" data-ag-pve="${esc(c)}" href="#${esc(PV.gearLink(setup, c).split('#')[1])}">${portrait(c)} Gear ${esc(nameOf(c))}</a>`).join('')}
        ${next ? `<span class="hint">Next: ${esc(nameOf(next))}</span>` : i >= 0 && setup.heroes.length > 1 ? '<span class="hint">Last hero of the team.</span>' : ''}
        <a class="btn" href="pve.html">Back to PvE</a>`;
      box.classList.remove('hidden');
    } else {
      box.innerHTML = '';
      box.classList.add('hidden');
    }
    showTab('heroes');
    $('#ag-card').scrollIntoView({ block: 'start' });
    agRun();
    return true;
  }
  addEventListener('hashchange', fromPvE);

  // ---- gear the whole gearing list (DEVLOG #95) --------------------------------------------------------------------
  let glLast = null;
  const wornByOf = (it) => it.equipped || (it.worn && it.wornBy) || (it.worn ? '?' : null);
  function glRun() {
    if (!AG || !gs.priority.length) return;
    const list = gs.priority.slice();
    const onList = new Set(list);
    const skip = new Set(gs.skip || []);
    const others = $('#gl-others').checked;
    // heroes with "Keep this gear" on the roster board (DEVLOG #148): not geared here, and nobody takes from them (#151)
    const kept = new Set(list.filter((c) => gs.targets && gs.targets[c] && gs.targets[c].lock));
    const entries = list.filter((c) => !kept.has(c)).map((code) => ({ code, base: BASE[code], opts: targetOf(code) }));
    const allowed = (it, code) => {
      const w = wornByOf(it);
      if (w && w !== code && kept.has(w)) return false;
      return !w || w === code || onList.has(w) || skip.has(w) || (others && w !== '?');
    };
    // one hero at a time (about a second each on a big inventory), the page showing how far it is
    const t0 = performance.now();
    const items = allItems();
    const used = new Set();
    const res = [];
    const step = (i) => {
      if (i >= entries.length) {
        glLast = { res, ms: Math.round(performance.now() - t0), open: null, kept: [...kept] };
        return glShow();
      }
      $('#gl-out').innerHTML = `<p class="hint">Gearing ${i + 1} of ${entries.length}: ${esc(nameOf(entries[i].code))}…</p>`;
      setTimeout(() => {
        const r = AG.planAll([entries[i]], items.filter((it) => !used.has(it.id)), { wornBy: wornByOf, allowed })[0];
        if (r.build) for (const it of Object.values(r.build.items)) used.add(it.id);
        res.push(r);
        step(i + 1);
      }, 15);
    };
    step(0);
  }
  function glShow() {
    const { res, ms, open } = glLast;
    const keptNote = (glLast.kept || []).length ? `<p class="hint">${glLast.kept.map((c) => esc(nameOf(c))).join(', ')} keep${glLast.kept.length === 1 ? 's' : ''} their gear ("Keep this gear" on the roster board): not geared here, and nothing is taken from them.</p>` : '';
    const rows = res.map((r, i) => {
      if (!r.build) return `<div class="gl-row"><b>${i + 1}. ${esc(nameOf(r.code))}</b> <span class="hint">${BASE[r.code] ? 'no items left for some slot' : 'no base stats for this hero'}</span></div>`;
      const now = wearing(r.code);
      const a = B.heroStats(BASE[r.code], now);
      const b = r.build.stats;
      const d = (k, n, u = '') => `${n} ${a ? `${a[k]}→` : ''}<b>${b[k]}${u}</b>`;
      const changes = B.SLOTS.filter((g) => r.build.items[g] && !now.some((x) => x.id === r.build.items[g].id)).length;
      return `<div class="gl-row${open === r.code ? ' on' : ''}" data-gl-hero="${esc(r.code)}">${portrait(r.code)} <b>${i + 1}. ${esc(nameOf(r.code))}</b> <small class="hint">${esc(targetText(r.code))}</small>${r.exact ? '' : ' <span class="loses warn">minimums not reached</span>'}
        <div class="small">${d('spd', 'Spd')} · ${d('chc', 'CC', '%')} · ${d('chd', 'CD', '%')} · ${d('atk', 'Atk')} · ${d('hp', 'HP')} · ${d('def', 'Def')} · <b>${changes}</b> item${changes === 1 ? '' : 's'} to change${r.taken.length ? ` · from ${esc([...new Set(r.taken.map((t) => (t.from === '?' ? 'a hero' : nameOf(t.from))))].join(', '))}` : ''}</div>
        ${open === r.code ? heroBoard(r.code, B.SLOTS.map((g) => r.build.items[g]).filter(Boolean), b, 'worked out from the items (no artifact / exclusive equipment)') : ''}</div>`;
    });
    $('#gl-out').innerHTML = `${keptNote}${rows.join('')}<div class="btn-row"><button class="btn primary" data-gl-act="presets">Save them all as presets</button><button class="btn" data-gl-act="moves">Show all the moves</button></div><p class="hint">${res.length} heroes geared in ${ms} ms, most important first (click a hero to see the items). Stats without artifact / exclusive equipment.</p>`;
  }
  $('#gl-go').addEventListener('click', glRun);
  $('#gl-out').addEventListener('click', async (e) => {
    const slot = e.target.closest('.hb-slot[data-item]');
    if (slot) return openItem(slot);
    const act = e.target.closest('[data-gl-act]');
    if (act && glLast) {
      const ok = glLast.res.filter((r) => r.build);
      if (act.dataset.glAct === 'presets') {
        const name = await window.E7Ask('Name for these presets?', 'Gearing list');
        if (!name || !name.trim()) return;
        for (const r of ok) {
          const np = { id: newId(), hero: r.code, name: name.trim(), items: {} };
          for (const g of B.SLOTS) if (r.build.items[g]) np.items[g] = r.build.items[g].id;
          gs.presets.push(np);
        }
        save();
        renderPresets();
        $('#gl-out .btn-row').insertAdjacentHTML('afterend', `<p class="hint">${ok.length} presets "${esc(name.trim())}" saved (Gear presets card).</p>`);
      } else {
        for (const r of ok) for (const m of B.movesFor(r.code, r.build.items, wornByOf)) planMove(m.item.id, m.from, m.to);
        save();
        render();
        revealTab($('#gs-moves-card')).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    const row = e.target.closest('[data-gl-hero]');
    if (row && glLast) {
      glLast.open = glLast.open === row.dataset.glHero ? null : row.dataset.glHero;
      glShow();
    }
  });
  $('#ag-go').addEventListener('click', agRun);
  $('#ag-hero').addEventListener('keydown', (e) => e.key === 'Enter' && agRun());
  $('#ag-out').addEventListener('click', async (e) => {
    const p = e.target.closest('[data-ag-pick]');
    if (p) {
      agLast.pick = Number(p.dataset.agPick);
      return agShow();
    }
    const a = e.target.closest('[data-ag-act]');
    if (a && !e.target.closest('.hb-slot')) {
      const { code, res, pick } = agLast;
      const b = res.builds[pick];
      if (a.dataset.agAct === 'preset') {
        const name = await window.E7Ask('Name of the preset?', `${nameOf(code)} · ${AG.GOALS[$('#ag-goal').value].name.split(' (')[0]}`);
        if (!name || !name.trim()) return;
        const np = { id: newId(), hero: code, name: name.trim(), items: {} };
        for (const g of B.SLOTS) if (b.items[g]) np.items[g] = b.items[g].id;
        gs.presets.push(np);
        save();
        $('#ps-hero').value = nameOf(code);
        psTab = np.id;
        renderPresets();
        revealTab($('#ps-out')).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        const moves = B.movesFor(code, b.items, (it) => it.equipped || (it.worn ? '?' : null));
        for (const m of moves) planMove(m.item.id, m.from, m.to);
        save();
        render();
        revealTab($('#gs-moves-card')).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    openItem(e.target.closest('.hb-slot[data-item]'));
  });

  // ---- free up inventory space (DEVLOG #93) ------------------------------------------------------------------------
  let clCache = { ev: null, plan: null };
  // grouped by slot and set, as the game's inventory filters them (DEVLOG #100); "done" ticks, kept until the item is
  // gone from your items (a re-import / the next reading)
  let clView = 'groups';
  // a group's rows are only built when the group is opened (DEVLOG #142): closed, they were most of the page
  let clRows = () => '';
  function clFill(d) {
    if (!d || d.dataset.filled) return d;
    d.dataset.filled = '1';
    d.insertAdjacentHTML('beforeend', clRows(d.dataset.clKey));
    return d;
  }
  function renderClean() {
    const CL = window.E7GearClean;
    if (!CL || !evald) return;
    if (clCache.ev !== evald) {
      const results = evald.results;
      clCache = { ev: evald, plan: CL.plan(results, { presets: gs.presets, skip: gs.skip || [], worn: (it) => !!it.worn, equippedOf: (c) => wearing(c) }) };
      // ticks of items that are gone: not needed any more
      const ids = new Set(results.map((r) => r.item.id));
      const before = Object.keys(gs.cleaned || {}).length;
      gs.cleaned = Object.fromEntries(Object.entries(gs.cleaned || {}).filter(([id]) => ids.has(id)));
      if (Object.keys(gs.cleaned).length !== before) save();
    }
    const p = clCache.plan;
    const done = (x) => !!(gs.cleaned || {})[x.r.item.id];
    const nDone = [...p.remove, ...p.locked, ...p.park].filter(done).length;
    const row = (x, text) => `<div class="up-row cl-row${done(x) ? ' done' : ''}"><label class="cl-tick" title="Done in the game"><input type="checkbox" data-cl-done="${esc(x.r.item.id)}"${done(x) ? ' checked' : ''} /></label><button class="cl-open" data-item="${esc(x.r.item.id)}">${iconBox(x.r.item)}<span><b>${esc(itemLabel(x.r.item))}</b> <small class="hint">lv${x.r.item.level}</small><br><span class="hint">${esc(text)}</span></span></button></div>`;
    const list = (l, fn, max = 40) => (l.length ? l.slice(0, max).map((x) => row(x, fn(x))).join('') + (l.length > max ? `<p class="hint">… and ${l.length - max} more (lowest first)</p>` : '') : '<p class="hint">Nothing.</p>');
    const col = (title, hint, l, fn) => `<div class="up-col"><h4>${title} <small class="hint">${l.filter((x) => !done(x)).length}</small></h4><p class="hint">${hint}</p>${list(l, fn)}</div>`;
    // the extract / sell list by slot and set, biggest groups first
    const groups = new Map();
    for (const x of p.remove) {
      const k = `${x.r.item.gear}|${x.r.item.set}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    const SLOT_ORDER = ['Weapon', 'Helmet', 'Armor', 'Necklace', 'Ring', 'Boots'];
    const grouped = [...groups.entries()].sort((a, b) => b[1].filter((x) => !done(x)).length - a[1].filter((x) => !done(x)).length || SLOT_ORDER.indexOf(a[0].split('|')[0]) - SLOT_ORDER.indexOf(b[0].split('|')[0]));
    const groupHtml = grouped
      .map(([k, l]) => {
        const [slot, set] = k.split('|');
        const left = l.filter((x) => !done(x)).length;
        return `<details class="cl-group" data-cl-key="${esc(k)}"${left ? '' : ' data-all-done="1"'}><summary>${set ? setBadge(set) : ''} <b>${esc(slot)} · ${esc(setLabel(set) || 'no set')}</b> <small class="hint">${left} to do${l.length - left ? ` · ${l.length - left} done` : ''}</small> <button class="btn link" data-cl-group="${esc(k)}">${left ? 'tick all done' : 'untick all'}</button></summary></details>`;
      })
      .join('');
    clRows = (k) => (groups.has(k) ? list(groups.get(k), (x) => x.why, 200) : '');
    $('#cl-out').innerHTML = `<p><b>${p.spare}</b> spare items now${p.remove.length + p.park.length ? ` · <b>${p.after}</b> after this plan (−${p.remove.length + p.park.length})` : ''}${p.locked.length ? ` · another ${p.locked.length} once unlocked` : ''}${nDone ? ` · <b>${nDone}</b> ticked as done` : ''}.</p>
      <div class="btn-row"><label class="inline"><input type="radio" name="cl-view" value="groups"${clView === 'groups' ? ' checked' : ''} /> by slot and set (the game's filters)</label><label class="inline"><input type="radio" name="cl-view" value="lists"${clView === 'lists' ? ' checked' : ''} /> least valuable first</label></div>
      ${clView === 'groups' ? `<div class="cl-groups"><h4>Extract / sell <small class="hint">${p.remove.filter((x) => !done(x)).length}</small></h4><p class="hint">In the game: Inventory → the slot's tab → filter by that set, then extract / sell these. Never listed: worn items, items in a preset, upgrades, items worth enhancing.</p>${groupHtml || '<p class="hint">Nothing.</p>'}</div><div class="up-cols">` : '<div class="up-cols">'}
        ${clView === 'lists' ? col('Extract / sell', 'Not worth keeping, least valuable first. Never: worn items, items in a preset, upgrades, items worth enhancing.', p.remove, (x) => x.why) : ''}
        ${col('Locked', 'The same, but locked in the game: unlock them first (or keep them).', p.locked, (x) => x.why)}
        ${col('Park on a hero', gs.skip && gs.skip.length ? "Good spare items put on heroes you don't gear: worn items take no space." : `Add heroes to "Heroes you don't gear" and good spare items can be parked on them (worn items take no space).`, p.park, (x) => `→ ${nameOf(x.hero)} (${x.slot})`)}
      </div>
      <p class="hint">The app never touches the game: do it there and tick what's done (ticks go away by themselves once the item is gone from your items, e.g. after the next re-import). Check anything special first.</p>`;
  }
  $('#cl-out').addEventListener('click', (e) => {
    const g = e.target.closest('[data-cl-group]');
    if (g) {
      e.preventDefault();
      const l = clCache.plan.remove.filter((x) => `${x.r.item.gear}|${x.r.item.set}` === g.dataset.clGroup);
      const all = l.every((x) => (gs.cleaned || {})[x.r.item.id]);
      gs.cleaned = { ...(gs.cleaned || {}) };
      for (const x of l) {
        if (all) delete gs.cleaned[x.r.item.id];
        else gs.cleaned[x.r.item.id] = Date.now();
      }
      save();
      const open = [...document.querySelectorAll('#cl-out details.cl-group[open] [data-cl-group]')].map((b) => b.dataset.clGroup);
      renderClean();
      for (const k of open) {
        const d = document.querySelector(`#cl-out [data-cl-group="${CSS.escape(k)}"]`);
        if (d) clFill(d.closest('details')).open = true;
      }
      return;
    }
    const sum = e.target.closest('summary');
    if (sum) clFill(sum.closest('details.cl-group')); // before it opens
    if (e.target.closest('[data-cl-done]')) return;
    openItem(e.target.closest('[data-item]'));
  });
  // opened another way (keyboard, a script): "toggle" does not bubble, so it is caught on its way down
  $('#cl-out').addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('details.cl-group') && e.target.open) clFill(e.target); }, true);
  $('#cl-out').addEventListener('change', (e) => {
    if (e.target.name === 'cl-view') {
      clView = e.target.value;
      return renderClean();
    }
    const id = e.target.dataset && e.target.dataset.clDone;
    if (!id) return;
    gs.cleaned = { ...(gs.cleaned || {}) };
    if (e.target.checked) gs.cleaned[id] = Date.now();
    else delete gs.cleaned[id];
    save();
    e.target.closest('.cl-row').classList.toggle('done', e.target.checked);
  });

  // ---- the heroes you are gearing (DEVLOG #86) ---------------------------------------------------------------------
  function renderPriority() {
    const n = gs.priority.length;
    $('#pr-list').innerHTML = n
      ? gs.priority.map((c, i) => `<span class="pr-chip"><b>${i + 1}</b> ${portrait(c)} ${esc(nameOf(c))} <small class="hint">${esc(targetText(c))}</small>${i ? `<button class="btn link" data-pr-up="${esc(c)}" title="More important">▲</button>` : ''}${i < n - 1 ? `<button class="btn link" data-pr-down="${esc(c)}" title="Less important">▼</button>` : ''}<button class="btn link" data-pr-del="${esc(c)}" title="Remove">✕</button></span>`).join('')
      : '<span class="hint">No list: every hero that has gear.</span>';
    $('#gl-go').disabled = !n;
  }
  function setPriority(list) {
    gs.priority = [...new Set(list)];
    gs.skip = (gs.skip || []).filter((c) => !gs.priority.includes(c)); // not both lists
    save();
    recompute();
    render();
  }
  $('#pr-add').addEventListener('click', () => {
    const c = codeOfName($('#pr-hero').value.trim());
    if (!c) return;
    $('#pr-hero').value = '';
    setPriority([...gs.priority, c]);
  });
  $('#pr-hero').addEventListener('keydown', (e) => e.key === 'Enter' && $('#pr-add').click());
  $('#pr-list').addEventListener('click', (e) => {
    const d = e.target.dataset || {};
    if (d.prDel) return setPriority(gs.priority.filter((x) => x !== d.prDel));
    const c = d.prUp || d.prDown;
    if (!c) return;
    const l = gs.priority.slice();
    const i = l.indexOf(c);
    const j = d.prUp ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    setPriority(l);
  });
  $('#pr-clear').addEventListener('click', () => setPriority([]));
  // ---- heroes you don't gear (DEVLOG #90) ----------------------------------------------------------------------------
  function renderSkip() {
    $('#sk-list').innerHTML = gs.skip.length
      ? gs.skip.map((c) => `<span class="pr-chip">${portrait(c)} ${esc(nameOf(c))} <button class="btn link" data-sk-del="${esc(c)}" title="Gear this hero again">✕</button></span>`).join('')
      : '<span class="hint">Nobody left out.</span>';
  }
  function setSkip(list) {
    gs.skip = [...new Set(list)];
    gs.priority = gs.priority.filter((c) => !gs.skip.includes(c)); // not both lists
    save();
    recompute();
    render();
  }
  $('#sk-add').addEventListener('click', () => {
    const c = codeOfName($('#sk-hero').value.trim());
    if (!c) return;
    $('#sk-hero').value = '';
    setSkip([...gs.skip, c]);
  });
  $('#sk-hero').addEventListener('keydown', (e) => e.key === 'Enter' && $('#sk-add').click());
  $('#sk-list').addEventListener('click', (e) => {
    const c = e.target.dataset && e.target.dataset.skDel;
    if (c) setSkip(gs.skip.filter((x) => x !== c));
  });
  $('#sk-clear').addEventListener('click', () => setSkip([]));
  $('#ps-out').addEventListener('click', (e) => {
    const t = e.target.closest('[data-pr-toggle]');
    if (t) {
      const c = t.dataset.prToggle;
      setPriority(gs.priority.includes(c) ? gs.priority.filter((x) => x !== c) : [...gs.priority, c]);
      return;
    }
    const k = e.target.closest('[data-sk-toggle]');
    if (k) {
      const c = k.dataset.skToggle;
      setSkip(gs.skip.includes(c) ? gs.skip.filter((x) => x !== c) : [...gs.skip, c]);
    }
  });
  $('#gs-allheroes').innerHTML = HEROES.filter((h) => BASE[h.code]).map((h) => `<option value="${esc(h.name)}"></option>`).join('');

  // ---------------------------------------------------- the roster board (js/gear-board.js, DEVLOG #147)
  if (window.GearBoard)
    window.GearBoard.init({
      $, esc, save, byCode, nameOf, portrait, setLabel, setBadge, BASE, wearing, wornByOf, allItems, iconBox, itemLabel, val, openItem, codeOfName, AG, B, S,
      gs: () => gs,
      statName: (type) => STAT_NAME[type] || type,
      targetChanged: renderPriority,
      changed() {
        recompute();
        render();
      },
    });

  // ---------------------------------------------------- API for gear-scan.js
  window.GearApp = {
    showTab,
    /** Judge everything again (the set tier lists changed, DEVLOG #132). */
    refresh() {
      recompute();
      render();
    },
    portrait,
    setLabel,
    get gs() {
      return gs;
    },
    S,
    esc,
    nameOf,
    /** Add an item read from the screen (source 'screen'). Returns the evaluation, or null if it was already there. */
    addScanned(item, key) {
      const slim = GS.addScanned(gs, item, key);
      if (!slim) return null;
      save();
      recompute();
      render();
      return evald.results.find((r) => r.item.id === slim.id) || null;
    },
    /** Reload from storage (the game watcher saved new items, or another tab changed something). */
    reload() {
      gs = load();
      recompute();
      render();
      loadPics();
    },
    clearScanned() {
      gs.scanned = [];
      save();
      recompute();
      render();
    },
    setUseScanned(on) {
      gs.useScanned = on;
      save();
      recompute();
      render();
    },
  };

  // the game watcher (another window) adds screen-read items straight to storage
  addEventListener('storage', (e) => {
    if (e.key === GS.KEY) window.GearApp.reload();
  });
  addEventListener('e7-synced', () => window.GearApp.reload()); // My devices sync brought new gear


  // ---- Bulk 16-Piece Enhancement Evaluator (DEVLOG #156, E7GearEval) ------------------------------------------------
  function renderBulk() {
    const out = $('#bulk-out');
    if (!out || !EV) return;
    const items = allItems();
    if (!items.length) {
      out.innerHTML = '<p class="hint">Import a gear file (or read items from the screen) to batch-evaluate up to 16 pieces at once.</p>';
      return;
    }
    const mode = ($('#bulk-filter') && $('#bulk-filter').value) || 'unmaxed';
    const targetWss = Number($('#bulk-target') && $('#bulk-target').value) || gs.rules.keepWss || 56;
    let pool = items.slice();
    if (mode === 'unmaxed') pool = pool.filter((x) => Number(x.enhance || 0) < 15 && Number(x.level || 0) >= 85);
    else if (mode === 'borderline') pool = pool.filter((x) => Number(x.enhance || 0) >= 15 && !x.equipped && S.wss(x.subs) < targetWss + 4 && S.wss(x.subs) >= targetWss - 14);
    else pool = pool.filter((x) => !x.equipped);
    pool.sort((a, b) => S.wss(b.subs) - S.wss(a.subs));
    const batch = EV.bulkEvaluate(pool.slice(0, 16), { rules: gs.rules, targetWss });
    if (!batch.length) {
      out.innerHTML = '<p class="hint">No items match this batch filter right now.</p>';
      return;
    }
    out.innerHTML = batch
      .map((x) => `<button class="bulk-item bulk-${x.verdict.toLowerCase()}" data-item="${esc(x.item.id)}">
        <div class="bulk-top">${iconBox(x.item)}<span class="bulk-pill bulk-${x.verdict.toLowerCase()}">${esc(x.verdict)}</span></div>
        <div class="bulk-name">${esc(setLabel(x.item.set))} ${esc(x.item.gear)} <b>+${x.item.enhance}</b></div>
        <div class="hint small">Score ${x.nowWss}${x.chance ? ` · ${x.chance}% hit` : ''}</div>
        <div class="hint small">${esc(x.reason)}</div>
      </button>`)
      .join('');
  }
  if ($('#bulk-go')) $('#bulk-go').addEventListener('click', renderBulk);
  if ($('#bulk-filter')) $('#bulk-filter').addEventListener('change', renderBulk);
  if ($('#bulk-out')) $('#bulk-out').addEventListener('click', (e) => openItem(e.target.closest('[data-item]')));

  // ---- Skill Damage Calculator & Damage Graph (DEVLOG #156, E7DmgCalc) ----------------------------------------------
  if (DMG && $('#dc-card')) {
    let dcSkills = DMG.CUSTOM_DEFAULT.skills;
    function dcPopulateSkills(heroName) {
      const p = DMG.presetFor(heroName);
      dcSkills = (p && p.skills) || DMG.CUSTOM_DEFAULT.skills;
      const sel = $('#dc-skill');
      sel.innerHTML = dcSkills.map((sk, i) => `<option value="${i}">${esc(sk.label)}${p ? '' : ' (custom)'}</option>`).join('');
      dcApplySkill(0);
    }
    function dcApplySkill(idx) {
      const sk = dcSkills[idx] || dcSkills[0];
      if (!sk) return;
      $('#dc-rate').value = sk.atkRate;
      $('#dc-pow').value = sk.pow;
      $('#dc-pen').value = Math.round((sk.pen || 0) * 100);
    }
    function dcFillFromGear() {
      const name = $('#dc-hero').value.trim();
      const code = codeOfName(name);
      if (!code || !BASE[code]) {
        $('#dc-msg').textContent = 'Pick a hero with base stats first.';
        return;
      }
      const items = wearing(code);
      const st = realStats(code) || B.heroStats(BASE[code], items);
      if (!st) return;
      $('#dc-atk').value = Math.round(st.atk || 0);
      $('#dc-hp').value = Math.round(st.hp || 0);
      $('#dc-def').value = Math.round(st.def || 0);
      $('#dc-spd').value = Math.round(st.spd || 0);
      $('#dc-chd').value = Math.round(st.chd || 150);
      const sets = (B.heroStats(BASE[code], items) || {}).sets || [];
      $('#dc-penset').checked = sets.some((s) => s.set === 'PenetrationSet' && s.full > 0);
      const tor = sets.find((s) => s.set === 'TorrentSet');
      $('#dc-torrent').value = tor ? tor.full : 0;
      $('#dc-msg').textContent = items.length ? `Filled from ${nameOf(code)}'s current gear (${items.length} pieces).` : `Filled ${nameOf(code)}'s base stats (no gear worn yet).`;
      dcRun();
    }
    function dcRun() {
      const idx = Number($('#dc-skill').value) || 0;
      const sk = dcSkills[idx] || DMG.CUSTOM_DEFAULT.skills[0];
      const r = DMG.calculate({
        atk: Number($('#dc-atk').value),
        hp: Number($('#dc-hp').value),
        def: Number($('#dc-def').value),
        spd: Number($('#dc-spd').value),
        chd: Number($('#dc-chd').value),
        atkRate: Number($('#dc-rate').value),
        pow: Number($('#dc-pow').value),
        enhance: sk.enhance || 1.3,
        hpScale: sk.hpScale || 0,
        defScale: sk.defScale || 0,
        spdScale: sk.spdScale || 0,
        spdMult: sk.spdMult || 0,
        single: sk.single !== false,
        noCrit: !!sk.noCrit,
        pen: (Number($('#dc-pen').value) || 0) / 100,
        penSet: $('#dc-penset').checked,
        torrentSets: Number($('#dc-torrent').value) || 0,
        atkBuff: $('#dc-atkbuff').value,
        vigor: $('#dc-vigor').checked,
        elemAdv: $('#dc-elem').checked,
        targetDebuff: $('#dc-targetdb').checked,
        defBreak: $('#dc-defbrk').checked,
        adamant: $('#dc-adamant').checked,
        artifactDmgPct: Number($('#dc-art').value) || 0,
        targetDef: Number($('#dc-tdef').value),
        targetHp: Number($('#dc-thp').value),
        mitigationPct: Number($('#dc-mit').value),
      });
      const maxCrit = Math.max(1, ...r.defCurve.map((x) => x.crit));
      const targetHp = Math.max(1, Number($('#dc-thp').value) || 18000);
      const bars = r.defCurve
        .map((pt) => {
          const w = Math.max(4, Math.round((pt.crit / maxCrit) * 100));
          const lethal = pt.crit >= targetHp;
          return `<div class="dmg-row"><span class="dmg-lbl">${pt.def} DEF</span><div class="dmg-bar-wrap"><div class="dmg-bar${lethal ? ' lethal' : ''}" style="width:${w}%"></div></div><span class="dmg-val"><b>${pt.crit.toLocaleString()}</b>${lethal ? ' ✓' : ''}</span></div>`;
        })
        .join('');
      $('#dc-out').innerHTML = `
        <div class="dmg-nums">
          <div class="dmg-stat"><span>Crit</span><b>${r.crit.toLocaleString()}</b></div>
          <div class="dmg-stat"><span>Normal</span><b>${r.normal.toLocaleString()}</b></div>
          <div class="dmg-stat"><span>Crush</span><b>${r.crush.toLocaleString()}</b></div>
          <div class="dmg-stat"><span>Miss</span><b>${r.miss.toLocaleString()}</b></div>
          <div class="dmg-stat"><span>Total Pen</span><b>${r.totalPenPct}%</b></div>
          <div class="dmg-stat ${r.killsTarget ? 'good' : 'bad'}"><span>vs ${targetHp.toLocaleString()} HP</span><b>${r.killsTarget ? `KILLS (+${r.overkill.toLocaleString()})` : `Short by ${Math.abs(r.overkill).toLocaleString()}`}</b></div>
        </div>
        <div class="dmg-graph"><div class="hint small" style="margin-bottom:4px"><b>Damage Graph</b> — Crit damage vs target Defense (✓ = kills ${targetHp.toLocaleString()} HP target; target EHP ${r.ehp.toLocaleString()})</div>${bars}</div>`;
    }
    dcPopulateSkills('');
    $('#dc-hero').addEventListener('change', () => {
      dcPopulateSkills($('#dc-hero').value.trim());
      if (codeOfName($('#dc-hero').value.trim())) dcFillFromGear();
      else dcRun();
    });
    $('#dc-skill').addEventListener('change', () => {
      dcApplySkill(Number($('#dc-skill').value) || 0);
      dcRun();
    });
    $('#dc-calc').addEventListener('click', dcRun);
    $('#dc-fill').addEventListener('click', dcFillFromGear);
    dcRun();
  }

  // ---- Hero Roll-Budget Planner (DEVLOG #156, Dearnees-style, no gear file required) --------------------------------
  if (EV && $('#rp-card')) {
    const sets = (n) => Object.entries(G.SETS).filter(([, v]) => v[1] === n).map(([k, v]) => `<option value="${k}">${esc(v[0])}</option>`).join('');
    $('#rp-set4').innerHTML = `<option value="SpeedSet">Speed</option>${sets(4)}`;
    $('#rp-set2').innerHTML = `<option value="CriticalSet">Critical</option><option value="">Any / Broken</option>${sets(2)}`;
    $('#rp-go').addEventListener('click', () => {
      const code = codeOfName($('#rp-hero').value.trim());
      const out = $('#rp-out');
      if (!code || !BASE[code]) {
        out.innerHTML = '<p class="hint">Pick a hero with base stats first (e.g. Ran, Straze, Choux, Arbiter Vildred).</p>';
        return;
      }
      const plan = EV.rollPlanner(BASE[code], {
        set4: $('#rp-set4').value,
        set2: $('#rp-set2').value,
        neck: $('#rp-neck').value,
        ring: $('#rp-ring').value,
        boots: $('#rp-boots').value,
        target: {
          atk: Number($('#rp-atk').value) || 0,
          hp: Number($('#rp-hp').value) || 0,
          def: Number($('#rp-def').value) || 0,
          spd: Number($('#rp-spd').value) || 0,
          chc: Number($('#rp-chc').value) || 0,
          chd: Number($('#rp-chd').value) || 0,
          eff: Number($('#rp-eff').value) || 0,
          efr: Number($('#rp-efr').value) || 0,
        },
        reinvest: $('#rp-reinvest').value || '',
      });
      const rows = plan.breakdown.length
        ? `<table class="cmp"><tr><td>Stat needed</td><td>From subs</td><td>Rolls</td><td>Avg / piece</td></tr>${plan.breakdown.map((b) => `<tr><td>${esc(b.label)}</td><td>+${b.missing}</td><td><b>${b.rolls}</b></td><td>${b.perPiece}</td></tr>`).join('')}</table>`
        : '<p class="hint">Target stats are already met by base stats + sets + right-side mains alone.</p>';
      const reinv = plan.reinvested
        ? `<div class="ins good"><b>Leftover rolls reinvested into ${esc(plan.reinvested.label)}:</b> ${plan.reinvested.spareRolls} spare rolls → +${plan.reinvested.extraVal} ${esc(plan.reinvested.label)} · Projected build: Atk <b>${plan.reinvested.finalProjected.atk}</b> · HP <b>${plan.reinvested.finalProjected.hp}</b> · Def <b>${plan.reinvested.finalProjected.def}</b> · Spd <b>${plan.reinvested.finalProjected.spd}</b> · CC <b>${plan.reinvested.finalProjected.chc}%</b> · CD <b>${plan.reinvested.finalProjected.chd}%</b></div>`
        : '';
      out.innerHTML = `<div class="ins ${plan.feasible ? 'good' : 'bad'}"><b>${esc(nameOf(code))}: ${plan.totalRolls} / ${plan.maxRolls} rolls</b> (${plan.spareRolls >= 0 ? `${plan.spareRolls} spare` : `${Math.abs(plan.spareRolls)} over budget`}) · ${esc(plan.difficulty)}</div>${rows}${reinv}${plan.notes.length ? `<div class="hint small">${plan.notes.map(esc).join(' · ')}</div>` : ''}`;
    });
  }

  // ---- Export Fribbels JSON + risk-gated E7 Gear Planner v3.10 (DEVLOG #156) ----------------------------------------
  if (EXT && $('#rb-export-fribbels')) {
    $('#rb-export-fribbels').addEventListener('click', () => {
      const items = allItems();
      if (!items.length) {
        $('#rb-export-msg').textContent = 'Import a gear file first.';
        return;
      }
      const assignments = {};
      if (glLast && Array.isArray(glLast.res)) {
        for (const r of glLast.res) {
          if (!r.build) continue;
          assignments[r.code] = {};
          for (const [slot, it] of Object.entries(r.build.items || {})) if (it && it.id) assignments[r.code][slot] = it.id;
        }
      }
      const payload = EXT.exportFribbelsPlan({ items, heroes: HEROES, assignments });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'orbis-lens-fribbels-plan.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      $('#rb-export-msg').textContent = `Exported ${payload.items.length} items (${payload.heroes.length} heroes) as orbis-lens-fribbels-plan.json.`;
    });
  }
  const DP = window.E7Desktop && window.E7Desktop.planner;
  const PLANNER = EXT ? EXT.TOOLS.gearPlanner : null;
  let plannerLast = null;
  function renderPlanner(st) {
    plannerLast = st;
    if (!PLANNER || !$('#planner-state')) return;
    const el = $('#planner-state');
    const agreed = !!($('#planner-risk') && $('#planner-risk').checked);
    if (!DP || !st) {
      el.textContent = `· Desktop app only (Windows) — or download v${PLANNER.version} from GitHub above.`;
      return;
    }
    const mb = (n) => Math.round(n / 1048576);
    el.textContent = !st.supported
      ? '· Windows only.'
      : st.installing
        ? `· downloading… ${mb(st.installing.got)} MB of ${mb(st.installing.total || PLANNER.bytes)} MB`
        : st.error
          ? `· ${st.error}`
          : st.present
            ? `· v${st.version || PLANNER.version} is on this PC.`
            : `· not downloaded yet (~${mb(PLANNER.bytes)} MB, SHA-256 verified).`;
    el.classList.toggle('bad', !!st.error);
    $('#planner-get').classList.toggle('hidden', !st.supported || st.present);
    $('#planner-get').disabled = !agreed || !!st.installing;
    $('#planner-start').classList.toggle('hidden', !st.supported || !st.present);
    $('#planner-start').disabled = !agreed;
    $('#planner-folder').classList.toggle('hidden', !st.present);
    $('#planner-remove').classList.toggle('hidden', !st.present);
  }
  renderPlanner(null);
  if ($('#planner-risk')) $('#planner-risk').addEventListener('change', () => renderPlanner(plannerLast));
  if (DP && $('#planner-get')) {
    const act = (fn) => () => fn().then(renderPlanner, (e) => renderPlanner({ supported: true, error: e.message, tool: PLANNER, present: false }));
    $('#planner-get').addEventListener('click', act(() => DP.install()));
    $('#planner-start').addEventListener('click', act(() => DP.start()));
    $('#planner-folder').addEventListener('click', act(() => DP.folder()));
    $('#planner-remove').addEventListener('click', act(() => DP.remove()));
    DP.onChanged(renderPlanner);
    DP.status().then(renderPlanner);
  }

  recompute();
  render();
  if (!fromPvE()) showTab((() => { try { return localStorage.getItem(TAB_KEY); } catch (e) { return null; } })() || (allItems().length ? 'items' : 'setup'));
  loadPics();
})();
