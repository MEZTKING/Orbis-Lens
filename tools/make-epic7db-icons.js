#!/usr/bin/env node
/*
 * Builds js/sources/epic7db-icons.js: the hero icons of epic7db.com that LOOK DIFFERENT from the game's and the
 * official site's icons of the same hero, as 32×32 pictures for the fine icon matcher (js/facefine.js).
 *
 * Why: tier lists are often made from epic7db.com's icons. Most are the same picture as the game's or the official
 * site's; a few dozen are cut differently, mirrored or another drawing (on the owner's tier-list pictures: Chloe,
 * Silver Blade Aramintha), and no template matched those. The site sends no CORS header, so a page cannot read its
 * pictures; that is why the differing ones are kept in the repository (small: 32×32, a few dozen heroes).
 *
 * How: for every playable hero https://epic7db.com/images/heroes/<name as a slug>.webp is fetched (one request per
 * hero, nothing else is sent), shrunk with the app's own code and matched against that hero's other icons with
 * js/facefine.js. Kept when the best score is under KEEP (or the hero has no other icon).
 *
 *   node tools/make-epic7db-icons.js            (needs Playwright with Chromium and the internet; takes a few minutes)
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'js/sources/epic7db-icons.js');
const KEEP = 0.97;
const slug = (name) => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

(async () => {
  // the app's pages need http (IndexedDB, script loading): a small static server for the repository folder
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const ctx = await b.newContext();
  const page = await ctx.newPage();
  const getter = await ctx.newPage();
  await page.goto(base + 'gear.html');
  await page.evaluate(async () => {
    const load = (s) => new Promise((r, j) => { const e = document.createElement('script'); e.src = s; e.onload = r; e.onerror = j; document.head.appendChild(e); });
    for (const s of ['js/faces.js', 'js/facefine.js', 'js/sources/wide-portraits.js', 'js/vision/icons.js']) if (![...document.scripts].some((x) => x.getAttribute('src') === s)) await load(s);
    await window.E7Icons.loadFine();
  });
  const heroes = await page.evaluate(() => window.RTASources.allHeroes.filter((h) => !/^c0/.test(h.code)).map((h) => ({ code: h.code, name: h.name })));
  const icons = {};
  const kept = [];
  const missing = [];
  let same = 0;
  for (const h of heroes) {
    let body = null;
    for (let tries = 0; tries < 3 && !body; tries++) {
      try {
        const r = await getter.goto(`https://epic7db.com/images/heroes/${slug(h.name)}.webp`);
        if (r && r.status() === 404) break;
        if (r && r.ok()) body = await r.body();
      } catch (_) { /* again */ }
    }
    if (!body) {
      missing.push(h.name);
      continue;
    }
    const got = await page.evaluate(async ({ code, b64 }) => {
      const FF = window.E7FaceFine;
      const im = new Image();
      im.src = 'data:image/webp;base64,' + b64;
      await im.decode();
      const px = FF.thumbOf(im);
      // the icon in the middle of a black picture, as it would stand on a tier list
      const S = 224;
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const x = c.getContext('2d');
      x.fillStyle = '#000';
      x.fillRect(0, 0, S, S);
      x.imageSmoothingQuality = 'high';
      x.drawImage(im, S / 4, S / 4, S / 2, S / 2);
      const own = window.E7Icons.fine().filter((t) => t.code === code && t.source !== 'epic7db');
      const r = own.length ? FF.match(FF.patchOf(c, { x: S / 4, y: S / 4, w: S / 2, h: S / 2 }), own) : null;
      let bin = '';
      for (let i = 0; i < px.length; i += 4) bin += String.fromCharCode(px[i], px[i + 1], px[i + 2]);
      return { score: r && r.best ? r.best.score : 0, rgb: btoa(bin) };
    }, { code: h.code, b64: body.toString('base64') });
    if (got.score < KEEP) {
      icons[h.code] = got.rgb;
      kept.push(`${h.name} ${got.score.toFixed(2)}`);
    } else same++;
    await new Promise((r) => setTimeout(r, 120));
  }
  await b.close();
  server.close();
  const data = { source: 'epic7db.com', url: 'https://epic7db.com/images/heroes/<name>.webp', checkedAt: new Date().toISOString().slice(0, 10), size: 32, keepUnder: KEEP, icons };
  const text = `/* AUTO-GENERATED by tools/make-epic7db-icons.js: the hero icons of epic7db.com that look different from the game's and the
 * official site's icons of the same hero (best match under ${KEEP}), as 32×32 RGB pictures (base64), for js/facefine.js.
 * ${Object.keys(icons).length} of ${heroes.length - missing.length} heroes; the others are the same picture. Source label: 'epic7db'.
 */
(function (root) {
  const data = ${JSON.stringify(data)};
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
  else (root.RTASources = root.RTASources || {}).epic7dbIcons = data;
})(typeof window !== 'undefined' ? window : globalThis);
`;
  fs.writeFileSync(OUT, text);
  console.log(`kept ${kept.length} (same picture: ${same}, not on the site: ${missing.length})`);
  console.log('kept:', kept.join(' · '));
  console.log('not on the site:', missing.join(' · '));
})();
