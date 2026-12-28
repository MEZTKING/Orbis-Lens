/* Hero Library, Artifact Library & Tier List page (library.html). Uses E7Library, RTARoster, CeciliaBot, E7Knowledge. */
(function () {
  'use strict';
  const Lib = window.E7Library;
  const R = window.RTARoster;
  const G = window.RTAGear;
  const B = window.E7GearBuild;
  const S = window.RTAGearSort;
  const CB = window.CeciliaBot;
  const K = window.E7Knowledge;
  const SRC = window.RTASources || {};
  const HEROES = SRC.allHeroes || (SRC.officialSnapshot && SRC.officialSnapshot.heroes) || [];
  const FRI_STATS = (SRC.fribbelsSnapshot && SRC.fribbelsSnapshot.stats) || {};
  const FRI_ARTS = (SRC.fribbelsSnapshot && SRC.fribbelsSnapshot.artifacts) || [];
  const byCode = new Map(HEROES.map((h) => [h.code, h]));

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const readJSON = (k) => {
    try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; }
  };

  const TAB_KEY = 'e7-library-tab';
  const TIER_KEY = 'e7-tierlist';
  const ART_CACHE_KEY = 'e7-cecilia-artifacts';
  const MAX_AGE = 7 * 24 * 3600 * 1000;

  // Read owned heroes + equipped builds from existing stores (read-only)
  function ownedSet() {
    const set = new Set();
    const rta = readJSON('rta-helper-v2') || {};
    if (rta.fribbels && Array.isArray(rta.fribbels.heroes)) for (const c of rta.fribbels.heroes) set.add(c);
    if (Array.isArray(rta.manualOwned)) for (const c of rta.manualOwned) set.add(c);
    const gear = readJSON('rta-gear-v1') || {};
    if (Array.isArray(gear.items)) for (const it of gear.items) if (it && it.equipped) set.add(it.equipped);
    return set;
  }

  function myBuildFor(code) {
    const gear = readJSON('rta-gear-v1') || {};
    if (!Array.isArray(gear.items)) return null;
    const worn = gear.items.filter((x) => x && x.equipped === code);
    if (!worn.length) return null;
    const base = FRI_STATS[code];
    const stats = base && B ? B.heroStats(base, worn) : null;
    const sets = stats ? stats.sets.filter((x) => x.full > 0).map((x) => (G && G.SETS[x.set] ? G.SETS[x.set][0] : x.set)) : [];
    const avgScore = S ? Math.round((worn.reduce((a, it) => a + S.gameScore(it), 0) / worn.length) * 10) / 10 : null;
    return { stats, sets, avgScore, source: gear.fileKind === 'aria' ? 'Aria Importer' : gear.fileKind === 'coach' ? 'Epic7Coach Tool' : 'Fribbels' };
  }

  const tagsOf = (code) => (window.HeroInfo ? window.HeroInfo.tagList(code) : []);
  const mechOf = (code) => (K ? K.mechanics(code) : []);
  const openerOf = (code) => (K ? K.opener(code) : null);
  const rolesOf = (h) => Lib.heroRoles(h, { tags: tagsOf(h.code), mechanics: mechOf(h.code), opener: openerOf(h.code) });
  const portrait = (c, cls = 'pt') => `<img class="${cls}" loading="lazy" alt="" src="${esc(R.PORTRAIT_URL(c))}" onerror="this.classList.add('broken')" />`;

  // ---- Tabs -------------------------------------------------------------------------------------------------------
  function showTab(name) {
    if (!document.querySelector(`.ltab[data-ltab="${name}"]`)) name = 'heroes';
    document.querySelectorAll('.ltab').forEach((p) => p.classList.toggle('active', p.dataset.ltab === name));
    document.querySelectorAll('#lib-tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.ltab === name));
    try { localStorage.setItem(TAB_KEY, name); } catch (_) { /* ignore */ }
    if (name === 'heroes') renderHeroes();
    else if (name === 'artifacts') renderArtifacts();
    else if (name === 'tiers') renderTierList();
  }
  $('#lib-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ltab]');
    if (b) showTab(b.dataset.ltab);
  });

  // ---- 1. Hero Library --------------------------------------------------------------------------------------------
  let selHero = null;
  let selBuildIdx = 0;

  function initHeroFilters() {
    $('#lh-el').innerHTML = '<option value="">All elements</option>' + Object.entries(R.ELEMENT_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    $('#lh-role').innerHTML = '<option value="">All classes</option>' + Object.entries(R.ROLE_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    $('#lh-arch').innerHTML = '<option value="">All roles</option>' + Lib.ROLE_ORDER.map((k) => `<option value="${k}">${esc(Lib.ROLE_COLORS[k].label)}</option>`).join('');
    $('#lh-legend').innerHTML = Lib.ROLE_ORDER.map((k) => {
      const rc = Lib.ROLE_COLORS[k];
      return `<span class="lh-leg"><i style="background:${rc.color}"></i>${esc(rc.label)}</span>`;
    }).join('');
  }

  function borderStyle(roles) {
    if (!roles.length) return '';
    if (roles.length === 1) return `--rc1:${roles[0].color};--rc2:${roles[0].color}`;
    return `--rc1:${roles[0].color};--rc2:${roles[1].color}`;
  }

  function renderBuildCompare() {
    const box = $('#lh-compare');
    if (!selHero || !byCode.has(selHero)) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const h = byCode.get(selHero);
    const roles = rolesOf(h);
    const base = FRI_STATS[h.code] || null;
    const builds = Lib.heroBuilds(h.code, { knowledge: K, myBuild: myBuildFor(h.code), base });
    if (selBuildIdx >= builds.length) selBuildIdx = 0;
    const b = builds[selBuildIdx] || null;
    const tags = tagsOf(h.code);
    const mechs = mechOf(h.code);

    const tabsHtml = builds.length
      ? `<div class="btn-row lh-btabs">${builds
          .map((x, i) => `<button class="btn${i === selBuildIdx ? ' primary' : ''}" data-lh-build="${i}">${esc(x.label)}${x.share ? ` (${x.share}%)` : ''}</button>`)
          .join('')}</div>`
      : '<p class="hint">No build variants recorded for this hero yet.</p>';

    const buildBody = b
      ? `<div class="lh-bcard">
          <div class="hint"><span class="src know">${esc(b.source)}</span>${b.share ? ` · used in <b>${b.share}%</b> of top-player builds` : ''}${b.startCR ? ` · Start CR <b>${b.startCR}%</b>` : ''}${b.avgScore ? ` · Avg Equipment Score <b>${b.avgScore}</b>` : ''}</div>
          <div class="lh-bmeta">
            <div><b>Sets:</b> ${b.sets.length ? esc(b.sets.join(' + ')) : 'Any'}</div>
            ${b.artifact ? `<div><b>Artifact:</b> ${esc(b.artifact)}</div>` : ''}
            ${b.estSpeed && !b.stats ? `<div><b>Estimated Speed target:</b> ~${b.estSpeed} Spd <span class="hint">(from base ${base.spd} + sets + Start CR)</span></div>` : ''}
          </div>
          ${b.stats ? `<div class="rb-stats">
            <div class="rb-stat"><span>Spd</span><b>${b.stats.spd}</b></div>
            <div class="rb-stat"><span>Atk</span><b>${b.stats.atk.toLocaleString('en-US')}</b></div>
            <div class="rb-stat"><span>HP</span><b>${b.stats.hp.toLocaleString('en-US')}</b></div>
            <div class="rb-stat"><span>Def</span><b>${b.stats.def.toLocaleString('en-US')}</b></div>
            <div class="rb-stat"><span>CC</span><b>${b.stats.chc}%</b></div>
            <div class="rb-stat"><span>CD</span><b>${b.stats.chd}%</b></div>
            <div class="rb-stat"><span>Eff</span><b>${b.stats.eff}%</b></div>
            <div class="rb-stat"><span>Res</span><b>${b.stats.efr}%</b></div>
          </div>` : ''}
        </div>`
      : '';

    const compareAll = builds.length > 1
      ? `<details class="lh-all"><summary>Compare all ${builds.length} builds side-by-side</summary>
          <div class="table-wrap"><table class="mini"><thead><tr><th>Build</th><th>Sets</th><th>Artifact</th><th>Speed / CR</th><th>Source</th></tr></thead>
          <tbody>${builds.map((x) => `<tr><td><b>${esc(x.label)}</b></td><td>${esc(x.sets.join(' + ') || '—')}</td><td>${esc(x.artifact || '—')}</td><td>${x.stats ? `${x.stats.spd} Spd · ${x.stats.chd}% CD` : x.estSpeed ? `~${x.estSpeed} Spd (CR ${x.startCR || '—'}%)` : '—'}</td><td><span class="src know">${esc(x.source)}</span></td></tr>`).join('')}</tbody></table></div>
        </details>`
      : '';

    const codexUrl = window.E7ExtTools && window.E7ExtTools.E7CODEX ? window.E7ExtTools.E7CODEX.heroUrl(h.name) : 'https://e7codex.com/';
    box.classList.remove('hidden');
    box.innerHTML = `<div class="lh-chead">${portrait(h.code)}<div><h3>${esc(h.name)}</h3>
        <div class="hint">${esc(R.ELEMENT_LABEL[h.element] || h.element)} · ${esc(R.ROLE_LABEL[h.role] || h.role)}${base ? ` · Base Spd ${base.spd} · Atk ${base.atk} · HP ${base.hp} · Def ${base.def}` : ''}</div>
        <div class="lh-rchips">${roles.map((rc) => `<span class="tag" style="border-color:${rc.color};color:${rc.color}">${esc(rc.label)}</span>`).join('')}</div></div>
        <span class="spacer"></span>
        <a class="btn" href="${esc(codexUrl)}" target="_blank" rel="noopener" title="Open live model, skins &amp; animations on E7 Codex">E7 Codex ↗</a>
        <button class="btn" data-hero="${esc(h.code)}">Skills &amp; notes</button>
        <button class="btn" id="lh-close">Close</button></div>
      ${tags.length || mechs.length ? `<div class="hi-tags">${tags.map((t) => `<span class="tag">${esc(t.tag)}</span>`).join('')}${mechs.map((m) => `<span class="tag">${esc(m.label)}</span>`).join('')}</div>` : ''}
      <h4>Suggested &amp; equipped builds</h4>
      ${tabsHtml}${buildBody}${compareAll}`;
  }

  function renderHeroes() {
    const owned = ownedSet();
    const list = Lib.filterHeroes(HEROES, {
      q: $('#lh-q').value,
      element: $('#lh-el').value,
      role: $('#lh-role').value,
      roleTag: $('#lh-arch').value,
      ownedOnly: $('#lh-owned').checked,
      ownedSet: owned,
      tagsOf,
      mechOf,
      rolesOf,
    });
    $('#lh-count').textContent = `${list.length} of ${HEROES.length} heroes`;
    $('#lh-grid').innerHTML = list
      .map((h) => {
        const roles = rolesOf(h);
        const cls = roles.length > 1 ? 'lh-card dual' : 'lh-card';
        const title = `${h.name} (${roles.map((x) => x.label).join(' + ')})`;
        return `<button class="${cls}${selHero === h.code ? ' sel' : ''}" data-lh-pick="${esc(h.code)}" style="${borderStyle(roles)}" title="${esc(title)}">
          ${portrait(h.code, 'pt sm')}
          <span class="lh-name">${esc(h.name)}</span>
          <span class="lh-sub">${roles.map((x) => `<i style="background:${x.color}" title="${esc(x.label)}"></i>`).join('')}</span>
        </button>`;
      })
      .join('') || '<p class="hint">No heroes match that filter or skill effect.</p>';
    renderBuildCompare();
  }

  ['#lh-q', '#lh-el', '#lh-role', '#lh-arch', '#lh-owned'].forEach((s) => $(s).addEventListener('input', renderHeroes));
  $('#lh-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lh-pick]');
    if (!b) return;
    selHero = b.dataset.lhPick;
    selBuildIdx = 0;
    renderHeroes();
    $('#lh-compare').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('#lh-compare').addEventListener('click', (e) => {
    if (e.target.id === 'lh-close') {
      selHero = null;
      return renderHeroes();
    }
    const b = e.target.closest('[data-lh-build]');
    if (b) {
      selBuildIdx = Number(b.dataset.lhBuild) || 0;
      renderBuildCompare();
    }
  });

  // ---- 2. Artifact Library ----------------------------------------------------------------------------------------
  const usageMap = Lib.artifactUsage(K, HEROES);
  let artEffects = readJSON(ART_CACHE_KEY) || { fetchedAt: 0, byId: {}, byName: {} };
  let artLoading = false;

  async function loadArtifactEffects() {
    if (artLoading || !CB) return;
    artLoading = true;
    $('#la-status').textContent = 'Loading artifact descriptions from CeciliaBot…';
    try {
      const r = await fetch(`${CB.API}/getList?list=artifact`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const list = await r.json();
      const byId = {};
      const byName = {};
      for (const a of list || []) {
        if (!a || !a.name) continue;
        const desc = a.description || a.skillDescription || a.effect || '';
        const entry = { slug: a._id || a.id, name: a.name, role: a.role || '', rarity: a.rarity || 5, effect: desc, values: a.values || [] };
        if (a.id) byId[a.id] = entry;
        byName[a.name.toLowerCase()] = entry;
      }
      artEffects = { fetchedAt: Date.now(), byId, byName };
      try { localStorage.setItem(ART_CACHE_KEY, JSON.stringify(artEffects)); } catch (_) { /* ignore */ }
      $('#la-status').textContent = `Loaded ${Object.keys(byName).length} artifact entries from CeciliaBot.`;
    } catch (e) {
      $('#la-status').textContent = `Offline / couldn't load CeciliaBot effects (${e.message}). Showing Fribbels list + E7DaT usage.`;
    } finally {
      artLoading = false;
      renderArtifacts();
    }
  }

  async function loadOneArtifact(code, name) {
    if (!CB) return '';
    const cached = artEffects.byId[code] || artEffects.byName[name.toLowerCase()];
    if (cached && cached.effect) return CB.renderText(cached.effect, cached.values || []);
    if (!cached || !cached.slug) return '';
    try {
      const r = await fetch(`${CB.API}/getItem?list=artifact&id=${encodeURIComponent(cached.slug)}`);
      if (!r.ok) return '';
      const d = await r.json();
      const eff = d.description || (d.skill && d.skill.description) || '';
      const vals = (d.skill && d.skill.values) || d.values || [];
      cached.effect = eff;
      cached.values = vals;
      try { localStorage.setItem(ART_CACHE_KEY, JSON.stringify(artEffects)); } catch (_) { /* ignore */ }
      return eff ? CB.renderText(eff, vals) : '';
    } catch (_) {
      return '';
    }
  }

  function allArtifacts() {
    return FRI_ARTS.map((a) => {
      const extra = artEffects.byId[a.code] || artEffects.byName[a.name.toLowerCase()] || null;
      const u = usageMap[a.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()] || [];
      return {
        code: a.code,
        name: a.name,
        role: a.role || (extra && extra.role) || '',
        rarity: a.rarity || (extra && extra.rarity) || 5,
        effect: (extra && extra.effect) || '',
        values: (extra && extra.values) || [],
        users: u,
      };
    });
  }

  function renderArtifacts() {
    const showEff = $('#la-show-eff').checked;
    const groupSame = $('#la-group').checked;
    let list = allArtifacts();
    if (groupSame) list = Lib.groupIdenticalArtifacts(list);
    list = Lib.filterArtifacts(list, {
      q: $('#la-q').value,
      role: $('#la-role').value,
      rarity: Number($('#la-rar').value) || 0,
      usedOnly: $('#la-used').checked,
    });
    list.sort((a, b) => (b.users.length - a.users.length) || (b.rarity - a.rarity) || a.name.localeCompare(b.name));
    $('#la-count').textContent = `${list.length} artifact${list.length === 1 ? '' : 's'}${groupSame ? ' (identical effects grouped)' : ''}`;
    $('#la-grid').innerHTML = list
      .slice(0, 120)
      .map((a) => {
        const effHtml = showEff
          ? `<div class="la-eff">${a.effect ? (CB ? CB.renderText(a.effect, a.values) : esc(a.effect)) : '<span class="hint">Click "Load effects" above or open to fetch description.</span>'}</div>`
          : '';
        const clonesHtml = a.clones && a.clones.length
          ? `<div class="hint small"><b>Same effect:</b> ${a.clones.map((c) => esc(c.name)).join(', ')}</div>`
          : '';
        const usersHtml = a.users.length
          ? `<div class="la-users">${a.users.slice(0, 6).map((u) => `<span class="clickable la-u" data-hero="${esc(u.code)}" title="${esc((byCode.get(u.code) || {}).name || u.code)} (${u.share}%)">${portrait(u.code, 'pt xs')}</span>`).join('')}${a.users.length > 6 ? `<span class="hint small">+${a.users.length - 6}</span>` : ''}</div>`
          : '<div class="hint small">No top-player usage recorded</div>';
        return `<div class="la-card" data-la-code="${esc(a.code)}" data-la-name="${esc(a.name)}">
          <div class="la-head"><b>${esc(a.name)}</b> <span class="hint">${a.rarity}★${a.role ? ' · ' + esc(R.ROLE_LABEL[a.role] || a.role) : ' · Any'}</span></div>
          ${clonesHtml}${effHtml}${usersHtml}
        </div>`;
      })
      .join('') || '<p class="hint">No artifacts match.</p>';
  }

  $('#la-role').innerHTML = '<option value="">All classes</option>' + Object.entries(R.ROLE_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  ['#la-q', '#la-role', '#la-rar', '#la-used', '#la-group'].forEach((s) => $(s).addEventListener('input', renderArtifacts));
  $('#la-show-eff').addEventListener('change', () => {
    if ($('#la-show-eff').checked && (!artEffects.fetchedAt || Date.now() - artEffects.fetchedAt > MAX_AGE)) loadArtifactEffects();
    else renderArtifacts();
  });
  $('#la-load-eff').addEventListener('click', loadArtifactEffects);
  $('#la-grid').addEventListener('click', async (e) => {
    if (e.target.closest('[data-hero]')) return;
    const card = e.target.closest('.la-card');
    if (!card || card.querySelector('.la-eff-open')) return;
    const html = await loadOneArtifact(card.dataset.laCode, card.dataset.laName);
    if (html) card.insertAdjacentHTML('beforeend', `<div class="la-eff la-eff-open">${html}</div>`);
  });

  // ---- 3. Tier List Builder ---------------------------------------------------------------------------------------
  function fallbackBoard() {
    return Lib.defaultTiers(HEROES, { knowledge: K });
  }
  let tierBoard = Lib.normalizeBoard(readJSON(TIER_KEY), fallbackBoard());
  let pickedCode = null;

  function saveTierBoard() {
    try { localStorage.setItem(TIER_KEY, JSON.stringify(tierBoard)); } catch (_) { /* ignore */ }
  }

  function renderTierList() {
    const owned = ownedSet();
    const onlyOwned = $('#lt-owned').checked;
    $('#lt-source').textContent = tierBoard.source || 'E7DaT knowledge';
    $('#lt-board').innerHTML = tierBoard.tiers
      .map((t) => {
        const heroes = t.heroes.filter((c) => byCode.has(c) && (!onlyOwned || owned.has(c)));
        return `<div class="lt-row" data-lt-tier="${esc(t.id)}">
          <div class="lt-label" style="background:${esc(t.color)}">
            <b>${esc(t.name)}</b>
            <span class="lt-tacts"><button class="link" data-lt-ren="${esc(t.id)}" title="Rename tier">✎</button><button class="link" data-lt-del="${esc(t.id)}" title="Remove tier">✕</button></span>
          </div>
          <div class="lt-drop" data-lt-drop="${esc(t.id)}">
            ${heroes.map((c) => `<button class="lt-chip${pickedCode === c ? ' sel' : ''}" draggable="true" data-lt-hero="${esc(c)}" title="${esc((byCode.get(c) || {}).name || c)} (drag or click to move)">${portrait(c, 'pt sm')}<span>${esc((byCode.get(c) || {}).name || c)}</span></button>`).join('') || '<span class="hint small">Drop or move heroes here</span>'}
          </div>
        </div>`;
      })
      .join('');
    $('#lt-move-tier').innerHTML = tierBoard.tiers.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  }

  $('#lt-allheroes').innerHTML = HEROES.map((h) => `<option value="${esc(h.name)}"></option>`).join('');
  $('#lt-owned').addEventListener('change', renderTierList);

  $('#lt-add-hero').addEventListener('click', () => {
    const q = $('#lt-hero-in').value.trim();
    const h = HEROES.find((x) => R.normName(x.name) === R.normName(q));
    if (!h) return;
    const tid = $('#lt-move-tier').value || (tierBoard.tiers[0] && tierBoard.tiers[0].id);
    tierBoard = Lib.moveHero(tierBoard, h.code, tid);
    saveTierBoard();
    $('#lt-hero-in').value = '';
    renderTierList();
  });

  $('#lt-add-tier').addEventListener('click', async () => {
    const name = await window.E7Ask('New tier name?', 'Niche');
    if (!name || !name.trim()) return;
    const palette = ['#e05858', '#e69138', '#d4b846', '#58b368', '#5c8bd6', '#9b6ee6', '#5ea8a7'];
    tierBoard = {
      ...tierBoard,
      source: 'my tier list',
      tiers: [...tierBoard.tiers, { id: 't' + Date.now().toString(36), name: name.trim().slice(0, 24), color: palette[tierBoard.tiers.length % palette.length], heroes: [] }],
    };
    saveTierBoard();
    renderTierList();
  });

  $('#lt-reset').addEventListener('click', () => {
    if (!confirm('Reset tier list back to the automatic default?')) return;
    tierBoard = fallbackBoard();
    try { localStorage.removeItem(TIER_KEY); } catch (_) { /* ignore */ }
    pickedCode = null;
    renderTierList();
  });

  let dragCode = null;
  $('#lt-board').addEventListener('dragstart', (e) => {
    const chip = e.target.closest('[data-lt-hero]');
    if (!chip) return;
    dragCode = chip.dataset.ltHero;
    e.dataTransfer.setData('text/plain', dragCode);
  });
  $('#lt-board').addEventListener('dragover', (e) => {
    if (e.target.closest('[data-lt-drop]')) e.preventDefault();
  });
  $('#lt-board').addEventListener('drop', (e) => {
    const drop = e.target.closest('[data-lt-drop]');
    if (!drop) return;
    e.preventDefault();
    const code = dragCode || e.dataTransfer.getData('text/plain');
    dragCode = null;
    if (!code) return;
    tierBoard = Lib.moveHero(tierBoard, code, drop.dataset.ltDrop);
    saveTierBoard();
    renderTierList();
  });
  $('#lt-board').addEventListener('click', async (e) => {
    const ren = e.target.closest('[data-lt-ren]');
    if (ren) {
      const t = tierBoard.tiers.find((x) => x.id === ren.dataset.ltRen);
      if (!t) return;
      const name = await window.E7Ask('Rename tier:', t.name);
      if (!name || !name.trim()) return;
      t.name = name.trim().slice(0, 24);
      tierBoard.source = 'my tier list';
      saveTierBoard();
      return renderTierList();
    }
    const del = e.target.closest('[data-lt-del]');
    if (del) {
      if (tierBoard.tiers.length <= 1) return;
      tierBoard = { ...tierBoard, source: 'my tier list', tiers: tierBoard.tiers.filter((x) => x.id !== del.dataset.ltDel) };
      saveTierBoard();
      return renderTierList();
    }
    const chip = e.target.closest('[data-lt-hero]');
    if (chip) {
      pickedCode = pickedCode === chip.dataset.ltHero ? null : chip.dataset.ltHero;
      return renderTierList();
    }
    const drop = e.target.closest('[data-lt-drop]');
    if (drop && pickedCode) {
      tierBoard = Lib.moveHero(tierBoard, pickedCode, drop.dataset.ltDrop);
      pickedCode = null;
      saveTierBoard();
      renderTierList();
    }
  });

  // Export tier list as PNG image using offscreen Canvas
  $('#lt-png').addEventListener('click', () => {
    const W = 1080;
    const cols = 8;
    const cellW = 114;
    const cellH = 40;
    const labelW = 120;
    const pad = 16;
    const rows = tierBoard.tiers.map((t) => {
      const n = Math.max(1, t.heroes.length);
      const lines = Math.ceil(n / cols);
      return { t, h: Math.max(58, lines * cellH + 18) };
    });
    const H = 64 + rows.reduce((a, r) => a + r.h + 8, 0) + 24;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#12131a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#e8dec6';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(`Orbis Lens · Tier List (${tierBoard.source || 'custom'})`, pad, 38);
    let y = 58;
    for (const r of rows) {
      ctx.fillStyle = r.t.color || '#5c8bd6';
      ctx.fillRect(pad, y, labelW, r.h);
      ctx.fillStyle = '#111';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(r.t.name, pad + 14, y + Math.round(r.h / 2) + 7);
      ctx.fillStyle = '#1c1f2b';
      ctx.fillRect(pad + labelW + 4, y, W - pad * 2 - labelW - 4, r.h);
      ctx.font = '12px system-ui, sans-serif';
      r.t.heroes.forEach((c, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = pad + labelW + 12 + col * cellW;
        const cy = y + 10 + row * cellH;
        ctx.fillStyle = '#272b3b';
        ctx.fillRect(x, cy, cellW - 8, cellH - 8);
        ctx.fillStyle = '#e7eaf3';
        const nm = ((byCode.get(c) || {}).name || c).slice(0, 14);
        ctx.fillText(nm, x + 6, cy + 20);
      });
      y += r.h + 8;
    }
    const a = document.createElement('a');
    a.href = cv.toDataURL('image/png');
    a.download = `orbis-lens-tierlist-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  });

  // ---- 4. Models & Art (E7 Codex opt-in viewer, DEVLOG #156) ------------------------------------------------------
  if ($('#codex-show')) {
    const codexSite = (window.E7ExtTools && window.E7ExtTools.E7CODEX && window.E7ExtTools.E7CODEX.site) || 'https://e7codex.com/';
    $('#codex-show').addEventListener('click', () => {
      const wrap = $('#codex-wrap');
      if (!wrap.querySelector('iframe')) {
        wrap.innerHTML = `<iframe class="ext-frame" src="${esc(codexSite)}" title="E7 Codex" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer"></iframe>`;
      }
      wrap.classList.remove('hidden');
      $('#codex-show').classList.add('hidden');
      $('#codex-hide').classList.remove('hidden');
    });
    $('#codex-hide').addEventListener('click', () => {
      $('#codex-wrap').classList.add('hidden');
      $('#codex-show').classList.remove('hidden');
      $('#codex-hide').classList.add('hidden');
    });
  }

  // Refresh hero tags when CeciliaBot list finishes loading
  if (window.HeroInfo && window.HeroInfo.onTagsReady) window.HeroInfo.onTagsReady(renderHeroes);

  initHeroFilters();
  const savedTab = (() => { try { return localStorage.getItem(TAB_KEY); } catch (_) { return null; } })();
  showTab(location.hash ? location.hash.slice(1) : savedTab || 'heroes');
})();
