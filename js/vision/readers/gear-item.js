/*
 * Reader: an item's details panel (Inventory, a hero's gear, the shop). Reads the lines with the shared text reader,
 * checks them (js/statparse.js) and publishes 'gear:item' once the same item was read twice in a row.
 *   gear:item { item, key, problems, rect, pics }   (rect = main-stat box, fractions of the game picture, for the overlay;
 *                                                    pics = { icon, shot } JPEGs of the item and its stats, built-in positions only;
 *                                                    art = { fp, name } the design's fingerprint and the item's name, #79)
 *   gear:gone {}                              the panel closed after an item was read (the overlay takes its verdict off)
 * Positions are built in (js/layouts.js gear*, DEVLOG #74): nothing to draw or teach. Boxes you drew earlier on the Gear
 * page (localStorage 'e7-gearscan-boxes') still win.
 * How the panel is recognised: the yellow words "Equipment Score" under the substats (the same on every item), then
 * the text reader must find "Equipment" / "Score" there. The panel is pinned to the right edge of the window; the
 * centred placement is tried as well for window shapes not seen yet. Only looks at the screen.
 */
(function () {
  'use strict';
  const V = window.E7Vision;
  const P = window.RTAStatParse;
  const L = window.E7Layouts;
  if (!V || !P || !L) return;
  const KEY = 'e7-gearscan-boxes';
  const own = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || 'null') || {};
    } catch (_) {
      return {};
    }
  };
  const drawn = () => ['main', 'sub0', 'sub1'].every((k) => own()[k]);
  const gate = window.E7VisionCore.repeatGate(2);
  const cv = document.createElement('canvas');
  const cx = cv.getContext('2d', { willReadFrequently: true });

  /** Share of yellow text pixels in a box (the "Equipment Score" words: about a quarter). */
  function yellowShare(ctx, r) {
    const W = ctx.w();
    const H = ctx.h();
    cv.width = 60;
    cv.height = 8;
    cx.drawImage(ctx.source, r.x * W, r.y * H, r.w * W, r.h * H, 0, 0, 60, 8);
    const d = cx.getImageData(0, 0, 60, 8).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 160 && d[i + 1] > 130 && d[i] - d[i + 2] > 50 && d[i + 1] - d[i + 2] > 30) n++;
    return n / (d.length / 4);
  }
  /**
   * The box as black text on white, keeping only pixels of one colour (the slot line is red / purple on dark red, the badge
   * digits white on orange): the plain grey crop loses them in the background.
   */
  function masked(ctx, r, keep, minH = 64) {
    const W = ctx.w();
    const H = ctx.h();
    const bw = r.w * W;
    const bh = r.h * H;
    const k = Math.max(1, minH / Math.max(1, bh));
    const c = document.createElement('canvas');
    c.width = Math.round(bw * k);
    c.height = Math.round(bh * k);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(ctx.source, r.x * W, r.y * H, bw, bh, 0, 0, c.width, c.height);
    const im = x.getImageData(0, 0, c.width, c.height);
    const d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = keep(d[i], d[i + 1], d[i + 2]) ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    return c;
  }
  // the slot line is in the rarity's colour (Epic red, Heroic purple, Rare blue, Good green): bright AND coloured
  const RARITY_TEXT = (r, g, b) => Math.max(r, g, b) > 140 && Math.max(r, g, b) - Math.min(r, g, b) > 60;
  const WHITE_TEXT = (r, g, b) => r > 190 && g > 190 && b > 190;
  const CREAM_TEXT = (r, g, b) => r > 180 && g > 160 && r - b > 40; // the item level on the picture
  /** Is there an enhance badge (an orange / red pill)? No badge = +0. */
  function hasBadge(ctx, r) {
    const W = ctx.w();
    const H = ctx.h();
    cv.width = 20;
    cv.height = 10;
    cx.drawImage(ctx.source, r.x * W, r.y * H, r.w * W, r.h * H, 0, 0, 20, 10);
    const d = cx.getImageData(0, 0, 20, 10).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i] - d[i + 2] > 90) n++;
    return n / 200 > 0.25;
  }
  /** A box cut in two: the stat's name (left) and its value (right, where the numbers stand). */
  const part = (r, from, to) => ({ x: r.x + r.w * from, y: r.y, w: r.w * (to - from), h: r.h });
  // the built-in boxes, for the anchor where the panel was last found
  let anchor = null;
  let lastRaw = null; // the newest raw readings (test hook)
  let lastPub = null; // the newest item published { item, at } (the Full-grid reader learns set badges from it)
  function builtIn(ctx) {
    const W = ctx.w();
    const H = ctx.h();
    if (!L.layoutFor(W, H)) return null;
    const order = anchor ? [anchor, ...['r', 'c'].filter((a) => a !== anchor)] : ['r', 'c'];
    for (const a of order) {
      const lab = L.alternatives(W, H, 'gearScoreLabel').find((x) => x.anchor === a) || (a === 'r' ? L.alternatives(W, H, 'gearScoreLabel')[0] : null);
      if (!lab) continue;
      const y = yellowShare(ctx, lab.rect);
      if (y < 0.1 || y > 0.6) continue;
      anchor = lab.anchor;
      const at = (k) => (L.alternatives(W, H, k).find((x) => x.anchor === lab.anchor) || L.alternatives(W, H, k)[0]).rect;
      return {
        label: at('gearScoreLabel'),
        score: at('gearScore'),
        main: at('gearMain'),
        sub0: at('gearSub0'),
        sub1: at('gearSub1'),
        sub2: at('gearSub2'),
        sub3: at('gearSub3'),
        set: at('gearSet'),
        gear: at('gearType'),
        enhance: at('gearEnhance'),
        level: at('gearLevel'),
        pic: at('gearPic'),
        name: at('gearName'),
        shot: at('gearShot'),
      };
    }
    return null;
  }

  /** The design's fingerprint: the middle of the item picture (js/geararts.js BOX). */
  function artFp(ctx, r) {
    const A = window.E7GearArts;
    const W = ctx.w();
    const H = ctx.h();
    const c = document.createElement('canvas');
    c.width = A.FP;
    c.height = A.FP;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(ctx.source, (r.x + r.w * A.BOX.x0) * W, (r.y + r.h * A.BOX.y0) * H, r.w * (A.BOX.x1 - A.BOX.x0) * W, r.h * (A.BOX.y1 - A.BOX.y0) * H, 0, 0, A.FP, A.FP);
    return A.fingerprint(x.getImageData(0, 0, A.FP, A.FP).data);
  }
  /** A box of the game picture as a small JPEG (for the Gear page: the item as the game showed it). */
  function jpg(ctx, r, width) {
    try {
      const W = ctx.w();
      const H = ctx.h();
      const c = document.createElement('canvas');
      c.width = width;
      c.height = Math.max(1, Math.round((width * r.h * H) / (r.w * W)));
      c.getContext('2d').drawImage(ctx.source, r.x * W, r.y * H, r.w * W, r.h * H, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85);
    } catch (_) {
      return null;
    }
  }
  // items already read (DEVLOG #83): the text of the panel's stats as a picture, with what was published for it.
  // Since #149 the picture is the bright (text) pixels at 384 × 192 and "the same" means at most 3 of them differ: the
  // tiny grey picture before took a ring for the boots read before it (same layout, other numbers).
  const seenPanels = [];
  let current = null; // the panel on screen now, already read
  let notItem = null; // a still picture that had yellow text where "Equipment Score" stands but was no item: not read again
  let bad = null; // { look, at, note }: a still picture that could not be read: tried again after 1.5 s, not on every look
  let lastRead = 0; // when the last reading started
  let again = false; // the reading before needs a second one that agrees
  let prev = null; // { look, n }: the panel at the last look, and how many looks in a row it was a different picture
  const LOOK_W = 384;
  const LOOK_H = 192;
  const SAME = 3;
  const lookCv = document.createElement('canvas');
  lookCv.width = LOOK_W;
  lookCv.height = LOOK_H;
  const lookCx = lookCv.getContext('2d', { willReadFrequently: true });
  function lookOf(ctx, r) {
    const W = ctx.w();
    const H = ctx.h();
    lookCx.drawImage(ctx.source, r.x * W, r.y * H, r.w * W, r.h * H, 0, 0, LOOK_W, LOOK_H);
    return window.E7VisionCore.brightMask(lookCx.getImageData(0, 0, LOOK_W, LOOK_H).data, LOOK_W * LOOK_H);
  }
  const same = (a, b) => window.E7VisionCore.maskDiff(a, b, SAME) <= SAME;
  let shown = false; // an item was published and its panel is still open
  function away(ctx) {
    gate.reset();
    current = null;
    prev = null;
    notItem = null;
    if (shown) ctx.publish('gear:gone', {});
    shown = false;
    return ctx.note("Not an item's details panel");
  }

  V.register({
    id: 'gear-item',
    label: 'Gear: the item details panel (inventory)',
    module: 'gear',
    // a look every pass (it costs a millisecond while the panel is the one already read); text is only read from a new,
    // still panel (DEVLOG #149: with 1500 the next item clicked right after a card waited up to 1.5 s for its first look)
    every: 250,
    ready: () => true,
    async read(live) {
      // Since DEVLOG #149: the panel is read ONCE, from one kept picture, its lines side by side (the pool of text
      // readers), as soon as it holds still for two looks 150 ms apart. Before: every line after the other from
      // whatever the game showed at that moment, and the whole item twice, 1.5 s apart (about 2.6 s to the card).
      let ctx = live;
      let b;
      let sure = false; // the picture stood still: one reading is enough
      if (drawn()) b = own();
      else {
        b = builtIn(live);
        if (!b) return away(live);
        // read before (DEVLOG #83): the same panel picture as an item already read → no reading again
        const look = lookOf(live, b.shot);
        if (notItem && same(look, notItem)) return live.note("Not an item's details panel");
        if (current && same(look, current.look)) return live.note(`Item already read: ${current.payload.item.gear} · ${current.payload.item.main.type} ${current.payload.item.main.value}`);
        const known = seenPanels.find((x) => same(look, x.look));
        if (known) {
          current = known;
          prev = null;
          shown = true;
          lastPub = { item: known.payload.item, at: Date.now() };
          live.publish('gear:item', { ...known.payload, rect: b.main });
          return live.note(`Item read before: ${known.payload.item.gear} · ${known.payload.item.main.type} ${known.payload.item.main.value}`);
        }
        // still sliding in, or another item just clicked: look again in a moment. A picture that never holds still
        // (4 looks) is read anyway, and then needs two readings that agree, as before.
        sure = !!prev && same(look, prev.look);
        if (!sure) {
          prev = { look, n: prev ? prev.n + 1 : 1 };
          if (prev.n < 4) {
            live.soon(150);
            return live.note('Item: waiting for the panel to hold still');
          }
          // never still: not more often than the reading before #149 (but for the second reading that has to agree)
          if (!again && Date.now() - lastRead < 1200) return;
        } else {
          prev.n = 0; // (it held still: the next item starts counting anew)
          if (bad && same(look, bad.look) && Date.now() - bad.at < 1500) return live.note(bad.note);
        }
        again = false;
        lastRead = Date.now();
        ctx = live.freeze();
        b.look = look;
      }
      const read = (r, minH = 48) => (r ? ctx.ocr(ctx.crop(r, { minH }), { line: true }).then((t) => String(t || '')) : Promise.resolve(''));
      const SUBS = ['sub0', 'sub1', 'sub2', 'sub3'].filter((k) => b[k]);
      // one line first: is this an item at all? (a screen with yellow text in that corner is not: one reading, not ten,
      // and the same still picture is not read again)
      let main;
      if (b.label) {
        const scoreLine = await read(b.score, 40);
        if (!/equip|score|ment/i.test(scoreLine)) {
          const r = away(live);
          if (sure) notItem = b.look;
          return r;
        }
        // the game's own Equipment Score (the number after the words), DEVLOG #83
        const sm = scoreLine.replace(/[oO]/g, '0').match(/(\d{1,3})\s*$/);
        b.gameScore = sm && +sm[1] > 0 && +sm[1] < 200 ? +sm[1] : null;
      } else {
        // your own boxes have no "Equipment Score" check: the main stat first, the rest only when it is a stat
        main = await read(b.main);
        if (!P.parseStatLine(main)) return away(live);
      }
      // then everything else of the panel at once: the pool reads up to four lines side by side
      const jobs = [main === undefined ? read(b.main) : main, Promise.all(SUBS.map((k) => read(b[k]))), read(b.set)];
      if (b.label) {
        // built-in panel: the slot line in colour (two lines: "Otherworldly / Epic Armor"), the badge in white
        jobs.push(ctx.ocr(masked(ctx, b.gear, RARITY_TEXT, 90)).then((t) => String(t || '')));
        jobs.push(hasBadge(ctx, b.enhance) ? ctx.ocr(masked(ctx, b.enhance, WHITE_TEXT, 96), { line: true, chars: '+0123456789' }).then((t) => (/\+/.test(String(t || '')) ? String(t) : `+${String(t || '').replace(/\D/g, '')}`)) : '+0');
        jobs.push(ctx.ocr(masked(ctx, b.level, CREAM_TEXT, 80), { line: true, chars: '0123456789' }).then((t) => String(t || '')));
      } else jobs.push(read(b.gear), read(b.enhance), read(b.level));
      const [mainLine, subs, set, gear, enhance, level] = await Promise.all(jobs);
      const raw = { main: mainLine, subs, set, gear, enhance, level, rank: '' };
      if (b.label) {
        // a short value ("Speed 3") can be lost in the whole line: read the name and the digits apart
        await Promise.all(
          ['main', ...SUBS].map(async (k, i) => {
            const cur = i ? raw.subs[i - 1] : raw.main;
            if (P.parseStatLine(cur) || (i && !/[a-z]{3}/i.test(cur))) return;
            const [name, val] = await Promise.all([read(part(b[k], 0, 0.62)), ctx.ocr(ctx.crop(part(b[k], 0.62, 1), { minH: 64 }), { line: true, chars: '0123456789,%' }).then((t) => String(t || ''))]);
            if (i) raw.subs[i - 1] = `${name} ${val}`;
            else raw.main = `${name} ${val}`;
          }),
        );
      }
      raw.rank = raw.gear;
      lastRaw = raw;
      const { item, problems } = P.itemFromReadings(raw);
      if (!item) {
        gate.reset();
        if (b.look) bad = { look: b.look, at: Date.now(), note: `Can't read this item yet (${problems.join(', ')}).` };
        return live.note(`Can't read this item yet (${problems.join(', ')}).`);
      }
      // the level is often under the lock icon: a +15 weapon / helmet's main stat tells it (js/geargrid.js)
      const byMain = window.E7GearGrid && window.E7GearGrid.levelFromMain(item.main, item.enhance);
      if (byMain) item.level = byMain;
      if (b.gameScore) item.gameScore = b.gameScore;
      // the set not read: gear.txt has this exact item (DEVLOG #88)
      const inFile = !item.set && window.E7GearMatch ? window.E7GearMatch.fromFile(item) : null;
      if (inFile && inFile.set) {
        item.set = inFile.set;
        item.setFrom = 'gear.txt';
      }
      const key = P.itemKey(item);
      // the game moved on while this was read (another item clicked, the panel closed): not this card
      if (b.look && live.live() && !same(lookOf(live, b.shot), b.look)) {
        gate.reset();
        prev = null;
        live.soon(150);
        return live.note('Item: the panel changed while it was read');
      }
      // one reading of a still picture with nothing doubtful in it is enough; anything else needs two that agree
      const once = sure && !problems.length;
      if (!once && !gate.peek(key)) {
        again = true;
        live.soon();
      }
      if (once || gate.push(key)) {
        if (once) gate.reset();
        shown = true;
        lastPub = { item, at: Date.now() };
        const pics = b.pic ? { icon: jpg(ctx, b.pic, 120), shot: jpg(ctx, b.shot, 440), from: 'panel' } : null;
        // the design (js/geararts.js) and the item's name, so the design is known on every tile from now on (#79)
        let art = null;
        if (b.pic && window.E7GearArts) {
          const nameText = b.name ? String((await ctx.ocr(masked(ctx, b.name, (r, g, bl) => r > 200 && g > 200 && bl > 200, 160), { lines: true })) || '') : '';
          art = { fp: artFp(ctx, b.pic), name: window.E7GearArts.cleanName(nameText) };
          if (art.name) item.name = art.name;
        }
        const payload = { item, key, problems, rect: b.main, pics, art };
        if (b.look) {
          current = { look: b.look, payload };
          seenPanels.unshift(current);
          if (seenPanels.length > 300) seenPanels.pop();
        }
        live.publish('gear:item', payload);
      }
      live.note(`Item: ${item.rank} ${item.gear} +${item.enhance} · ${item.main.type} ${item.main.value} · ${item.substats.length} substats`);
    },
  });
  window.E7GearItem = { _raw: () => lastRaw, _last: () => lastPub };
})();
