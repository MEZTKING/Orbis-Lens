/*
 * The roster board on the Gear page's Heroes tab (DEVLOG #147): every hero you gear on one board, in the manner of
 * e7rtabot.com's "Maid Cecilia's Inventory" (their idea and flow; our own code, look and optimizer):
 *   a hero at a time (stats, the stats that matter with a minimum and a cap, the six items), the sets asked for as
 *   rows of heroes, "Run" gears them all together from your items (js/gearauto.js `planAll`, most important first, no
 *   item twice), the runs side by side with what you wear now, and a swap checklist hero by hero.
 * The app changes nothing in the game: the checklist is a list for you to follow there.
 *
 * Uses the Gear page's own helpers (handed in by js/gear-app.js): window.GearBoard.init(ctx), .render().
 * Saved in the gear store: gs.priority (the heroes, in order), gs.targets[code] ({ order, set4, set2 }), gs.board
 *   { runs: [{ id, at, heroes: [{ code, items: { slot: item id }, exact, lock }] }] (the last 3), done: { run id: { item id: at } },
 *     others, swaps (how freely a run swaps, E7GearPlan.SWAPS; DEVLOG #148) }.
 * A hero with `lock` in their target keeps the gear they wear: a run leaves it and nobody takes from them (#148).
 */
(function () {
  'use strict';
  const P = window.E7GearPlan;
  const MAX_RUNS = 3;
  let C = null; // the Gear page's helpers
  let cur = null; // the hero shown
  let view = 'cur'; // 'cur' or a run id
  let mode = 'hero'; // 'hero' | 'journey'
  let setTab = 4;
  let busy = '';
  let stopAsked = false;

  const gs = () => C.gs();
  const board = () => {
    const g = gs();
    if (!g.board || typeof g.board !== 'object') g.board = { runs: [], done: {} };
    if (!Array.isArray(g.board.runs)) g.board.runs = [];
    if (!g.board.done || typeof g.board.done !== 'object') g.board.done = {};
    return g.board;
  };
  const list = () => gs().priority || [];
  const swapsOf = () => (P.SWAPS.some((o) => o.v === board().swaps) ? board().swaps : 4);
  const roleOf = (code) => (C.byCode.get(code) || {}).role;
  const nowItems = (code) => C.wearing(code);
  // what the stats include besides the items (DEVLOG #153): an Aria Importer file gives artifact, EE and imprint
  const LABEL = { Attack: 'attack', AttackPercent: 'attack %', Health: 'health', HealthPercent: 'health %', Defense: 'defense', DefensePercent: 'defense %', Speed: 'speed', CriticalHitChancePercent: 'crit chance', CriticalHitDamagePercent: 'crit damage', EffectivenessPercent: 'effectiveness', EffectResistancePercent: 'effect resistance' };
  function extraNote(code) {
    const b = C.BASE[code];
    const x = (b && b.extra) || [];
    const fk = gs().fileKind;
    const srcLabel = fk === 'coach' ? 'Epic7Coach Tool' : 'Aria Importer';
    if (!x.length) return fk === 'aria' || fk === 'coach' ? `Stats from the items and the hero (this hero has no artifact, exclusive equipment or imprint in the ${srcLabel} file).` : 'Stats are worked out from the items (a gear.txt has no artifact, exclusive equipment or imprint): close to the game\'s, not exact.';
    return 'Stats include ' + x.map((e) => `${esc(e.from)} ${/Percent/.test(e.type) ? '+' + e.value + '% ' + LABEL[e.type].replace(' %', '') : '+' + e.value + ' ' + LABEL[e.type]}`).join(', ') + ` <span class="src">${srcLabel}</span> (imprint values: <span class="src">fribbels-data</span>).`;
  }
  const statsOf = (code, items) => (C.BASE[code] ? C.B.heroStats(C.BASE[code], items) : null);
  const targetOf = (code) => P.target(gs().targets && gs().targets[code], roleOf(code), statsOf(code, nowItems(code)));
  function saveTarget(code, t) {
    gs().targets = { ...(gs().targets || {}), [code]: { order: t.order, set4: t.set4 || '', set2: (t.set2 || []).filter(Boolean), ...(t.lock ? { lock: true } : {}) } };
    C.save();
  }
  /** A saved run as results: the items by their ids as they are now (an item that is gone is left out). */
  function runResults(run) {
    const byId = new Map(C.allItems().map((x) => [x.id, x]));
    return run.heroes.map((h) => {
      const items = {};
      for (const [slot, id] of Object.entries(h.items || {})) if (byId.has(id)) items[slot] = byId.get(id);
      const all = Object.values(items);
      const taken = all.map((it) => ({ item: it, from: C.wornByOf(it) })).filter((x) => x.from && x.from !== h.code);
      return { code: h.code, build: all.length ? { items, stats: statsOf(h.code, all) } : null, exact: !!h.exact, lock: !!h.lock, taken };
    });
  }
  const shownRun = () => board().runs.find((r) => r.id === view) || null;
  const esc = (s) => C.esc(s);

  // ------------------------------------------------------------------------------------------------ pieces
  function slotBox(it, slot, tag) {
    if (!it) return `<div class="hb-slot empty"><div class="gt-icon ps-empty"></div><div><div class="hint">${esc(slot)}</div><div class="hint">empty</div></div></div>`;
    return `<button class="hb-slot${tag ? ' rb-swap' : ''}" data-item="${esc(it.id)}" title="${esc(C.itemLabel(it))}">${C.iconBox(it)}<div class="hb-txt"><div class="hb-main">${esc(C.statName(it.main.type))} <b>${esc(C.val(it.main))}</b></div>${(it.subs || []).map((x) => `<div class="hb-sub">${esc(C.statName(x.type))} <b>${esc(C.val(x))}</b>${x.rolls > 1 ? `<sup>${x.rolls}</sup>` : ''}</div>`).join('')}${tag ? `<div class="rb-from">${esc(tag)}</div>` : ''}</div></button>`;
  }
  function strip() {
    const l = list();
    return `<div class="rb-strip">${l.map((c, i) => `<button class="rb-chip${c === cur ? ' on' : ''}${targetOf(c).lock ? ' locked' : ''}" data-rb-hero="${esc(c)}" title="${esc(C.nameOf(c))}${targetOf(c).lock ? ' (keeps their gear)' : ''}">${C.portrait(c)}<span>${i + 1}</span></button>`).join('')}
      <span class="rb-add"><input id="rb-add-hero" list="gs-allheroes" placeholder="Add a hero" autocomplete="off" /><button class="btn" data-rb-act="add">Add</button></span></div>`;
  }
  function heroPanel() {
    const l = list();
    if (!l.length) return `<div class="rb-empty"><p><b>No heroes on the board yet.</b></p><p class="hint">"Put my geared heroes on" adds every hero that wears six items, on the sets they wear now; or add them one by one. The order is who gets first pick.</p>${strip()}</div>`;
    if (!cur || !l.includes(cur)) cur = l[0];
    const code = cur;
    const idx = l.indexOf(code);
    const t = targetOf(code);
    const now = nowItems(code);
    const nowStats = statsOf(code, now);
    const run = shownRun();
    const res = run ? runResults(run).find((r) => r.code === code) : null;
    const items = res && res.build ? C.B.SLOTS.map((g) => res.build.items[g]).filter(Boolean) : now;
    const stats = res && res.build ? res.build.stats : nowStats;
    const sets4 = Object.keys(C.B.SET_PIECES).filter((s) => C.B.SET_PIECES[s] === 4);
    const sets2 = Object.keys(C.B.SET_PIECES).filter((s) => C.B.SET_PIECES[s] === 2);
    const opt = (sets, v, none) => `<option value="">${none}</option>${sets.map((s) => `<option value="${s}"${v === s ? ' selected' : ''}>${esc(C.setLabel(s))}</option>`).join('')}`;
    const statBox = (s) => {
      const v = stats ? stats[s.k] : null;
      const d = res && res.build && nowStats ? v - nowStats[s.k] : 0;
      return `<div class="rb-stat"><span>${s.short}</span><b>${v === null || v === undefined ? '–' : v.toLocaleString('en-US') + s.unit}</b>${d ? `<small class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d.toLocaleString('en-US')}${s.unit}</small>` : '<small>&nbsp;</small>'}</div>`;
    };
    const prio = t.order.map((o, i) => {
      const s = P.STATS.find((x) => x.k === o.k);
      const v = stats ? stats[o.k] : null;
      const miss = o.min && v !== null && v < o.min;
      return `<div class="rb-prow${miss ? ' miss' : ''}"><span class="rb-n">${i + 1}</span><span class="rb-pname">${s.name}</span><b class="rb-pval">${v === null ? '–' : v.toLocaleString('en-US') + s.unit}</b>
        <input type="number" min="0" data-rb-min="${o.k}" value="${o.min || ''}" placeholder="min" title="${s.name}: at least this much" aria-label="${s.name} minimum" /><input type="number" min="0" data-rb-cap="${o.k}" value="${o.cap || ''}" placeholder="cap" title="${s.name}: more than this is worth nothing" aria-label="${s.name} cap" />
        <span class="rb-pbtn"><button class="link" data-rb-up="${o.k}" title="More important"${i ? '' : ' disabled'}>▲</button><button class="link" data-rb-down="${o.k}" title="Less important"${i < t.order.length - 1 ? '' : ' disabled'}>▼</button><button class="link" data-rb-del="${o.k}" title="Take ${s.name} off the list">✕</button></span></div>`;
    });
    const free = P.STATS.filter((s) => !t.order.some((o) => o.k === s.k));
    const gearTitle = res && res.build ? `Gear after this run` : res ? 'No build in this run' : 'Gear now';
    const nowIds = new Set(now.map((x) => x.id));
    const tagOf = (it) => {
      if (!res || !res.build || !it || nowIds.has(it.id)) return '';
      const from = C.wornByOf(it);
      return from && from !== code ? `from ${from === '?' ? 'a hero' : C.nameOf(from)}` : 'from the bag';
    };
    const bySlot = (g) => items.find((x) => x.gear === g);
    return `${strip()}
      <div class="rb-hero">
        <div class="rb-head">
          <button class="btn rb-nav" data-rb-step="-1" title="Previous hero">‹</button>
          <span class="rb-who">${C.portrait(code)} <b>${esc(C.nameOf(code))}</b> <small class="hint">${idx + 1} of ${l.length} in line${t.byClass ? ' · target by class' : ''}</small></span>
          <span class="rb-line"><button class="btn" data-rb-move="-1" title="Earlier in line: picks before the heroes behind"${idx ? '' : ' disabled'}>▲ earlier</button><button class="btn" data-rb-move="1"${idx < l.length - 1 ? '' : ' disabled'}>▼ later</button><button class="btn${t.lock ? ' primary' : ''}" data-rb-act="lock" title="A run does not change this hero's gear, and no other hero takes from them">${t.lock ? 'Gear kept ✓' : 'Keep this gear'}</button><button class="btn" data-rb-act="remove" title="Take this hero off the board (their gear stays theirs)">Take off</button></span>
          <button class="btn rb-nav" data-rb-step="1" title="Next hero">›</button>
        </div>
        <div class="rb-sets"><label>4-piece set <select data-rb-set="4">${opt(sets4, t.set4, 'any')}</select></label><label>2-piece set <select data-rb-set="2a">${opt(sets2, (t.set2 || [])[0] || '', 'any')}</select></label><label>and <select data-rb-set="2b">${opt(sets2, (t.set2 || [])[1] || '', 'any')}</select></label>${res && !res.exact && res.build ? '<span class="loses warn">a minimum is not reached in this run</span>' : ''}</div>
        ${t.lock ? `<p class="hint rb-lock">This hero keeps the gear they wear: a run does not change it and nobody takes from them. (The stats and sets below are not used while that is on.)${res && !res.lock ? ' <b>The run shown was made before that: run again.</b>' : ''}</p>` : ''}
        <div class="rb-stats">${stats ? P.STATS.map(statBox).join('') : '<p class="hint">No base stats for this hero (Fribbels data).</p>'}</div>
        <p class="hint">${extraNote(code)}</p>
        <div class="rb-cols">
          <div class="rb-prio"><h4>Stat priority <small class="hint">most important first</small></h4>${prio.join('') || '<p class="hint">No stat chosen: add one.</p>'}
            ${free.length ? `<div class="rb-prow add"><select id="rb-add-stat"><option value="">+ Add a stat</option>${free.map((s) => `<option value="${s.k}">${s.name}</option>`).join('')}</select></div>` : ''}
            <p class="hint"><b>Min</b>: at least this much (a run says so when it cannot be reached). <b>Cap</b>: more than this is worth nothing.</p></div>
          <div class="rb-gear"><h4>${gearTitle}</h4><div class="rb-slots">${C.B.SLOTS.map((g) => slotBox(bySlot(g), g, tagOf(bySlot(g)))).join('')}</div></div>
        </div>
      </div>`;
  }
  function setPanel() {
    const rows = P.setRows(list(), targetOf, setTab);
    const order = new Map(list().map((c, i) => [c, i + 1]));
    return `<div class="rb-side"><h4>Set priority</h4>
      <div class="rb-settabs"><button class="btn${setTab === 4 ? ' primary' : ''}" data-rb-settab="4">4-piece</button><button class="btn${setTab === 2 ? ' primary' : ''}" data-rb-settab="2">2-piece</button></div>
      ${rows.map((r) => `<div class="rb-setrow${r.heroes.length ? ' on' : ''}"><span class="rb-setname" title="${esc(C.setLabel(r.set))} set">${C.setBadge(r.set)} ${esc(C.setLabel(r.set))}</span><span class="rb-setheroes">${r.heroes.map((c) => `<button class="rb-chip sm${c === cur ? ' on' : ''}" data-rb-hero="${esc(c)}" title="${esc(C.nameOf(c))}: ${order.get(c)} in line">${C.portrait(c)}<span>${order.get(c)}</span></button>`).join('')}</span>${cur ? `<button class="link rb-plus" data-rb-setadd="${r.set}" title="${r.heroes.includes(cur) ? 'Take' : 'Put'} ${esc(C.nameOf(cur))} ${r.heroes.includes(cur) ? 'off' : 'on'} this set">${r.heroes.includes(cur) ? '−' : '+'}</button>` : ''}</div>`).join('')}
      <p class="hint">A row = the heroes asked to wear that set. The number is the place in line: 1 picks first.</p></div>`;
  }
  function journeyPanel(run) {
    const res = runResults(run);
    const j = P.journey(res, nowItems, C.wornByOf);
    const done = board().done[run.id] || {};
    const pr = P.progress(j, done);
    if (!j.length) return `<div class="rb-journey"><p><b>Nothing to change:</b> every hero wears this run's gear already.</p><div class="btn-row"><button class="btn" data-rb-act="heroes">Back to the heroes</button></div></div>`;
    return `<div class="rb-journey"><div class="rb-jhead"><b>Swap checklist</b> <span class="hint">${pr.done} of ${pr.total} done · do them in the game, hero by hero, and tick each one; a new import of your gear takes finished ones off by itself.</span><button class="btn" data-rb-act="heroes">Back to the heroes</button></div>
      ${j.map((h) => {
        const left = h.steps.filter((s) => !done[s.on.id]).length;
        // what the hero gains and loses with this run's gear, in the stats they were asked for
        const r = res.find((x) => x.code === h.code);
        const was = statsOf(h.code, nowItems(h.code));
        const gain = r && r.build && was ? targetOf(h.code).order.map((o) => {
          const st = P.STATS.find((x) => x.k === o.k);
          const d = r.build.stats[o.k] - was[o.k];
          return d ? `<span class="${d > 0 ? 'up' : 'down'}">${st.short} ${d > 0 ? '+' : ''}${d.toLocaleString('en-US')}${st.unit}</span>` : '';
        }).filter(Boolean).join(' ') : '';
        return `<details class="rb-jhero"${left ? ' open' : ''}><summary>${C.portrait(h.code)} <b>${esc(C.nameOf(h.code))}</b> <small class="hint">${left ? `${left} to do` : 'all done'}</small> <small class="rb-gain">${gain}</small></summary>
          ${h.steps.map((s) => `<label class="rb-jstep${done[s.on.id] ? ' done' : ''}"><input type="checkbox" data-rb-done="${esc(s.on.id)}"${done[s.on.id] ? ' checked' : ''} />${C.iconBox(s.on)}<span><b>${esc(s.slot)}:</b> put on ${esc(C.itemLabel(s.on))} <span class="rb-from">${s.from ? `from ${esc(s.from === '?' ? 'a hero' : C.nameOf(s.from))}` : 'from the bag'}</span>${s.off ? `<br><span class="hint">takes off ${esc(C.itemLabel(s.off))}</span>` : ''}</span></label>`).join('')}</details>`;
      }).join('')}</div>`;
  }
  function render() {
    if (!C) return;
    const out = C.$('#rb-out');
    if (!out) return;
    const b = board();
    if (view !== 'cur' && !shownRun()) view = 'cur';
    const run = shownRun();
    let sum = '';
    if (run) {
      const s = P.summary(runResults(run), nowItems);
      sum = `<div class="rb-summary"><b>Run ${b.runs.indexOf(run) + 1}</b> · ${s.geared} of ${s.heroes} heroes geared · <b>${s.met}</b> reach every minimum${s.kept ? ` · ${s.kept} keep${s.kept === 1 ? 's' : ''} their gear` : ''} · <b>${s.swaps}</b> item${s.swaps === 1 ? '' : 's'} to change (${s.fromBag} from the bag, ${s.fromHeroes} from other heroes) <span class="hint">· ${new Date(run.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>`;
    }
    out.innerHTML = `<div class="rb-top">
        <div class="rb-runs"><button class="btn${view === 'cur' ? ' primary' : ''}" data-rb-view="cur">Now</button>${b.runs.map((r, i) => `<button class="btn${view === r.id ? ' primary' : ''}" data-rb-view="${esc(r.id)}">Run ${i + 1}</button>`).join('')}${b.runs.length ? '<button class="btn link" data-rb-act="clear" title="Forget the runs (your list and targets stay)">clear runs</button>' : ''}</div>
        <div class="rb-actions"><label class="inline hint" title="Besides spare items, the heroes on the board and the heroes you don't gear"><input type="checkbox" id="rb-others"${b.others ? ' checked' : ''} /> also take from heroes not on the board</label><button class="btn" data-rb-act="arrange" title="Every hero that wears six items, on the sets they wear now">Put my geared heroes on</button>${run ? `<button class="btn" data-rb-act="journey">Swap checklist</button>` : ''}<label class="inline hint" title="Taking an item off costs gold in the game. An item a hero wears now is only swapped when the new one is better by more than this.">Swap items <select id="rb-swaps">${P.SWAPS.map((o) => `<option value="${o.v}"${swapsOf() === o.v ? ' selected' : ''}>${o.name}</option>`).join('')}</select></label>${busy ? '<button class="btn" data-rb-act="stop">Stop</button>' : `<button class="btn primary" data-rb-act="run"${list().length ? '' : ' disabled'}>${b.runs.length ? 'Run again' : 'Run'}</button>`}</div>
      </div>
      ${busy ? `<p class="hint rb-busy">${esc(busy)}</p>` : ''}${sum}
      <div class="rb-grid"><div class="rb-main">${mode === 'journey' && run ? journeyPanel(run) : heroPanel()}</div>${setPanel()}</div>`;
  }

  // ------------------------------------------------------------------------------------------------ actions
  function run() {
    if (busy || !C.AG) return;
    const l = list().slice();
    if (!l.length) return;
    const onList = new Set(l);
    const skip = new Set(gs().skip || []);
    const others = !!board().others;
    const allowed = (it, code) => {
      const w = C.wornByOf(it);
      return !w || w === code || onList.has(w) || skip.has(w) || (others && w !== '?');
    };
    const items = C.allItems();
    const used = new Set();
    const heroes = [];
    const bonus = swapsOf();
    stopAsked = false;
    // heroes who keep their gear: their items are out of the pool before anybody picks
    const locked = new Set(l.filter((c) => targetOf(c).lock));
    for (const c of locked) for (const it of nowItems(c)) used.add(it.id);
    const step = (i) => {
      if (stopAsked) {
        busy = '';
        return render(); // (nothing is saved: a half run would look like a plan)
      }
      if (i < l.length && locked.has(l[i])) {
        const now = nowItems(l[i]);
        heroes.push({ code: l[i], items: Object.fromEntries(now.map((it) => [it.gear, it.id])), exact: P.meets(targetOf(l[i]), statsOf(l[i], now)), lock: true });
        return step(i + 1);
      }
      if (i >= l.length) {
        const b = board();
        const r = { id: Date.now().toString(36), at: Date.now(), heroes };
        b.runs.push(r);
        while (b.runs.length > MAX_RUNS) delete b.done[b.runs.shift().id];
        busy = '';
        view = r.id;
        mode = 'hero';
        C.save();
        return render();
      }
      busy = `Gearing ${i + 1} of ${l.length}: ${C.nameOf(l[i])}…`;
      render();
      setTimeout(() => {
        const code = l[i];
        const r = C.AG.planAll([{ code, base: C.BASE[code], opts: { ...P.toOpts(targetOf(code)), keep: { ids: nowItems(code).map((it) => it.id), bonus } } }], items.filter((it) => !used.has(it.id)), { wornBy: C.wornByOf, allowed })[0];
        const ids = {};
        if (r.build) for (const [slot, it] of Object.entries(r.build.items)) {
          used.add(it.id);
          ids[slot] = it.id;
        }
        heroes.push({ code, items: ids, exact: !!r.exact });
        step(i + 1);
      }, 15);
    };
    step(0);
  }
  function arrange() {
    const g = gs();
    const codes = [...new Set(g.items.filter((x) => x.equipped).map((x) => x.equipped))].filter((c) => C.BASE[c] && !(g.skip || []).includes(c));
    const heroes = codes
      .map((code) => ({ code, items: nowItems(code) }))
      .filter((h) => h.items.length === 6)
      .map((h) => {
        const st = statsOf(h.code, h.items);
        const sets = [];
        for (const x of (st && st.sets) || []) for (let k = 0; k < x.full; k++) sets.push(x.set);
        return { code: h.code, sets, score: h.items.reduce((a, it) => a + C.S.wss(it.subs), 0) };
      });
    const r = P.autoArrange(heroes, list());
    const keep = list().filter((c) => !r.order.includes(c)); // on the board without six items: they stay, at the end
    g.priority = [...r.order, ...keep];
    g.skip = (g.skip || []).filter((c) => !g.priority.includes(c));
    for (const h of heroes) {
      if (g.targets && g.targets[h.code] && (g.targets[h.code].set4 || (g.targets[h.code].set2 || []).length)) continue; // your own choice stays
      const t = targetOf(h.code);
      saveTarget(h.code, { ...t, ...r.sets[h.code] });
    }
    C.save();
    C.changed();
  }
  function edit(code, fn) {
    const t = targetOf(code);
    fn(t);
    saveTarget(code, t);
    C.targetChanged(); // (the one-line list under the board names each hero's target)
    render();
  }
  function onClick(e) {
    const q = (sel) => e.target.closest(sel);
    let el;
    if ((el = q('[data-rb-hero]'))) {
      cur = el.dataset.rbHero;
      mode = 'hero';
      return render();
    }
    if ((el = q('[data-rb-view]'))) {
      view = el.dataset.rbView;
      mode = 'hero';
      return render();
    }
    if ((el = q('[data-rb-settab]'))) {
      setTab = Number(el.dataset.rbSettab);
      return render();
    }
    if ((el = q('[data-rb-step]'))) {
      const l = list();
      cur = l[(l.indexOf(cur) + Number(el.dataset.rbStep) + l.length) % l.length];
      return render();
    }
    if ((el = q('[data-rb-move]'))) {
      const l = list().slice();
      const i = l.indexOf(cur);
      const j = i + Number(el.dataset.rbMove);
      if (i < 0 || j < 0 || j >= l.length) return;
      [l[i], l[j]] = [l[j], l[i]];
      gs().priority = l;
      C.save();
      return C.changed();
    }
    if ((el = q('[data-rb-up], [data-rb-down], [data-rb-del]'))) {
      const k = el.dataset.rbUp || el.dataset.rbDown || el.dataset.rbDel;
      return edit(cur, (t) => {
        const i = t.order.findIndex((o) => o.k === k);
        if (i < 0) return;
        if (el.dataset.rbDel) t.order.splice(i, 1);
        else {
          const j = i + (el.dataset.rbUp ? -1 : 1);
          if (j >= 0 && j < t.order.length) [t.order[i], t.order[j]] = [t.order[j], t.order[i]];
        }
      });
    }
    if ((el = q('[data-rb-setadd]'))) {
      const set = el.dataset.rbSetadd;
      return edit(cur, (t) => {
        if (C.B.SET_PIECES[set] === 4) t.set4 = t.set4 === set ? '' : set;
        else t.set2 = t.set2.includes(set) ? t.set2.filter((s) => s !== set) : [...t.set2, set].slice(-(t.set4 ? 1 : 3));
      });
    }
    if ((el = q('[data-rb-act]'))) {
      const act = el.dataset.rbAct;
      if (act === 'run') return run();
      if (act === 'stop') return void (stopAsked = true);
      if (act === 'lock' && cur) return edit(cur, (t) => (t.lock = !t.lock));
      if (act === 'arrange') return arrange();
      if (act === 'journey') mode = 'journey';
      if (act === 'heroes') mode = 'hero';
      if (act === 'clear') {
        board().runs = [];
        board().done = {};
        view = 'cur';
        mode = 'hero';
        C.save();
      }
      if (act === 'add') {
        const code = C.codeOfName((C.$('#rb-add-hero').value || '').trim());
        if (!code) return;
        const g = gs();
        if (!g.priority.includes(code)) g.priority = [...g.priority, code];
        g.skip = (g.skip || []).filter((c) => c !== code);
        cur = code;
        C.save();
        return C.changed();
      }
      if (act === 'remove' && cur) {
        const g = gs();
        g.priority = g.priority.filter((c) => c !== cur);
        cur = g.priority[0] || null;
        C.save();
        return C.changed();
      }
      return render();
    }
    if ((el = q('.hb-slot[data-item]'))) return C.openItem(el);
  }
  function onChange(e) {
    const el = e.target;
    if (el.id === 'rb-others') {
      board().others = el.checked;
      return C.save();
    }
    if (el.id === 'rb-swaps') {
      board().swaps = Number(el.value) || 0;
      return C.save();
    }
    if (el.id === 'rb-add-stat' && el.value) return edit(cur, (t) => t.order.push({ k: el.value, min: 0, cap: 0 }));
    if (el.dataset.rbMin || el.dataset.rbCap) {
      const k = el.dataset.rbMin || el.dataset.rbCap;
      return edit(cur, (t) => {
        const o = t.order.find((x) => x.k === k);
        if (o) o[el.dataset.rbMin ? 'min' : 'cap'] = Math.max(0, Number(el.value) || 0);
      });
    }
    if (el.dataset.rbSet) {
      return edit(cur, (t) => {
        if (el.dataset.rbSet === '4') {
          t.set4 = el.value;
          if (t.set4) t.set2 = t.set2.slice(0, 1);
        } else {
          const a = el.dataset.rbSet === '2a' ? el.value : t.set2[0] || '';
          const b2 = el.dataset.rbSet === '2b' ? el.value : t.set2[1] || '';
          t.set2 = [a, b2, t.set4 ? '' : t.set2[2] || ''].filter(Boolean);
        }
      });
    }
    if (el.dataset.rbDone) {
      const r = shownRun();
      if (!r) return;
      const d = (board().done[r.id] = board().done[r.id] || {});
      if (el.checked) d[el.dataset.rbDone] = Date.now();
      else delete d[el.dataset.rbDone];
      C.save();
      return render();
    }
  }

  window.GearBoard = {
    init(ctx) {
      C = ctx;
      const out = C.$('#rb-out');
      if (!out || !P) return;
      out.addEventListener('click', onClick);
      out.addEventListener('change', onChange);
      out.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.id === 'rb-add-hero' && out.querySelector('[data-rb-act="add"]').click());
      render();
    },
    render,
  };
})();
