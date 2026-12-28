/* Guild War page. Uses RTARoster, RTAGear (your speeds), RTAGuildWar, RTASync. */
(function () {
  'use strict';
  const R = window.RTARoster;
  const GW = window.RTAGuildWar;
  const Sync = window.RTASync;
  const HEROES = window.RTASources.allHeroes || window.RTASources.officialSnapshot.heroes; // official + newest heroes (fribbels-data)
  const CONN_KEY = 'e7-guild-conn'; // { guildCode, guildName, myName, config }
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const byCode = new Map(HEROES.map((h) => [h.code, h]));
  const idx = R.nameIndex(HEROES);
  const nameOf = (c) => (byCode.get(c) || {}).name || c;
  const codeOf = (text) => {
    const h = R.findHero(text, HEROES, idx);
    return h ? h.code : null;
  };
  const pt = (c) => (byCode.get(c) ? `<img class="pt sm" alt="" src="${esc(R.PORTRAIT_URL(c))}" onerror="this.classList.add('broken')" />` : '');
  const chip = (c) => `<span class="hchip clickable" data-hero="${esc(c)}" title="Tap for skills and tags">${pt(c)}${esc(nameOf(c))}</span>`;
  const chipT = (c) => chip(c) + (window.HeroInfo ? window.HeroInfo.tagChips(c, 2) : '');
  const team = (codes) => (codes || []).map(chip).join('') || '<span class="hint">—</span>';
  const today = () => new Date().toISOString().slice(0, 10);
  const DOT_TEXT = {
    grey: 'No information',
    red: 'No chance right now',
    yellow: 'Not enough information / a catch',
    proven: 'Proven counter you own (gear not checked)',
    green: 'Proven counter + your gear checks out',
  };
  /** The coloured marker. `v` = a verdict from RTAGuildWar.teamVerdict / targetVerdict. */
  const dot = (v, attrs = '') => {
    const tip = [v.label, ...(v.lines || []), ...((v.others || []).length ? [`Also owned by: ${v.others.join(', ')}`] : [])].join('\n');
    return `<span class="gwdot ${v.level}" title="${esc(tip)}" aria-label="${esc(v.label)}" role="img" ${attrs}></span>`;
  };
  const pct = (w, g) => (g ? Math.round((w / g) * 100) + '%' : '—');

  let conn = loadConn();
  let backend = null;
  let records = [];
  let state = GW.buildState([]);
  // The guild's counter book, built once for each set of records (DEVLOG #143): the overlay and the pop-out ask for a
  // verdict per player, and each one built the whole book again. `state` is replaced, never changed in place.
  let bookMemo = { state: null, book: null };
  const bookNow = () => (bookMemo.state === state ? bookMemo.book : (bookMemo = { state, book: GW.counterBook(state) }).book);
  let activeTab = 'war';
  // three fortresses on each side of a war, named per side and war (owner, DEVLOG #38/#39): read from the game's overview
  // into war.forts = { enemy: [left, middle, right], ours: [...] }; until then generic names
  const DEFAULT_FORTS = (window.E7GWMap && window.E7GWMap.DEFAULT_FORTS) || ['Left fortress', 'Middle fortress', 'Right fortress'];
  const fortsOf = (war, side = 'enemy') => DEFAULT_FORTS.map((d, i) => (war && war.forts && war.forts[side] && war.forts[side][i]) || d);
  let warId = null;

  function loadConn() {
    try {
      return JSON.parse(localStorage.getItem(CONN_KEY)) || {};
    } catch (_) {
      return {};
    }
  }
  function saveConn() {
    localStorage.setItem(CONN_KEY, JSON.stringify(conn));
  }
  const rules = () => ({ ...GW.DEFAULT_RULES, ...((state.settings && state.settings.rules) || {}) });

  /**
   * My own heroes and speeds, from the RTA helper's data on THIS device
   * (Fribbels gear.txt import). Used for the dots; speeds are only shared when
   * you log an attack and have "attach my speeds" on.
   */
  let mySpeedsCache = null;
  function mySpeeds() {
    if (mySpeedsCache) return mySpeedsCache;
    const out = new Map();
    try {
      const s = JSON.parse(localStorage.getItem('rta-helper-v2') || 'null');
      const builds = s && s.fribbels && s.fribbels.builds;
      const stats = ((s && s.fribbelsData) || window.RTASources.fribbelsSnapshot || {}).stats || {};
      if (builds && window.RTAGear) for (const [code, b] of Object.entries(builds)) {
        const r = window.RTAGear.computeBuild(code, b, stats);
        if (r.speed && r.itemCount) out.set(code, r.speed);
      }
      // speeds typed in the RTA hero editor (source 'my speeds') win, same as on the RTA page
      for (const [code, v] of Object.entries((s && s.mySpeeds) || {})) if (Number(v) > 0) out.set(code, Number(v));
    } catch (_) { /* no RTA data on this device */ }
    return (mySpeedsCache = out);
  }
  function meProfile() {
    const mm = state.members.find((m) => GW.playerKey(m.name) === GW.playerKey(me()));
    const local = localRoster();
    const roster = (mm && (mm.roster || []).length ? mm.roster : local) || [];
    const speeds = mySpeeds();
    return { name: me(), roster: roster.length ? new Set(roster) : null, speeds: speeds.size ? speeds : null };
  }
  const me = () => (conn.myName || '').trim();

  // ------------------------------------------------------------- connecting
  async function connect() {
    if (backend) backend.close();
    backend = null;
    records = [];
    if (!conn.guildCode) return status('No guild yet. Go to Setup to create or join one.', 'warn');
    try {
      backend = conn.config ? await Sync.firebase(conn.guildCode, conn.config) : await Sync.local(conn.guildCode);
    } catch (e) {
      status(`Could not connect to Firebase (${e.message}). Using this device only for now.`, 'warn');
      backend = await Sync.local(conn.guildCode);
    }
    backend.subscribe((list) => {
      loaded = true;
      records = list;
      state = GW.buildState(records);
      // what this war's fortresses hold already, by place: the map reader shows these names without reading them
      // again, on every guildmate's PC that shares the records (DEVLOG #61)
      try {
        const wid = warId || (state.wars.find((w) => w.status !== 'done') || {}).id || null;
        const cache = { warId: wid, enemy: {}, ours: {} };
        for (const t of state.targets) {
          if (t.warId !== wid || !t.player || !Number.isInteger(t.fortIndex)) continue;
          (cache.enemy[t.fortIndex] = cache.enemy[t.fortIndex] || []).push({ name: t.player, pos: t.pos || null, keep: !!t.keep });
        }
        const war = state.wars.find((w) => w.id === wid);
        for (const list of Object.values((war && war.ourForts) || {})) {
          for (const p of list || []) {
            if (!p || !p.name || !Number.isInteger(p.fortIndex)) continue;
            (cache.ours[p.fortIndex] = cache.ours[p.fortIndex] || []).push({ name: p.name, pos: p.pos || null, keep: !!p.keep });
          }
        }
        localStorage.setItem('e7-gw-fort-cache', JSON.stringify(cache));
      } catch (_) { /* only a help */ }
      // names the fortress-map reader may match what it reads to (js/vision/readers/guild-fortress.js)
      try {
        localStorage.setItem('e7-gw-known-names', JSON.stringify([...new Set([...state.targets.map((t) => t.player), ...state.members.map((m) => m.name)].filter(Boolean))].slice(-1000)));
      } catch (_) { /* only a help */ }
      render();
    });
    status();
  }
  // a warning goes away by itself (DEVLOG #108: "the game shows a battle result, but a player name could not be read"
  // stayed after later battles were read fine)
  let statusTimer = null;
  function status(msg, kind) {
    clearTimeout(statusTimer);
    if (kind === 'warn') statusTimer = setTimeout(() => status(), 20000);
    const el = $('#conn-status');
    const shared = backend && backend.kind === 'firebase';
    $('#sync-dot').classList.toggle('on', !!shared);
    el.className = 'status' + (kind === 'warn' ? ' opp' : shared ? ' me' : '');
    el.textContent =
      msg ||
      `${conn.guildName || 'Guild'} · ${shared ? `shared live (Firebase: ${backend.projectId})` : 'this device only — connect Firebase in Setup to share'} · you are ${me() || '(set your name in Setup)'}`;
  }
  async function put(type, data) {
    if (!backend) return alert('Create or join a guild first (Setup).');
    const r = { ...data, type, id: data.id || `${type[0]}-${GW.newId(10)}`, updatedBy: me() };
    await backend.put(r);
    return r;
  }
  async function ensureMember() {
    if (!me() || !backend) return;
    const id = 'm-' + GW.playerKey(me()).replace(/[^a-z0-9]+/g, '-');
    if (!state.members.some((m) => m.id === id)) await put('member', { id, name: me() });
  }

  // ------------------------------------------------------------------- tabs
  $$('.tab[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      activeTab = b.dataset.tab;
      $$('.tab[data-tab]').forEach((x) => x.classList.toggle('active', x === b));
      $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + activeTab));
      render();
    }),
  );

  function render() {
    $('#gw-heroes').innerHTML = HEROES.map((h) => `<option value="${esc(h.name)}"></option>`).join('');
    $('#gw-enemies').innerHTML = [...new Set(state.targets.map((t) => t.player).filter(Boolean))].map((n) => `<option value="${esc(n)}"></option>`).join('');
    $('#gw-members').innerHTML = state.members.map((m) => `<option value="${esc(m.name)}"></option>`).join('');
    if (!warId || !state.wars.some((w) => w.id === warId)) warId = (state.wars.find((w) => w.status !== 'done') || state.wars[0] || {}).id || null;
    ({ war: renderWar, counters: renderCounters, members: renderMembers, enemies: renderEnemies, setup: renderSetup })[activeTab]();
    for (const fn of listeners) fn();
    cacheGuildHeroes();
  }
  const listeners = [];
  /** Guild hero notes (records type 'hero') cached on this device so other pages can show them (read-only there). */
  function cacheGuildHeroes() {
    const out = {};
    for (const r of state.heroNotes || []) out[r.code] = { tags: r.tags || [], skills: r.skills || {}, updatedBy: r.updatedBy || '' };
    try {
      localStorage.setItem('e7-guild-heroes', JSON.stringify(out));
    } catch (_) { /* ignore */ }
  }
  if (window.HeroInfo) {
    window.HeroInfo.onTagsReady(() => render());
    window.HeroInfo.configure({
      getGuildNote: (code) => (state.heroNotes || []).find((r) => r.code === code) || null,
      async saveGuildNote(code, note) {
        if (!backend) return alert('Create or join a guild first (Setup).');
        await put('hero', { id: 'hero-' + code, code, ...note });
      },
    });
  }

  // -------------------------------------------------------------------- war
  function renderWar() {
    renderStandby();
    renderPending();
    renderNote();
    renderLookup();
    $('#war-select').innerHTML = state.wars.length
      ? state.wars.map((w) => `<option value="${esc(w.id)}" ${w.id === warId ? 'selected' : ''}>vs ${esc(w.enemyGuild)}${w.season ? ' · ' + esc(w.season) : ''} · ${esc(String(w.startedAt || '').slice(0, 10))}${w.status === 'done' ? ' (finished)' : ''}</option>`).join('')
      : '<option value="">No wars yet</option>';
    const box = $('#targets');
    if (!warId) {
      $('#war-summary').innerHTML = '';
      $('#war-ideas').classList.add('hidden');
      if ($('#war-plan')) $('#war-plan').classList.add('hidden');
      box.innerHTML = '<p class="hint">Press <b>New war</b> when a Guild War starts, then add the enemy defenses you see.</p>';
      return;
    }
    const R0 = rules();
    const sum = GW.warSummary(state, warId, R0);
    const myLeft = (sum.members.find((m) => GW.playerKey(m.name) === GW.playerKey(me())) || {}).left;
    const war = state.wars.find((w) => w.id === warId);
    const FORTS = fortsOf(war);
    // fortress filter: this war's enemy fortresses (+ any other tower text used)
    const fsel = $('#target-fort');
    if (fsel) {
      const keep = fsel.value;
      const opts = [...new Set([...FORTS, ...sum.targets.map((s) => s.target.tower).filter(Boolean)])];
      fsel.innerHTML = '<option value="">All fortresses</option>' + opts.map((o) => `<option ${o === keep ? 'selected' : ''}>${esc(o)}</option>`).join('');
    }
    if ($('#gw-forts')) $('#gw-forts').innerHTML = FORTS.map((f) => `<option value="${esc(f)}"></option>`).join('');
    // our side, as read from the game (Save as our … on a fortress map)
    const ours = (war && war.ourForts) || {};
    const ob = $('#war-ours');
    if (ob) {
      const rows = fortsOf(war, 'ours').filter((f) => ours[f]).map((f) => `<div><b>${esc(f)}</b>: ${ours[f].map((p) => `${esc(p.name)}${p.keep ? ' <span class="hint">(keep)</span>' : ''}${p.state === 'beaten' ? ' <span class="hint">✗</span>' : ''}`).join(', ')}</div>`);
      ob.innerHTML = rows.length ? `<h4 style="margin:0 0 4px">Our side <span class="src game">read from the game</span></h4>${rows.join('')}<div class="hint">✗ = beaten (grey ring) when it was read</div>` : '';
      ob.classList.toggle('hidden', !rows.length);
    }
    const ends = war && war.status !== 'done' && war.endsAt && Date.parse(war.endsAt) > Date.now() ? new Date(war.endsAt) : null;
    $('#war-summary').innerHTML = `${ends ? `<div class="card"><div class="hint">War ends <span class="src game">read from the game</span></div><div class="stat">in about ${span(ends - Date.now())}</div><div class="hint">around ${esc(ends.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}${war.enemyServer ? ` · enemy server: ${esc(war.enemyServer[0].toUpperCase() + war.enemyServer.slice(1))}` : ''}</div></div>` : ''}
      <div class="card"><div class="hint">Defenses cleared</div><div class="stat">${sum.cleared}/${sum.targets.length}</div><div class="hint">${sum.teamsCleared}/${sum.teamsTotal} teams</div></div>
      <div class="card"><div class="hint">Attacks</div><div class="stat">${sum.wins}-${sum.attacks - sum.wins}</div><div class="hint">win rate ${pct(sum.wins, sum.attacks)}</div></div>
      <div class="card"><div class="hint">Attacks left this war (guild)</div><div class="stat">${sum.attacksLeft}</div><div class="hint">${me() ? `You: ${myLeft ?? R0.attacksPerMember}` : ''}</div></div>
      <div class="card"><div class="hint">Members who still have attacks this war</div><div class="small">${sum.members.filter((m) => m.left > 0).map((m) => `${esc(m.name)} (${m.left})`).join(', ') || '—'}</div></div>`;
    renderPlan(sum, war, myLeft ?? R0.attacksPerMember);
    const ideas = GW.assignmentIdeas(state, warId, R0).filter((i) => i.members.length);
    const ib = $('#war-ideas');
    ib.classList.toggle('hidden', !ideas.length);
    ib.innerHTML = `<h3>Who can take what <span class="src game">guild history</span></h3>${ideas
      .slice(0, 12)
      .map((i) => `<div class="pair"><b>${esc(i.target.player)}</b> team ${i.team}: ${esc(i.members.join(', '))} <span class="hint">(owns ${team(i.counters[0].attack)} · ${i.counters[0].wins}-${i.counters[0].games - i.counters[0].wins})</span></div>`)
      .join('')}`;

    const q = R.normName($('#target-search').value);
    const f = $('#target-filter').value;
    const fort = $('#target-fort') ? $('#target-fort').value : '';
    const book = bookNow();
    const meP = meProfile();
    const verdicts = new Map(
      sum.targets.map((s) => {
        const v = GW.targetVerdict(state, s.target, meP, R0, book, nameOf);
        // the player's dot only looks at teams that are still standing
        const open = v.teams.filter((_, i) => !(s.teams[i] && s.teams[i].cleared));
        const worst = open.length ? open.reduce((w, t) => (GW.LEVELS.indexOf(t.level) < GW.LEVELS.indexOf(w.level) ? t : w), open[0]) : v;
        return [s.target.id, { ...v, level: worst.level, label: worst.label, lines: worst.lines, others: worst.others }];
      }),
    );
    const vf = $('#target-dot').value;
    const list = sum.targets.filter((s) => {
      if (vf && verdicts.get(s.target.id).level !== vf) return false;
      const t = s.target;
      if (fort && t.tower !== fort) return false;
      if (f === 'open' && s.cleared) return false;
      if (f === 'cleared' && !s.cleared) return false;
      if (f === 'mine' && GW.playerKey(t.assignedTo) !== GW.playerKey(me())) return false;
      if (!q) return true;
      const hay = [t.player, t.tower, ...(t.teams || []).flatMap((x) => (x.heroes || []).map(nameOf))].map(R.normName).join(' ');
      return hay.includes(q);
    });
    // fortresses in the game's order (Stinger, Darkwood, Vortex), then any other tower text; the keep last in each
    const fortRank = (t) => {
      const i = FORTS.indexOf(t.tower);
      return i < 0 ? FORTS.length : i;
    };
    list.sort((a, b) => Number(a.cleared) - Number(b.cleared) || fortRank(a.target) - fortRank(b.target) || String(a.target.tower || '').localeCompare(String(b.target.tower || ''), undefined, { numeric: true }) || Number(!!a.target.keep) - Number(!!b.target.keep));
    box.innerHTML =
      list
        .map((s) => {
          const t = s.target;
          const teams = (t.teams || []).slice(0, R0.teamsPerDefense).map((tm, i) => {
            const st = s.teams[i] || {};
            const tv = verdicts.get(t.id).teams[i] || { level: 'grey', label: DOT_TEXT.grey, lines: [] };
            const counters = GW.suggestCounters(tm.heroes || [], book, { members: state.members, limit: 2 });
            const speeds = Object.entries(tm.speeds || {}).filter(([, v]) => v);
            return `<div class="gw-team ${st.cleared ? 'cleared' : ''}">
              <div class="gw-team-head">${st.cleared ? '' : dot(tv)} Team ${i + 1} ${st.cleared ? `<span class="vd keep">${st.fromGame ? 'beaten (seen in the game)' : `cleared by ${esc(st.by)}`}</span>` : st.attempts ? `<span class="vd sell">${st.losses} failed</span>` : ''}</div>
              <div>${(tm.heroes || []).map(chipT).join('') || '<span class="hint">—</span>'}</div>
              ${speeds.length ? `<div class="hint">Speed: ${speeds.map(([c, v]) => `${esc(nameOf(c))} ${esc(v)}`).join(' · ')}</div>` : ''}
              ${tm.build ? `<div class="hint">${esc(tm.build)}</div>` : ''}
              ${!st.cleared && counters.length ? `<div class="hint">Beaten before by: ${counters.map((c) => `${c.attack.map(nameOf).map(esc).join(' + ')} (${c.wins}-${c.games - c.wins}${c.exact ? '' : ', similar'})`).join(' · ')}</div>` : ''}
              ${!st.cleared ? battleLine(tm.heroes) : ''}
              ${!st.cleared ? mechLine(tm.heroes) : ''}
              ${!st.cleared ? ideaLine(t, i) : ''}
              ${!st.cleared && tv.level !== 'grey' ? `<div class="hint verdict-line">${esc(tv.label)}${tv.lines.length ? ' · ' + esc(tv.lines[tv.lines.length - 1]) : ''}</div>` : ''}
              ${!st.cleared ? `<button class="btn" data-attack="${esc(t.id)}" data-team="${i + 1}">Log attack</button>` : ''}
            </div>`;
          });
          return `<div class="card gw-card ${s.cleared ? 'done' : ''}">
            <div class="gw-head">${s.cleared ? '<span class="gwdot done" title="Cleared"></span>' : dot(verdicts.get(t.id))}<button class="link" data-history="${esc(t.player)}" title="Show everything known about ${esc(t.player)}">${esc(t.player)}</button>${t.tower ? ` <span class="hint">· ${esc(t.tower)}${t.keep ? ' · keep' : ''}</span>` : ''}
              <span class="spacer"></span>
              <select data-assign="${esc(t.id)}" title="Assigned to"><option value="">Unassigned</option>${state.members.map((m) => `<option ${GW.playerKey(m.name) === GW.playerKey(t.assignedTo) ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
              ${window.E7RecordsApp && window.E7RecordsApp.available() ? `<button class="btn desktop-only" data-record="${esc(t.id)}" title="This player's arena habits and builds from the official record site">Arena record</button>` : ''}
              <button class="btn" data-gw-copy="${esc(t.id)}" title="Copy formatted Discord scout report for this defense">Discord</button>
              <button class="btn" data-pin="${esc(t.player)}" title="Show in the pop-out window">⧉</button>
              <button class="btn" data-edit="${esc(t.id)}">Edit</button></div>
            ${teams.join('') || '<div class="hint">Defense not scouted yet: open this player in the game while watching, then "Save as … defense".</div>'}
            ${t.notes ? `<div class="hint">${esc(t.notes)}</div>` : ''}
            ${t.beaten ? `<div class="hint gw-beaten"><span class="src game">read from the game</span> Beaten: the fortress map showed a grey ring${t.beatenAt ? ` (${esc(new Date(t.beatenAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}${t.beatenBy ? `, ${esc(t.beatenBy)}` : ''})` : ''}. <button class="btn" data-unbeaten="${esc(t.id)}">Not beaten</button></div>` : ''}
            <div class="hint gw-record" data-record-out="${esc(t.id)}">${recordLine(t)}</div>
            <div class="hint">Last edit: ${esc(t.updatedBy || '?')}</div>
          </div>`;
        })
        .join('') || '<p class="hint">No enemy defenses added for this war yet.</p>';
  }
  $('#war-select').addEventListener('change', (e) => {
    warId = e.target.value;
    renderWar();
  });
  ['#target-search', '#target-filter', '#target-dot', '#target-fort'].forEach((s) => $(s) && $(s).addEventListener('input', renderWar));
  /** Start a war (button or automatically from the game). Other wars still marked active are finished: one at a time. */
  async function startWar(enemyGuild, season = '') {
    for (const w of state.wars.filter((x) => x.status !== 'done')) await put('war', { ...w, status: 'done' });
    return put('war', { enemyGuild, season, startedAt: new Date().toISOString(), status: 'active' });
  }
  const sameGuild = (a, b) => {
    const A = String(a || '').trim().toLowerCase();
    const B = String(b || '').trim().toLowerCase();
    if (!A || !B) return false;
    if (A === B) return true;
    const G = window.E7GWMap;
    return !!(G && G.matchName(A, [B])); // OCR can be a letter off
  };
  let autoUndo = null;
  let warBusy = null; // one warFromGame at a time (two at once could start the same war twice)
  const DISMISS = 'e7-gw-dismissed'; // { guild: at } wars you undid: not started again by themselves for 5 days
  const dismissed = () => {
    try {
      return JSON.parse(localStorage.getItem(DISMISS) || '{}') || {};
    } catch (_) {
      return {};
    }
  };
  const RECENT = 5 * 24 * 3600 * 1000;
  let loaded = false; // the guild's records have arrived at least once (before that, "no war yet" isn't known)
  /**
   * The enemy guild read from the game's Guild War overview (DEVLOG #40): pick that war, or start it.
   * Returns 'selected' | 'started' | 'same' | 'no-guild'.
   */
  function warFromGame(enemyGuild) {
    if (warBusy) return warBusy.then(() => warFromGame(enemyGuild));
    warBusy = warFromGameNow(enemyGuild).finally(() => (warBusy = null));
    return warBusy;
  }
  async function warFromGameNow(enemyGuild) {
    // 3+ letters; a name in Chinese / Japanese / Korean script can have 2 (DEVLOG #97: a two-character Chinese guild name)
    const g = String(enemyGuild || '').trim();
    if (!g || [...g].length < (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(g) ? 2 : 3)) return 'same';
    if (!backend || !loaded) {
      if (conn.guildCode) {
        // still connecting: wait for the guild's records (up to 30 s)
        for (let i = 0; i < 60 && !(backend && loaded); i++) await new Promise((r) => setTimeout(r, 500));
        if (!(backend && loaded)) return 'waiting';
        return warFromGameNow(enemyGuild);
      }
      status(`The game shows a war vs ${enemyGuild}. Set up your guild first (Setup), then it's tracked by itself.`);
      return 'no-guild';
    }
    const active = state.wars.find((w) => w.status !== 'done' && sameGuild(w.enemyGuild, enemyGuild));
    if (active) {
      if (warId === active.id) return 'same';
      warId = active.id;
      renderWar();
      return 'selected';
    }
    // a recent war vs this guild that was finished (by you) or undone is NOT started again by itself
    const recent = state.wars.find((w) => sameGuild(w.enemyGuild, enemyGuild) && Date.now() - Date.parse(w.startedAt || 0) < RECENT);
    if (recent) return 'same';
    const d = dismissed();
    if (Object.entries(d).some(([g, at]) => sameGuild(g, enemyGuild) && Date.now() - at < RECENT)) return 'same';
    const before = state.wars.filter((w) => w.status !== 'done');
    const season = (state.wars[0] && state.wars[0].season) || '';
    const w = await startWar(enemyGuild, season);
    warId = w.id;
    autoUndo = { war: w, finished: before };
    renderWar();
    showAutoWar(w);
    if (window.E7Diag) window.E7Diag.log('guild', `war vs ${enemyGuild} started from the game`);
    return 'started';
  }
  // ---- the Offense Team screen, the fight, a note (js/vision/readers/guild-offense.js; DEVLOG #58) ----------------
  /**
   * A defender's teams as the game shows them right now -> this war's target: new, filled, or (when a team is not the
   * saved one) updated with the earlier line-up kept. lineups: [codes ×3 | null, codes ×3 | null].
   * -> { target, what: 'new' (nothing was saved before) | 'updated' (they changed it) | 'same' }
   */
  async function lineupsFromGame(enemy, lineups) {
    let target = state.targets.find((t) => t.warId === warId && GW.playerKey(t.player) === GW.playerKey(enemy)) || null;
    if (!target) return { target: await put('target', { warId, player: enemy, tower: '', teams: lineups.map((hs) => ({ heroes: hs || [] })), notes: '' }), what: 'new' };
    const at = new Date().toISOString();
    const teams = Array.from({ length: Math.max(2, (target.teams || []).length) }, (_, i) => ({ ...((target.teams || [])[i] || {}) }));
    let touched = false;
    let changed = false; // a full team that was saved is another one now (not just an empty place filled)
    lineups.forEach((hs, i) => {
      if (!hs || hs.length !== 3) return;
      const was = (teams[i].heroes || []).filter(Boolean);
      if (was.length === 3 && GW.teamKey(was) === GW.teamKey(hs)) return;
      if (was.length === 3) {
        teams[i].earlier = [{ heroes: was, speeds: teams[i].speeds || {}, build: teams[i].build || '', until: at }, ...(teams[i].earlier || [])].slice(0, 5);
        changed = true;
      }
      teams[i] = { ...teams[i], heroes: hs, speeds: Object.fromEntries(Object.entries(teams[i].speeds || {}).filter(([c]) => hs.includes(c))) };
      touched = true;
    });
    if (!touched) return { target, what: 'same' };
    return { target: await put('target', { ...target, teams }), what: changed ? 'updated' : 'new' };
  }
  // ---- scouting from quick snaps (DEVLOG #114) -----------------------------------------------------------------------
  // A snap of an enemy player's page (js/vision/gw-scout.js: the name and the defense of one picture) is saved as that
  // player's defense by itself. What could not be saved (name not read, a hero not sure) is kept on this PC for the
  // war plan's "need a look" list: 'e7-gw-scoutlog' [{ at, warId, name, what, isNew, unsure: [rounds], teams, pic }].
  const SCOUTLOG = 'e7-gw-scoutlog';
  const scoutLog = () => {
    try {
      return JSON.parse(localStorage.getItem(SCOUTLOG) || '[]') || [];
    } catch (_) {
      return [];
    }
  };
  /** -> 'no-guild' | 'no-war' (kept waiting) | 'new' | 'updated' | 'same' | 'unsure' | 'no-name' */
  async function defenseFromSnap(d) {
    if (!backend) return 'no-guild';
    const war = state.wars.find((w) => w.id === warId);
    if (!war || war.status === 'done') return 'no-war';
    const nm = (d && d.name) || {};
    const known = state.targets.filter((t) => t.warId === warId).map((t) => t.player);
    let name = null;
    for (const x of [nm.text, ...(nm.options || [])]) name = name || (x ? GW.matchPlayer(x, known) : null);
    const isNew = !name;
    if (!name) name = String(nm.text || '').trim();
    const lineups = ((d && d.teams) || []).slice(0, 2).map((t) => {
      const hs = (t || []).filter((x) => x && x.sure && x.code).map((x) => x.code);
      return hs.length === 3 ? hs : null;
    });
    while (lineups.length < 2) lineups.push(null);
    const unsure = lineups.map((l, i) => (l ? 0 : i + 1)).filter(Boolean);
    let what;
    if (name.length < 2) what = 'no-name';
    else if (!lineups.some(Boolean)) what = 'unsure';
    else what = (await lineupsFromGame(name, lineups)).what;
    const entry = { at: new Date().toISOString(), warId, name, what, isNew: isNew && what !== 'no-name' && what !== 'unsure', unsure, teams: unsure.length || what === 'no-name' ? d.teams : null, pic: what === 'no-name' ? nm.pic || '' : '' };
    try {
      // one line per player (the newest reading), this war only
      const rest = scoutLog().filter((x) => x.warId === warId && !(name.length >= 2 && GW.playerKey(x.name) === GW.playerKey(name)));
      localStorage.setItem(SCOUTLOG, JSON.stringify([...rest, entry].slice(-60)));
    } catch (_) { /* full: the defense itself is saved */ }
    if (window.E7Diag) window.E7Diag.log('guild', `snap: ${name || '(name not read)'} -> ${what}${unsure.length ? `, round ${unsure.join(' and ')} not sure` : ''}`);
    renderWar();
    return what;
  }
  // The attack being prepared / fought: { warId, enemy, mine: [[codes], [codes]], theirs: [[codes], [codes]], at, started }
  const PENDING = 'e7-gw-pending-attack';
  const pendingAttack = () => {
    try {
      const p = JSON.parse(localStorage.getItem(PENDING) || 'null');
      return p && p.warId === warId && Date.now() - Date.parse(p.at || 0) < 3 * 3600 * 1000 ? p : null;
    } catch (_) {
      return null;
    }
  };
  const setPending = (p) => {
    try {
      if (p) localStorage.setItem(PENDING, JSON.stringify(p));
      else localStorage.removeItem(PENDING);
    } catch (_) { /* only a help */ }
    renderPending();
  };
  /** The Offense Team screen: their defense is saved as it stands now, and what I am about to attack with is kept. */
  async function offenseFromGame(d) {
    if (!d || d.away) return 'away';
    if (!backend || !loaded) return 'no-guild';
    if (!warId) return 'no-war';
    if (!d.enemy || !d.enemy.name) return 'no-name';
    const enemies = [...new Set(state.targets.filter((t) => t.warId === warId).map((t) => t.player).filter(Boolean))];
    let known = GW.matchPlayer(d.enemy.name, enemies);
    for (const o of d.enemy.options || []) known = known || GW.matchPlayer(o, enemies);
    const enemy = known || d.enemy.name;
    const sure = (t) => (t || []).filter((x) => x && x.sure).map((x) => x.code);
    const theirs = (d.theirs || []).map(sure);
    const r = theirs.some((hs) => hs.length === 3) ? await lineupsFromGame(enemy, theirs.map((hs) => (hs.length === 3 ? hs : null))) : { what: 'same' };
    const was = pendingAttack();
    setPending({ warId, enemy, mine: (d.mine || []).map(sure), theirs, at: new Date().toISOString(), started: !!(was && was.started && GW.playerKey(was.enemy) === GW.playerKey(enemy)) });
    current = enemy;
    for (const fn of listeners) fn();
    if (r.what !== 'same') status(`${enemy}'s defense was ${r.what === 'new' ? 'saved' : 'updated (they changed it)'} from the game's Offense Team screen.`);
    return r.what;
  }
  /** The fight is on screen: the attack prepared on the Offense Team screen really started. */
  function battleFromGame(d) {
    const p = pendingAttack();
    if (!p || !d) return 'nothing';
    if (!p.started && Date.now() - Date.parse(p.at) > 20 * 60 * 1000) return 'old';
    setPending({ ...p, started: true, round: Math.max(p.round || 0, d.round || 1) });
    return 'started';
  }
  function renderPending() {
    const el = $('#war-pending');
    if (!el) return;
    const p = pendingAttack();
    if (!p || !p.started) return el.classList.add('hidden');
    const team = (hs) => (hs && hs.length ? hs.map(nameOf).join(', ') : '?');
    el.innerHTML = `Your attack on <b>${esc(p.enemy)}</b> (seen in the game). How did it go? ${[0, 1]
      .map((i) => `<label>Round ${i + 1} <span class="hint">(${esc(team(p.mine[i]))} against ${esc(team(p.theirs[i]))})</span> <select data-pend="${i}"><option value="">not fought yet</option><option value="win">Won</option><option value="loss">Lost</option></select></label>`)
      .join(' ')} <button class="btn primary" id="war-pending-log">Log</button> <button class="btn" id="war-pending-no">Forget it</button>`;
    el.classList.remove('hidden');
    $('#war-pending-no').onclick = () => setPending(null);
    $('#war-pending-log').onclick = async () => {
      if (!me()) return alert('Set your name in Setup first.');
      const results = $$('[data-pend]', el).map((s) => s.value);
      if (!results.some(Boolean)) return alert('Choose Won or Lost for the rounds you fought.');
      const { target } = await lineupsFromGame(p.enemy, p.theirs.map((hs) => (hs.length === 3 ? hs : null)));
      const RS = window.E7GWResult;
      // the same battle read later from its result window is then known already (same key)
      const token = RS && results.every(Boolean) ? RS.key({ kind: 'attack', ours: me(), enemy: p.enemy, rounds: results.map((x) => ({ result: x, draw: false })) }) : `hand-${GW.newId(8)}`;
      const at = new Date().toISOString();
      for (let i = 0; i < 2; i++) {
        if (!results[i]) continue;
        const speeds = {};
        if (conn.shareSpeeds !== false) for (const h of p.mine[i] || []) if (mySpeeds().get(h)) speeds[h] = mySpeeds().get(h);
        await put('attack', { warId, targetId: target.id, team: i + 1, defense: p.theirs[i] || [], by: me(), heroes: p.mine[i] || [], speeds, result: results[i], notes: 'teams read from the Offense Team screen', token, at });
      }
      setPending(null);
    };
  }
  // A note a guildmate left on a defender in the game: which defender it is about is not on the note window, so it is
  // asked (the player the game showed just before is offered first).
  let noteWaiting = null; // { author, text, suggest }
  async function noteFromGame(d, suggest) {
    if (!d || !d.text || !backend || !loaded || !warId) return 'nothing';
    if (state.targets.some((t) => t.warId === warId && String(t.notes || '').includes(d.text))) return 'known';
    noteWaiting = { author: d.author || '', text: d.text, suggest: suggest || '' };
    renderNote();
    return 'ask';
  }
  function renderNote() {
    const el = $('#war-note');
    if (!el) return;
    if (!noteWaiting) return el.classList.add('hidden');
    const n = noteWaiting;
    const targets = state.targets.filter((t) => t.warId === warId && t.player);
    el.innerHTML = `A note read from the game, by <b>${esc(n.author)}</b>: “${esc(n.text)}”. Which enemy is it about? <select id="war-note-for"><option value="">choose…</option>${targets
      .map((t) => `<option value="${esc(t.id)}" ${n.suggest && GW.playerKey(t.player) === GW.playerKey(n.suggest) ? 'selected' : ''}>${esc(t.player)}${t.tower ? ' · ' + esc(t.tower) : ''}</option>`)
      .join('')}</select> <button class="btn primary" id="war-note-save">Save on that player</button> <button class="btn" id="war-note-no">Dismiss</button>`;
    el.classList.remove('hidden');
    $('#war-note-no').onclick = () => {
      noteWaiting = null;
      renderNote();
    };
    $('#war-note-save').onclick = async () => {
      const t = state.targets.find((x) => x.id === $('#war-note-for').value);
      if (!t) return alert('Choose the enemy player this note is about.');
      await put('target', { ...t, notes: [t.notes, `Note in the game by ${n.author}: ${n.text}`].filter(Boolean).join('\n') });
      noteWaiting = null;
      renderNote();
    };
  }

  // ---- a battle-result window read from the game (js/vision/readers/guild-result.js; DEVLOG #57) -----------------
  // "Successful Attack" / "Failed Defense" …: both players, both sides' two teams, the result of each round. It becomes
  // two attack records (one of ours attacked) or two defense records (one of ours was attacked), once, with Undo.
  let resultUndo = null; // { records: [what was written], restore: [records as they were before], base }
  const RESULT_UNDONE = 'e7-gw-result-undone'; // { "<war id>|<battle key>": time }: a result you undid is not logged again
  const undoneResults = () => {
    try {
      return JSON.parse(localStorage.getItem(RESULT_UNDONE) || '{}') || {};
    } catch (_) {
      return {};
    }
  };
  // every battle read, whoever fought (DEVLOG #107): this PC's battle records ('battle records', js/gwbattles.js)
  const BATTLES_KEY = 'e7-gw-battles';
  const battles = () => {
    try {
      return JSON.parse(localStorage.getItem(BATTLES_KEY) || '[]') || [];
    } catch (_) {
      return [];
    }
  };
  function keepBattle(d) {
    const BT = window.E7GWBattles;
    const b = BT && BT.fromResult(d);
    if (!b) return;
    try {
      localStorage.setItem(BATTLES_KEY, JSON.stringify(BT.add(battles(), b)));
    } catch (_) { /* full: only a help */ }
    ideaCache.clear();
  }
  async function resultFromGame(d) {
    keepBattle(d);
    const RS = window.E7GWResult;
    if (!RS || !d || !Array.isArray(d.rounds)) return 'nothing';
    if (!backend || !loaded) return 'no-guild';
    if (!warId) {
      status('The game shows a battle result, but no war is running in the app. Open the Guild War overview in the game (the war starts by itself), or press New war.', 'warn');
      return 'no-war';
    }
    const members = state.members.map((m) => m.name);
    const enemies = [...new Set(state.targets.filter((t) => t.warId === warId).map((t) => t.player).filter(Boolean))];
    const match = (p, list) => {
      let n = GW.matchPlayer(p.name, list);
      for (const o of p.options || []) n = n || GW.matchPlayer(o, list);
      return n;
    };
    const L = { m: match(d.left, members), e: match(d.left, enemies) };
    const Rr = { m: match(d.right, members), e: match(d.right, enemies) };
    // whose page is open (the left player): a name we know decides; else the window's colour (red = enemy, green = ours)
    let side = d.side;
    const oursVotes = (L.m ? 1 : 0) + (Rr.e ? 1 : 0);
    const enemyVotes = (L.e ? 1 : 0) + (Rr.m ? 1 : 0);
    if (oursVotes > enemyVotes) side = 'ours';
    else if (enemyVotes > oursVotes) side = 'enemy';
    if (!d.left.name || !d.right.name) {
      status(`The game shows a battle result, but ${!d.left.name && !d.right.name ? 'neither player name' : `${esc(d.left.name || d.right.name)}'s opponent's name`} could not be read. Nothing was logged.`, 'warn');
      return 'no-names';
    }
    const p = RS.plan({ type: d.type, side, left: d.left.name, right: d.right.name, rounds: d.rounds });
    if (!p) return 'nothing';
    const oursLeft = side === 'ours';
    const ours = (oursLeft ? L.m : Rr.m) || p.ours;
    const enemy = (oursLeft ? Rr.e : L.e) || p.enemy;
    // heroes: the icons the app is sure of; a team saved before for that player fills the rest when it clearly is that team
    const complete = (icons, savedTeams) => {
      const sure = (icons || []).filter((x) => x && x.sure).map((x) => x.code);
      const seen = (icons || []).filter(Boolean).map((x) => x.code);
      for (const t of savedTeams || []) {
        const hs = ((t && t.heroes) || []).filter(Boolean);
        if (hs.length === 3 && sure.every((c) => hs.includes(c)) && seen.filter((c) => hs.includes(c)).length >= 2) return [...hs];
      }
      return sure;
    };
    let target = state.targets.find((t) => t.warId === warId && GW.playerKey(t.player) === GW.playerKey(enemy)) || null;
    const member = state.members.find((m) => GW.playerKey(m.name) === GW.playerKey(ours)) || null;
    const rounds = p.rounds.map((r) => {
      if (p.kind === 'attack') return { ...r, heroes: complete(r.heroes, []), defense: complete(r.defense, target ? target.teams : []) };
      return { ...r, heroes: complete(r.heroes, member ? member.defense : []), attack: complete(r.attack, []) };
    });
    // the same battle is logged once: same two players, same results, and the attacking team of round 1 not a different one
    const base = RS.key({ kind: p.kind, ours, enemy, rounds: rounds.map((r) => ({ result: r.result, draw: r.draw })) });
    if (undoneResults()[`${warId}|${base}`]) return 'undone';
    const attackers = (r) => (p.kind === 'attack' ? r.heroes : r.attack) || [];
    const existing = (p.kind === 'attack' ? state.attacks : state.defenses).filter((x) => x.warId === warId && x.token && String(x.token).split('#')[0] === base && Number(x.team) === 1);
    for (const x of existing) {
      const was = (p.kind === 'attack' ? x.heroes : x.attackerHeroes) || [];
      const now = attackers(rounds[0]);
      if (was.length < 2 || now.length < 2 || was.some((c) => now.includes(c))) return 'known';
    }
    const token = existing.length ? `${base}#${existing.length + 1}` : base;
    const at = new Date().toISOString();
    const written = [];
    const restore = [];
    if (p.kind === 'attack') {
      // the enemy's defense as it stood in that battle: a new target, an empty one filled, a changed one updated
      const lineups = rounds.map((r) => (r.defense.length === 3 ? r.defense : null));
      if (!target) {
        target = await put('target', { warId, player: enemy, tower: '', teams: rounds.map((r) => ({ heroes: r.defense })), notes: '' });
        written.push(target);
      } else {
        const teams = Array.from({ length: Math.max(2, (target.teams || []).length) }, (_, i) => ({ ...((target.teams || [])[i] || {}) }));
        let touched = false;
        lineups.forEach((hs, i) => {
          if (!hs) return;
          const was = (teams[i].heroes || []).filter(Boolean);
          if (was.length === 3 && GW.teamKey(was) === GW.teamKey(hs)) return;
          if (was.length === 3) teams[i].earlier = [{ heroes: was, speeds: teams[i].speeds || {}, build: teams[i].build || '', until: at }, ...(teams[i].earlier || [])].slice(0, 5);
          teams[i] = { ...teams[i], heroes: hs, speeds: Object.fromEntries(Object.entries(teams[i].speeds || {}).filter(([c]) => hs.includes(c))) };
          touched = true;
        });
        if (touched) {
          restore.push(target);
          target = await put('target', { ...target, teams });
        }
      }
      for (const r of rounds) written.push(await put('attack', { warId, targetId: target.id, team: r.team, defense: r.defense, by: ours, heroes: r.heroes, speeds: {}, result: r.result, ...(r.draw ? { draw: true } : {}), notes: 'read from the game', fromGame: true, token, at }));
    } else {
      for (const r of rounds) written.push(await put('defense', { warId, member: ours, team: r.team, attacker: enemy, attackerHeroes: r.attack, heroes: r.heroes, result: r.result, ...(r.draw ? { draw: true } : {}), fromGame: true, token, at }));
    }
    resultUndo = { records: written, restore, base: `${warId}|${base}` };
    // my own attack, now logged from its result window: the question "how did it go?" is answered
    const pend = pendingAttack();
    if (p.kind === 'attack' && pend && GW.playerKey(pend.enemy) === GW.playerKey(enemy) && GW.playerKey(ours) === GW.playerKey(me())) setPending(null);
    const word = (r) => (r.draw ? 'draw' : p.kind === 'attack' ? (r.result === 'win' ? 'won' : 'lost') : r.result === 'held' ? 'held' : 'lost');
    const team = (hs) => (hs && hs.length ? hs.map(nameOf).join(', ') : 'heroes not recognised');
    const text =
      p.kind === 'attack'
        ? `<b>${esc(ours)}</b> attacked <b>${esc(enemy)}</b>: ${rounds.map((r) => `round ${r.team} ${word(r)} (${esc(team(r.heroes))} against ${esc(team(r.defense))})`).join(' · ')}`
        : `<b>${esc(enemy)}</b> attacked <b>${esc(ours)}</b>: ${rounds.map((r) => `round ${r.team} ${word(r)} (${esc(team(r.heroes))} against ${esc(team(r.attack))})`).join(' · ')}`;
    showResultLogged(text);
    if (window.E7Diag) window.E7Diag.log('guild', `battle result logged from the game (${p.kind})`);
    return 'logged';
  }
  function showResultLogged(html) {
    const el = $('#war-result');
    if (!el) return;
    el.innerHTML = `Logged from the game: ${html}. <button class="btn" id="war-result-undo">Undo</button> <button class="btn" id="war-result-ok">OK</button>`;
    el.classList.remove('hidden');
    $('#war-result-ok').onclick = () => el.classList.add('hidden');
    $('#war-result-undo').onclick = async () => {
      if (!resultUndo) return;
      const u = resultUndo;
      resultUndo = null;
      for (const r of u.records) await put(r.type, { ...r, deleted: true });
      for (const r of u.restore) await put(r.type, r);
      try {
        const all = Object.entries({ ...undoneResults(), [u.base]: Date.now() }).sort((a, b) => b[1] - a[1]).slice(0, 100);
        localStorage.setItem(RESULT_UNDONE, JSON.stringify(Object.fromEntries(all)));
      } catch (_) { /* only a help */ }
      el.classList.add('hidden');
    };
  }

  // ---- the game's standby page: no war is running (js/vision/readers/guild-standby.js; DEVLOG #46) ----------------
  const STANDBY = 'e7-gw-standby'; // { at, minutes, beginsAt, season } written by the reader (this device)
  const STANDBY_UNDONE = 'e7-gw-standby-undone'; // time you undid "marked finished": not done again for 12 hours
  /** The newest standby reading that still holds (mine, or a guildmate's shared in the settings), or null. */
  function standby() {
    let mine = null;
    try {
      mine = JSON.parse(localStorage.getItem(STANDBY) || 'null');
    } catch (_) { /* none */ }
    const shared = state.settings && state.settings.nextWar;
    let s = mine && mine.at ? mine : null;
    if (shared && shared.at && (!s || shared.at > s.at)) s = shared;
    if (!s) return null;
    // holds until the war it announces begins (3 days when the countdown could not be read) …
    const until = s.beginsAt ? Date.parse(s.beginsAt) : Date.parse(s.at) + 3 * 86400000;
    if (!(Date.now() < until)) return null;
    // … or until a war is started after it
    if (state.wars.some((w) => w.status !== 'done' && Date.parse(w.startedAt || 0) > Date.parse(s.at))) return null;
    return s;
  }
  const span = (ms) => {
    const m = Math.max(0, Math.round(ms / 60000));
    return m >= 120 ? `${Math.round(m / 60)} hours` : m >= 60 ? `1 hour${m % 60 >= 10 ? ` ${m % 60} min` : ''}` : `${m} min`;
  };
  let remindedFor = '';
  function renderStandby() {
    const el = $('#war-standby');
    if (!el) return;
    const s = standby();
    if (!s) return el.classList.add('hidden');
    const begins = s.beginsAt ? new Date(s.beginsAt) : null;
    if (begins && window.E7Desktop && window.E7Desktop.guildStandby && remindedFor !== s.beginsAt) {
      remindedFor = s.beginsAt; // (also a guildmate's shared reading: this PC reminds too)
      window.E7Desktop.guildStandby({ beginsAt: s.beginsAt });
    }
    el.innerHTML = `<b>No Guild War right now.</b> <span class="src game">read from the game</span> The game shows the standby page${s.season ? ` (season ${esc(s.season)})` : ''}.
      ${begins ? `The next war begins in about <b>${span(begins - Date.now())}</b> (around ${esc(begins.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}).` : ''}
      <span class="hint">Read ${span(Date.now() - Date.parse(s.at))} ago${s.by ? ` by ${esc(s.by)}` : ''}${begins ? '; the game only shows whole hours, so the time is rough' : ''}.${begins && window.E7Desktop && window.E7Desktop.guildStandby ? ' The desktop app reminds you about 30 minutes before.' : ''}</span>`;
    el.classList.remove('hidden');
  }
  setInterval(renderStandby, 60000);
  let standbyUndo = null;
  /**
   * The watcher saw the standby page at `at` (default: now): say so, share the next war's time with the guild, and
   * mark a war that is still open as finished (with Undo). Returns 'finished' | 'shown' | 'waiting'.
   */
  async function standbyFromGame(d, at) {
    const seenAt = at || new Date().toISOString();
    if (warBusy) await warBusy.catch(() => {});
    renderStandby();
    if (!backend || !loaded) {
      if (!conn.guildCode) return 'shown';
      for (let i = 0; i < 60 && !(backend && loaded); i++) await new Promise((r) => setTimeout(r, 500));
      if (!(backend && loaded)) return 'waiting';
    }
    // share "next war at" with the guild (the web page of guildmates shows it too), when it is news
    try {
      const cur = state.settings && state.settings.nextWar;
      const news = d && d.beginsAt && (!cur || !cur.beginsAt || Math.abs(Date.parse(cur.beginsAt) - Date.parse(d.beginsAt)) > 90 * 60000);
      if (news && me()) await put('settings', { ...(state.settings || {}), id: 'settings', nextWar: { at: seenAt, beginsAt: d.beginsAt, season: d.season || '', by: me() } });
    } catch (_) { /* only a help */ }
    let undone = 0;
    try {
      undone = Number(localStorage.getItem(STANDBY_UNDONE)) || 0;
    } catch (_) { /* none */ }
    const open = state.wars.filter((w) => w.status !== 'done' && Date.parse(w.startedAt || 0) < Date.parse(seenAt));
    if (!open.length || Date.now() - undone < 12 * 3600 * 1000) {
      renderStandby();
      return 'shown';
    }
    for (const w of open) await put('war', { ...w, status: 'done', finishedBy: 'standby page' });
    standbyUndo = open;
    if (window.E7Diag) window.E7Diag.log('guild', `standby page seen: ${open.map((w) => 'war vs ' + w.enemyGuild).join(', ')} marked finished`);
    const el = $('#war-auto');
    if (el) {
      el.innerHTML = `The game shows no war running, so the war vs <b>${open.map((w) => esc(w.enemyGuild)).join(', ')}</b> was marked finished. <button class="btn primary" id="war-auto-report">Show the war report</button> <button class="btn" id="war-auto-undo">Undo</button> <button class="btn" id="war-auto-ok">OK</button>`;
      el.classList.remove('hidden');
      $('#war-auto-ok').onclick = () => el.classList.add('hidden');
      $('#war-auto-report').onclick = () => openReport(open[0].id);
      $('#war-auto-undo').onclick = async () => {
        try {
          localStorage.setItem(STANDBY_UNDONE, String(Date.now()));
        } catch (_) { /* only a help */ }
        for (const w of standbyUndo || []) await put('war', { ...w, status: 'active' });
        standbyUndo = null;
        el.classList.add('hidden');
        renderWar();
      };
    }
    renderWar();
    return 'finished';
  }
  /**
   * "War Ends in 17h" read on the overview (DEVLOG #55): kept on that war (shared), shown on the War tab. The game
   * shows whole hours, so a new reading only replaces the stored time when it differs by more than 90 minutes.
   */
  async function warEndsFromGame(enemyGuild, endsAt, server) {
    const w = state.wars.find((x) => x.status !== 'done' && sameGuild(x.enemyGuild, enemyGuild));
    if (!w || !backend || !(Date.parse(endsAt) > Date.now())) return false;
    const same = w.endsAt && Math.abs(Date.parse(w.endsAt) - Date.parse(endsAt)) < 90 * 60000;
    if (same && (w.enemyServer || '') === (server || w.enemyServer || '')) return false;
    await put('war', { ...w, endsAt: same ? w.endsAt : endsAt, enemyServer: server || w.enemyServer || '' });
    return true;
  }
  function showAutoWar(w) {
    const el = $('#war-auto');
    if (!el) return;
    el.innerHTML = `New war vs <b>${esc(w.enemyGuild)}</b> started by itself (read from the game's Guild War screen). <button class="btn" id="war-auto-undo">Undo</button> <button class="btn" id="war-auto-ok">OK</button>`;
    el.classList.remove('hidden');
    $('#war-auto-ok').onclick = () => el.classList.add('hidden');
    $('#war-auto-undo').onclick = async () => {
      if (!autoUndo) return;
      try {
        localStorage.setItem(DISMISS, JSON.stringify({ ...dismissed(), [autoUndo.war.enemyGuild]: Date.now() }));
      } catch (_) { /* only a help */ }
      await put('war', { ...autoUndo.war, deleted: true });
      for (const old of autoUndo.finished) await put('war', { ...old, status: old.status || 'active' });
      warId = (autoUndo.finished[0] || {}).id || null;
      autoUndo = null;
      el.classList.add('hidden');
      renderWar();
    };
  }

  $('#war-new').addEventListener('click', async () => {
    if (!backend) return alert('Create or join a guild first (Setup).');
    const lastSeason = (state.wars[0] && state.wars[0].season) || '';
    const r = await window.E7Ask.form('New war', [
      { name: 'guild', label: 'Enemy guild name', placeholder: 'as shown in the game', required: true },
      { name: 'season', label: 'Season (optional)', value: lastSeason, placeholder: 'e.g. Season 12' },
    ], { hint: 'Watching the game does this by itself: open the Guild War overview and the enemy guild is read from the screen.', ok: 'Start war' });
    if (!r) return;
    const w = await startWar(r.guild.trim(), (r.season || '').trim());
    warId = w.id;
    renderWar();
  });
  $('#war-done').addEventListener('click', async () => {
    const w = state.wars.find((x) => x.id === warId);
    if (w && confirm(`Mark the war vs ${w.enemyGuild} as finished?`)) {
      await put('war', { ...w, status: 'done' });
      openReport(w.id); // how it went (DEVLOG #115)
    }
  });
  $('#targets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-record]');
    if (b) showRecord(b.dataset.record);
    const more = e.target.closest('[data-record-more]');
    if (more) {
      // the whole record from the cache (no new lookup)
      recordFull.add(more.dataset.recordMore);
      const t = state.targets.find((x) => x.id === more.dataset.recordMore);
      const out = document.querySelector(`[data-record-out="${CSS.escape(more.dataset.recordMore)}"]`);
      if (t && out) out.innerHTML = recordLine(t);
    }
    const u = e.target.closest('[data-unbeaten]');
    if (u) {
      const t = state.targets.find((x) => x.id === u.dataset.unbeaten);
      // (the map keeps showing grey if it really is beaten; a correction by hand is not overwritten by the next reading)
      if (t) put('target', { ...t, beaten: false, beatenByHand: true });
    }
  });
  $('#targets').addEventListener('change', async (e) => {
    const id = e.target.dataset.assign;
    if (!id) return;
    const t = state.targets.find((x) => x.id === id);
    await put('target', { ...t, assignedTo: e.target.value });
  });
  $('#targets').addEventListener('click', (e) => {
    const pin = e.target.closest('[data-pin]');
    if (pin) {
      current = pin.dataset.pin;
      if (window.GuildPip) window.GuildPip.open();
      for (const fn of listeners) fn();
      return;
    }
    const hi = e.target.closest('[data-history]');
    if (hi) return openHistory(hi.dataset.history);
    // tapping a dot (phones have no hover) opens the same history + explanation
    if (e.target.closest('.gwdot')) {
      const card = e.target.closest('.gw-card');
      const nameBtn = card && card.querySelector('[data-history]');
      if (nameBtn) return openHistory(nameBtn.dataset.history);
    }
    const cp = e.target.closest('[data-gw-copy]');
    if (cp && window.E7GWTools) {
      const t = state.targets.find((x) => x.id === cp.dataset.gwCopy);
      if (!t) return;
      const war = state.wars.find((w) => w.id === t.warId);
      const book = bookNow();
      const tms = (t.teams || []).map((x) => x.heroes || []);
      const sps = (t.teams || []).map((x) => x.speeds || {});
      const counters = tms[0] && tms[0].length ? GW.suggestCounters(tms[0], book, { members: state.members, limit: 2 }).map((c) => ({ team: c.attack, rate: c.games ? c.wins / c.games : null })) : [];
      const md = window.E7GWTools.formatDiscordReport(
        { fort: t.tower, enemy: t.player, stronghold: !!t.keep, teams: tms, speeds: sps, note: t.notes || '' },
        { nameOf, warName: war ? `vs ${war.enemyGuild}` : '', counters },
      );
      copyText(md).then((ok) => {
        cp.textContent = ok ? 'Copied!' : 'Copy failed';
        setTimeout(() => { cp.textContent = 'Discord'; }, 1600);
      });
      return;
    }
    const ed = e.target.closest('[data-edit]');
    if (ed) return openTarget(ed.dataset.edit);
    const at = e.target.closest('[data-attack]');
    if (at) openAttack(at.dataset.attack, Number(at.dataset.team));
  });

  // ------------------------------------------------------------ target form
  let editingTarget = null;
  /**
   * seen (optional, from the game watcher): { player, teams: [[{ code, sure, q }|null ×3] ×2] }. Opens the editor for that
   * player's defense (existing or new) with the heroes the app recognised filled into empty places (DEVLOG #34).
   */
  function openTarget(id, seen = null) {
    if (!warId) return alert('Start a war first (New war).');
    let t = id ? state.targets.find((x) => x.id === id) : null;
    if (!t && seen && seen.player) t = state.targets.find((x) => x.warId === warId && GW.playerKey(x.player) === GW.playerKey(seen.player)) || null;
    editingTarget = t ? { ...t } : { warId, teams: [], player: seen ? seen.player || '' : '' };
    if (seen) {
      editingTarget.teams = Array.from({ length: Math.max(2, (editingTarget.teams || []).length) }, (_, i) => {
        const tm = { ...((editingTarget.teams || [])[i] || {}) };
        const hs = [...(tm.heroes || [])];
        (seen.teams[i] || []).forEach((x, k) => {
          if (!hs[k] && x && x.sure) hs[k] = x.code;
        });
        return { ...tm, heroes: hs };
      });
      editingTarget._seen = seen; // what the app saw: names you type for unsure icons teach it (on save)
      // the player changed their defense since it was saved (they can at any time): the line-up seen now goes in,
      // the earlier one is kept on the team ("earlier"), speeds stay for the heroes that stayed (DEVLOG #56)
      const changes = t ? GW.defenseChange(t, seen.teams) : [];
      for (const c of changes) {
        const tm = editingTarget.teams[c.team - 1] || {};
        const speeds = {};
        for (const h of c.now) if (tm.speeds && tm.speeds[h]) speeds[h] = tm.speeds[h];
        editingTarget.teams[c.team - 1] = { ...tm, heroes: c.now, speeds, build: '', earlier: [{ heroes: c.was, speeds: tm.speeds || {}, build: tm.build || '', until: new Date().toISOString() }, ...(tm.earlier || [])].slice(0, 5) };
      }
      editingTarget._changes = changes;
    }
    const ch = $('#target-changed');
    if (ch) {
      const list = editingTarget._changes || [];
      ch.classList.toggle('hidden', !list.length);
      ch.innerHTML = list.length ? `<b>This player changed their defense.</b> ${list.map((c) => `Round ${c.team} was ${esc(c.was.map(nameOf).join(', '))}`).join(' · ')}. The line-up seen now is filled in; the earlier one is kept in their history. Attacks already logged stay with the line-up they were made against.` : '';
    }
    const f = $('#target-form');
    $('#target-title').textContent = t ? `Edit ${t.player}` : 'Add enemy defense';
    f.player.value = t ? t.player : editingTarget.player || '';
    f.tower.value = t ? t.tower || '' : '';
    f.notes.value = t ? t.notes || '' : '';
    $('#target-delete').classList.toggle('hidden', !t);
    $('#team-editors').innerHTML = Array.from({ length: rules().teamsPerDefense }, (_, i) => {
      const tm = (editingTarget.teams || [])[i] || {};
      const hs = tm.heroes || [];
      return `<fieldset class="gw-fs" data-team="${i}"><legend>Team ${i + 1}</legend>
        ${[0, 1, 2]
          .map((k) => `<div class="hrow"><input class="h3" list="gw-heroes" placeholder="Hero ${k + 1}" value="${esc(hs[k] ? nameOf(hs[k]) : '')}" /><input class="spd" type="number" min="1" max="400" placeholder="speed" value="${esc(hs[k] && tm.speeds ? tm.speeds[hs[k]] || '' : '')}" /></div>`)
          .join('')}
        <input class="build full" placeholder="Sets / artifacts / notes (e.g. AV: Speed+Crit, Alexa)" value="${esc(tm.build || '')}" /></fieldset>`;
    }).join('');
    $('#target-dialog').showModal();
  }
  $('#target-add').addEventListener('click', () => openTarget(null));
  $('#target-cancel').addEventListener('click', () => $('#target-dialog').close());
  $('#target-delete').addEventListener('click', async () => {
    if (!editingTarget.id || !confirm('Delete this enemy defense?')) return;
    await backend.remove(editingTarget.id, me());
    $('#target-dialog').close();
  });
  $('#target-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const teams = $$('.gw-fs', f).map((fs) => {
      const heroes = [];
      const speeds = {};
      $$('.hrow', fs).forEach((row) => {
        const c = codeOf($('.h3', row).value);
        if (!c) return;
        heroes.push(c);
        const s = Number($('.spd', row).value);
        if (s) speeds[c] = s;
      });
      // the earlier line-ups of this team (kept when the player changed their defense) stay with it
      const earlier = ((editingTarget.teams || [])[Number(fs.dataset.team)] || {}).earlier;
      return { heroes, speeds, build: $('.build', fs).value.trim(), ...(earlier && earlier.length ? { earlier } : {}) };
    });
    const unknown = $$('.h3', f).filter((i) => i.value.trim() && !codeOf(i.value)).map((i) => i.value);
    if (unknown.length && !confirm(`Unknown hero name(s): ${unknown.join(', ')}. Save without them?`)) return;
    const seen = editingTarget._seen;
    delete editingTarget._seen;
    delete editingTarget._changes;
    await put('target', { ...editingTarget, player: f.player.value.trim(), tower: f.tower.value.trim(), notes: f.notes.value.trim(), teams });
    // learn from your names: an icon the app wasn't sure of (or got wrong) + the hero you typed = a correction (this device)
    if (seen) {
      let list = [];
      try {
        list = JSON.parse(localStorage.getItem('e7-gw-face-corrections') || '[]') || [];
      } catch (_) { /* start fresh */ }
      let added = 0;
      teams.forEach((tm, i) =>
        (tm.heroes || []).forEach((code, k) => {
          const x = (seen.teams[i] || [])[k];
          if (x && x.q && code && (!x.sure || x.code !== code)) {
            list.push({ code, q: x.q, at: new Date().toISOString() });
            added++;
          }
        }),
      );
      if (added) {
        localStorage.setItem('e7-gw-face-corrections', JSON.stringify(list.slice(-300)));
        if (window.E7Diag) window.E7Diag.log('guild', `learned ${added} hero icon(s) from your names`);
      }
    }
    $('#target-dialog').close();
  });

  // ------------------------------------------------------------ attack form
  /** The heroes of a target's team right now: stored with every attack, because the player may change them later. */
  const lineupOf = (target, teamNo) => [...((((target || {}).teams || [])[teamNo - 1] || {}).heroes || [])];
  let attackTarget = null;
  function openAttack(targetId, teamNo) {
    attackTarget = state.targets.find((t) => t.id === targetId);
    const f = $('#attack-form');
    $('#attack-title').textContent = `Attack ${attackTarget.player}${attackTarget.tower ? ' · ' + attackTarget.tower : ''}`;
    f.team.innerHTML = Array.from({ length: rules().teamsPerDefense }, (_, i) => `<option value="${i + 1}" ${i + 1 === teamNo ? 'selected' : ''}>Team ${i + 1}: ${esc(((attackTarget.teams || [])[i] || {}).heroes ? attackTarget.teams[i].heroes.map(nameOf).join(', ') : '?')}</option>`).join('');
    f.by.value = me();
    f.notes.value = '';
    $$('#atk-heroes .h3').forEach((i) => (i.value = ''));
    showAttackCounters();
    $('#attack-dialog').showModal();
  }
  // The official record site (js/records-app.js): an enemy's arena habits, and how the heroes of their defense are built
  // in their arena games (artifact + sets, start CR). Their Guild War build can differ; it is labelled as arena data.
  // A card shows one short line from the cache (grade, win rate, most picked heroes; DEVLOG #126) and the whole record
  // after "Arena record" or "more".
  const recordFull = new Set(); // target ids with the whole record open
  function recordLine(t) {
    const RA = window.E7RecordsApp;
    const e = RA && RA.cached(t.player);
    if (!e) return '';
    if (e.missing) return '<span class="src record">official record</span> no player with exactly this name was found';
    const focus = (t.teams || []).flatMap((tm) => tm.heroes || []).filter(Boolean);
    const LK = window.E7GWLookup;
    if (recordFull.has(t.id) || !LK) return RA.playerHTML(e, focus);
    return `<span class="src record">official record</span> ${esc(LK.summary(e, { nameOf }))} <button class="link" data-record-more="${esc(t.id)}" title="Their picks, pre-bans and how the heroes of this defense are built in their arena games">more</button>`;
  }
  async function showRecord(id) {
    const RA = window.E7RecordsApp;
    const t = state.targets.find((x) => x.id === id);
    const out = document.querySelector(`[data-record-out="${CSS.escape(id)}"]`);
    if (!RA || !t || !out) return;
    recordFull.add(id);
    out.innerHTML = '<span class="src record">official record</span> looking up…';
    try {
      await RA.lookup(t.player, { force: true, pages: 5, onStep: (s) => (out.innerHTML = `<span class="src record">official record</span> ${esc(s)}`) });
    } catch (e) {
      out.innerHTML = `<span class="src record">official record</span> ${esc(e.message)}`;
      return;
    }
    out.innerHTML = recordLine(t);
  }
  // ---- look up all enemies of the war on the record site (DEVLOG #126; js/gwlookup.js) ------------------------------
  // Desktop only. Every enemy of the war shown that has no fresh record yet, ONE AT A TIME: the site's transport
  // (desktop/records.js) spaces its requests itself, and a pause between players comes on top. Can be stopped; each
  // card gets its short line as soon as that player is done.
  const lookupSettings = { pause: 1500, lookup: null }; // (tests: a shorter pause, a stand-in lookup)
  const lookupRun = { running: false, stop: false, war: null, done: 0, total: 0, current: '', found: 0, missing: 0, failed: 0, ended: '' };
  const lookupReady = () => !!(window.E7RecordsApp && window.E7RecordsApp.available() && window.E7GWLookup);
  function lookupPending() {
    if (!lookupReady() || !warId) return [];
    const war = state.wars.find((w) => w.id === warId);
    return window.E7GWLookup.pending(GW.warSummary(state, warId, rules()).targets, { cached: window.E7RecordsApp.cached, forts: fortsOf(war) });
  }
  function renderLookup() {
    const el = $('#gw-lookup');
    if (!el) return;
    const show = lookupReady() && !!warId && state.targets.some((t) => t.warId === warId && t.player);
    el.classList.toggle('hidden', !show);
    if (!show) return;
    const L = lookupRun;
    const LK = window.E7GWLookup;
    const badge = '<span class="src record">official record</span>';
    if (L.running) {
      el.innerHTML = `${badge} <b>Looking up ${LK.progress(Math.min(L.done + 1, L.total), L.total)}</b>${L.current ? `: ${esc(L.current)}…` : ''} <button class="btn" id="gw-lookup-stop">${L.stop ? 'Stopping…' : 'Stop'}</button> <span class="hint">one player at a time, with a pause</span>`;
      return;
    }
    const n = lookupPending().length;
    const ended = L.ended && L.war === warId ? `<span class="hint">${esc(L.ended)}</span>` : '';
    el.innerHTML = `${badge} <button class="btn" id="gw-lookup-all" ${n ? '' : 'disabled'} title="Each enemy's arena habits from the official record site (grade, win rate, most picked heroes), one player at a time with a pause. Sent: a player number and server.">${n ? `Look up all enemies (${n})` : 'All enemies looked up'}</button> ${ended}`;
  }
  /** The short record line on every card of this player (after their lookup). */
  function refreshRecordOut(name) {
    for (const t of state.targets.filter((x) => x.warId === warId && GW.playerKey(x.player) === GW.playerKey(name))) {
      const out = document.querySelector(`[data-record-out="${CSS.escape(t.id)}"]`);
      if (out) out.innerHTML = recordLine(t);
    }
  }
  async function lookupAll() {
    const RA = window.E7RecordsApp;
    if (lookupRun.running || !lookupReady()) return;
    const names = lookupPending();
    if (!names.length) return renderLookup();
    Object.assign(lookupRun, { running: true, stop: false, war: warId, done: 0, total: names.length, current: '', found: 0, missing: 0, failed: 0, ended: '' });
    renderLookup();
    let errorsInRow = 0;
    let lastError = '';
    for (const [i, name] of names.entries()) {
      if (lookupRun.stop) break;
      lookupRun.current = name;
      renderLookup();
      try {
        const e = await (lookupSettings.lookup || RA.lookup)(name, { pages: 3 });
        if (e) lookupRun.found++;
        else lookupRun.missing++;
        errorsInRow = 0;
      } catch (err) {
        lookupRun.failed++;
        lastError = err.message || String(err);
        // the site does not answer: stop instead of trying every other player too
        if (++errorsInRow >= 3) lookupRun.stop = true;
      }
      lookupRun.done++;
      if (warId === lookupRun.war) refreshRecordOut(name);
      if (lookupRun.done < names.length && !lookupRun.stop) {
        // the pause before the next player (Stop ends it at once)
        lookupRun.current = names[i + 1];
        renderLookup();
        const until = Date.now() + lookupSettings.pause;
        while (Date.now() < until && !lookupRun.stop) await new Promise((r) => setTimeout(r, Math.min(100, until - Date.now())));
      }
    }
    const L = lookupRun;
    const stopped = L.done < L.total;
    L.ended = `${stopped ? `Stopped after ${L.done} of ${L.total}.` : `Done: ${L.total} looked up.`}${L.missing ? ` ${L.missing} not found on the record site (the name may be spelled differently there).` : ''}${L.failed ? ` ${L.failed} could not be read${lastError ? ` (${lastError})` : ''}.` : ''}${stopped ? ' Press again to go on.' : ''}`;
    L.running = false;
    L.current = '';
    if (activeTab === 'war') renderWar();
    else renderLookup();
  }
  if ($('#gw-lookup')) {
    $('#gw-lookup').addEventListener('click', (e) => {
      if (e.target.closest('#gw-lookup-all')) lookupAll();
      if (e.target.closest('#gw-lookup-stop')) {
        lookupRun.stop = true;
        renderLookup();
      }
    });
  }
  // Hero mechanics (js/knowledge.js, source 'E7DaT knowledge'): what a defense brings, and what it does to my team
  const KNOW = () => window.E7Knowledge || null;
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-act="gwpref"]');
    if (b) setGwPref(b.dataset.code, Number(b.dataset.v));
  });
  const knowBadge = '<span class="src know">E7DaT knowledge</span>';
  /** "Watch for: front-line guard (Boss Arunka) · blocks revive (Lethe)" for one defense team. */
  function mechLine(codes) {
    const K = KNOW();
    if (!K) return '';
    const th = K.threats((codes || []).filter(Boolean));
    if (!th.length) return '';
    const by = new Map();
    for (const t of th) by.set(t.label, [...(by.get(t.label) || []), nameOf(t.code)]);
    return `<div class="hint">${knowBadge} Watch for: ${[...by.entries()].map(([label, names]) => `${esc(label)} (${names.map(esc).join(', ')})`).join(' · ')}</div>`;
  }
  /** "Beaten in other battles: A + B + C (2-0)" from every battle read on this PC (DEVLOG #107); '' when none. */
  function battleLine(heroes) {
    const BT = window.E7GWBattles;
    if (!BT) return '';
    const c = BT.suggest(heroes || [], battles(), { limit: 2 });
    return c.length ? `<div class="hint"><span class="src fribbels">battle records</span> Beaten in other battles by: ${c.map((x) => `${x.attack.map(nameOf).map(esc).join(' + ')}${x.attack.length < 3 ? ' + ?' : ''} (${x.wins}-${x.games - x.wins}${x.exact ? '' : ', similar'})`).join(' · ')}</div>` : '';
  }
  // ---- what to attack with, from MY heroes (DEVLOG #104; js/gwsuggest.js) ------------------------------------------
  // my heroes: those with 4+ items in my gear.txt (the RTA Helper's Fribbels builds, and the Gear page's import)
  let myHeroesCache = null;
  function myHeroes() {
    if (myHeroesCache) return myHeroesCache;
    const out = new Set();
    try {
      const s = JSON.parse(localStorage.getItem('rta-helper-v2') || 'null');
      for (const [code, b] of Object.entries((s && s.fribbels && s.fribbels.builds) || {})) if ((b.items || []).length >= 4) out.add(code);
    } catch (_) { /* none */ }
    try {
      const g = JSON.parse(localStorage.getItem('rta-gear-v1') || 'null');
      const n = {};
      for (const it of (g && g.items) || []) if (it.equipped) n[it.equipped] = (n[it.equipped] || 0) + 1;
      for (const [code, k] of Object.entries(n)) if (k >= 4) out.add(code);
    } catch (_) { /* none */ }
    myHeroesCache = [...out];
    return myHeroesCache;
  }
  addEventListener('storage', (e) => {
    if (e.key === 'rta-helper-v2' || e.key === 'rta-gear-v1' || e.key === 'e7-gw-battles') {
      myHeroesCache = null;
      ideaCache.clear();
    }
  });
  // the top-player model, when it was fitted on this PC (Records / Statistics: IndexedDB 'e7-records', kv 'model')
  let topModelNow = null;
  (function loadTopModel() {
    try {
      if (!window.indexedDB || !window.E7TopModel) return;
      const rq = indexedDB.open('e7-records');
      rq.onupgradeneeded = (e) => e.target.transaction.abort(); // not there yet: don't create it here
      rq.onerror = () => {};
      rq.onsuccess = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('kv')) return db.close();
        const g = db.transaction('kv', 'readonly').objectStore('kv').get('model');
        g.onsuccess = () => {
          db.close();
          try {
            const v = g.result;
            if (v && v.stats) {
              topModelNow = new window.E7TopModel.Model(v.stats);
              ideaCache.clear();
              renderWar();
              if (window.GuildPip && window.GuildPip.render) window.GuildPip.render();
            }
          } catch (_) { /* another format: without it */ }
        };
        g.onerror = () => db.close();
      };
    } catch (_) { /* no model */ }
  })();
  const ideaCache = new Map();
  // my word on heroes for Guild War (DEVLOG #106): { code: 1 | -1 } on this PC ('my notes')
  const PREF_KEY = 'e7-gw-heroprefs';
  const gwPrefs = () => {
    try {
      return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {};
    } catch (_) {
      return {};
    }
  };
  function setGwPref(code, v) {
    const p = gwPrefs();
    if (!code) return;
    if (p[code] === v || !v) delete p[code];
    else p[code] = v;
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(p));
    } catch (_) { /* full */ }
    ideaCache.clear();
    renderWar();
  }
  /** -> { teams: [{ team, reasons } | null, …], basis } for a target's defense teams, or null (nothing to go on). */
  function attackIdeas(t) {
    const SG = window.E7GWSuggest;
    if (!SG || !t) return null;
    const defs = (t.teams || []).slice(0, rules().teamsPerDefense).map((tm) => (tm.heroes || []).filter(Boolean));
    const prefs = gwPrefs();
    const key = `${t.id}|${defs.map((d) => d.join(',')).join('|')}|${topModelNow ? 1 : 0}|${JSON.stringify(prefs)}|${state.attacks.length}|${(localStorage.getItem(BATTLES_KEY) || '').length}`;
    if (ideaCache.has(key)) return ideaCache.get(key);
    const pool = myHeroes();
    const roleOf = (c) => (HEROES.find((h) => h.code === c) || {}).role || '';
    const BT = window.E7GWBattles;
    const r = pool.length >= 3 ? SG.suggestBoth(defs, pool, { model: topModelNow, know: KNOW(), nameOf, roleOf, gwRecord: GW.heroAttackRecord(state), battleRecord: BT ? BT.heroRecord(battles()) : null, mine: prefs }) : null;
    const out = r && r.teams.some(Boolean) ? r : null;
    ideaCache.set(key, out);
    return out;
  }
  // ---- the end-of-war report (DEVLOG #115; js/gwreport.js) ------------------------------------------------------------
  // From this war's own records ('guild records'): how it went, members, our defenses, what beat us, what to change.
  // Shown in the wide window (the one of a player's history); "Copy as text" for the guild's chat.
  function openReport(id = warId) {
    const RP = window.E7GWReport;
    const r = RP && id ? RP.build(state, id, { rules: rules(), nameOf }) : null;
    if (!r) return alert('No war to report on yet.');
    const hs = (codes) => (codes || []).map(chip).join('') || '<span class="hint">—</span>';
    const tbl = (head, rows) => (rows.length ? `<table class="gw-report"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((c) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="hint">Nothing logged.</p>');
    const act = r.members.filter((m) => m.rounds || m.held || m.lost);
    $('#hist-title').innerHTML = `War report: vs ${esc(r.war.enemyGuild)}${r.war.season ? ` · ${esc(r.war.season)}` : ''}${r.war.status === 'done' ? '' : ' <span class="hint">(so far: the war is still running)</span>'}`;
    $('#hist-body').innerHTML = `<div id="war-report">
      <div class="hint"><span class="src fribbels">guild records</span> Only battles that were logged count: read from the game's battle windows while the app watched, or typed in. A battle nobody opened is not in here.</div>
      <div class="cards" style="margin:8px 0">
        <div class="card"><div class="hint">Our attacks (rounds)</div><div class="stat">${r.attack.wins}-${r.attack.losses}</div><div class="hint">win rate ${pct(r.attack.wins, r.attack.rounds)}</div></div>
        <div class="card"><div class="hint">Defenders cleared</div><div class="stat">${r.attack.cleared}/${r.attack.defenders}</div><div class="hint">${r.attack.teamsCleared}/${r.attack.teamsTotal} teams</div></div>
        <div class="card"><div class="hint">Attacks used</div><div class="stat">${r.attack.tokensUsed}/${r.attack.tokensTotal}</div><div class="hint">as logged</div></div>
        <div class="card"><div class="hint">Our defense (rounds)</div><div class="stat">${r.defense.held} held</div><div class="hint">${r.defense.lost} lost</div></div>
      </div>
      ${r.advice.length ? `<h4>For the next war</h4><ul class="gw-advice">${r.advice.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
      <h4>Members</h4>
      ${tbl(['Member', 'Rounds won-lost', 'Attacks used', 'Defense held / lost'], act.map((m) => [`<b>${esc(m.name)}</b>`, `${m.wins}-${m.losses}`, `${m.used} of ${rules().attacksPerMember}`, `${m.held} / ${m.lost}`]))}
      ${r.unused.length ? `<div class="hint">Attacks not logged as used: ${r.unused.map((m) => `${esc(m.name)} (${m.left})`).join(', ')}</div>` : ''}
      <h4>Our defenses <span class="hint">the ones that fell most first</span></h4>
      ${tbl(['Member', 'Round', 'Team', 'Held', 'Lost'], r.ourDefenses.map((d) => [esc(d.member), d.team, hs(d.heroes), d.held, d.lost]))}
      <h4>Enemy teams that beat us</h4>
      ${tbl(['Team', 'Won', 'Used by'], r.beatUs.map((b) => [hs(b.heroes), `${b.wins} of ${b.games}`, esc(b.attackers.join(', '))]))}
      <h4>Our best attack teams</h4>
      ${tbl(['Team', 'Won', 'By'], r.bestAttacks.map((b) => [hs(b.heroes), `${b.wins} of ${b.games}`, esc(b.by.join(', '))]))}
      <h4>Enemy defenses that stopped us</h4>
      ${tbl(['Team', 'We lost', 'Of'], r.stoppedUs.map((b) => [hs(b.heroes), `${b.losses} of ${b.games}`, esc(b.players.join(', '))]))}
      ${r.standing.length ? `<h4>Left standing</h4><div class="hint">${r.standing.map((x) => `${esc(x.player)}${x.tower ? ` (${esc(x.tower)})` : ''}: round ${x.teams.join(' and ')}`).join(' · ')}</div>` : ''}
      <div class="btn-row" style="margin-top:10px"><button class="btn" id="report-copy">Copy as text</button><span id="report-msg" class="hint"></span></div>
    </div>`;
    $('#report-copy').onclick = async () => {
      const txt = RP.text(r, { nameOf });
      let ok = true;
      try {
        await navigator.clipboard.writeText(txt);
      } catch (_) {
        ok = false;
      }
      window.__gwReportText = txt; // (tests; and a fallback when the clipboard is not allowed)
      $('#report-msg').textContent = ok ? 'Copied: paste it in your guild\'s chat.' : 'Could not copy by itself (the browser did not allow it).';
    };
    if (!$('#hist-dialog').open) $('#hist-dialog').showModal();
  }
  if ($('#war-report-btn')) $('#war-report-btn').addEventListener('click', () => openReport());

  // ---- the war plan (DEVLOG #114; js/gwplan.js) ----------------------------------------------------------------------
  // How far the scouting is, what the snaps could not save, and MY attacks: the best defenses for the attacks I have
  // left, one after another, no hero twice (in the game a hero attacks once per war; conn.heroOnce = false turns that
  // off). Worked out from the same sources as "Try:" (each named), on this PC, from my own heroes.
  let planCache = { key: '', plan: [] };
  function myPlan(sum, left) {
    const GP = window.E7GWPlan;
    const SG = window.E7GWSuggest;
    const pool = myHeroes();
    if (!GP || !SG || pool.length < 3) return [];
    const once = conn.heroOnce !== false;
    const used = once ? state.attacks.filter((a) => a.warId === warId && GW.playerKey(a.by) === GW.playerKey(me())).flatMap((a) => a.heroes || []) : [];
    const prefs = gwPrefs();
    const key = JSON.stringify([warId, left, once, used, pool.length, topModelNow ? 1 : 0, prefs, state.attacks.length, (localStorage.getItem(BATTLES_KEY) || '').length, sum.targets.map((x) => [x.target.id, x.target.assignedTo || '', x.teams.map((t) => (t.cleared ? 1 : 0)), (x.target.teams || []).map((t) => t.heroes || [])])]);
    if (planCache.key === key) return planCache.plan;
    const roleOf = (c) => (HEROES.find((h) => h.code === c) || {}).role || '';
    const BT = window.E7GWBattles;
    const opts = { model: topModelNow, know: KNOW(), nameOf, roleOf, gwRecord: GW.heroAttackRecord(state), battleRecord: BT ? BT.heroRecord(battles()) : null, mine: prefs };
    const ideas = (t, standing, exclude) => SG.suggestBoth(standing, pool, { ...opts, exclude });
    const plan = GP.myAttacks(sum.targets, { left, used, ideas, me: me(), teamsPerDefense: rules().teamsPerDefense });
    planCache = { key, plan, used };
    return plan;
  }
  function renderPlan(sum, war, left) {
    const el = $('#war-plan');
    const GP = window.E7GWPlan;
    if (!el || !GP) return;
    el.classList.remove('hidden');
    const R0 = rules();
    const pr = GP.progress(sum.targets, { teamsPerDefense: R0.teamsPerDefense });
    const fortLine = pr.byFort.filter((f) => f.fort).map((f) => `${esc(f.fort)} ${f.scouted}/${f.total}`).join(' · ');
    // what the snaps could not save, as long as that player's defense is still not complete
    const scouted = (name) => {
      const t = state.targets.find((x) => x.warId === warId && GW.playerKey(x.player) === GW.playerKey(name));
      return !!t && (t.teams || []).slice(0, R0.teamsPerDefense).filter((tm) => (tm.heroes || []).filter(Boolean).length >= 3).length >= R0.teamsPerDefense;
    };
    const log = scoutLog().filter((x) => x.warId === warId);
    const look = log.filter((x) => (x.what === 'no-name' || x.unsure.length) && !(x.name.length >= 2 && scouted(x.name)));
    const saved = log.filter((x) => x.what === 'new' || x.what === 'updated' || x.what === 'same').length;
    const lookHtml = look.length
      ? `<div class="ins warn"><b>${look.length} snap${look.length === 1 ? '' : 's'} need a look:</b> ${look
          .map((x, i) => `<button class="link" data-plan-fix="${i}">${x.name.length >= 2 ? esc(x.name) : x.pic ? `<img class="gw-fort-pic" style="vertical-align:middle" src="${x.pic}" alt="name not read" />` : 'a player'}</button> <span class="hint">(${x.what === 'no-name' ? 'name not read' : `round ${x.unsure.join(' and ')}: a hero not sure`})</span>`)
          .join(' · ')}</div>`
      : '';
    el._look = look;
    const once = conn.heroOnce !== false;
    const plan = left > 0 ? myPlan(sum, left) : [];
    const used = once ? [...new Set(planCache.used || [])] : [];
    let mine;
    if (left <= 0) mine = '<div class="hint">You have no attacks left this war.</div>';
    else if (myHeroes().length < 3) mine = '<div class="hint">No attacks planned: the app does not know your geared heroes here (desktop app: import your gear.txt on the Gear page).</div>';
    else if (!plan.length) mine = `<div class="hint">No attacks planned yet: ${pr.scouted ? 'no standing defense with both teams known that your heroes left over can take.' : 'no enemy defense is scouted yet.'}</div>`;
    else
      mine = plan
        .map((x, n) => {
          const t = x.target;
          return `<div class="gw-plan-row"><div><b>${n + 1}.</b> <button class="link" data-history="${esc(t.player)}">${esc(t.player)}</button>${t.tower ? ` <span class="hint">· ${esc(t.tower)}${t.keep ? ' · keep' : ''}</span>` : ''}${t.assignedTo ? ' <span class="hint">· assigned to you</span>' : ''}</div>
            ${x.teams.map((tm) => `<div class="gw-plan-team"><span class="hint">Round ${tm.no}: ${tm.defense.map(nameOf).map(esc).join(', ')}</span> <b>←</b> ${tm.attack.map(chip).join('')} <button class="btn" data-attack="${esc(t.id)}" data-team="${tm.no}">Log attack</button></div>`).join('')}</div>`;
        })
        .join('');
    const basis = planBasis().map((b) => SRC_BADGE[b] || `<span class="src fribbels">${b}</span>`).join(' ');
    el.innerHTML = `<h3>War plan <span class="spacer"></span><button class="btn" id="plan-copy" title="The enemy side as text, to paste in your guild's chat">Copy enemy defenses as text</button></h3>
      <div><b>Scouted:</b> ${pr.scouted} of ${pr.total} defenders with both teams${pr.partly ? ` · ${pr.partly} partly` : ''}${pr.unscouted ? ` · ${pr.unscouted} not yet` : ''} · ${pr.cleared} cleared${fortLine ? ` <span class="hint">(${fortLine})</span>` : ''}${saved ? ` <span class="hint">· ${saved} saved from snaps</span>` : ''}</div>
      ${lookHtml}
      <div class="hint desktop-only">Quick scouting: open each fortress map and each enemy's page in the game and right-click back (or Ctrl+Shift+D): the app keeps the picture and saves the defense by itself.</div>
      <h4 style="margin:10px 0 4px">Your attacks: ${Math.max(0, left)} left ${left > 0 && plan.length ? `<span class="hint">from your heroes · ${basis}</span>` : ''}</h4>
      ${mine}
      ${once && used.length ? `<div class="hint">Already used this war (not planned again): ${used.map(nameOf).map(esc).join(', ')}</div>` : ''}
      <label class="hint"><input type="checkbox" id="plan-once" ${once ? 'checked' : ''} /> A hero attacks only once per war</label>
      <label class="hint desktop-only"><input type="checkbox" id="plan-overlay" ${conn.planOverlay !== false ? 'checked' : ''} /> Show my next attacks on the game (only on Guild War screens, while "Watch game" is on)</label>
      <div id="plan-msg" class="hint"></div>`;
  }
  /** The sources the plan is worked out from (named on the card, on the game and in the pop-out). */
  const planBasis = () => [topModelNow && 'top players', KNOW() && 'E7DaT knowledge', 'guild records', 'battle records', 'my notes'].filter(Boolean);
  /**
   * My next attacks for the game overlay and the pop-out (DEVLOG #126; js/guild-watch.js, js/guild-pip.js): the same
   * plan as the War plan card. null when no war is running.
   */
  function planNow() {
    const war = state.wars.find((w) => w.id === warId);
    if (!war || war.status === 'done' || !window.E7GWPlan) return null;
    const R0 = rules();
    const sum = GW.warSummary(state, warId, R0);
    const left = (sum.members.find((m) => GW.playerKey(m.name) === GW.playerKey(me())) || {}).left ?? R0.attacksPerMember;
    const plan = left > 0 ? myPlan(sum, left) : [];
    const empty = myHeroes().length < 3 ? 'The app does not know your geared heroes (import your gear.txt on the Gear page).' : '';
    return { left, plan, basis: planBasis(), empty };
  }
  if ($('#war-plan')) {
    $('#war-plan').addEventListener('click', async (e) => {
      const fix = e.target.closest('[data-plan-fix]');
      if (fix) {
        const x = ($('#war-plan')._look || [])[Number(fix.dataset.planFix)];
        if (x) openTarget(null, { player: x.name.length >= 2 ? x.name : '', teams: x.teams || [[], []] });
        return;
      }
      const hi = e.target.closest('[data-history]');
      if (hi) return openHistory(hi.dataset.history);
      const at = e.target.closest('[data-attack]');
      if (at) return openAttack(at.dataset.attack, Number(at.dataset.team));
      if (e.target.closest('#plan-copy')) {
        const war = state.wars.find((w) => w.id === warId);
        const txt = window.E7GWPlan.text(GW.warSummary(state, warId, rules()).targets, { enemyGuild: war ? war.enemyGuild : '', forts: fortsOf(war), nameOf, teamsPerDefense: rules().teamsPerDefense });
        let ok = true;
        try {
          await navigator.clipboard.writeText(txt);
        } catch (_) {
          ok = false;
        }
        window.__gwPlanText = txt; // (tests; and a fallback when the clipboard is not allowed)
        $('#plan-msg').textContent = ok ? 'Copied: paste it in your guild\'s chat.' : 'Could not copy by itself (the browser did not allow it).';
      }
    });
    $('#war-plan').addEventListener('change', (e) => {
      if (e.target.id === 'plan-overlay') {
        conn.planOverlay = e.target.checked;
        saveConn();
        for (const fn of listeners) fn(); // (the overlay card follows at once: js/guild-watch.js)
        return;
      }
      if (e.target.id !== 'plan-once') return;
      conn.heroOnce = e.target.checked;
      saveConn();
      renderWar();
    });
  }
  const SRC_BADGE = { 'top players': '<span class="src record">top players</span>', 'E7DaT knowledge': '<span class="src know">E7DaT knowledge</span>', 'guild records': '<span class="src fribbels">guild records</span>', 'my notes': '<span class="src notes">my notes</span>' };
  /** "Try: A + B + C" with its two best reasons, each with its source; '' when there is no idea. */
  function ideaLine(t, i) {
    const r = attackIdeas(t);
    const x = r && r.teams[i];
    if (!x) return '';
    const why = x.reasons
      .filter((y) => y.v > 0)
      .slice(0, 2)
      .map((y) => `${SRC_BADGE[y.source] || ''} ${y.hero ? `${esc(nameOf(y.hero))}: ` : ''}${esc(y.text)}`)
      .join(' · ');
    // 👍 / 👎 per hero: good or not in Guild War (my notes), the ideas change at once
    const prefs = gwPrefs();
    const vote = (c) => `<span class="gw-vote"><button type="button" class="link${prefs[c] > 0 ? ' on' : ''}" data-act="gwpref" data-code="${esc(c)}" data-v="1" title="Good in Guild War">👍</button><button type="button" class="link${prefs[c] < 0 ? ' on' : ''}" data-act="gwpref" data-code="${esc(c)}" data-v="-1" title="Not good in Guild War (suggested less)">👎</button></span>`;
    return `<div class="hint gw-try"><b>Try:</b> ${x.team.map((c) => `<span class="gw-try-hero">${chipT(c)}${vote(c)}</span>`).join('')}${why ? `<div>${why}</div>` : ''}</div>`;
  }
  /** In the attack window: what the defense shuts down on the heroes typed in, and what they shut down on it. */
  function showAttackMech() {
    const el = $('#atk-mech');
    const K = KNOW();
    if (!el || !K || !attackTarget) return;
    const tm = (attackTarget.teams || [])[Number($('#attack-form').team.value) - 1] || {};
    const foes = (tm.heroes || []).filter(Boolean).map((c) => ({ code: c, name: nameOf(c) }));
    const mine = $$('#atk-heroes .h3').map((i) => codeOf(i.value)).filter(Boolean);
    const lines = [];
    for (const c of mine) {
      const n = K.notesFor(c, [], foes);
      for (const b of n.bad) lines.push(`<span class="warn-text">⚠ ${esc(nameOf(c))}</span>: ${esc(b.text)}`);
      for (const g of n.good) lines.push(`<span class="ok-text">✓ ${esc(nameOf(c))}</span>: ${esc(g.text)}`);
    }
    el.innerHTML = lines.length ? `${knowBadge} ${lines.join('<br>')}` : mine.length && foes.length ? `${knowBadge} nothing on record between these heroes` : '';
  }
  function showAttackCounters() {
    showAttackMech();
    const tm = (attackTarget.teams || [])[Number($('#attack-form').team.value) - 1] || {};
    const c = GW.suggestCounters(tm.heroes || [], bookNow(), { members: state.members, limit: 3 });
    $('#atk-counters').innerHTML = c.length ? `Worked before: ${c.map((x) => `<button type="button" class="link" data-fill="${esc(x.attack.join(','))}">${esc(x.attack.map(nameOf).join(' + '))}</button> (${x.wins}-${x.games - x.wins})`).join(' · ')}` : '';
  }
  $('#attack-form').team.addEventListener('change', showAttackCounters);
  $('#atk-heroes').addEventListener('input', showAttackMech);
  $('#atk-counters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fill]');
    if (!b) return;
    const codes = b.dataset.fill.split(',');
    $$('#atk-heroes .h3').forEach((i, k) => (i.value = codes[k] ? nameOf(codes[k]) : ''));
    showAttackMech();
  });
  $('#attack-cancel').addEventListener('click', () => $('#attack-dialog').close());
  $('#attack-form').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-res]');
    if (!b) return;
    const f = $('#attack-form');
    const heroes = $$('#atk-heroes .h3').map((i) => codeOf(i.value)).filter(Boolean);
    const by = f.by.value.trim() || me();
    if (!by) return alert('Who attacked? Set your name in Setup.');
    // my own speeds (from my gear.txt) for the heroes I used, if I attack as myself and allow it
    const speeds = {};
    if (conn.shareSpeeds !== false && GW.playerKey(by) === GW.playerKey(me())) for (const h of heroes) if (mySpeeds().get(h)) speeds[h] = mySpeeds().get(h);
    await put('attack', { warId: attackTarget.warId, targetId: attackTarget.id, team: Number(f.team.value), defense: lineupOf(attackTarget, Number(f.team.value)), by, heroes, speeds, result: b.dataset.res, notes: f.notes.value.trim(), at: new Date().toISOString() });
    $('#attack-dialog').close();
  });

  // --------------------------------------------------------------- counters
  function renderCounters() {
    const codes = $$('#tab-counters .h3').map((i) => codeOf(i.value)).filter(Boolean);
    const book = bookNow();
    const out = $('#counter-out');
    if (codes.length < 2) out.innerHTML = '<p class="hint">Enter at least 2 heroes.</p>';
    else {
      const c = GW.suggestCounters(codes, book, { members: state.members, limit: 8 });
      out.innerHTML = c.length
        ? `<table class="mini"><thead><tr><th>Attack team</th><th>Record</th><th>Match</th><th>Used by</th><th>Owned by</th></tr></thead><tbody>${c
            .map((x) => `<tr><td>${team(x.attack)}</td><td>${x.wins}-${x.games - x.wins}</td><td>${x.exact ? 'same team' : 'similar'}</td><td class="small">${esc(x.by.join(', '))}</td><td class="small">${esc(x.owners.join(', ') || '—')}</td></tr>`)
            .join('')}</tbody></table>`
        : '<p class="hint">No logged wins against this team or similar ones yet.</p>';
    }
    $('#threats').innerHTML =
      GW.threatHeroes(state)
        .map((t) => `<tr><td>${chip(t.code)}</td><td>${t.games}</td><td>${pct(t.losses, t.games)}</td></tr>`)
        .join('') || '<tr><td colspan="3" class="hint">Needs a few logged attacks.</td></tr>';
    const all = [];
    for (const list of book.values()) for (const r of list) all.push(r);
    const agg = new Map();
    for (const r of all) {
      const k = GW.teamKey(r.attack);
      const a = agg.get(k) || { attack: r.attack, wins: 0, games: 0 };
      a.wins += r.wins;
      a.games += r.games;
      agg.set(k, a);
    }
    $('#best-attacks').innerHTML =
      [...agg.values()]
        .filter((a) => a.games >= 2)
        .sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games)
        .slice(0, 10)
        // a team read from the game with heroes not recognised: shown as such ("Setsuka + ? + ?"), not as a one-hero team
        .map((a) => `<li>${team(a.attack)}${a.attack.length < 3 ? ` <span class="hint" title="Not every hero of this attack was recognised">${' + ?'.repeat(3 - a.attack.length)}</span>` : ''} <small class="hint">${a.wins}-${a.games - a.wins}</small></li>`)
        .join('') || '<li class="hint">Needs a few logged attacks.</li>';
  }
  $$('#tab-counters .h3').forEach((i) => i.addEventListener('input', renderCounters));

  // ---------------------------------------------------------------- members
  function myMember() {
    return state.members.find((m) => GW.playerKey(m.name) === GW.playerKey(me()));
  }
  /** The members over the last wars (DEVLOG #120; js/gwmembers.js): who uses their attacks, who wins, who is idle. */
  function renderMembersWars() {
    const el = $('#members-wars');
    const MB = window.E7GWMembers;
    if (!el || !MB) return;
    const r = MB.build(state, { rules: rules(), last: 5 });
    el.classList.toggle('hidden', !r.wars.length);
    if (!r.wars.length) return;
    const FLAG = { idle: ['bad', 'no attacks'], unused: ['bad', 'leaves attacks'], strong: ['ok', 'reliable'] };
    const day = (d) => (d ? new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
    el.innerHTML = `<h3>Over the last ${r.wars.length} war${r.wars.length === 1 ? '' : 's'} <span class="src other">guild records</span></h3>
      <ul class="plain-list">${r.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <div class="table-wrap"><table class="gw-report mw-table"><thead><tr><th>Member</th><th>Attacks used</th><th>Unused</th><th>Rounds won</th><th>Defense held / lost</th>${r.wars.map((w) => `<th title="${esc(w.enemyGuild)}${w.thin ? ' · few attacks logged: not counted' : ''}" class="${w.thin ? 'thin' : ''}">${esc(day(w.startedAt) || w.enemyGuild.slice(0, 8))}</th>`).join('')}</tr></thead>
      <tbody>${r.members.map((m) => `<tr><td><b>${esc(m.name)}</b>${m.flag ? ` <span class="rv ${FLAG[m.flag][0]}">${FLAG[m.flag][1]}</span>` : ''}</td><td>${m.used}</td><td>${m.possible ? `${m.unused} of ${m.possible}` : '—'}</td><td>${m.wins} of ${m.rounds}${m.rounds ? ` <span class="hint">${pct(m.wins, m.rounds)}</span>` : ''}</td><td>${m.held} / ${m.lost}</td>${m.perWar.map((p, i) => `<td class="${r.wars[i].thin ? 'thin' : p.used === 0 ? 'zero' : ''}">${p.used}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="btn-row" style="margin-top:8px"><button class="btn" id="members-wars-copy">Copy as text</button><span id="members-wars-msg" class="hint"></span></div>
      <p class="hint small">The columns on the right are the attacks used in each war (newest first). Only what was logged in Orbis Lens: an attack nobody logged looks unused, so wars with few logged attacks (dimmed) are not counted as unused attacks.</p>`;
    $('#members-wars-copy').onclick = async () => {
      const txt = MB.text(r);
      let ok = true;
      try {
        await navigator.clipboard.writeText(txt);
      } catch (e) {
        ok = false;
      }
      window.__gwMembersText = txt; // (tests; and a fallback when the clipboard is not allowed)
      $('#members-wars-msg').textContent = ok ? 'Copied: paste it in your guild\'s chat.' : 'Could not copy by itself (the browser did not allow it).';
    };
  }
  function renderMembers() {
    const R0 = rules();
    try {
      renderMembersWars();
    } catch (e) {
      console.warn('members over wars', e);
    }
    const used = warId ? GW.attacksUsed(state.attacks, warId) : new Map();
    const stats = new Map(GW.memberStats(state).map((s) => [GW.playerKey(s.name), s]));
    $('#member-rows').innerHTML =
      state.members
        .map((m) => {
          const s = stats.get(GW.playerKey(m.name)) || { attacks: 0, wins: 0, held: 0, lost: 0 };
          const left = Math.max(0, R0.attacksPerMember - (used.get(GW.playerKey(m.name)) || 0));
          const def = (m.defense || []).map((d, i) => `<div class="hint">D${i + 1}: ${esc((d.heroes || []).map(nameOf).join(', ') || '—')}</div>`).join('');
          return `<tr><td><b>${esc(m.name)}</b>${def}</td><td>${warId ? left : '—'}</td><td>${s.attacks}</td><td>${pct(s.wins, s.attacks)}</td><td>${s.held} / ${s.lost}</td><td>${(m.roster || []).length ? `${m.roster.length} heroes` : '—'}</td></tr>`;
        })
        .join('') || '<tr><td colspan="6" class="hint">No members yet. Each guildmate appears after setting their name.</td></tr>';
    const mm = myMember();
    [1, 2].forEach((n) => {
      const hs = (mm && mm.defense && mm.defense[n - 1] && mm.defense[n - 1].heroes) || [];
      $$(`#mydef-${n} .h3`).forEach((i, k) => {
        if (document.activeElement !== i) i.value = hs[k] ? nameOf(hs[k]) : '';
      });
    });
    const owned = localRoster();
    $('#roster-info').textContent = `${owned.length} owned heroes found in your RTA helper data on this device. Shared: ${mm && mm.roster ? mm.roster.length : 0}.`;
    renderRotation();
  }
  /** Owned heroes from the RTA helper's own store on this device (Fribbels import + owned ticks). */
  // Read once and kept until the RTA page (another window) saves again (DEVLOG #143): this is asked for with every
  // verdict, and the RTA store with a season of matches is several hundred KB to parse.
  let localRosterCache = null;
  addEventListener('storage', (e) => {
    if (e.key && e.key !== 'rta-helper-v2') return;
    localRosterCache = null;
    mySpeedsCache = null;
  });
  function localRoster() {
    if (localRosterCache) return localRosterCache;
    try {
      const s = JSON.parse(localStorage.getItem('rta-helper-v2') || 'null');
      if (!s) return [];
      const set = new Set([...((s.fribbels && s.fribbels.heroes) || []).map((h) => h.code), ...(s.manualOwned || [])]);
      return (localRosterCache = [...set]);
    } catch (_) {
      return [];
    }
  }
  $('#mydef-save').addEventListener('click', async () => {
    if (!me()) return alert('Set your name in Setup first.');
    await ensureMember();
    const mm = myMember() || { id: 'm-' + GW.playerKey(me()).replace(/[^a-z0-9]+/g, '-'), name: me() };
    const defense = [1, 2].map((n) => ({ heroes: $$(`#mydef-${n} .h3`).map((i) => codeOf(i.value)).filter(Boolean) }));
    await put('member', { ...mm, defense });
  });
  $('#tab-members').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-dl]');
    if (!b) return;
    if (!me()) return alert('Set your name in Setup first.');
    await put('defense', {
      warId,
      member: me(),
      team: Number($('#dl-team').value),
      attacker: $('#dl-attacker').value.trim(),
      attackerHeroes: $$('#dl-heroes .h3').map((i) => codeOf(i.value)).filter(Boolean),
      result: b.dataset.dl,
      at: new Date().toISOString(),
    });
    $('#dl-attacker').value = '';
    $$('#dl-heroes .h3').forEach((i) => (i.value = ''));
  });
  $('#roster-share').addEventListener('click', async () => {
    if (!me()) return alert('Set your name in Setup first.');
    const roster = localRoster();
    if (!roster.length) return alert('No roster found. Import your gear.txt in the RTA helper (Data tab) first.');
    await ensureMember();
    await put('member', { ...(myMember() || { name: me() }), roster });
  });
  $('#roster-unshare').addEventListener('click', async () => {
    const mm = myMember();
    if (mm) await put('member', { ...mm, roster: [] });
  });

  // ---------------------------------------------------------------- enemies
  function renderEnemies() {
    const q = $('#enemy-search').value.trim();
    const out = $('#enemy-out');
    if (!q) {
      // one pass over the defenses and one counter book for all of them (DEVLOG #143: with 60 wars kept the book was
      // built again for every player, almost 2 s to open this tab)
      const players = new Map();
      for (const t of state.targets) {
        const k = GW.playerKey(t.player);
        const p = players.get(k) || { name: t.player, wars: new Set(), latest: t };
        p.wars.add(t.warId);
        if (String(t.updatedAt).localeCompare(String(p.latest.updatedAt)) > 0) p.latest = t;
        players.set(k, p);
      }
      const book = bookNow();
      const meP = meProfile();
      const R0 = rules();
      out.innerHTML =
        [...players.values()]
          .sort((a, b) => b.wars.size - a.wars.size)
          .map((p) => {
            const v = GW.targetVerdict(state, p.latest, meP, R0, book, nameOf);
            return `<button class="btn" data-enemy="${esc(p.name)}">${dot(v)} ${esc(p.name)} <small class="hint">${p.wars.size} war${p.wars.size > 1 ? 's' : ''}</small></button>`;
          })
          .join(' ') || '<p class="hint">Enemy players appear here once you add their defenses.</p>';
      return;
    }
    const h = GW.enemyHistory(state, q);
    out.innerHTML =
      h
        .map((x) => `<div class="card gw-card"><b>vs ${esc(x.war ? x.war.enemyGuild : '?')}</b> <span class="hint">${esc(x.war ? String(x.war.startedAt).slice(0, 10) : '')}${x.target.tower ? ' · ' + esc(x.target.tower) : ''}</span>
          ${(x.target.teams || []).map((tm, i) => `<div class="gw-team"><div class="gw-team-head">Team ${i + 1} ${x.status.teams[i] && x.status.teams[i].cleared ? '<span class="vd keep">cleared</span>' : ''}</div>${team(tm.heroes)}${Object.keys(tm.speeds || {}).length ? `<div class="hint">Speed: ${Object.entries(tm.speeds).map(([c, v]) => `${esc(nameOf(c))} ${v}`).join(' · ')}</div>` : ''}${tm.build ? `<div class="hint">${esc(tm.build)}</div>` : ''}</div>`).join('')}
          <div class="hint">${x.attacks.map((a) => `${esc(a.by)}: ${esc(a.heroes.map(nameOf).join(' + ') || '?')} vs team ${a.team} — ${a.result}`).join('<br>')}</div></div>`)
        .join('') || '<p class="hint">Not seen yet.</p>';
  }
  $('#enemy-search').addEventListener('input', renderEnemies);
  $('#enemy-out').addEventListener('click', (e) => {
    const b = e.target.closest('[data-enemy]');
    if (!b) return;
    openHistory(b.dataset.enemy);
  });

  // --------------------------------------------------------- player history
  /** Everything anyone in the guild ever recorded about an enemy player, every war and season. */
  function openHistory(name) {
    const p = GW.playerProfile(state, name);
    const meP = meProfile();
    const latest = p.appearances[0] && p.appearances[0].target;
    const v = latest ? GW.targetVerdict(state, latest, meP, rules(), bookNow(), nameOf) : { level: 'grey', label: DOT_TEXT.grey, lines: [], teams: [] };
    const rta = rtaProfile(name);
    $('#hist-title').innerHTML = `${dot(v)} ${esc(p.name)}`;
    $('#hist-body').innerHTML = `
      <p class="hint">Seen in ${p.appearances.length} war${p.appearances.length === 1 ? '' : 's'}${p.seasons.length ? ` · seasons: ${esc(p.seasons.join(', '))}` : ''} · guild record vs them: <b>${p.wins}-${p.losses}</b></p>
      <div class="ins ${v.level === 'green' || v.level === 'proven' ? 'good' : 'warn'}"><b>${esc(v.label)}</b> (for you, latest defense)
        ${(v.teams || []).map((t, i) => `<div>${dot(t)} Team ${i + 1}: ${esc(t.label)}${t.lines.length ? `<div class="hint">${t.lines.map(esc).join('<br>')}</div>` : ''}${(t.others || []).length ? `<div class="hint">Also owned by: ${esc(t.others.join(', '))}</div>` : ''}</div>`).join('')}</div>
      <h4>Their heroes over time</h4>
      <table class="mini"><thead><tr><th>Hero</th><th>Seen</th><th>Latest speed</th><th>Highest</th><th>Last seen</th></tr></thead><tbody>${p.heroes
        .map((h) => `<tr><td>${chip(h.code)}</td><td>${h.seen}×</td><td>${h.latest || '—'}</td><td>${h.max || '—'}</td><td class="small">${esc(String(h.lastSeen || '').slice(0, 10))}</td></tr>`)
        .join('')}</tbody></table>
      ${p.builds.length ? `<h4>Builds noted</h4><ul class="plain-list">${p.builds.map((b) => `<li class="small">${esc(b.text)} <span class="hint">· ${esc(String(b.when).slice(0, 10))}${b.war ? ' · ' + esc(b.war) : ''}</span></li>`).join('')}</ul>` : ''}
      <h4>Every time the guild met them</h4>
      ${p.appearances
        .map((x) => `<div class="gw-team"><div class="gw-team-head">vs ${esc(x.war ? x.war.enemyGuild : '?')}${x.war && x.war.season ? ' · ' + esc(x.war.season) : ''} · ${esc(x.war ? String(x.war.startedAt).slice(0, 10) : '')}${x.target.tower ? ' · ' + esc(x.target.tower) : ''} · recorded by ${esc(x.target.updatedBy || '?')}</div>
          ${(x.target.teams || []).map((tm, i) => `<div>Team ${i + 1}: ${team(tm.heroes)} ${x.status.teams[i] && x.status.teams[i].cleared ? '<span class="vd keep">cleared</span>' : ''}${Object.keys(tm.speeds || {}).length ? `<div class="hint">Speed: ${Object.entries(tm.speeds).map(([c, s2]) => `${esc(nameOf(c))} ${s2}`).join(' · ')}</div>` : ''}${tm.build ? `<div class="hint">${esc(tm.build)}</div>` : ''}</div>`).join('')}
          ${x.attacks.length ? `<div class="hint">${x.attacks.map((a) => `${esc(a.by)}: ${esc((a.heroes || []).map(nameOf).join(' + ') || '?')} vs team ${a.team} → <b>${a.result}</b>${Object.keys(a.speeds || {}).length ? ` (speeds ${Object.entries(a.speeds).map(([c, s2]) => `${esc(nameOf(c))} ${s2}`).join(', ')})` : ''}${a.notes ? ` — ${esc(a.notes)}` : ''}`).join('<br>')}</div>` : ''}</div>`)
        .join('')}
      ${rta ? `<h4>Your own RTA games vs ${esc(name)} <span class="src player">my RTA</span></h4><p class="hint">From this device only (not shared): ${rta}</p>` : ''}`;
    $('#hist-dialog').showModal();
  }
  $('#hist-close').addEventListener('click', () => $('#hist-dialog').close());
  /** If you've met this player in RTA, a one-line summary from your own RTA data (kept separate, not shared). */
  function rtaProfile(name) {
    try {
      const s = JSON.parse(localStorage.getItem('rta-helper-v2') || 'null');
      const ms = ((s && s.matches) || []).filter((m) => GW.playerKey(m.opponent) === GW.playerKey(name));
      if (!ms.length) return '';
      const wins = ms.filter((m) => m.result === 'win').length;
      const picks = new Map();
      for (const m of ms) for (const c of m.oppPicks || []) picks.set(c, (picks.get(c) || 0) + 1);
      const top = [...picks.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, n]) => `${esc(nameOf(c))} ${n}×`);
      return `${ms.length} RTA games, you won ${wins}. Their picks: ${top.join(', ')}`;
    } catch (_) {
      return '';
    }
  }

  // ------------------------------------------------------------------ setup
  function renderSetup() {
    // (not a box you are typing in: a refresh in the background wiped a name being typed, DEVLOG #112)
    const typing = (el) => document.activeElement === el;
    if (!typing($('#my-name'))) $('#my-name').value = conn.myName || '';
    $('#share-speeds').checked = conn.shareSpeeds !== false;
    const sp = mySpeeds();
    $('#my-gear-info').textContent = sp.size ? `Your gear: speeds for ${sp.size} heroes found on this device (from gear.txt).` : 'No speeds on this device yet: dots can show "proven counter" but not check your gear. Import gear.txt (RTA → Data or Gear) or type your heroes\' speeds in RTA → Heroes → Edit (needed for the Steam version).';
    if (!typing($('#guild-name'))) $('#guild-name').value = conn.guildName || '';
    $('#guild-info').innerHTML = conn.guildCode ? `Guild code: <code>${esc(conn.guildCode)}</code> (keep it within your guild: anyone with it can read and edit).` : 'Not in a guild yet.';
    if (conn.config && document.activeElement !== $('#fb-config')) $('#fb-config').value = JSON.stringify(conn.config, null, 1);
    const R0 = rules();
    $('#rule-attacks').value = R0.attacksPerMember;
    $('#rule-teams').value = R0.teamsPerDefense;
  }
  $('#share-speeds').addEventListener('change', (e) => {
    conn.shareSpeeds = e.target.checked;
    saveConn();
  });
  $('#my-name').addEventListener('change', async (e) => {
    conn.myName = e.target.value.trim();
    saveConn();
    status();
    await ensureMember();
  });
  $('#guild-name').addEventListener('change', (e) => {
    conn.guildName = e.target.value.trim();
    saveConn();
    status();
  });
  $('#guild-create').addEventListener('click', async () => {
    if (conn.guildCode && !confirm('You are already in a guild. Create a new one?')) return;
    conn.guildCode = GW.newId(16);
    conn.guildName = $('#guild-name').value.trim() || 'My guild';
    saveConn();
    await connect();
    await ensureMember();
    render();
  });
  $('#guild-join').addEventListener('click', async () => {
    const code = $('#guild-code').value.trim();
    if (!code) return;
    conn.guildCode = code;
    saveConn();
    await connect();
    await ensureMember();
    render();
  });
  $('#guild-invite').addEventListener('click', async () => {
    if (!conn.guildCode) return alert('Create or join a guild first.');
    const base = location.href.split('#')[0];
    const link = Sync.inviteLink(base, conn.guildCode, conn.config || null);
    try {
      await navigator.clipboard.writeText(link);
      alert('Invite link copied. Share it in your guild chat.' + (conn.config ? '' : '\n\nNote: Firebase is not connected yet, so guildmates would only get an empty local copy.'));
    } catch (_) {
      window.E7Ask.show('Copy this invite link:', link);
    }
  });
  $('#fb-connect').addEventListener('click', async () => {
    try {
      conn.config = Sync.parseConfig($('#fb-config').value);
    } catch (e) {
      return alert('That does not look like a Firebase web config: ' + e.message);
    }
    saveConn();
    await connect();
    render();
  });
  $('#fb-disconnect').addEventListener('click', async () => {
    if (!confirm('Stop sharing and use this device only? (Shared data stays in Firebase.)')) return;
    delete conn.config;
    saveConn();
    await connect();
    render();
  });
  const ruleInput = (sel, key) =>
    $(sel).addEventListener('change', async (e) => {
      const s = state.settings || { id: 'settings' };
      await put('settings', { ...s, id: 'settings', rules: { ...(s.rules || {}), [key]: Math.max(1, Number(e.target.value) || 1) } });
    });
  ruleInput('#rule-attacks', 'attacksPerMember');
  ruleInput('#rule-teams', 'teamsPerDefense');
  $('#gw-export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'epic7-engine-guild', guildName: conn.guildName, records }, null, 1)], { type: 'application/json' }));
    a.download = `guild-${(conn.guildName || 'war').replace(/\W+/g, '-')}-${today()}.json`;
    a.click();
  });
  $('#gw-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !backend) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.records)) throw new Error('Not a guild export.');
      // merge: keep the newest copy of each record
      const merged = GW.buildState([...records, ...data.records]);
      const keep = new Map(records.map((r) => [r.id, r]));
      for (const r of data.records) if (!keep.has(r.id) || String(r.updatedAt) > String(keep.get(r.id).updatedAt)) keep.set(r.id, r);
      await backend.replaceAll([...keep.values()]);
      alert(`Imported. ${merged.targets.length} defenses, ${merged.attacks.length} attacks.`);
    } catch (err) {
      alert('Could not import: ' + err.message);
    }
  });

  // ------------------------------------------------------- API (pop-out, screen watch)
  let current = null; // enemy player shown in the pop-out
  /** Latest target for a player: this war first, else the most recent anywhere. */
  function targetFor(name) {
    const k = GW.playerKey(name);
    const all = state.targets.filter((t) => GW.playerKey(t.player) === k);
    return all.find((t) => t.warId === warId) || all.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0] || null;
  }
  /**
   * A fortress read from the game (js/vision/readers/guild-fortress.js): every name becomes a target of this war in that
   * fortress (existing ones only get their fortress set). Names you corrected are remembered for next time.
   * players: [{ name, raw, keep }]. Returns { added, moved, same }.
   */
  /**
   * A fortress map of the ENEMY was seen (js/vision/readers/guild-fortress.js): defenders whose name is one of this
   * war's targets get "beaten" from their badge (grey ring = beaten, red = still standing). No button needed; names
   * the app does not know yet are left for "Save as this war's …". Returns { beaten, standing } = how many changed.
   */
  let beatenBusy = Promise.resolve();
  function markBeaten(players) {
    beatenBusy = beatenBusy.catch(() => {}).then(() => markBeatenNow(players));
    return beatenBusy;
  }
  async function markBeatenNow(players) {
    const out = { beaten: 0, standing: 0 };
    if (!warId || !backend) return out;
    for (const p of players || []) {
      const name = String(p.name || '').trim();
      if (!name || (p.state !== 'beaten' && p.state !== 'enemy')) continue;
      const t = state.targets.find((x) => x.warId === warId && GW.playerKey(x.player) === GW.playerKey(name));
      if (!t) continue;
      if (p.state === 'beaten' && !t.beaten && !t.beatenByHand) { // ("Not beaten" pressed by hand stays for this war)
        await put('target', { ...t, beaten: true, beatenAt: new Date().toISOString(), beatenBy: me() });
        out.beaten++;
      } else if (p.state === 'enemy' && t.beaten && !t.beatenByHand) {
        await put('target', { ...t, beaten: false }); // an earlier reading was wrong: the game shows it standing
        out.standing++;
      }
    }
    if ((out.beaten || out.standing) && window.E7Diag) window.E7Diag.log('guild', 'beaten state from the fortress map', out);
    return out;
  }
  async function saveFortress(fort, players, side = 'enemy', meta = {}) {
    if (!warId) throw new Error('Start a war first (New war).');
    const out = { added: 0, moved: 0, same: 0 };
    // where each defender stands on the map (the places never move): kept with the record, so a guildmate's app
    // knows this place is scanned and shows the same name without reading it again (DEVLOG #61)
    const fortIndex = Number.isInteger(meta.index) ? meta.index : null;
    const place = (p) => (Array.isArray(p.pos) && fortIndex !== null ? { pos: p.pos, fortIndex } : fortIndex !== null && p.keep ? { fortIndex } : {});
    if (side === 'ours') {
      // our side: who defends where, kept on the war (shared with the guild); members added if new
      const war = state.wars.find((w) => w.id === warId);
      const list = players.filter((p) => String(p.name || '').trim()).map((p) => ({ name: p.name.trim(), keep: !!p.keep, state: p.state || '', ...place(p) }));
      await put('war', { ...war, ourForts: { ...((war && war.ourForts) || {}), [fort]: list } });
      // (a name the app is not sure of stays on the fortress list but does not become a member by itself: a misread
      // name would add a member who does not exist. It becomes one when it is confirmed or typed.)
      const shaky = new Set(players.filter((p) => window.E7GWMap && window.E7GWMap.unsureName(p)).map((p) => GW.playerKey(String(p.name || '').trim())));
      for (const p of list) {
        if (shaky.has(GW.playerKey(p.name))) continue;
        const id = 'm-' + GW.playerKey(p.name).replace(/[^a-z0-9]+/g, '-');
        if (!state.members.some((m) => m.id === id || GW.playerKey(m.name) === GW.playerKey(p.name))) {
          await put('member', { id, name: p.name });
          out.added++;
        } else out.same++;
      }
      if (window.E7Diag) window.E7Diag.log('guild', `saved our ${fort} from the game`, out);
      return out;
    }
    const fixes = (() => {
      try {
        return JSON.parse(localStorage.getItem('e7-gw-name-fixes') || '{}') || {};
      } catch (_) {
        return {};
      }
    })();
    out.renamed = 0;
    for (const p of players) {
      const name = String(p.name || '').trim();
      if (!name) continue;
      if (p.raw && p.raw.toLowerCase() !== name.toLowerCase()) fixes[p.raw.toLowerCase()] = name;
      // is this name one to rely on? (the guild had it, the official list, the player's own page, typed by hand)
      const sure = !!(p.known || p.official || p.fromPage || p.fromGuild || p.typed);
      let t = state.targets.find((x) => x.warId === warId && GW.playerKey(x.player) === GW.playerKey(name));
      // The same PLACE of the same fortress is the same defender, whatever was read there before: a better name
      // replaces a guess (the record and everything logged on it stay), a guess never replaces a sure name.
      const pl = place(p);
      const there = !t && pl.fortIndex !== undefined ? state.targets.find((x) => x.warId === warId && x.fortIndex === pl.fortIndex && (p.keep ? !!x.keep : !x.keep && Array.isArray(x.pos) && Array.isArray(pl.pos) && Math.hypot(x.pos[0] - pl.pos[0], x.pos[1] - pl.pos[1]) < 0.03)) : null;
      if (there) {
        if (sure || !there.nameSure) {
          await put('target', { ...there, player: name, tower: fort, keep: !!p.keep, ...pl, nameSure: sure, aka: [...new Set([there.player, ...(there.aka || [])])].filter((a) => a && a !== name).slice(0, 5) });
          out.renamed++;
        } else out.same++;
        continue;
      }
      const mark = t && sure && !t.nameSure ? { nameSure: true } : {};
      if (!t) {
        await put('target', { warId, player: name, tower: fort, keep: !!p.keep, teams: [], notes: '', ...place(p), nameSure: sure, ...(p.state === 'beaten' ? { beaten: true, beatenAt: new Date().toISOString(), beatenBy: me() } : {}) });
        out.added++;
      } else if (t.tower !== fort || !!t.keep !== !!p.keep) {
        await put('target', { ...t, tower: fort, keep: !!p.keep, ...place(p), ...mark });
        out.moved++;
      } else {
        // already there: only its place on the map is added when it was not known yet
        if (mark.nameSure || (place(p).fortIndex !== undefined && (t.fortIndex !== place(p).fortIndex || (place(p).pos && !t.pos)))) await put('target', { ...t, ...place(p), ...mark });
        out.same++;
      }
    }
    try {
      localStorage.setItem('e7-gw-name-fixes', JSON.stringify(fixes));
    } catch (_) { /* only a help */ }
    if (window.E7Diag) window.E7Diag.log('guild', `saved ${fort} from the game`, out);
    return out;
  }
  window.GuildApp = {
    openTargetWith: (seen) => openTarget(null, seen),
    defenseFromSnap,
    openReport,
    planNow,
    lookupAll,
    lookupSettings,
    lookupState: () => ({ ...lookupRun }),
    attackIdeas,
    ideaLine,
    battleLine,
    setGwPref,
    saveFortress,
    markBeaten,
    warEndsFromGame,
    resultFromGame,
    offenseFromGame,
    battleFromGame,
    noteFromGame,
    pendingAttack,
    warFromGame,
    standbyFromGame,
    standby,
    /** Fortress names read on the overview: kept on the current war (shared), only when they changed. */
    async saveFortNames(side, names, enemyGuild) {
      const war = state.wars.find((w) => w.id === warId);
      if (!war || !Array.isArray(names)) return false;
      if (!enemyGuild || !sameGuild(war.enemyGuild, enemyGuild)) return false; // only onto the war these names belong to
      const cur = (war.forts && war.forts[side]) || [];
      const next = DEFAULT_FORTS.map((_, i) => names[i] || cur[i] || null);
      if (JSON.stringify(next) === JSON.stringify(cur)) return false;
      await put('war', { ...war, forts: { ...(war.forts || {}), [side]: next } });
      return true;
    },
    fortsOf: (side) => fortsOf(state.wars.find((w) => w.id === warId), side),
    get state() {
      return state;
    },
    get warId() {
      return warId;
    },
    me,
    meProfile,
    rules,
    nameOf,
    esc,
    pt,
    dot,
    chip,
    targetFor,
    current: () => current,
    setCurrent(name) {
      if (name === current) return;
      current = name;
      for (const fn of listeners) fn();
    },
    onChange: (fn) => listeners.push(fn),
    openHistory,
    verdict(target) {
      const st = GW.targetStatus(target, state.attacks.filter((a) => a.targetId === target.id), rules());
      const v = GW.targetVerdict(state, target, meProfile(), rules(), bookNow(), nameOf);
      return { ...v, status: st };
    },
    attacksLeft() {
      if (!warId || !me()) return null;
      const used = GW.attacksUsed(state.attacks, warId).get(GW.playerKey(me())) || 0;
      return Math.max(0, rules().attacksPerMember - used);
    },
    /** One-tap result from the pop-out. heroes = the counter you used (may be empty). */
    async logQuick(target, team, result, heroes) {
      if (!me()) return alert('Set your name in Setup first.');
      const speeds = {};
      if (conn.shareSpeeds !== false) for (const h of heroes || []) if (mySpeeds().get(h)) speeds[h] = mySpeeds().get(h);
      await put('attack', { warId: target.warId, targetId: target.id, team, defense: lineupOf(target, team), by: me(), heroes: heroes || [], speeds, result, notes: 'logged from pop-out', at: new Date().toISOString() });
    },
    get conn() {
      return conn;
    },
    saveConn,
  };

  // ---- Discord Scout Reporter & Weekly Fortress Defense Rotation Planner (DEVLOG #156, E7GWTools) -------------------
  async function copyText(txt) {
    window.__gwDiscordText = txt;
    try {
      await navigator.clipboard.writeText(txt);
      return true;
    } catch (_) {
      return false;
    }
  }
  if ($('#gw-copy-war') && window.E7GWTools) {
    $('#gw-copy-war').addEventListener('click', async () => {
      const war = state.wars.find((w) => w.id === warId);
      const list = state.targets
        .filter((t) => t.warId === warId)
        .map((t) => ({
          fort: t.tower,
          enemy: t.player,
          stronghold: !!t.keep,
          teams: (t.teams || []).map((x) => x.heroes || []),
          speeds: (t.teams || []).map((x) => x.speeds || {}),
          note: t.notes || '',
        }));
      const md = window.E7GWTools.formatWarSummary(war || {}, { targets: list, nameOf });
      const ok = await copyText(md);
      const btn = $('#gw-copy-war');
      btn.textContent = ok ? 'Copied Discord report!' : 'Copied (check clipboard)';
      setTimeout(() => { btn.textContent = 'Copy Discord report'; }, 1800);
    });
  }

  const ROT_KEY = 'e7-gw-rotation';
  function loadRotation() {
    if (!window.E7GWTools) return null;
    try {
      const raw = localStorage.getItem(ROT_KEY);
      return window.E7GWTools.normalizeRotation(raw ? JSON.parse(raw) : null);
    } catch (_) {
      return window.E7GWTools.normalizeRotation(null);
    }
  }
  function saveRotation(st) {
    try {
      localStorage.setItem(ROT_KEY, JSON.stringify(st));
    } catch (_) { /* ignore */ }
  }
  function readRotationInputs(cur) {
    const split = (v) => String(v || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
    return window.E7GWTools.normalizeRotation({
      week: cur ? cur.week : 1,
      forts: [0, 1, 2].map((i) => ({
        name: ($('#rot-n' + i) && $('#rot-n' + i).value.trim()) || window.E7GWTools.DEFAULT_FORTS[i],
        members: split($('#rot-m' + i) && $('#rot-m' + i).value),
      })),
      bench: split($('#rot-bench') && $('#rot-bench').value),
    });
  }
  let rotHydrated = false;
  function renderRotation() {
    const out = $('#rot-out');
    if (!out || !window.E7GWTools) return;
    const st = loadRotation();
    if (!rotHydrated) {
      rotHydrated = true;
      st.forts.forEach((f, i) => {
        if ($('#rot-n' + i)) $('#rot-n' + i).value = f.name;
        if ($('#rot-m' + i)) $('#rot-m' + i).value = f.members.join(', ');
      });
      if ($('#rot-bench')) $('#rot-bench').value = st.bench.join(', ');
    }
    const offset = $('#rot-preview') && $('#rot-preview').checked ? 1 : 0;
    const rows = window.E7GWTools.lineupFor(st, offset);
    out.innerHTML = rows
      .map(
        (r) => `<div class="rot-card">
        <div class="rot-head"><b>${esc(r.name)}</b> <span class="hint">Week ${st.week + offset}${offset ? ' (preview)' : ''} · ${r.activeCount} active</span></div>
        <div>🏰 <b>Stronghold:</b> ${esc(r.stronghold || '—')}</div>
        <div>🛡️ <b>Defense Towers:</b> ${esc(r.defenseTowers.join(', ') || '—')}</div>
        <div class="hint small">🗼 Small Towers: ${esc(r.smallTowers.join(', ') || '—')}</div>
      </div>`,
      )
      .join('');
  }
  if ($('#rot-save') && window.E7GWTools) {
    $('#rot-save').addEventListener('click', () => {
      const next = readRotationInputs(loadRotation());
      saveRotation(next);
      rotHydrated = false;
      renderRotation();
      $('#rot-msg').textContent = `Saved (Week ${next.week}).`;
    });
    $('#rot-advance').addEventListener('click', () => {
      const cur = readRotationInputs(loadRotation());
      const next = window.E7GWTools.advanceRotation(cur);
      saveRotation(next);
      rotHydrated = false;
      renderRotation();
      $('#rot-msg').textContent = `Advanced to Week ${next.week}.`;
    });
    $('#rot-copy').addEventListener('click', async () => {
      const cur = readRotationInputs(loadRotation());
      const offset = $('#rot-preview') && $('#rot-preview').checked ? 1 : 0;
      const md = window.E7GWTools.formatRotationDiscord(cur, offset);
      const ok = await copyText(md);
      $('#rot-msg').textContent = ok ? 'Copied Discord lineup!' : 'Lineup ready (clipboard blocked by browser).';
    });
    $('#rot-preview').addEventListener('change', renderRotation);
  }

  // ------------------------------------------------------------------ start
  (async () => {
    const inv = Sync.parseInvite(location.hash);
    if (inv) {
      if (!conn.guildCode || conn.guildCode === inv.guildCode || confirm('Join the guild from this invite link?')) {
        conn.guildCode = inv.guildCode;
        if (inv.config) conn.config = inv.config;
        saveConn();
      }
      history.replaceState(null, '', location.pathname);
      if (!conn.myName) {
        activeTab = 'setup';
        $$('.tab[data-tab]').forEach((x) => x.classList.toggle('active', x.dataset.tab === 'setup'));
        $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-setup'));
      }
    }
    await connect();
    render();
  })();
})();
