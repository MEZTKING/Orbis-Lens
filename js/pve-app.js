/*
 * The PvE page (DEVLOG #124): your own setups per content and stage (js/pve.js; localStorage['e7-pve']).
 * Owned heroes and speeds are only READ from the RTA Helper's store on this PC (gear.txt import, owned ticks, speeds
 * you typed): source labels 'Fribbels' / 'my speeds'. Nothing of it is copied into the PvE store.
 * #128: more stat targets per hero (crit chance, crit damage, effectiveness, effect resistance, health) checked against
 * the stats worked out from the hero's gear.txt build (E7PvE.myHeroes, no artifact / exclusive equipment), and
 * "Gear this team": links to Auto-gear on the Gear page filled with a hero's targets (E7PvE.gearLink).
 */
(function () {
  'use strict';
  const P = window.E7PvE;
  const R = window.RTARoster;
  const S = window.RTASources || {};
  const HEROES = S.allHeroes || (S.officialSnapshot && S.officialSnapshot.heroes) || [];
  const NAME = new Map(HEROES.map((h) => [h.code, h.name]));
  const $ = (q) => document.querySelector(q);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nameOf = (c) => NAME.get(c) || c;
  const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '?' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const codeOf = (text) => {
    const q = R.normName(text);
    if (!q) return null;
    const h = HEROES.find((x) => R.normName(x.name) === q) || HEROES.find((x) => R.normName(x.name).startsWith(q)) || HEROES.find((x) => R.normName(x.name).includes(q));
    return h ? h.code : null;
  };
  const hero = (c) => `<span class="hchip"><img class="pt sm" loading="lazy" alt="" src="${esc(R.PORTRAIT_URL(c))}" onerror="this.classList.add('broken')" />${esc(nameOf(c))}</span>`;

  let store = load();
  let cur = store.contents[0] ? store.contents[0].id : null;
  let stage = '';
  let editing = null;
  function load() {
    try {
      return P.normalize(JSON.parse(localStorage.getItem(P.KEY) || 'null'));
    } catch (_) {
      return P.empty();
    }
  }
  function save() {
    try {
      localStorage.setItem(P.KEY, JSON.stringify(store));
    } catch (e) {
      alert('Could not save (storage full?): ' + e.message);
    }
  }
  /** What I own, how fast my heroes are and their other stats, read from the RTA Helper's store (never written). */
  function roster() {
    let s = null;
    try {
      s = JSON.parse(localStorage.getItem('rta-helper-v2') || 'null');
    } catch (_) { /* none */ }
    const r = P.myHeroes(s, (S.fribbelsSnapshot || {}).stats);
    r.typed = new Set(Object.entries((s && s.mySpeeds) || {}).filter(([, v]) => Number(v) > 0).map(([c]) => c));
    return r;
  }
  const MORE = P.STATS.filter((x) => x.key !== 'speed');
  const STAT = new Map(P.STATS.map((x) => [x.key, x]));
  const fmt = (st, v) => `${Number(v).toLocaleString('en-US')}${st.unit}`;

  // Expedition and Trial of Constellation as the game showed them (DEVLOG #131; source 'read from the game')
  const G = window.E7PvEProgress;
  const progress = () => {
    try {
      return G ? G.normalize(JSON.parse(localStorage.getItem(G.KEY) || 'null')) : null;
    } catch (_) {
      return G ? G.empty() : null;
    }
  };
  const ago = (ms) => {
    const m = Math.round((Date.now() - ms) / 60000);
    return m < 2 ? 'just now' : m < 90 ? `${m} min ago` : m < 36 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
  };
  function renderProgress() {
    const box = $('#pve-progress');
    const p = progress();
    const rows = p ? G.constellation(p) : [];
    const e = p && p.expedition;
    box.classList.toggle('hidden', !e && !rows.length);
    if (!e && !rows.length) return;
    const src = '<span class="src game" title="Read by the game watcher from the game\'s screens (DEVLOG #131)">read from the game</span>';
    let h = `<h3>Progress ${src}</h3>`;
    if (e) {
      const left = e.refreshAt ? e.refreshAt - Date.now() : null;
      h += `<div class="pve-prog" id="pve-exp"><b>Expedition</b> <span class="hint">seen ${esc(ago(e.at))}</span>
        <ul class="plain-list">${e.posters.map((x) => `<li><b>${esc(x.boss)}</b>${x.area ? ` <span class="hint">${esc(x.area)}</span>` : ''} · Completed: ${x.completed === null ? '?' : x.completed}${x.found !== null || x.fights !== null ? ` <span class="hint" title="The two counts under the poster, as the game shows them (magnifier, crossed swords)">· ${x.found === null ? '?' : x.found} / ${x.fights === null ? '?' : x.fights}</span>` : ''}</li>`).join('')}</ul>
        <span class="hint">${e.sweepFriends !== null ? `Sweep friends' posters: ${e.sweepFriends} · ` : ''}${e.sweepMine !== null ? `my posters: ${e.sweepMine} · ` : ''}${left === null ? '' : left > 0 ? `refresh in about ${Math.max(1, Math.round(left / 3600e3))} h` : 'refreshed since: open the Expedition again'}${e.periodLeft ? ` · period: ${esc(e.periodLeft)} left` : ''}</span></div>`;
    }
    for (const r of rows) {
      const done = r.bosses.filter((b) => b.clear).length;
      h += `<div class="pve-prog pve-con" data-diff="${esc(r.diff)}"><b>Trial of Constellation · ${esc(r.diff)}</b> <span class="hint">${done} of ${r.bosses.length} seen are CLEAR</span>
        <div class="pve-bosses">${r.bosses
          .map((b) => `<div class="pve-boss${b.clear ? ' clear' : ''}" data-slot="${b.slot}" title="Boss ${b.slot + 1} from the top · seen ${esc(ago(b.seenAt))}">${b.pic ? `<img src="${esc(b.pic)}" alt="" />` : ''}<span class="pve-boss-name">${esc(b.name || `Boss ${b.slot + 1}`)}</span><span class="rv ${b.clear ? 'ok' : 'bad'}">${b.clear ? 'CLEAR' : 'not yet'}</span><button class="btn pve-boss-btn" data-name-boss>Name</button></div>`)
          .join('')}</div></div>`;
    }
    h += '<p class="hint">Updated by itself while "Watch game" runs: open the Expedition or a Trial of Constellation boss in the game. Bosses are kept by their place on the arc and their picture; a name you give is used again when the same picture comes back.</p>';
    box.innerHTML = h;
  }
  $('#pve-progress').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-name-boss]');
    if (!btn) return;
    const diff = btn.closest('[data-diff]').dataset.diff;
    const slot = Number(btn.closest('[data-slot]').dataset.slot);
    const p = progress();
    const b = p.bosses.find((x) => x.diff === diff && x.slot === slot);
    const name = await window.E7Ask('Name of this boss', (b && b.name) || '');
    if (!name || !G.nameBoss(p, diff, slot, name)) return;
    try {
      localStorage.setItem(G.KEY, JSON.stringify(p));
    } catch (_) { /* storage full */ }
    renderProgress();
  });

  function render() {
    renderProgress();
    const c = store.contents.find((x) => x.id === cur) || store.contents[0] || null;
    cur = c ? c.id : null;
    $('#pve-contents').innerHTML = store.contents.map((x) => `<button class="tab${x.id === cur ? ' active' : ''}" data-content="${esc(x.id)}">${esc(x.name)} <span class="hint">${store.setups.filter((u) => u.contentId === x.id).length || ''}</span></button>`).join('') || '<span class="hint">No content yet: add one below.</span>';
    const stages = c ? [...new Set([...c.stages, ...store.setups.filter((u) => u.contentId === c.id).map((u) => u.stage).filter(Boolean)])] : [];
    if (stage && !stages.includes(stage)) stage = '';
    $('#pve-stages').innerHTML = c && stages.length ? `<span class="hint">Stage:</span><button class="btn${stage ? '' : ' primary'}" data-stage="">All</button>${stages.map((x) => `<button class="btn${x === stage ? ' primary' : ''}" data-stage="${esc(x)}">${esc(x)}</button>`).join('')}` : '';
    $('#pve-stage-list').innerHTML = stages.map((x) => `<option value="${esc(x)}"></option>`).join('');
    const sm = P.summary(store);
    const ctx = roster();
    $('#pve-summary').textContent = `${sm.setups} setup${sm.setups === 1 ? '' : 's'} · ${sm.runs} runs logged (${sm.clears} cleared)${ctx.owned ? '' : ' · import gear.txt (Gear page) to see whether you own the heroes and what their stats are'}`;
    const rows = c ? P.list(store, c.id, stage, ctx) : [];
    $('#pve-setups').innerHTML = rows.length
      ? rows
          .map(({ setup: u, record: r, ready: rd }) => {
            const tgt = (code) => {
              const t = u.targets[code];
              if (!t) return '';
              const parts = P.STATS.filter((st) => t[st.key]).map((st) => {
                const have = P.mine(code, st.key, ctx);
                const src = st.key === 'speed' && ctx.typed.has(code) ? 'my speeds' : 'Fribbels: gear.txt, without artifact and exclusive equipment';
                return `<span class="pve-t">${esc(st.name)} ${fmt(st, t[st.key])}+${have === null ? '' : ` <span class="rv ${have < t[st.key] ? 'bad' : 'ok'}" title="Yours (${esc(src)})">yours ${fmt(st, have)}</span>`}</span>`;
              });
              if (t.note) parts.push(esc(t.note));
              return `<span class="meta">${parts.join(' · ')}</span>`;
            };
            const gearA = (code) => `<a class="pve-gear" href="${esc(P.gearLink(u, code))}" title="Open Auto-gear on the Gear page with ${esc(nameOf(code))}'s targets as minimums">Gear ${esc(nameOf(code))}</a>`;
            const state = rd.missing.length
              ? `<span class="rv bad">You do not own: ${rd.missing.map((x) => esc(nameOf(x))).join(', ')}</span>`
              : rd.short.length
                ? `<span class="rv bad">Below target: ${rd.short.map((x) => `${esc(nameOf(x.code))} ${esc(STAT.get(x.stat).name)} ${fmt(STAT.get(x.stat), x.have)} of ${fmt(STAT.get(x.stat), x.need)}`).join(', ')}</span>`
                : ctx.owned
                  ? `<span class="rv ok">You can field it</span>${rd.unknown.length ? ` <span class="hint">(stats not known yet for ${rd.unknown.map((x) => esc(nameOf(x))).join(', ')}: they come from the gear.txt import on the Gear page, and speed also from the speeds you type on the RTA page.)</span>` : ''}`
                  : '';
            const rec = r.runs ? `<b>${r.clears}</b> cleared · ${r.fails} failed <span class="hint">(${Math.round(r.rate * 100)}%)</span> <span class="src learned">learned</span>` : '<span class="hint">No runs logged yet</span>';
            return `<div class="card wide pve-setup" data-setup="${esc(u.id)}">
              <h3>${esc(u.name)} ${u.stage ? `<span class="hint">${esc(u.stage)}</span>` : ''} ${u.from === 'game' ? '<span class="src game" title="Read by the game watcher on the game\'s team screen (DEVLOG #130)">read from the game</span>' : '<span class="src notes">my notes</span>'}</h3>
              ${u.from === 'game' ? `<p class="hint pve-seen">Seen on the team screen ${u.seen.n} time${u.seen.n === 1 ? '' : 's'}, last ${esc(when(u.seen.last))}. Rename the stage with Edit: the next team for this boss and difficulty keeps your name.</p>` : ''}
              <ul class="plain-list pve-heroes">${P.teamsOf(u).map((tm, k, all) => `${all.length > 1 ? `<li class="pve-teamhead">Team ${k + 1}</li>` : ''}${tm.map((x) => `<li>${hero(x)} ${tgt(x)} ${gearA(x)}</li>`).join('')}`).join('')}</ul>
              ${u.note ? `<p class="hint">${esc(u.note)}</p>` : ''}
              <div>${state}</div>
              <div class="btn-row"><span>${rec}</span><span class="spacer"></span><a class="btn" data-gear-team href="${esc(P.gearLink(u, u.heroes[0]))}" title="Opens Auto-gear on the Gear page for ${esc(nameOf(u.heroes[0]))} with this setup's targets as minimums; from there you step through the other heroes">Gear this team</a><button class="btn" data-run="clear">Cleared</button><button class="btn" data-run="fail">Failed</button><button class="btn" data-undo${r.runs ? '' : ' disabled'} title="Take back the last run logged for this setup">Undo last</button><button class="btn" data-edit>Edit</button><button class="btn danger" data-del>Delete</button></div>
            </div>`;
          })
          .join('')
      : c
        ? `<p class="hint">No setup for ${esc(c.name)}${stage ? ` · ${esc(stage)}` : ''} yet. Write one below.</p>`
        : '';
    $('#pve-form-card').classList.toggle('hidden', !c);
    $('#pve-form-title').innerHTML = `${editing ? 'Edit setup' : `New setup for ${esc(c ? c.name : '')}`} <span class="src notes">my notes</span>`;
    $('#pve-cancel').classList.toggle('hidden', !editing);
  }
  function fillForm(u) {
    $('#pve-stage').value = u ? u.stage : stage;
    $('#pve-name').value = u ? u.name : '';
    $('#pve-note').value = u ? u.note : '';
    // a setup with several teams (#130): one row per hero with its team, plus one free row per team
    const teamOf = [];
    if (u && u.teams) P.teamsOf(u).forEach((tm, k) => tm.forEach(() => teamOf.push(k)));
    const nTeams = u && u.teams ? u.teams.length : 0;
    const rowsN = nTeams ? Math.min(P.MAX_TEAMED, u.heroes.length + nTeams) : 5;
    if (nTeams) for (let i = teamOf.length; i < rowsN; i++) teamOf.push((i - u.heroes.length) % nTeams);
    $('#pve-team').innerHTML = Array.from({ length: rowsN }, (_, i) => i)
      .map((i) => {
        const code = u && u.heroes[i];
        const t = (code && u.targets[code]) || {};
        const more = MORE.some((st) => t[st.key]);
        const tsel = nTeams ? `<select class="pve-tm" title="Which team">${Array.from({ length: nTeams }, (_, k) => `<option value="${k}"${teamOf[i] === k ? ' selected' : ''}>Team ${k + 1}</option>`).join('')}</select> ` : '';
        return `<tr><td>${tsel}<input class="pve-h" list="pve-heroes" placeholder="${nTeams || i < 4 ? `Hero ${i + 1}` : 'Hero 5 (when the content has five)'}" autocomplete="off" value="${esc(code ? nameOf(code) : '')}" /></td><td><input class="pve-s" type="number" min="0" placeholder="–" value="${t.speed || ''}" /></td><td><input class="pve-n" placeholder="" autocomplete="off" value="${esc(t.note || '')}" />
          <details class="pve-more"${more ? ' open' : ''}><summary>More targets${more ? '' : ' (crit, effectiveness, resistance, health)'}</summary><div class="pve-more-in">${MORE.map((st) => `<label>${esc(st.name[0].toUpperCase() + st.name.slice(1))}${st.unit ? ` (${st.unit})` : ''} at least <input class="pve-x" data-stat="${st.key}" type="number" min="0" placeholder="–" value="${t[st.key] || ''}" /></label>`).join('')}</div></details></td></tr>`;
      })
      .join('');
  }

  $('#pve-heroes').innerHTML = HEROES.map((h) => `<option value="${esc(h.name)}"></option>`).join('');
  $('#pve-contents').addEventListener('click', (e) => {
    const b = e.target.closest('[data-content]');
    if (!b) return;
    cur = b.dataset.content;
    stage = '';
    editing = null;
    fillForm(null);
    render();
  });
  $('#pve-stages').addEventListener('click', (e) => {
    const b = e.target.closest('[data-stage]');
    if (!b) return;
    stage = b.dataset.stage;
    if (!editing) $('#pve-stage').value = stage;
    render();
  });
  $('#pve-add-content').addEventListener('click', () => {
    const id = P.addContent(store, $('#pve-new-content').value);
    if (!id) return;
    $('#pve-new-content').value = '';
    cur = id;
    stage = '';
    save();
    fillForm(null);
    render();
  });
  $('#pve-new-content').addEventListener('keydown', (e) => e.key === 'Enter' && $('#pve-add-content').click());
  $('#pve-rename').addEventListener('click', async () => {
    const c = store.contents.find((x) => x.id === cur);
    if (!c) return;
    const name = await window.E7Ask('New name', c.name); // (js/ask.js: the desktop app has no window.prompt)
    if (name && P.renameContent(store, c.id, name)) {
      save();
      render();
    }
  });
  $('#pve-remove').addEventListener('click', () => {
    const c = store.contents.find((x) => x.id === cur);
    if (!c) return;
    const n = store.setups.filter((u) => u.contentId === c.id).length;
    if (!confirm(`Remove "${c.name}"${n ? ` with its ${n} setup${n === 1 ? '' : 's'} and their runs` : ''}?`)) return;
    P.removeContent(store, c.id);
    cur = null;
    save();
    render();
  });
  $('#pve-save').addEventListener('click', () => {
    const rows = [...document.querySelectorAll('#pve-team tr')];
    let heroes = [];
    const team = new Map();
    const targets = {};
    const bad = [];
    for (const tr of rows) {
      const text = tr.querySelector('.pve-h').value.trim();
      if (!text) continue;
      const code = codeOf(text);
      if (!code) {
        bad.push(text);
        continue;
      }
      heroes.push(code);
      const tm = tr.querySelector('.pve-tm');
      if (tm) team.set(code, Number(tm.value) || 0);
      targets[code] = { speed: tr.querySelector('.pve-s').value, note: tr.querySelector('.pve-n').value };
      for (const x of tr.querySelectorAll('.pve-x')) targets[code][x.dataset.stat] = x.value;
    }
    if (bad.length) return void ($('#pve-msg').textContent = `Not a hero name: ${bad.join(', ')}`);
    if (!heroes.length) return void ($('#pve-msg').textContent = 'Name at least one hero.');
    let teams;
    if (team.size) {
      // heroes team by team (in the order of the rows), teams that are left empty drop out
      heroes = [...heroes].sort((a, b) => team.get(a) - team.get(b));
      const sizes = [...new Set([...team.values()])].sort((a, b) => a - b).map((k) => [...team.values()].filter((v) => v === k).length);
      if (sizes.length > 1) teams = sizes;
    }
    const id = P.saveSetup(store, { id: editing || undefined, contentId: cur, stage: $('#pve-stage').value, name: $('#pve-name').value, heroes, teams, targets, note: $('#pve-note').value });
    if (!id) return;
    $('#pve-msg').textContent = 'Saved.';
    editing = null;
    save();
    fillForm(null);
    render();
  });
  $('#pve-cancel').addEventListener('click', () => {
    editing = null;
    fillForm(null);
    render();
  });
  $('#pve-setups').addEventListener('click', (e) => {
    const card = e.target.closest('[data-setup]');
    if (!card) return;
    const id = card.dataset.setup;
    const run = e.target.closest('[data-run]');
    if (run) {
      P.logRun(store, id, run.dataset.run);
    } else if (e.target.closest('[data-undo]')) {
      const last = store.runs.filter((r) => r.setupId === id).slice(-1)[0];
      if (last) P.removeRun(store, last.id);
    } else if (e.target.closest('[data-edit]')) {
      editing = id;
      fillForm(store.setups.find((u) => u.id === id));
      render();
      $('#pve-form-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    } else if (e.target.closest('[data-del]')) {
      if (!confirm('Delete this setup and its logged runs?')) return;
      P.removeSetup(store, id);
    } else return;
    save();
    render();
  });
  addEventListener('storage', (e) => {
    if (G && e.key === G.KEY) return void renderProgress();
    if (e.key !== P.KEY && e.key !== 'rta-helper-v2') return;
    if (e.key === P.KEY) store = load();
    render();
  });
  // ---- Labyrinth Camping Morale Optimizer (DEVLOG #156, E7Morale) ---------------------------------------------------
  const M = window.E7Morale;
  const CAMP_KEY = 'e7-cecilia-camping';
  let ceciliaCamp = (() => {
    try { return JSON.parse(localStorage.getItem(CAMP_KEY) || 'null'); } catch (_) { return null; }
  })();
  function runMorale() {
    const out = $('#morale-out');
    if (!out || !M) return;
    const campMap = M.buildCampingMap(HEROES, ceciliaCamp);
    const totalSupported = Object.keys(campMap).length;
    if ($('#morale-src')) $('#morale-src').textContent = ceciliaCamp ? `ceciliabot (${totalSupported})` : `built-in PvE (${totalSupported})`;
    const must = [codeOf($('#morale-must1') && $('#morale-must1').value), codeOf($('#morale-must2') && $('#morale-must2').value)].filter(Boolean);
    const poolMode = ($('#morale-pool') && $('#morale-pool').value) || 'all';
    const owned = roster().owned;
    const candidates = poolMode === 'owned' && owned && owned.size
      ? [...owned].filter((c) => campMap[c])
      : Object.keys(campMap);
    const teams = M.optimizeTeams(candidates, campMap, { mustInclude: must, limit: 6 });
    if (!teams.length) {
      out.innerHTML = `<p class="hint">${poolMode === 'owned' ? 'Not enough owned heroes with camping data yet — switch Hero pool to "All supported heroes" or click "Load full CeciliaBot camping data".' : 'Could not build a 4-hero camping team from the selected heroes (try clearing one Must-include field or loading full CeciliaBot data).'}</p>`;
      return;
    }
    out.innerHTML = teams
      .map((t, i) => `<div class="morale-row">
        <div class="morale-head"><b>#${i + 1} · +${t.morale} Morale</b> <span class="morale-team">${t.team.map(hero).join(' ')}</span></div>
        <div class="hint small">${t.picks.map((pk) => `<b>${esc(nameOf(pk.speaker))}</b>: ${esc(pk.topic)} (+${pk.gain})`).join(' · ')}</div>
      </div>`)
      .join('');
  }
  if ($('#morale-go') && M) {
    $('#morale-go').addEventListener('click', runMorale);
    $('#morale-pool').addEventListener('change', runMorale);
    $('#morale-load').addEventListener('click', async () => {
      $('#morale-msg').textContent = 'Fetching CeciliaBot CampingData.json…';
      try {
        const res = await fetch(M.CAMPING_URL);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        ceciliaCamp = data;
        try { localStorage.setItem(CAMP_KEY, JSON.stringify(data)); } catch (_) { /* full */ }
        $('#morale-msg').textContent = `Loaded ${Object.keys(data || {}).length} hero camping profiles from CeciliaBot.`;
        runMorale();
      } catch (e) {
        $('#morale-msg').textContent = `Could not fetch CeciliaBot camping data (${e.message}). Using built-in PvE set.`;
      }
    });
    $('#morale-sim-show').addEventListener('click', () => {
      const wrap = $('#morale-sim-wrap');
      if (!wrap.querySelector('iframe')) {
        wrap.innerHTML = `<iframe class="ext-frame" src="${esc(M.SIMULATOR_URL)}" title="CeciliaBot Camping Simulator" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer"></iframe>`;
      }
      wrap.classList.remove('hidden');
      $('#morale-sim-show').classList.add('hidden');
      $('#morale-sim-hide').classList.remove('hidden');
    });
    $('#morale-sim-hide').addEventListener('click', () => {
      $('#morale-sim-wrap').classList.add('hidden');
      $('#morale-sim-show').classList.remove('hidden');
      $('#morale-sim-hide').classList.add('hidden');
    });
    runMorale();
  }

  // ---- Epic7 Assist Bot (EAB v1.9.2, pelierze/EAB) risk-gated desktop launcher (DEVLOG #156) -----------------------
  const DEAB = window.E7Desktop && window.E7Desktop.eab;
  const EAB_TOOL = window.E7ExtTools ? window.E7ExtTools.TOOLS.eab : null;
  let eabLast = null;
  function renderEab(st) {
    eabLast = st;
    if (!EAB_TOOL || !$('#eab-state')) return;
    const el = $('#eab-state');
    const agreed = !!($('#eab-risk') && $('#eab-risk').checked);
    if (!DEAB || !st) {
      el.textContent = `· Desktop app only (Windows) — or download v${EAB_TOOL.version} from GitHub above.`;
      return;
    }
    const mb = (n) => Math.round(n / 1048576);
    el.textContent = !st.supported
      ? '· Windows only.'
      : st.installing
        ? `· downloading… ${mb(st.installing.got)} MB of ${mb(st.installing.total || EAB_TOOL.bytes)} MB`
        : st.error
          ? `· ${st.error}`
          : st.present
            ? `· v${st.version || EAB_TOOL.version} is on this PC.`
            : `· not downloaded yet (~${mb(EAB_TOOL.bytes)} MB, SHA-256 verified).`;
    el.classList.toggle('bad', !!st.error);
    $('#eab-get').classList.toggle('hidden', !st.supported || st.present);
    $('#eab-get').disabled = !agreed || !!st.installing;
    $('#eab-start').classList.toggle('hidden', !st.supported || !st.present);
    $('#eab-start').disabled = !agreed;
    $('#eab-folder').classList.toggle('hidden', !st.present);
    $('#eab-remove').classList.toggle('hidden', !st.present);
  }
  renderEab(null);
  if ($('#eab-risk')) $('#eab-risk').addEventListener('change', () => renderEab(eabLast));
  if (DEAB && $('#eab-get')) {
    const act = (fn) => () => fn().then(renderEab, (e) => renderEab({ supported: true, error: e.message, tool: EAB_TOOL, present: false }));
    $('#eab-get').addEventListener('click', act(() => DEAB.install()));
    $('#eab-start').addEventListener('click', act(() => DEAB.start()));
    $('#eab-folder').addEventListener('click', act(() => DEAB.folder()));
    $('#eab-remove').addEventListener('click', act(() => DEAB.remove()));
    DEAB.onChanged(renderEab);
    DEAB.status().then(renderEab);
  }

  fillForm(null);
  render();
  window.E7PvEApp = { render, get store() { return store; } };
})();
