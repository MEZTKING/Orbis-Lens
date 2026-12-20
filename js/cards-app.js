/*
 * The Cards page (DEVLOG #154): E7gear's Profile Card Gallery shown in the page (only after the owner presses the
 * button, or when "show it each time" is ticked), and E7gear's card program downloaded (pinned, js/profilecard.js) and
 * started through the desktop app (desktop/profilecard.js). localStorage 'e7-cards' { auto, agreed } (this device).
 */
(function () {
  'use strict';
  const P = window.E7ProfileCard;
  const D = window.E7Desktop && window.E7Desktop.pcard;
  const $ = (s) => document.querySelector(s);
  const KEY = 'e7-cards';
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    } catch (_) {
      return {};
    }
  };
  const prefs = load();
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch (_) { /* full or blocked: only the tick is lost */ }
  };

  // ---- the gallery ----
  const box = $('#pc-frame-box');
  function show() {
    if (!box.firstChild) {
      const f = document.createElement('iframe');
      f.className = 'pc-frame';
      f.title = 'Profile Card Gallery (E7gear)';
      f.src = P.TOOL.site;
      f.referrerPolicy = 'no-referrer';
      // their site, kept apart from Orbis Lens' pages: it cannot reach this page or its saved data
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads allow-forms');
      box.appendChild(f);
    }
    box.hidden = false;
    $('#pc-show').hidden = true;
    $('#pc-hide').hidden = false;
  }
  function hide() {
    box.hidden = true;
    box.textContent = '';
    $('#pc-show').hidden = false;
    $('#pc-hide').hidden = true;
  }
  $('#pc-show').addEventListener('click', show);
  $('#pc-hide').addEventListener('click', hide);
  $('#pc-auto').checked = !!prefs.auto;
  $('#pc-auto').addEventListener('change', (e) => {
    prefs.auto = e.target.checked;
    save();
    if (prefs.auto) show();
  });
  if (prefs.auto) show();

  // ---- the card program ----
  $('#pc-ver').textContent = P.TOOL.version;
  const agree = $('#pc-agree');
  agree.checked = !!prefs.agreed;
  let st = null;
  const msg = (t) => ($('#pc-msg').textContent = t || '');
  function paint() {
    $('#pc-status').textContent = D ? P.say(st || { supported: true }) : P.say(null);
    const ok = !!(D && st && st.supported);
    const busy = !!(st && st.installing);
    const present = !!(st && st.present);
    $('#pc-install').hidden = present;
    $('#pc-install').disabled = !ok || busy || !agree.checked;
    $('#pc-start').disabled = !ok || busy || !present || !agree.checked;
    $('#pc-cards').disabled = !ok || !present;
    $('#pc-remove').hidden = !present;
    $('#pc-page').disabled = false;
  }
  agree.addEventListener('change', () => {
    prefs.agreed = agree.checked;
    save();
    paint();
  });
  const run = (fn) => async () => {
    msg('');
    try {
      st = await fn();
    } catch (e) {
      msg(e.message || String(e));
    }
    paint();
  };
  $('#pc-install').addEventListener('click', run(() => D.install()));
  $('#pc-start').addEventListener('click', run(async () => {
    const r = await D.start();
    if (!r.error) msg('Started: the card program opens in its own window.');
    return r;
  }));
  $('#pc-cards').addEventListener('click', run(() => D.cards()));
  $('#pc-remove').addEventListener('click', run(async () => {
    if (!confirm('Remove the card program from this PC? Its my_cards folder (your saved cards) is deleted with it.')) return st;
    return D.remove();
  }));
  $('#pc-page').addEventListener('click', () => (D ? D.page() : window.open(P.TOOL.page, '_blank', 'noopener')));
  if (D) {
    D.onChanged((s) => {
      st = s;
      paint();
    });
    D.status().then((s) => {
      st = s;
      paint();
    }, (e) => msg(e.message || String(e)));
  }
  paint();
})();
