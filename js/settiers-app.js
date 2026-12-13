/*
 * Gear page, "Set tiers" tab (DEVLOG #132): make and edit set tier lists by hand (js/settiers.js), switch them on / off,
 * choose how much each counts, and look up a hero's sets or a set's heroes. Every change is saved at once and the Gear
 * Sorter judges the items again (window.GearApp.refresh).
 * DEVLOG #134: the built-in lists (read-only; on / off, counts, "Make my own copy") and **From a picture**: a tier-list
 * picture (file, paste or drop) is read by js/tierpic.js (rows and icons), the heroes by the round-icon matcher
 * (js/faces.js + js/vision/icons.js, loaded when first needed) and the labels by the text reader (tesseract.js); the
 * result is shown to check and fix, then saved as a new list.
 */
(function () {
  'use strict';
  const T = window.E7SetTiers;
  const A = window.GearApp;
  const G = window.RTAGear;
  const R = window.RTARoster;
  const $ = (q) => document.querySelector(q);
  if (!T || !A || !G || !$('#st-card')) return;
  const esc = A.esc;
  const HEROES = (window.RTASources && (window.RTASources.allHeroes || window.RTASources.officialSnapshot.heroes)) || [];
  const codeOfName = (q) => {
    const h = q && HEROES.find((x) => R.normName(x.name) === R.normName(q));
    return h ? h.code : null;
  };
  const SETS = Object.entries(G.SETS); // [key, [name, pieces]]
  const setName = (k) => A.setLabel(k);
  let st = T.load();
  const open = new Set(); // lists shown opened

  function commit() {
    T.save(st);
    render();
    A.refresh();
  }
  const opts = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
  const setOpts = (cur) => SETS.map(([k, [n, p]]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(n)} (${p})</option>`).join('');
  const mine = () => {
    const gs = A.gs;
    return { gearing: new Set(gs.priority || []), worn: new Set((gs.items || []).map((i) => i.equipped).filter(Boolean)) };
  };
  const heroChip = (l, r, c, m) => `<span class="st-hero${m.gearing.has(c) ? ' gearing' : m.worn.has(c) ? ' owned' : ''}" title="${m.gearing.has(c) ? 'You are gearing this hero' : m.worn.has(c) ? 'Has gear in your gear.txt' : 'Not in your gear'}">${A.portrait(c)} ${esc(A.nameOf(c))}<button class="st-x" data-st-unhero="${esc(l.id)}|${esc(r.id)}|${esc(c)}" title="Take off this row">×</button></span>`;

  function listHtml(l) {
    const m = mine();
    const n = l.rows.reduce((a, r) => a + r.heroes.length, 0);
    const head = `<div class="st-head"><label class="inline"><input type="checkbox" data-st-on="${esc(l.id)}"${l.on ? ' checked' : ''} /> <b>${esc(l.name)}</b></label> <span class="src notes">${esc(l.name)}</span>${l.builtin ? ' <span class="st-builtin" title="Comes with the app; cannot be changed (make your own copy to change it)">built in</span>' : ''}
      <span class="hint">${l.rows.length} row${l.rows.length === 1 ? '' : 's'}, ${n} hero${n === 1 ? '' : 'es'}${l.changed ? ` · changed ${new Date(l.changed).toLocaleDateString()}` : ''}</span>
      ${l.url ? `<a class="hint" href="${esc(l.url)}" target="_blank" rel="noopener">link</a>` : ''}
      <span class="spacer"></span><label class="inline hint">Counts <select data-st-trust="${esc(l.id)}">${opts(T.TRUST, String(l.trust))}</select></label>
      ${l.builtin ? `<button class="btn" data-st-copy="${esc(l.id)}" title="An ordinary list you can change; this one is switched off">Make my own copy</button>` : `<button class="btn" data-st-open="${esc(l.id)}">${open.has(l.id) ? 'Close' : 'Edit'}</button>`}</div>`;
    if (l.builtin) {
      const sum = l.rows.map((r) => `<div class="st-sum"><b>${esc(setName(r.set))}</b> ${esc(T.GRADES[r.grade])}${r.use === 'any' ? '' : ' · ' + esc(T.USES[r.use])}: ${r.heroes.map((c) => A.portrait(c)).join('') || '<span class="hint">no heroes</span>'}</div>`).join('');
      const notes = [l.note, ...(l.missing || [])].filter(Boolean).map((x) => `<div class="hint">${esc(x)}</div>`).join('');
      return `<div class="st-list${l.on ? '' : ' off'}" data-st-list="${esc(l.id)}">${head}${sum}${notes}</div>`;
    }
    if (!open.has(l.id)) {
      const sum = l.rows.map((r) => `<div class="st-sum"><b>${esc(setName(r.set))}</b> ${esc(T.GRADES[r.grade])}${r.use === 'any' ? '' : ' · ' + esc(T.USES[r.use])}: ${r.heroes.map((c) => A.portrait(c)).join('') || '<span class="hint">no heroes yet</span>'}</div>`).join('');
      return `<div class="st-list${l.on ? '' : ' off'}" data-st-list="${esc(l.id)}">${head}${sum || '<p class="hint">Empty: press Edit to add rows.</p>'}</div>`;
    }
    const rows = l.rows
      .map(
        (r) => `<div class="st-row" data-st-row="${esc(l.id)}|${esc(r.id)}">
        <div class="st-row-k"><select data-st-f="set">${setOpts(r.set)}</select><select data-st-f="use">${opts(T.USES, r.use)}</select><select data-st-f="grade">${opts(T.GRADES, r.grade)}</select><button class="btn danger st-del" data-st-delrow title="Delete this row">Delete row</button></div>
        <div class="st-heroes">${r.heroes.map((c) => heroChip(l, r, c, m)).join('')}
          <span class="st-add"><input list="gs-allheroes" placeholder="Add a hero" autocomplete="off" data-st-hero /><button class="btn" data-st-addhero>Add</button></span></div>
      </div>`,
      )
      .join('');
    return `<div class="st-list open${l.on ? '' : ' off'}" data-st-list="${esc(l.id)}">${head}${rows}
      <div class="btn-row"><button class="btn" data-st-addrow="${esc(l.id)}">Add a row</button><span class="spacer"></span><button class="btn" data-st-rename="${esc(l.id)}">Rename / link</button><button class="btn danger" data-st-dellist="${esc(l.id)}">Delete list</button></div></div>`;
  }

  function render() {
    for (const b of document.querySelectorAll('[data-st-use]')) b.checked = st.uses[b.dataset.stUse] !== false;
    $('#st-lists').innerHTML = T.all(st).map(listHtml).join('') || '<p class="hint">No lists yet. Press <b>New tier list</b>, give it the name of where it comes from (e.g. "Wulf video, Dec 2026"), then add a row per set and the heroes in it.</p>';
    lookup();
  }

  function lookup() {
    const out = $('#st-q-out');
    const code = codeOfName($('#st-q-hero').value.trim());
    const set = $('#st-q-set').value;
    const m = mine();
    let html = '';
    if (code) {
      const l = T.forHero(st, code);
      html += `<div class="st-q"><b>${A.portrait(code)} ${esc(A.nameOf(code))}</b>: ${l.map((x) => `<span class="st-tag g-${x.grade}">${esc(setName(x.set))} · ${esc(T.GRADES[x.grade])}${x.use === 'any' ? '' : ' · ' + esc(T.USES[x.use])} <span class="src notes">${esc(x.source)}</span></span>`).join(' ') || '<span class="hint">not on any list that is on</span>'}</div>`;
    }
    if (set) {
      const l = T.forSet(st, set);
      const by = new Map();
      for (const x of l) if (!by.has(x.code)) by.set(x.code, x);
      const sorted = [...by.values()].sort((a, b) => (m.gearing.has(b.code) - m.gearing.has(a.code)) || (m.worn.has(b.code) - m.worn.has(a.code)) || b.bonus - a.bonus);
      html += `<div class="st-q"><b>${esc(setName(set))}</b> is rated for: ${sorted.map((x) => `<span class="st-tag g-${x.grade}${m.gearing.has(x.code) ? ' gearing' : ''}">${A.portrait(x.code)} ${esc(A.nameOf(x.code))} · ${esc(T.GRADES[x.grade])}${x.use === 'any' ? '' : ' · ' + esc(T.USES[x.use])} <span class="src notes">${esc(x.source)}</span></span>`).join(' ') || '<span class="hint">no hero on the lists that are on</span>'}
        ${sorted.length ? '<div class="hint">Heroes you are gearing first (outlined). Keep the good pieces of this set for them; spare pieces nobody here needs can go.</div>' : ''}</div>`;
    }
    out.innerHTML = html;
  }
  $('#st-q-set').innerHTML += SETS.map(([k, [n]]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('');
  $('#st-q-hero').addEventListener('input', lookup);
  $('#st-q-set').addEventListener('change', lookup);

  $('#st-new').addEventListener('click', async () => {
    const f = await window.E7Ask.form('New set tier list', [
      { name: 'name', label: 'Where it comes from (shown on every reason)', placeholder: 'e.g. Wulf video, Dec 2026 / my picks', required: true },
      { name: 'url', label: 'Link (optional)', placeholder: 'https://…' },
    ]);
    if (!f || !String(f.name || '').trim()) return;
    const l = T.addList(st, { name: f.name, url: f.url });
    T.addRow(st, l.id, { set: 'SpeedSet', use: 'rta', grade: 'good' });
    open.add(l.id);
    commit();
  });

  const card = $('#st-card');
  card.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.stUse) {
      st.uses[t.dataset.stUse] = t.checked;
      return commit();
    }
    if (t.dataset.stOn) {
      T.setOn(st, t.dataset.stOn, t.checked);
      return commit();
    }
    if (t.dataset.stTrust) {
      T.setTrust(st, t.dataset.stTrust, Number(t.value));
      return commit();
    }
    if (t.dataset.stF) {
      const [lid, rid] = t.closest('[data-st-row]').dataset.stRow.split('|');
      T.setRow(st, lid, rid, { [t.dataset.stF]: t.value });
      return commit();
    }
  });
  async function addHeroFrom(row) {
    const inp = row.querySelector('[data-st-hero]');
    const code = codeOfName(inp.value.trim());
    if (!code) {
      inp.classList.add('bad');
      inp.title = 'Pick a hero from the list';
      return;
    }
    const [lid, rid] = row.dataset.stRow.split('|');
    T.addHero(st, lid, rid, code);
    commit();
    const again = document.querySelector(`[data-st-row="${lid}|${rid}"] [data-st-hero]`);
    if (again) again.focus(); // add the next hero straight away
  }
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset && 'stHero' in e.target.dataset) addHeroFrom(e.target.closest('[data-st-row]'));
  });
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.stCopy) {
      const l = T.copyList(st, d.stCopy);
      if (l) open.add(l.id);
      return commit();
    }
    if (d.stOpen) {
      open.has(d.stOpen) ? open.delete(d.stOpen) : open.add(d.stOpen);
      return render();
    }
    if (d.stAddrow) {
      T.addRow(st, d.stAddrow, { set: 'SpeedSet', use: 'rta', grade: 'good' });
      return commit();
    }
    if ('stAddhero' in d) return addHeroFrom(b.closest('[data-st-row]'));
    if (d.stUnhero) {
      const [lid, rid, c] = d.stUnhero.split('|');
      T.removeHero(st, lid, rid, c);
      return commit();
    }
    if ('stDelrow' in d) {
      const [lid, rid] = b.closest('[data-st-row]').dataset.stRow.split('|');
      T.removeRow(st, lid, rid);
      return commit();
    }
    if (d.stRename) {
      const l = T.listOf(st, d.stRename);
      const f = l && (await window.E7Ask.form('Tier list', [{ name: 'name', label: 'Name', value: l.name }, { name: 'url', label: 'Link (optional)', value: l.url }]));
      if (!f) return;
      if (String(f.name || '').trim()) l.name = String(f.name).trim().slice(0, 80);
      l.url = String(f.url || '').trim().slice(0, 400);
      return commit();
    }
    if (d.stDellist) {
      const l = T.listOf(st, d.stDellist);
      const ok = l && (await window.E7Ask(`Type DELETE to delete "${l.name}" (${l.rows.length} rows)`, ''));
      if (!ok || ok.trim().toUpperCase() !== 'DELETE') return;
      T.removeList(st, l.id);
      return commit();
    }
  });
  // another window (or My devices sync) changed the lists
  addEventListener('storage', (e) => {
    if (e.key !== T.KEY) return;
    st = T.load();
    render();
    A.refresh();
  });

  // ---- From a picture (DEVLOG #134) ----------------------------------------------------------------------------------
  const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const loadScript = (src) =>
    new Promise((res, rej) => {
      if ([...document.scripts].some((x) => x.getAttribute('src') === src)) return res();
      const el = document.createElement('script');
      el.src = src;
      el.onload = () => res();
      el.onerror = () => rej(new Error(`could not load ${src}`));
      document.head.appendChild(el);
    });
  async function iconLibs() {
    for (const src of ['js/faces.js', 'js/facefine.js', 'js/sources/wide-portraits.js', 'js/sources/epic7db-icons.js', 'js/vision/icons.js']) {
      if (src === 'js/faces.js' && window.RTAFaces) continue;
      if (src === 'js/facefine.js' && window.E7FaceFine) continue;
      if (src === 'js/sources/wide-portraits.js' && window.RTASources && window.RTASources.widePortraits) continue;
      if (src === 'js/sources/epic7db-icons.js' && window.RTASources && window.RTASources.epic7dbIcons) continue;
      if (src === 'js/vision/icons.js' && window.E7Icons) continue;
      await loadScript(src);
    }
    if (!window.E7Icons || !window.E7FaceFine) throw new Error('the hero pictures could not be loaded');
  }
  // a story-only copy of a hero (code c0…) means the playable hero of the same name
  const playable = (code) => {
    if (!/^c0/.test(code)) return code;
    const h = HEROES.find((x) => x.code === code);
    const p = h && HEROES.find((x) => x.code !== code && !/^c0/.test(x.code) && R.normName(x.name) === R.normName(h.name));
    return p ? p.code : code;
  };
  const picOut = $('#st-pic-out');
  let pic = null; // { rows: [{ label, set, use, grade, text, icons: [{ thumb, code, sure, score }] }] }
  const say = (html) => {
    picOut.innerHTML = `<div class="st-pic-status">${html}</div>`;
  };
  const thumb = (cv, r, size) => {
    const c = document.createElement('canvas');
    c.width = Math.round(size * (r.w / r.h));
    c.height = size;
    c.getContext('2d').drawImage(cv, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  };

  async function readPicture(blob) {
    if (!window.E7TierPic) return say('The picture reader is missing (js/tierpic.js).');
    say('Reading the picture…');
    let img;
    try {
      img = await createImageBitmap(blob);
    } catch (_) {
      return say('That file is not a picture I can open.');
    }
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    const found = E7TierPic.find(cx.getImageData(0, 0, cv.width, cv.height));
    const n = found ? found.rows.reduce((a, r) => a + r.icons.length, 0) : 0;
    if (!found || !n) return say('No tier list found in this picture. It needs the coloured labels on the left and round hero icons in rows (like a tier-list site or video). Crop it closer if there is much else around it.');
    say(`Found ${found.rows.length} rows and ${n} heroes. Loading the hero pictures (the first time takes a minute)…`);
    try {
      await iconLibs();
      // every icon picture there is of a hero: the game's, the skins, the official site's older ones and the
      // epic7db.com ones that look different (tier lists are made from any of these)
      const tick = setInterval(() => say(`Found ${found.rows.length} rows and ${n} heroes. Loading the hero pictures: ${window.E7Icons.fineCount()} of ${window.E7Icons.fineTotal}…`), 1000);
      try {
        await window.E7Icons.loadFine();
      } finally {
        clearInterval(tick);
      }
    } catch (e) {
      return say(`Could not load the hero pictures (${esc(e.message)}). Check the internet connection and try again.`);
    }
    // The fine matcher (js/facefine.js): the whole round picture, slid and zoomed until it fits. The game readers'
    // matcher (js/faces.js) left 14 of the owner's 146 tier-list icons unsure or wrong; this one none.
    const FF = window.E7FaceFine;
    const templates = window.E7Icons.fine();
    const rows = [];
    let seen = 0;
    for (const r of found.rows) {
      const icons = [];
      for (const rect of r.icons) {
        const k = FF.match(FF.patchOf(cv, rect), templates, { group: playable });
        const ok = !!(k && k.best);
        const sure = ok && FF.isSure(k);
        icons.push({ thumb: thumb(cv, rect, 52), code: ok ? playable(k.best.code) : '', sure, score: ok ? k.best.score : 0, use: sure });
        // let the page breathe: the message moves and the window stays usable
        if (++seen % 4 === 0) {
          say(`Found ${found.rows.length} rows and ${n} heroes. Naming the heroes: ${seen} of ${n}…`);
          await new Promise((res) => setTimeout(res, 0));
        }
      }
      rows.push({ label: thumb(cv, r.label, 60), rect: r.label, set: '', use: 'any', grade: 'good', text: '', icons });
    }
    say('Reading the labels…');
    try {
      if (!window.Tesseract) await loadScript(TESSERACT_URL);
      const wk = await window.Tesseract.createWorker('eng');
      for (const r of rows) {
        const c = document.createElement('canvas');
        c.width = r.rect.w * 2;
        c.height = r.rect.h * 2;
        const x = c.getContext('2d');
        x.imageSmoothingQuality = 'high';
        x.drawImage(cv, r.rect.x, r.rect.y, r.rect.w, r.rect.h, 0, 0, c.width, c.height);
        // black letters on white: the label's own colour (red, orange…) confuses the text reader
        const id = x.getImageData(0, 0, c.width, c.height);
        const lum = (i) => 0.299 * id.data[i] + 0.587 * id.data[i + 1] + 0.114 * id.data[i + 2];
        const ls = [];
        for (let i = 0; i < id.data.length; i += 16) ls.push(lum(i));
        ls.sort((a, b) => a - b);
        const cut = ls[ls.length >> 1] * 0.7;
        for (let i = 0; i < id.data.length; i += 4) id.data[i] = id.data[i + 1] = id.data[i + 2] = lum(i) < cut ? 0 : 255;
        x.putImageData(id, 0, 0);
        const { data } = await wk.recognize(c);
        r.text = String((data && data.text) || '').replace(/\s+/g, ' ').trim();
        const p = E7TierPic.parseLabel(r.text, G.SETS);
        if (p.set) r.set = p.set;
        if (p.use) r.use = p.use;
        if (p.grade) r.grade = p.grade;
      }
      // "Give effect that procs the set" names no set: it means the set of the rows above it (DEVLOG #137)
      rows.forEach((r, i) => {
        if (r.grade === 'helps' && !r.set) r.set = (rows.slice(0, i).reverse().find((x) => x.set) || {}).set || '';
      });
      await wk.terminate();
    } catch (_) {
      for (const r of rows) r.text = '';
    }
    pic = { rows, name: '' };
    showPicture();
  }

  function showPicture() {
    if (!pic) {
      picOut.innerHTML = '';
      return;
    }
    const total = pic.rows.reduce((a, r) => a + r.icons.length, 0);
    const unsure = pic.rows.reduce((a, r) => a + r.icons.filter((i) => !i.sure).length, 0);
    const rows = pic.rows
      .map(
        (r, ri) => `<div class="stp-row" data-stp-row="${ri}">
        <div class="stp-k"><img class="stp-label" src="${r.label}" alt="" title="${esc(r.text ? 'Read: ' + r.text : 'The label could not be read: choose below')}" />
          <select data-stp-f="set"><option value="">(skip this row)</option>${setOpts(r.set)}</select><select data-stp-f="use">${opts(T.USES, r.use)}</select><select data-stp-f="grade">${opts(T.GRADES, r.grade)}</select></div>
        <div class="stp-heroes">${r.icons
          .map(
            (ic, ii) => `<label class="stp-hero${ic.sure ? '' : ' unsure'}" data-stp-icon="${ii}" title="${ic.sure ? 'Sure' : `Not sure (best guess, ${Math.round(ic.score * 100)}%): fix the name and tick it, or leave it out`}">
            <img src="${ic.thumb}" alt="" /><input type="checkbox" data-stp-use${ic.use ? ' checked' : ''} /><input list="gs-allheroes" autocomplete="off" data-stp-name value="${esc(ic.code ? A.nameOf(ic.code) : '')}" /></label>`,
          )
          .join('')}</div></div>`,
      )
      .join('');
    picOut.innerHTML = `<div class="stp">
      <div class="stp-top"><b>Check what was read</b> <span class="hint">${pic.rows.length} rows, ${total} heroes${unsure ? `, <b>${unsure} not sure</b> (orange, not ticked: fix the name and tick, or leave out)` : ', all sure'}. Change a row's set / for what / how good if the label was misread.</span></div>
      <div class="stp-name"><input id="stp-name" placeholder="Where it comes from (shown on every reason), e.g. Wulf video, Dec 2026" value="${esc(pic.name)}" /><input id="stp-url" placeholder="Link (optional)" value="${esc(pic.url || '')}" /></div>
      ${rows}
      <div class="btn-row"><button class="btn primary" id="stp-save">Save as a new list</button><button class="btn" id="stp-cancel">Cancel</button></div></div>`;
  }

  picOut.addEventListener('change', (e) => {
    const t = e.target;
    const row = t.closest('[data-stp-row]');
    if (!pic || !row) return;
    const r = pic.rows[Number(row.dataset.stpRow)];
    if (t.dataset.stpF) r[t.dataset.stpF] = t.value;
    const ic = t.closest('[data-stp-icon]');
    if (ic) {
      const x = r.icons[Number(ic.dataset.stpIcon)];
      if ('stpUse' in t.dataset) x.use = t.checked;
      if ('stpName' in t.dataset) {
        const c = codeOfName(t.value.trim());
        t.classList.toggle('bad', !c && !!t.value.trim());
        if (c) {
          x.code = c;
          x.use = true;
          ic.querySelector('[data-stp-use]').checked = true;
        }
      }
    }
  });
  picOut.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !pic) return;
    if (b.id === 'stp-cancel') {
      pic = null;
      return showPicture();
    }
    if (b.id === 'stp-save') {
      const name = $('#stp-name').value.trim();
      if (!name) {
        $('#stp-name').classList.add('bad');
        $('#stp-name').focus();
        return;
      }
      const l = T.addList(st, { name, url: $('#stp-url').value.trim() });
      for (const r of pic.rows) {
        if (!r.set) continue;
        const row = T.addRow(st, l.id, { set: r.set, use: r.use, grade: r.grade });
        for (const ic of r.icons) if (ic.use && ic.code) T.addHero(st, l.id, row.id, ic.code);
      }
      pic = null;
      showPicture();
      open.add(l.id);
      commit();
    }
  });
  picOut.addEventListener('input', (e) => {
    if (pic && e.target.id === 'stp-name') pic.name = e.target.value;
    if (pic && e.target.id === 'stp-url') pic.url = e.target.value;
  });
  const picFile = $('#st-pic-file');
  $('#st-pic').addEventListener('click', () => picFile.click());
  picFile.addEventListener('change', () => {
    const f = picFile.files && picFile.files[0];
    picFile.value = '';
    if (f) readPicture(f);
  });
  // paste (Ctrl+V) while the Set tiers tab is open, or drop a picture on it
  document.addEventListener('paste', (e) => {
    if (!card.offsetParent) return;
    const f = [...((e.clipboardData && e.clipboardData.files) || [])].find((x) => /^image\//.test(x.type));
    if (!f) return;
    e.preventDefault();
    readPicture(f);
  });
  card.addEventListener('dragover', (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault();
  });
  card.addEventListener('drop', (e) => {
    const f = e.dataTransfer && [...e.dataTransfer.files].find((x) => /^image\//.test(x.type));
    if (!f) return;
    e.preventDefault();
    readPicture(f);
  });
  render();
})();
