/*
 * Summon page, "Selector ticket" card (DEVLOG #139): which hero to take from a hero selector. The heroes are typed in
 * (or read from screenshots of the selector, js/selectorpic.js, when that is loaded) and ranked by js/selector.js from
 * what is kept on this PC, every reason with its source:
 *   top players    IndexedDB 'e7-records' kv 'model' (the fitted top-player statistics from the RTA page; read only)
 *   my matches     localStorage 'rta-helper-v2' .matches (sources switched off and matches for fun left out)
 *   your roster    'rta-helper-v2' gear.txt heroes + owned ticks (as the RTA page counts them)
 *   my notes       'rta-helper-v2' .notes tiers
 *   arena          localStorage 'e7-arena' .fights
 *   my PvE setups  localStorage 'e7-pve' .setups
 * Its own settings: localStorage['e7-selector'] = { heroes, focus, full } (E7Selector.normalize).
 */
(function () {
  'use strict';
  const S = window.E7Selector;
  const R = window.RTARoster;
  const SRC = window.RTASources || {};
  const $ = (q) => document.querySelector(q);
  if (!S || !R || !$('#sel-card')) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const HEROES = (SRC.allHeroes || (SRC.officialSnapshot && SRC.officialSnapshot.heroes) || []).filter((h) => !/^c0/.test(h.code));
  const NAME = new Map(HEROES.map((h) => [h.code, h.name]));
  const nameOf = (c) => NAME.get(c) || c;
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const codeOfName = (n) => {
    const k = norm(n);
    const h = k && (HEROES.find((x) => norm(x.name) === k) || HEROES.find((x) => norm(x.name).startsWith(k)));
    return h ? h.code : '';
  };
  const json = (k) => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch (_) {
      return null;
    }
  };

  let st = S.normalize(json(S.KEY));
  const save = () => {
    try {
      localStorage.setItem(S.KEY, JSON.stringify(st));
    } catch (_) { /* full: kept for this visit */ }
  };

  // ---- what the app knows (read only) ------------------------------------------------------------------------------
  function readTop() {
    return new Promise((res) => {
      if (!window.indexedDB) return res(null);
      let q;
      try {
        q = indexedDB.open('e7-records');
      } catch (_) {
        return res(null);
      }
      q.onupgradeneeded = () => q.transaction.abort(); // not made yet: don't create it here
      q.onerror = () => res(null);
      q.onsuccess = () => {
        const db = q.result;
        if (!db.objectStoreNames.contains('kv')) {
          db.close();
          return res(null);
        }
        const g = db.transaction('kv').objectStore('kv').get('model');
        g.onsuccess = () => {
          const v = g.result && g.result.v;
          db.close();
          res(v && v.stats && v.stats.heroes ? { heroes: v.stats.heroes, games: (v.stats.meta && v.stats.meta.games) || 0, at: v.at || '' } : null);
        };
        g.onerror = () => {
          db.close();
          res(null);
        };
      };
    });
  }
  function readLocal() {
    const rta = json('rta-helper-v2') || {};
    const sources = rta.matchSources || {};
    const matches = (rta.matches || []).filter((m) => m && !m.fun && (sources[m.source] || {}).enabled !== false);
    const set = rta.settings || {};
    let owned = null;
    const fr = set.useFribbels !== false && rta.fribbels && Array.isArray(rta.fribbels.heroes) ? rta.fribbels.heroes.map((h) => h.code) : [];
    const ticks = set.useManualOwned !== false && Array.isArray(rta.manualOwned) ? rta.manualOwned : [];
    if (fr.length || ticks.length) owned = new Set([...fr, ...ticks]);
    const arena = (json('e7-arena') || {}).fights || [];
    const pve = (json('e7-pve') || {}).setups || [];
    return { matches, notes: rta.notes || {}, owned, arena, pve };
  }
  let top = null;
  let local = readLocal();

  // ---- page --------------------------------------------------------------------------------------------------------
  $('#sel-all').innerHTML = HEROES.map((h) => `<option value="${esc(h.name)}"></option>`).join('');
  $('#sel-focus').innerHTML = Object.entries(S.FOCUS).map(([k, v]) => `<option value="${k}"${st.focus === k ? ' selected' : ''}>${esc(v)}</option>`).join('');
  // the official portrait; the newest heroes are only in the community asset repository (its game icon)
  const pic = (c) => `<img class="pt sm" loading="lazy" alt="" src="${esc(R.PORTRAIT_URL(c))}"${R.GAME_ICON_URL ? ` data-alt="${esc(R.GAME_ICON_URL(c))}"` : ''} onerror="if(this.dataset.alt&&this.src!==this.dataset.alt){this.src=this.dataset.alt}else{this.classList.add('broken')}" />`;
  const srcClass = { 'top players': 'top', 'my matches': 'record', arena: 'game', 'my PvE setups': 'learned', 'my notes': 'notes', 'your roster': 'fribbels', 'your mark': 'other' };

  function render() {
    const out = $('#sel-out');
    if (!st.heroes.length) {
      out.innerHTML = '<p class="hint">No heroes yet. Add the heroes the selector offers (all of them, scroll the list in the game).</p>';
      return;
    }
    const rows = S.rank(st.heroes, { top, ...local, full: st.full }, { focus: st.focus });
    const best = rows.find((r) => !r.full && r.known);
    const close = best && rows.filter((r) => r !== best && !r.full && r.known && best.score - r.score <= Math.max(3, Math.abs(best.score) * 0.1));
    const what = [top ? `top players (${top.games} games)` : '', local.matches.length ? `your ${local.matches.length} RTA matches` : '', local.arena.length ? 'your arena fights' : '', local.pve.length ? 'your PvE setups' : '', local.owned ? 'your roster' : ''].filter(Boolean);
    const verdict = best
      ? `<p class="sel-verdict">Best pick${st.focus === 'all' ? '' : ` for ${esc(S.FOCUS[st.focus])}`}: ${pic(best.code)} <b>${esc(nameOf(best.code))}</b>${close.length ? ` <span class="hint">· close behind: ${close.map((r) => esc(nameOf(r.code))).join(', ')} (look at the reasons)</span>` : ''}</p>`
      : '<p class="hint">The app knows nothing yet about these heroes. Get the top players\' games (RTA page → Data → Top players) or play a few matches with the app open.</p>';
    out.innerHTML = `${verdict}
      <p class="hint">Ranked from: ${what.length ? esc(what.join(', ')) : 'nothing yet'}. A copy of a hero you already have goes to its imprint: tick <b>imprint full</b> where it adds nothing.</p>
      <table class="sel-table"><thead><tr><th>#</th><th>Hero</th><th>Points</th><th>Why</th><th title="Another copy adds nothing (your mark)">Imprint full</th><th></th></tr></thead><tbody>
      ${rows
        .map(
          (r, i) => `<tr class="${r.full ? 'sel-full' : ''}" data-sel="${esc(r.code)}"><td>${i + 1}</td><td class="sel-hero">${pic(r.code)} ${esc(nameOf(r.code))}${r.owned === false ? ' <span class="src fribbels">new</span>' : ''}</td><td>${r.score}</td>
          <td class="sel-why">${r.parts.map((p) => `<div>${p.points > 0 ? '+' : ''}${p.points} ${esc(p.text)} <span class="src ${srcClass[p.source] || 'other'}">${esc(p.source)}</span></div>`).join('') || '<span class="hint">nothing known</span>'}</td>
          <td><input type="checkbox" data-sel-full${r.full ? ' checked' : ''} /></td><td><button class="btn" data-sel-del title="Take it off the list">✕</button></td></tr>`,
        )
        .join('')}</tbody></table>`;
  }

  function add(code) {
    if (!code || st.heroes.includes(code)) return false;
    st.heroes.push(code);
    return true;
  }
  $('#sel-add').addEventListener('click', () => {
    const inp = $('#sel-hero');
    const code = codeOfName(inp.value);
    if (!code) {
      inp.classList.add('bad');
      inp.title = 'Pick a hero from the list';
      return;
    }
    inp.classList.remove('bad');
    inp.value = '';
    add(code);
    save();
    render();
    inp.focus();
  });
  $('#sel-hero').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('#sel-add').click();
  });
  $('#sel-focus').addEventListener('change', (e) => {
    st.focus = e.target.value;
    save();
    render();
  });
  $('#sel-clear').addEventListener('click', () => {
    st.heroes = [];
    save();
    render();
  });
  $('#sel-out').addEventListener('change', (e) => {
    const tr = e.target.closest('[data-sel]');
    if (!tr || !('selFull' in e.target.dataset)) return;
    const c = tr.dataset.sel;
    st.full = e.target.checked ? [...new Set([...st.full, c])] : st.full.filter((x) => x !== c);
    save();
    render();
  });
  $('#sel-out').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sel-del]');
    if (!b) return;
    const c = b.closest('[data-sel]').dataset.sel;
    st.heroes = st.heroes.filter((x) => x !== c);
    save();
    render();
  });
  addEventListener('storage', (e) => {
    if (e.key === S.KEY) st = S.normalize(json(S.KEY));
    else if (['rta-helper-v2', 'e7-arena', 'e7-pve'].includes(e.key)) local = readLocal();
    else return;
    render();
  });

  window.E7SelectorApp = { add: (codes) => { let n = 0; for (const c of codes || []) if (add(c)) n++; save(); render(); return n; }, render };
  render();
  readTop().then((t) => {
    top = t;
    render();
  });
})();
