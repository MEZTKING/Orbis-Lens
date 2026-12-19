/*
 * Reader: Artena's Idle Forge (DEVLOG #152), for the forge helper (js/forgebot.js, js/forge-app.js). It only looks;
 * the helper decides and the desktop app clicks. It works only while the helper asks for it: the card publishes
 * 'forge:watch' { on, ms } while a test or a run is going; otherwise this reader does nothing at all.
 *
 * Publishes 'forge:screen' { kind, t, silver, storage, full, total, level, cond, cards, at, texts }  (see
 * E7ForgeBot.decide), once the same kind of screen was seen on two pictures in a row (a dialog opening is not read
 * half-open). Every place in `at` is where the button's text was just read (fractions of the game picture).
 * Places measured on the owner's pictures (2000 × 1070, E7ForgeBot.POS).
 */
(function () {
  'use strict';
  const V = window.E7Vision;
  const F = window.E7ForgeBot;
  const bus = window.E7Bus;
  if (!V || !F || !bus) return;
  let until = 0;
  bus.on('forge:watch', (d) => {
    until = d && d.on ? Date.now() + Math.min(60000, Number(d.ms) || 5000) : 0;
  });
  let prevKind = null;

  const LINE = { line: true };
  const DIGITS = { line: true, chars: '0123456789.,/ KMB' };

  function frac(f, r) {
    const b = f.box(r);
    return { x: b.x / f.W, y: b.y / f.H, w: Math.min(1 - b.x / f.W, b.w / f.W), h: b.h / f.H };
  }
  async function text(ctx, f, r, opts = LINE, filter) {
    return String((await ctx.ocr(ctx.crop(frac(f, r), filter ? { minH: 60, filter } : { minH: 60 }), opts)) || '').trim();
  }
  // the silver: thin white figures on a pale sky. Read with two filters; only a reading both agree on counts (a missed
  // point would make 98.86M a hundred times more)
  const SILVER = ['grayscale(1) invert(1) brightness(1.4) contrast(4)', 'grayscale(1) brightness(0.8) contrast(5) invert(1)'];
  async function silver(ctx, f, texts) {
    const [a, b] = await Promise.all(SILVER.map((fl) => text(ctx, f, F.POS.silver, DIGITS, fl)));
    texts.silver = a === b ? a : `${a} | ${b}`;
    const n = F.amount(a);
    return n != null && n === F.amount(b) ? n : null;
  }
  /** Where a word matching `re` is inside the box (fractions of the picture), or null. */
  async function find(ctx, f, r, re) {
    const q = frac(f, r);
    const cv = ctx.crop(q, { minH: 60 });
    const words = await ctx.ocrWords(cv);
    const hits = (words || []).filter((w) => re.test(w.text) && w.conf > 40);
    if (!hits.length) return null;
    const x = hits.reduce((s, w) => s + w.x, 0) / hits.length;
    const y = hits.reduce((s, w) => s + w.y, 0) / hits.length;
    return { fx: q.x + (x / cv.width) * q.w, fy: q.y + (y / cv.height) * q.h };
  }
  const mid = (f, r) => {
    const b = f.box(r);
    return { fx: (b.x + b.w / 2) / f.W, fy: (b.y + b.h / 2) / f.H };
  };

  V.register({
    id: 'forge',
    label: "Artena's Idle Forge (only while the forge helper runs)",
    every: 400,
    ready: () => Date.now() < until,
    async read(live) {
      const ctx = live.freeze ? live.freeze() : live;
      const t = Date.now();
      const f = F.frame(ctx.w(), ctx.h());
      const P = F.POS;
      const keys = ['title', 'upgradeBtn', 'dlgTitle', 'midTitle', 'sheetTitle', 'tap', 'button'];
      const got = await Promise.all(keys.map((k) => text(ctx, f, P[k])));
      const texts = Object.fromEntries(keys.map((k, i) => [k, got[i]]));
      let kind = F.classify(texts);
      if (kind === 'other') {
        texts.confirm = await text(ctx, f, P.confirm, { psm: '11' });
        kind = F.classify(texts);
      }
      const same = kind === prevKind;
      prevKind = kind;
      if (!same) {
        live.note(`Idle Forge: ${kind}? (looking again)`);
        live.soon(150);
        return;
      }
      const s = { kind, t, texts, at: {} };
      if (kind === 'main' || kind === 'upgrade') s.silver = await silver(ctx, f, texts);
      if (kind === 'main') {
        const [storage, full, level, chal, upg] = await Promise.all([
          text(ctx, f, P.storage, DIGITS),
          text(ctx, f, P.full),
          text(ctx, f, P.level, DIGITS),
          find(ctx, f, P.challenge, /challenge/i),
          find(ctx, f, P.upgradeBtn, /upgrade/i),
        ]);
        s.storage = F.ratio(storage);
        s.full = /full/i.test(full);
        s.level = F.ratio(level);
        texts.storage = storage;
        texts.level = level;
        s.at.storage = mid(f, P.storage);
        if (chal) s.at.challenge = chal;
        // the round button is above its label
        if (upg) s.at.upgrade = { fx: upg.fx, fy: upg.fy - (48 * f.k) / f.H };
      } else if (kind === 'storage') {
        const [sell, tap] = await Promise.all([find(ctx, f, P.button, /sell|all/i), find(ctx, f, P.tap, /tap|close/i)]);
        if (sell) s.at.sell = sell;
        s.at.tap = tap || mid(f, P.tap);
      } else if (kind === 'promotion') {
        const [cond, btn, tap] = await Promise.all([text(ctx, f, P.cond), find(ctx, f, P.button, /challenge/i), find(ctx, f, P.tap, /tap|close/i)]);
        texts.cond = cond;
        const m = cond.match(/\((\d+)\s*\/\s*(\d+)\)/);
        s.cond = m ? { n: Number(m[1]), of: Number(m[2]) } : null;
        if (btn) s.at.button = btn;
        s.at.tap = tap || mid(f, P.tap);
      } else if (kind === 'info' || kind === 'popup') {
        s.at.tap = (await find(ctx, f, P.tap, /tap|close/i)) || mid(f, P.tap);
      } else if (kind === 'upgrade') {
        s.at.sheet = mid(f, P.sheetTitle);
        s.cards = await Promise.all(
          F.CARDS.map(async (c, i) => {
            const [name, cost] = await Promise.all([text(ctx, f, c.name), text(ctx, f, c.cost, DIGITS)]);
            const p = f.pt(c.at);
            return { i, name: name.replace(/[^A-Za-z' ]/g, '').trim(), cost: F.amount(cost), at: { fx: p.x / f.W, fy: p.y / f.H } };
          }),
        );
      } else if (kind === 'confirm') {
        const ok = await find(ctx, f, P.confirm, /^(confirm|ok|yes)$/i);
        if (ok) s.at.confirm = ok;
      }
      live.note(`Idle Forge: ${kind}`);
      live.publish('forge:screen', s);
    },
  });
})();
