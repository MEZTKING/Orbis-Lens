/*
 * The "Secret Shop refresh" card on the Summon page (DEVLOG #144; the logic is js/shopbot.js, the starting and
 * stopping desktop/shopbot.js through E7Desktop.shop). Desktop app only: a browser shows the card with a note.
 *
 * localStorage['e7-shop'] = { settings, agreed (the risk tick), tested (the engine version a test run passed with),
 *   history: [rows, newest first], cleared (when the history was last emptied) }. A real run needs the tick and a passed test run with this engine version.
 * The counters shown are the engine's reports; this page never clicks or counts.
 */
(function () {
  'use strict';
  const SB = window.E7ShopBot;
  const card = document.getElementById('shop-card');
  if (!SB || !card) return;
  const D = window.E7Desktop && window.E7Desktop.shop ? window.E7Desktop.shop : null;
  const $ = (q) => card.querySelector(q);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const n0 = (v) => Math.round(Number(v) || 0).toLocaleString('en-US');
  const n1 = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 1 });
  const KEY = 'e7-shop';

  function load() {
    let s = null;
    try {
      s = JSON.parse(localStorage.getItem(KEY) || 'null');
    } catch (_) { /* start fresh */ }
    s = s && typeof s === 'object' ? s : {};
    return { settings: { ...SB.DEFAULTS, ...(s.settings || {}) }, agreed: !!s.agreed, tested: s.tested || '', cleared: Number(s.cleared) || 0, history: Array.isArray(s.history) ? s.history : [] };
  }
  let store = load();
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch (_) { /* storage full: the run itself is not affected */ }
  };
  let st = { supported: false, installed: false, verified: false, installing: null, run: null, last: null, error: '', version: SB.ENGINE.version };
  let msg = '';

  // ---- the form -------------------------------------------------------------------------------------------------------
  function fillForm() {
    const s = store.settings;
    $('#shop-budget').value = s.budget;
    $('#shop-gold').value = s.goldCap === null || s.goldCap === undefined ? '' : s.goldCap;
    $('#shop-covenant').checked = !!s.covenant;
    $('#shop-mystic').checked = !!s.mystic;
    $('#shop-friendship').checked = !!s.friendship;
    $('#shop-stopkey').value = s.stopKey;
    $('#shop-agree').checked = store.agreed;
    $('#shop-ver').textContent = SB.ENGINE.version;
  }
  function readForm() {
    return { ...store.settings, budget: $('#shop-budget').value.trim(), goldCap: $('#shop-gold').value.trim(), covenant: $('#shop-covenant').checked, mystic: $('#shop-mystic').checked, friendship: $('#shop-friendship').checked, stopKey: $('#shop-stopkey').value.trim() || 'esc' };
  }
  function formChanged() {
    const c = SB.check(readForm());
    if (c.ok) {
      store.settings = c.settings;
      save();
    }
    store.agreed = $('#shop-agree').checked;
    save();
    msg = '';
    render();
  }

  // ---- drawing --------------------------------------------------------------------------------------------------------
  const PHASE = { starting: 'Starting', running: 'Running', paused: 'Paused', stopping: 'Stopping', done: 'Ended' };
  const mb = (b) => (b / 1048576).toFixed(0) + ' MB';
  function engineLine() {
    if (!D) return '<p class="shop-note">This part works in the Orbis Lens desktop app on Windows only.</p>';
    if (!st.supported) return '<p class="shop-note">This part works on Windows only (the engine clicks in the Windows game).</p>';
    if (st.installing) {
      const i = st.installing;
      const what = { download: `Downloading the engine… ${mb(i.got)}${i.total ? ' of ' + mb(i.total) : ''}`, check: 'Checking that it is the published file…', unpack: 'Unpacking…', verify: 'Asking the engine what it can do…' }[i.phase] || 'Working…';
      const pct = i.phase === 'download' && i.total ? Math.min(100, Math.round((i.got / i.total) * 100)) : null;
      return `<p class="shop-note">${esc(what)}${pct !== null ? ` <progress max="100" value="${pct}"></progress>` : ''}</p>`;
    }
    const err = st.error ? `<p class="shop-note bad">${esc(st.error)}</p>` : '';
    if (!st.installed) return `${err}<p class="shop-note">The engine is not on this PC yet. <button id="shop-install" class="btn">Download the engine (${mb(SB.ENGINE.bytes)})</button></p>`;
    if (!st.verified) return `${err}<p class="shop-note bad">The engine on this PC did not answer as expected and is not started. <button id="shop-install" class="btn">Download it again</button></p>`;
    return `${err}<p class="shop-note ok">Engine ${esc(st.version)} is on this PC${store.tested === st.version ? ' and passed a test run here' : ''}. <button id="shop-open" class="btn link">Open its folder</button> <button id="shop-remove" class="btn link"${st.run ? ' disabled' : ''}>Remove it</button></p>`;
  }
  function runPanel() {
    const r = st.run || st.last;
    if (!r) return '';
    const live = !!st.run;
    const s = r.settings || {};
    const pct = s.budget ? Math.min(100, Math.round((r.skystones / s.budget) * 100)) : 0;
    const head = live
      ? r.phase === 'starting'
        ? 'Starting: answer <b>Yes</b> to Windows\' administrator question…'
        : r.phase === 'paused'
          ? `Paused: ${esc(r.pausedWhy || 'waiting for the game window')}`
          : r.phase === 'stopping'
            ? 'Stopping…'
            : r.dryRun
              ? 'Test run: looking at the shop, clicking nothing that spends…'
              : 'Leave the game on the Secret Shop; you can go on using the PC.'
      : `<span class="${r.ok ? 'ok' : 'bad'}">${esc(r.reason || 'Ended.')}</span>`;
    const tile = (k, v, sub) => `<div class="shop-tile"><div class="hint">${k}</div><div class="stat">${v}</div>${sub ? `<div class="hint">${sub}</div>` : ''}</div>`;
    const counters = r.dryRun
      ? ''
      : `<div class="shop-tiles">${tile('Refreshes', n0(r.refreshes))}${tile('Skystones', n0(r.skystones), `of ${n0(s.budget)}`)}${tile('Covenant buys', n0(r.covenant), `${n0(r.covenant * SB.ITEMS.covenant.each)} bookmarks`)}${tile('Mystic buys', n0(r.mystic), `${n0(r.mystic * SB.ITEMS.mystic.each)} medals`)}${s.friendship || r.friendship ? tile('Friendship buys', n0(r.friendship), `${n0(r.friendship * SB.ITEMS.friendship.each)} points`) : ''}${tile('Gold', n0(r.gold))}</div><progress max="100" value="${pct}"></progress>`;
    const log = (r.log || []).slice(-6).map((l) => `<div>${esc(l)}</div>`).join('');
    return `<div class="shop-run ${live ? 'live' : 'ended'}" data-phase="${esc(r.phase)}"><div class="shop-head"><b>${live ? PHASE[r.phase] || '' : r.dryRun ? 'Last test run' : 'Last run'}</b> ${head}</div>${counters}${log ? `<details class="shop-log"${live || !r.ok ? ' open' : ''}><summary>What the engine said</summary>${log}</details>` : ''}</div>`;
  }
  function historyPanel() {
    const h = store.history;
    if (!h.length) return '';
    const t = SB.totals(h);
    const rows = h.slice(0, 10).map((r) => `<tr><td>${esc(new Date(r.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td><td>${n0(r.refreshes)}</td><td>${n0(r.skystones)}</td><td>${n0(r.covenant * SB.ITEMS.covenant.each)}</td><td>${n0(r.mystic * SB.ITEMS.mystic.each)}</td><td>${n0(r.gold)}</td><td class="${r.ok ? '' : 'bad'}">${esc(r.why || '')}</td></tr>`).join('');
    return `<details class="shop-hist"><summary>History: ${t.runs} run${t.runs === 1 ? '' : 's'} · ${n0(t.skystones)} skystones → ${n0(t.bookmarks)} bookmarks, ${n0(t.medals)} medals <small class="hint">(the rates promise about ${n1(t.expectedCovenant * SB.ITEMS.covenant.each)} and ${n1(t.expectedMystic * SB.ITEMS.mystic.each)})</small></summary>
      <table class="shop-table"><thead><tr><th>When</th><th>Refreshes</th><th>Skystones</th><th>Bookmarks</th><th>Medals</th><th>Gold</th><th>How it ended</th></tr></thead><tbody>${rows}</tbody></table>
      ${h.length > 10 ? `<p class="hint">… and ${h.length - 10} older.</p>` : ''}<button id="shop-clear" class="btn link">Clear the history</button></details>`;
  }
  function render() {
    $('#shop-engine').innerHTML = engineLine();
    const c = SB.check(readForm());
    const e = c.ok ? SB.estimate(c.settings) : null;
    $('#shop-estimate').innerHTML = !c.ok
      ? `<span class="bad">${esc(c.error)}</span>`
      : `${n0(e.skystones)} skystones = ${n0(e.refreshes)} refreshes. On average: ${c.settings.covenant ? `about ${n1(e.covenant)} Covenant buys (${n0(e.bookmarks)} bookmarks)` : 'no bookmarks'}${c.settings.mystic ? `, ${n1(e.mystic)} Mystic buys (${n0(e.medals)} medals)` : ''}, about ${n0(e.gold)} gold. <span class="src other">${esc(e.source)}</span>${e.goldShort ? ' <span class="bad">Your gold limit is below that: the run will stop when the gold limit is reached.</span>' : ''}`;
    const ready = !!D && st.supported && st.installed && st.verified && !st.installing;
    const busy = !!st.run;
    const tested = store.tested === st.version;
    $('#shop-test').disabled = !ready || busy || !c.ok;
    $('#shop-start').disabled = !ready || busy || !c.ok || !store.agreed || !tested;
    $('#shop-stop').disabled = !busy || st.run.phase === 'stopping';
    for (const el of card.querySelectorAll('#shop-form input, #shop-agree')) el.disabled = busy;
    const why = !D || !st.supported ? '' : !st.installed ? 'Download the engine first.' : !ready ? '' : busy ? '' : !tested ? 'Do a test run first: it opens the shop and checks that everything is recognised, and spends nothing.' : !store.agreed ? 'Tick the box above to start a real run.' : `Before Start: Epic Seven in English, on the home screen or in the Secret Shop, no pop-ups open. Stop key: ${esc(c.ok ? c.settings.stopKey : 'esc')}.`;
    $('#shop-msg').innerHTML = msg ? `<span class="bad">${esc(msg)}</span>` : esc(why);
    $('#shop-run').innerHTML = runPanel();
    $('#shop-history').innerHTML = historyPanel();
  }

  // ---- what the app reports -----------------------------------------------------------------------------------------
  /** A finished run goes to the history once; a passed test run unlocks Start for this engine version. */
  function record(last) {
    if (!last || last.phase !== 'done') return;
    let dirty = false;
    if (last.dryRun && last.ok && store.tested !== st.version) {
      store.tested = st.version;
      dirty = true;
    }
    const row = SB.row(last);
    if (row && row.at > store.cleared && !store.history.some((r) => r.at === row.at)) {
      store.history = SB.addRow(store.history, row);
      dirty = true;
    }
    if (dirty) save();
  }
  function took(next) {
    if (!next) return;
    st = next;
    record(st.last);
    render();
  }
  const clean = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
  async function ask(fn) {
    msg = '';
    try {
      took(await fn());
    } catch (e) {
      msg = clean(e);
      render();
    }
  }

  card.addEventListener('input', (e) => { if (e.target.closest('#shop-form') || e.target.id === 'shop-agree') formChanged(); });
  card.addEventListener('click', (e) => {
    const id = e.target.id;
    if (!D) return;
    if (id === 'shop-install') ask(() => D.install());
    else if (id === 'shop-open') D.open();
    else if (id === 'shop-remove') { if (confirm('Remove the downloaded engine from this PC? (Your history stays.)')) ask(() => D.remove()); }
    else if (id === 'shop-test' || id === 'shop-start') {
      const c = SB.check(readForm());
      if (!c.ok) return;
      const real = id === 'shop-start';
      if (real && !(store.agreed && store.tested === st.version)) return;
      ask(() => D.start(c.settings, { dryRun: !real }));
    } else if (id === 'shop-stop') ask(() => D.stop());
    else if (id === 'shop-clear') {
      if (!confirm('Clear the history of runs?')) return;
      store.history = [];
      store.cleared = Date.now();
      save();
      render();
    }
  });

  fillForm();
  render();
  if (D) {
    D.onChanged(took);
    ask(() => D.status());
  }
  window.E7ShopApp = { render, state: () => ({ st, store }) };
})();
