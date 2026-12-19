/*
 * The "Artena's Idle Forge helper" card on the PvE page (DEVLOG #152). The steps are decided by js/forgebot.js from
 * what the game watcher reads (js/vision/readers/forge.js, event 'forge:screen'); the clicks are done by the desktop
 * app (desktop/forgebot.js through E7Desktop.forge). A browser shows the card with a note.
 *
 * Test (looks only): asks the watcher to read the forge for 30 s and shows what it sees and what it WOULD click;
 * nothing is clicked. Start needs the risk tick and a test that saw the forge; then one step at a time: decide ->
 * wait the pause -> one click -> wait for a fresh picture -> decide again.
 * localStorage['e7-forge'] = { settings, agreed, tested (when a test last saw the forge) }.
 */
(function () {
  'use strict';
  const F = window.E7ForgeBot;
  const bus = window.E7Bus;
  const card = document.getElementById('forge-card');
  if (!F || !card) return;
  const D = window.E7Desktop && window.E7Desktop.forge ? window.E7Desktop.forge : null;
  const $ = (q) => card.querySelector(q);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const KEY = 'e7-forge';
  const KIND = { main: 'the forge', storage: 'Storage', confirm: 'a question box', upgrade: 'Upgrade', promotion: 'the challenge (promotion)', info: 'Crafting Info', popup: 'a window with "Tap to close"', other: 'not the forge' };

  function load() {
    let s = null;
    try {
      s = JSON.parse(localStorage.getItem(KEY) || 'null');
    } catch (_) { /* start fresh */ }
    s = s && typeof s === 'object' ? s : {};
    return { settings: { ...F.DEFAULTS, ...(s.settings || {}) }, agreed: !!s.agreed, tested: Number(s.tested) || 0 };
  }
  let store = load();
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch (_) { /* storage full: the run is not affected */ }
  };

  let mode = null; // null | 'test' | 'run'
  let run = null; // E7ForgeBot state
  let screen = null; // the last reading
  let plan = null; // test: what would be clicked
  let clicker = { phase: 'off', why: '' };
  let busy = false;
  let pausedSince = 0;
  let msg = '';
  let keepAlive = null;
  let testEnds = 0;
  let next = null;

  // ---- the form -------------------------------------------------------------------------------------------------------
  function fillForm() {
    const s = store.settings;
    $('#forge-sell').checked = s.sell;
    $('#forge-sellat').value = s.sellAt;
    $('#forge-upgrade').checked = s.upgrade;
    $('#forge-order').value = s.order;
    $('#forge-keep').value = s.keep || '';
    $('#forge-challenge').checked = s.challenge;
    $('#forge-delay').value = s.delay;
    $('#forge-minutes').value = s.minutes;
    $('#forge-stopkey').value = s.stopKey;
    $('#forge-agree').checked = store.agreed;
  }
  function readForm() {
    return {
      ...store.settings,
      sell: $('#forge-sell').checked,
      sellAt: $('#forge-sellat').value.trim(),
      upgrade: $('#forge-upgrade').checked,
      order: $('#forge-order').value,
      keep: $('#forge-keep').value.trim() || 0,
      challenge: $('#forge-challenge').checked,
      delay: $('#forge-delay').value.trim(),
      minutes: $('#forge-minutes').value.trim(),
      stopKey: $('#forge-stopkey').value.trim() || 'esc',
    };
  }
  function formChanged() {
    const c = F.check(readForm());
    msg = c.ok ? '' : c.error;
    if (c.ok) store.settings = c.settings;
    store.agreed = $('#forge-agree').checked;
    save();
    render();
  }

  // ---- watching -------------------------------------------------------------------------------------------------------
  function watch(on) {
    if (keepAlive) clearInterval(keepAlive);
    keepAlive = null;
    if (!bus) return;
    bus.publish('forge:watch', { on, ms: 5000 });
    if (on) keepAlive = setInterval(() => bus.publish('forge:watch', { on: true, ms: 5000 }), 2000);
  }
  if (bus) {
    bus.on('forge:screen', (s) => {
      if (!mode || !s) return;
      screen = { ...s, seenAt: Date.now() };
      if (mode === 'test') {
        const st = F.start(store.settings, 0);
        // (a test pretends the storage was opened to sell, so "Sell All" shows as the step it would be)
        plan = F.decide({ ...st, want: s.kind === 'storage' ? 'sell' : null }, { ...s, t: 1 }, 1).step;
        if (s.kind === 'main') {
          store.tested = Date.now();
          save();
        }
      } else step();
      render();
    });
  }

  // ---- a run ----------------------------------------------------------------------------------------------------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function end(why) {
    if (run && run.phase === 'running') run = { ...run, phase: 'stopped', why };
    mode = null;
    busy = false;
    clearTimeout(next);
    watch(false);
    if (D && clicker.phase !== 'off') D.stop().catch(() => {});
    render();
  }
  async function step() {
    if (mode !== 'run' || busy || !run) return;
    clearTimeout(next);
    const before = run;
    const r = F.decide(run, screen ? { ...screen, t: screen.t } : null, Date.now());
    run = r.state;
    const s = r.step;
    if (s.act === 'stop') return end(s.why);
    if (s.act === 'wait') {
      next = setTimeout(step, Math.max(100, s.ms || 500));
      return render();
    }
    busy = true;
    render();
    const S = store.settings;
    await sleep(Math.max(300, (S.delay + (Math.random() * 2 - 1) * S.jitter) * 1000));
    if (mode !== 'run') return;
    const at = F.nudge({ fx: s.fx, fy: s.fy }, 0.006);
    let res;
    try {
      res = await D.act({ fx: at.fx, fy: at.fy, button: s.act === 'back' ? 'right' : 'left' });
    } catch (e) {
      res = { ok: false, why: e.message };
    }
    busy = false;
    if (mode !== 'run') return;
    if (!res.ok && /^paused/.test(res.why || '')) {
      // the game is behind another window / minimised: nothing was clicked; wait (at most a minute)
      pausedSince = pausedSince || Date.now();
      if (Date.now() - pausedSince > 60000) return end(res.why.replace(/^paused: /, '') + ' for a minute');
      run = { ...before, busyUntil: Date.now() + 1500, why: res.why };
      next = setTimeout(step, 1500);
      return render();
    }
    pausedSince = 0;
    run = F.done(run, res.ok, Date.now(), res.why);
    if (run.phase !== 'running') return end(run.why);
    next = setTimeout(step, F.SETTLE + 50);
    render();
  }

  async function startTest() {
    if (mode) return;
    mode = 'test';
    screen = null;
    plan = null;
    testEnds = Date.now() + 30000;
    watch(true);
    render();
    const t = setInterval(() => {
      if (mode !== 'test' || Date.now() >= testEnds) {
        clearInterval(t);
        if (mode === 'test') end('test over');
      } else render();
    }, 1000);
  }
  async function startRun() {
    if (mode) return;
    const c = F.check(readForm());
    if (!c.ok) {
      msg = c.error;
      return render();
    }
    store.settings = c.settings;
    save();
    if (!D) return;
    msg = 'Windows asks for administrator rights …';
    render();
    try {
      clicker = await D.start(c.settings.stopKey);
    } catch (e) {
      msg = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      return render();
    }
    run = F.start(c.settings, Date.now());
    screen = null;
    mode = 'run';
    msg = '';
    watch(true);
    render();
  }
  if (D) {
    D.onChanged((c) => {
      clicker = c;
      if (mode === 'run' && c.phase === 'ready') step();
      if (mode === 'run' && c.phase === 'off') end(c.why || 'the clicker ended');
      if (msg && c.phase !== 'starting') msg = '';
      render();
    });
    D.status().then((c) => {
      clicker = c;
      render();
    }).catch(() => {});
  }

  // ---- drawing --------------------------------------------------------------------------------------------------------
  const pct = (a) => (a ? `${Math.round(a.fx * 100)}%, ${Math.round(a.fy * 100)}%` : '');
  function seenText(s) {
    if (!s) return mode ? 'Waiting for a picture of the forge … (is the game watcher watching the game window?)' : '';
    const bits = [`Sees: <b>${esc(KIND[s.kind] || s.kind)}</b>`];
    if (Number.isFinite(s.silver)) bits.push(`silver ${F.short(s.silver)}`);
    if (s.storage) bits.push(`storage ${s.storage.n}/${s.storage.of}${s.full ? ' (full)' : ''}`);
    if (s.level) bits.push(`level bar ${s.level.n}/${s.level.of}`);
    if (s.cond) bits.push(`conditions ${s.cond.n}/${s.cond.of}`);
    if (s.cards) bits.push('upgrades: ' + s.cards.map((c) => `${esc(c.name || '?')} ${Number.isFinite(c.cost) ? F.short(c.cost) : '?'}`).join(', '));
    return bits.join(' · ');
  }
  function render() {
    const s = store.settings;
    for (const el of card.querySelectorAll('#forge-form input, #forge-form select, #forge-agree')) el.disabled = !!mode;
    if (!$('#forge-sell').checked) $('#forge-sellat').disabled = true;
    if (!$('#forge-upgrade').checked) $('#forge-keep').disabled = $('#forge-order').disabled = true;
    const tested = store.tested > 0;
    $('#forge-test').disabled = !!mode;
    $('#forge-start').disabled = !!mode || !D || !store.agreed || !tested || !F.check(s).ok;
    $('#forge-stop').disabled = !mode && clicker.phase === 'off';
    $('#forge-start').title = !D ? 'Desktop app on Windows only' : !store.agreed ? 'Tick the box about the risk first' : !tested ? 'Run a test first: it must see the forge' : '';
    $('#forge-msg').textContent = msg || (!D ? 'The helper works in the Windows desktop app only; a test still shows what it reads.' : !tested ? 'Open the forge in the game, then "Test" (nothing is clicked).' : '');
    const out = [];
    if (mode === 'test') {
      out.push(`<div class="shop-head"><b>Test</b> · ${Math.max(0, Math.round((testEnds - Date.now()) / 1000))} s left · nothing is clicked</div>`);
      out.push(`<div>${seenText(screen)}</div>`);
      if (plan) out.push(`<div>Would: <b>${esc(plan.act === 'click' ? 'click ' + plan.what : plan.act === 'back' ? 'right-click (back): ' + plan.what : plan.act)}</b>${plan.fx != null ? ` at ${pct(plan)} of the game` : ''} — ${esc(plan.why)}</div>`);
    }
    if (run) {
      const c = run.counts;
      const live = mode === 'run';
      out.push(`<div class="shop-head"><b>${live ? (clicker.phase === 'starting' ? 'Starting …' : 'Running') : 'Last run'}</b>${!live && run.why ? ' · ended: ' + esc(run.why) : ''}${live && run.why && /^paused/.test(run.why) ? ' · ' + esc(run.why) : ''}</div>`);
      out.push(`<div class="shop-tiles"><div class="shop-tile"><div class="stat">${c.sold}</div>sold out</div><div class="shop-tile"><div class="stat">${c.upgrades}</div>upgrades</div><div class="shop-tile"><div class="stat">${c.challenges}</div>challenges</div><div class="shop-tile"><div class="stat">${c.clicks}</div>clicks</div></div>`);
      if (live) out.push(`<div>${seenText(screen)}</div>`);
      out.push('<div class="shop-log">' + run.log.slice(-12).reverse().map((l) => `<div>${new Date(l.at).toLocaleTimeString()} ${esc(l.text)}</div>`).join('') + '</div>');
    }
    const box = $('#forge-run');
    box.className = out.length ? 'shop-run' + (mode ? ' live' : '') : '';
    box.innerHTML = out.join('');
  }

  fillForm();
  card.addEventListener('change', (e) => e.target.closest('#forge-form, .shop-agree') && formChanged());
  card.addEventListener('input', (e) => e.target.closest('#forge-form') && formChanged());
  $('#forge-test').addEventListener('click', startTest);
  $('#forge-start').addEventListener('click', startRun);
  $('#forge-stop').addEventListener('click', () => {
    if (D) D.stop().catch(() => {});
    end(mode === 'test' ? 'test stopped' : 'stopped in Orbis Lens');
  });
  window.addEventListener('beforeunload', () => mode && end('the page was closed'));
  render();
})();
