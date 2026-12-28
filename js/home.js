/* Orbis Lens home page: a one-line status for each module, read from this device's storage. */
(function () {
  'use strict';
  const read = (key) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch (_) {
      return null;
    }
  };
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  const rta = read('rta-helper-v2');
  if (rta && Array.isArray(rta.matches)) {
    const n = rta.matches.length;
    const wins = rta.matches.filter((m) => m.result === 'win').length;
    set('st-rta', n ? `${n} matches logged · ${Math.round((wins / n) * 100)}% wins` : 'No matches logged yet');
  } else set('st-rta', 'Not used on this device yet');

  const gear = read('rta-gear-v1');
  const nItems = gear ? (Array.isArray(gear.items) ? gear.items.length : 0) + (Array.isArray(gear.scanned) ? gear.scanned.length : 0) : 0;
  try {
    const ar = JSON.parse(localStorage.getItem('e7-arena') || '{}') || {};
    const f = (ar.fights || []).filter((x) => !x.fun);
    set('st-arena', f.length ? `${f.length} fights logged · ${f.filter((x) => x.result === 'win').length} won` : 'Fights are logged by themselves from the game');
  } catch (_) { /* nothing yet */ }
  set('st-gear', nItems ? `${nItems} items (gear.txt + read from screen)` : 'Import gear.txt or read gear from the game');

  const pve = read('e7-pve');
  set('st-pve', pve && Array.isArray(pve.setups) && pve.setups.length ? `${pve.setups.length} setups · ${(pve.runs || []).length} runs logged` : 'Write down the teams you use');
  const sm = read('e7-summon');
  const smN = sm && sm.sim ? Object.values(sm.sim).reduce((a, x) => a + ((x && x.pulls) || 0), 0) : 0;
  set('st-summon', smN ? `${smN} summons tried` : 'Try a banner before you spend');
  const g = read('e7-guild-conn');
  set('st-guild', g && g.guildCode ? `${g.guildName || 'Guild'} · ${g.config ? 'shared live' : 'this device only'}${g.myName ? ` · you are ${g.myName}` : ''}` : 'Create or join your guild');
  const D = window.E7Desktop;
  let cap = null;
  try {
    cap = D && D.capture ? D.capture() : null;
  } catch (_) { /* older desktop build */ }
  set('st-live', cap ? (cap.chosen && cap.mode === 'window' ? `Watching ${cap.name || 'the game window'}` : 'Pick the game window (menu: Game window)') : 'Reads the game in the desktop app');

  // ---- this week (DEVLOG #125; js/weekly.js): the last 7 days, from this PC's storage only --------------------------------
  const HREF = { rta: 'rta.html', arena: 'arena.html', guild: 'guild.html', pve: 'pve.html' };
  function renderWeek() {
    const W = window.E7Weekly;
    const box = document.getElementById('home-week');
    if (!W || !box) return;
    const w = W.build(read, Date.now());
    box.hidden = w.empty;
    document.getElementById('home-week-list').innerHTML = w.parts
      .map((p) => `<li data-part="${p.id}"><a href="${HREF[p.id]}" title="From: ${esc(p.from)}"><b>${esc(p.label)}</b> ${esc(p.text)}</a></li>`)
      .join('');
    const note = document.getElementById('home-week-note');
    note.hidden = !(w.guildShared && !w.empty);
    note.textContent = w.guildShared ? 'Guild War: your guild shares its records online, so only the attacks still kept on this PC are counted here. The Guild War page has them all.' : '';
  }

  // ---- set-up checklist (DEVLOG #122; js/checklist.js) ---------------------------------------------------------------
  const esc =(t) => String(t === undefined || t === null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function renderCheck() {
    const C = window.E7Checklist;
    const list = document.getElementById('home-check-list');
    if (!C || !list) return;
    let c2 = cap;
    try {
      c2 = D && D.capture ? D.capture() : cap;
    } catch (_) { /* keep */ }
    const c = C.build(read, { desktop: true, capture: c2 });
    set('home-check-count', c.missing ? `${c.missing} step${c.missing === 1 ? '' : 's'} left` : 'all done');
    list.innerHTML = c.items
      .map((i) => `<li class="${i.done ? 'done' : i.optional ? 'opt' : 'todo'}"><span class="ck" aria-hidden="true">${i.done ? '✓' : '○'}</span><div><a href="${esc(i.href)}"><b>${esc(i.title)}</b></a>${i.optional && !i.done ? ' <span class="hint">(optional)</span>' : ''}${i.done ? '' : `<div class="hint">${esc(i.why)} <span class="where">${esc(i.where)}</span></div>`}</div></li>`)
      .join('');
  }
  renderCheck();
  renderWeek();
  if (D && D.onCapture) D.onCapture(renderCheck);
  addEventListener('storage', renderCheck);
  addEventListener('storage', renderWeek);

  // ---- one backup of everything (DEVLOG #121; js/backup.js) ----------------------------------------------------------
  const B = window.E7Backup;
  const msg = (t) => set('backup-msg', t);
  const $ = (id) => document.getElementById(id);
  if (B && $('backup-save')) {
    const entries = () => Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]);
    $('backup-save').addEventListener('click', () => {
      let ver = '';
      try {
        ver = D && D.version ? D.version() : '';
      } catch (_) { /* unknown */ }
      const b = B.pack(entries(), { appVersion: ver });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
      a.download = `orbis-lens-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      msg(`Saved: ${B.summary(b).slice(-1)[0]}.`);
    });
    let pending = null;
    $('backup-file').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      const p = B.parse(await f.text());
      if (!p.ok) return msg(p.error);
      pending = p.backup;
      const plan = B.plan(pending, Object.keys(localStorage));
      $('backup-what').innerHTML = `<p>Made on <b>${esc(new Date(pending.at).toLocaleString())}</b>${pending.appVersion ? ` with version ${esc(pending.appVersion)}` : ''}. It holds:</p>
        <ul>${B.summary(pending).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <p class="hint">${plan.replace.length} of these replace what is on this PC now, ${plan.add.length} are new here${plan.untouched.length ? `, ${plan.untouched.length} other data sets on this PC stay as they are` : ''}. What is replaced cannot be brought back: save a backup of this PC first if unsure.</p>`;
      $('backup-dialog').showModal();
    });
    $('backup-cancel').addEventListener('click', () => $('backup-dialog').close());
    $('backup-go').addEventListener('click', () => {
      if (!pending) return;
      try {
        for (const [k, v] of Object.entries(pending.keys)) localStorage.setItem(k, v);
      } catch (err) {
        $('backup-dialog').close();
        return msg('Could not restore everything (storage full?): ' + err.message);
      }
      location.reload();
    });
  }

  // ---- automatic daily backup (desktop app only; DEVLOG #125): saved by the game watcher, kept in the app's folder -----
  const AB = D && D.autoBackup;
  if (AB && $('autobackup')) {
    const day = (iso) => {
      const t = new Date(iso);
      return Number.isNaN(t.getTime()) ? '' : t.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    };
    const show = (st) => {
      if (!st) return;
      $('autobackup').hidden = false;
      $('autobackup-on').checked = !!st.on;
      const last = st.lastAt ? `last one ${day(st.lastAt)}` : 'none made yet';
      set('autobackup-state', st.on ? `Automatic backup: daily, ${last} · ${st.count} kept` : `Automatic backup: off · ${st.count} kept`);
      set('autobackup-where', `Kept in ${st.folder} (the newest ${st.keep}). To go back to one: "Restore a backup" above and pick it in that folder.`);
    };
    const refresh = () => AB.status().then(show).catch(() => { /* older desktop build */ });
    refresh();
    $('autobackup-on').addEventListener('change', (e) => AB.setOn(e.target.checked).then(show).catch((err) => msg('Could not change it: ' + err.message)));
    $('autobackup-open').addEventListener('click', () =>
      AB.open()
        .then((r) => r && !r.ok && msg('Could not open the folder: ' + r.error))
        .catch((err) => msg('Could not open the folder: ' + err.message)),
    );
    addEventListener('focus', refresh); // a backup made while this page was open
  }

  // ---- Homework checklist (Daily / Weekly / Rotation / Monthly; js/homework.js) -------------------------------------
  const HW = window.E7Homework;
  if (HW && $('home-hw')) {
    let hwPeriod = 'daily';
    let hwState = HW.normalize(read(HW.KEY));
    const saveHw = () => {
      try { localStorage.setItem(HW.KEY, JSON.stringify(hwState)); } catch (_) { /* ignore */ }
    };
    $('hw-server').innerHTML = Object.entries(HW.SERVERS).map(([k, v]) => `<option value="${k}"${hwState.server === k ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
    const renderHwTimer = () => {
      const sum = HW.summary(hwState, Date.now());
      const ms = (sum.byPeriod[hwPeriod] || sum.byPeriod.daily).nextMs;
      const pName = (HW.PERIODS.find((p) => p.id === hwPeriod) || HW.PERIODS[0]).label;
      set('hw-timer', `${pName} reset in ${HW.formatCountdown(ms)}`);
    };
    const renderHw = () => {
      const now = Date.now();
      const sum = HW.summary(hwState, now);
      set('hw-count', `${sum.essentialDone} / ${sum.essentialTotal} essential · ${sum.left} left`);
      $('hw-tabs').innerHTML = HW.PERIODS.map((p) => {
        const bp = sum.byPeriod[p.id];
        return `<button class="btn${hwPeriod === p.id ? ' primary' : ''}" data-hw-tab="${p.id}">${esc(p.label)} <small>(${bp.done}/${bp.total})</small></button>`;
      }).join('');
      const items = HW.tasks(hwState, now).filter((t) => t.period === hwPeriod);
      $('hw-list').innerHTML = items
        .map((t) => `<li class="hw-item${t.checked ? ' done' : ''}"><label class="inline"><input type="checkbox" data-hw-id="${esc(t.id)}"${t.checked ? ' checked' : ''} /> <span>${esc(t.title)}</span>${t.essential ? '' : ' <span class="hint small">(optional)</span>'}</label><button class="link hw-del" data-hw-del="${esc(t.id)}" title="Hide or remove">✕</button></li>`)
        .join('') || '<li class="hint">No tasks in this period.</li>';
      renderHwTimer();
    };
    $('hw-server').addEventListener('change', (e) => {
      hwState = { ...hwState, server: e.target.value };
      saveHw();
      renderHw();
    });
    $('hw-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-hw-tab]');
      if (!b) return;
      hwPeriod = b.dataset.hwTab;
      renderHw();
    });
    $('hw-list').addEventListener('change', (e) => {
      const id = e.target.dataset.hwId;
      if (!id) return;
      hwState = HW.toggle(hwState, id, Date.now());
      saveHw();
      renderHw();
    });
    $('hw-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-hw-del]');
      if (!b) return;
      hwState = HW.removeTask(hwState, b.dataset.hwDel);
      saveHw();
      renderHw();
    });
    $('hw-add').addEventListener('click', async () => {
      const title = await window.E7Ask('New checklist task:', '');
      if (!title || !title.trim()) return;
      hwState = HW.addCustom(hwState, { period: hwPeriod, title: title.trim(), essential: true });
      saveHw();
      renderHw();
    });
    addEventListener('storage', (e) => {
      if (e.key === HW.KEY) {
        hwState = HW.normalize(read(HW.KEY));
        renderHw();
      }
    });
    renderHw();
    setInterval(renderHwTimer, 1000);
  }
})();
