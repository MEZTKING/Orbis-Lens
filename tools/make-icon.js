#!/usr/bin/env node
/*
 * Draws the Orbis Lens app icon (DEVLOG #150): the brand sign of js/theme.js (a lens with an orbit around it) in gold on
 * the app's night sky, the sky from the same procedural nebula and stars as the pages. Original art, no game art.
 *
 *   node tools/make-icon.js        (needs Playwright's Chromium, as the browser tests do)
 *
 * Writes:
 *   icon.svg                  the page icon (vector, no bitmap)
 *   desktop/build/icon.png    512 x 512 (electron-builder: Linux / macOS, and the window icon)
 *   desktop/build/icon.ico    16, 24, 32, 48, 64, 128, 256 (Windows: the program, the installer, the taskbar)
 * Sizes up to 32 use a plainer drawing (no fine rings, a bigger star), so the sign still reads in the taskbar.
 */
const fs = require('fs');
const path = require('path');
const T = require('../js/theme.js');
const ROOT = path.join(__dirname, '..');
const GOLD = '#d9b25c', GOLD_HI = '#fbe7ae', GOLD_LO = '#8f6a2a';
const f = (x) => Math.round(x * 10) / 10;

/** The icon as SVG (viewBox 0 0 1024 1024). sky: a data URL of the nebula, or '' for a plain gradient; small: plainer. */
function iconSVG({ sky = '', small = false } = {}) {
  const stars = T.starField('orbis-icon', 1024, 1024, small ? 0 : 46)
    .map((s) => `<circle cx='${f(s.x)}' cy='${f(s.y)}' r='${f(1.8 + s.size * 1.7)}' fill='#fff' fill-opacity='${f(0.3 + s.size * 0.2)}'/>`).join('');
  const sparkle = (x, y, r, o) => `<path d='${T.starPath(x, y, r, r * 0.22, 4, 0)}' fill='${GOLD_HI}' fill-opacity='${o}'/>`;
  const R = small ? 300 : 268; // the lens
  const ring = small ? 86 : 54;
  return `<svg xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink' viewBox='0 0 1024 1024' width='1024' height='1024'>
<defs>
<linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${GOLD_HI}'/><stop offset='.5' stop-color='${GOLD}'/><stop offset='1' stop-color='${GOLD_LO}'/></linearGradient>
<linearGradient id='g2' x1='0' y1='1' x2='1' y2='0'><stop offset='0' stop-color='${GOLD_LO}'/><stop offset='.55' stop-color='${GOLD}'/><stop offset='1' stop-color='${GOLD_HI}'/></linearGradient>
<radialGradient id='bg' cx='.5' cy='.36' r='.8'><stop offset='0' stop-color='#27337a'/><stop offset='.55' stop-color='#121a48'/><stop offset='1' stop-color='#070a1c'/></radialGradient>
<radialGradient id='glass' cx='.38' cy='.3' r='.85'><stop offset='0' stop-color='#3b4aa8'/><stop offset='.45' stop-color='#172058'/><stop offset='1' stop-color='#080c24'/></radialGradient>
<radialGradient id='glow' cx='.5' cy='.5' r='.5'><stop offset='0' stop-color='${GOLD_HI}' stop-opacity='.55'/><stop offset='.5' stop-color='${GOLD}' stop-opacity='.16'/><stop offset='1' stop-color='${GOLD}' stop-opacity='0'/></radialGradient>
<clipPath id='tile'><rect x='32' y='32' width='960' height='960' rx='212'/></clipPath>
<clipPath id='front'><rect x='0' y='512' width='1024' height='512' transform='rotate(-24 512 512)'/></clipPath>
<clipPath id='lens'><circle cx='512' cy='512' r='${R - ring / 2}'/></clipPath>
</defs>
<g clip-path='url(#tile)'>
<rect width='1024' height='1024' fill='url(#bg)'/>
${sky ? `<image href='${sky}' xlink:href='${sky}' width='1024' height='1024' preserveAspectRatio='none' opacity='.9'/>` : ''}
${stars}
<circle cx='512' cy='512' r='470' fill='url(#glow)'/>
</g>
<rect x='32' y='32' width='960' height='960' rx='212' fill='none' stroke='url(#g)' stroke-width='${small ? 44 : 20}'/>
${small ? '' : `<rect x='62' y='62' width='900' height='900' rx='184' fill='none' stroke='${GOLD}' stroke-opacity='.35' stroke-width='5'/>`}
<!-- the orbit, behind the lens -->
<ellipse cx='512' cy='512' rx='${small ? 440 : 428}' ry='${small ? 150 : 148}' transform='rotate(-24 512 512)' fill='none' stroke='url(#g2)' stroke-width='${small ? 44 : 20}'/>
<!-- the lens -->
<circle cx='512' cy='512' r='${R}' fill='url(#glass)'/>
<g clip-path='url(#lens)'>
<ellipse cx='420' cy='380' rx='220' ry='120' transform='rotate(-32 420 380)' fill='#9fb4ff' fill-opacity='.16'/>
<path d='M300 620 A 240 240 0 0 0 700 690' fill='none' stroke='#9fb4ff' stroke-opacity='.18' stroke-width='18' stroke-linecap='round'/>
</g>
<circle cx='512' cy='512' r='${R}' fill='none' stroke='url(#g)' stroke-width='${ring}'/>
${small ? '' : `<circle cx='512' cy='512' r='${R + ring / 2 + 2}' fill='none' stroke='#05071a' stroke-opacity='.55' stroke-width='5'/><circle cx='512' cy='512' r='${R - ring / 2 - 16}' fill='none' stroke='${GOLD}' stroke-opacity='.55' stroke-width='5'/>`}
<!-- the star in the glass -->
<path d='${T.starPath(512, 512, small ? 205 : 176, small ? 58 : 44, 4, 0)}' fill='url(#g)'/>
${small ? '' : `<path d='${T.starPath(512, 512, 84, 22, 4, Math.PI / 4)}' fill='${GOLD_HI}' fill-opacity='.85'/><circle cx='512' cy='512' r='20' fill='#fff' fill-opacity='.9'/>`}
<!-- the orbit again, in front of the lens (the near half) -->
<g clip-path='url(#front)'><ellipse cx='512' cy='512' rx='${small ? 440 : 428}' ry='${small ? 150 : 148}' transform='rotate(-24 512 512)' fill='none' stroke='url(#g2)' stroke-width='${small ? 44 : 20}'/></g>
<!-- the moon on the orbit -->
<circle cx='${small ? 896 : 890}' cy='${small ? 318 : 322}' r='${small ? 62 : 40}' fill='${GOLD_HI}' stroke='${GOLD_LO}' stroke-width='${small ? 10 : 6}'/>
${small ? '' : sparkle(236, 250, 46, 0.9) + sparkle(798, 812, 30, 0.7) + sparkle(180, 742, 20, 0.6)}
</svg>`;
}

/** An .ico of PNG pictures: [{ size, png: Buffer }] */
function ico(pics) {
  const head = Buffer.alloc(6 + 16 * pics.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pics.length, 4);
  let at = head.length;
  pics.forEach((p, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(p.size >= 256 ? 0 : p.size, o);
    head.writeUInt8(p.size >= 256 ? 0 : p.size, o + 1);
    head.writeUInt8(0, o + 2);
    head.writeUInt8(0, o + 3);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(p.png.length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += p.png.length;
  });
  return Buffer.concat([head, ...pics.map((p) => p.png)]);
}

async function main() {
  const { chromium } = require('playwright');
  const b = await chromium.launch();
  const page = await b.newPage();
  // the sky: the pages' nebula, as a picture
  const neb = T.nebula(256, 256, 'orbis-icon');
  const sky = await page.evaluate(async (bytes) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes), 256, 256), 0, 0);
    return c.toDataURL('image/png');
  }, Array.from(neb));
  const render = (svg, size) =>
    page.evaluate(async ([svg, size]) => {
      const im = new Image();
      await new Promise((res, rej) => { im.onload = res; im.onerror = () => rej(new Error('the icon did not draw')); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
      // big first, then halved step by step: sharper small sizes than one big jump
      let c = document.createElement('canvas');
      let s = 1024;
      while (s / 2 >= size * 2) s /= 2;
      s = Math.max(s, size);
      c.width = c.height = s;
      let x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(im, 0, 0, s, s);
      while (s > size) {
        const n = Math.max(size, s / 2);
        const d = document.createElement('canvas');
        d.width = d.height = n;
        x = d.getContext('2d');
        x.imageSmoothingQuality = 'high';
        x.drawImage(c, 0, 0, n, n);
        c = d;
        s = n;
      }
      return c.toDataURL('image/png').split(',')[1];
    }, [svg, size]).then((b64) => Buffer.from(b64, 'base64'));
  const full = iconSVG({ sky });
  const plain = iconSVG({ sky, small: true });
  const out = path.join(ROOT, 'desktop', 'build');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'icon.png'), await render(full, 512));
  const pics = [];
  for (const size of [16, 24, 32, 48, 64, 128, 256]) pics.push({ size, png: await render(size <= 32 ? plain : full, size) });
  fs.writeFileSync(path.join(out, 'icon.ico'), ico(pics));
  // the page icon: vector only (no sky picture), the plainer drawing (it is shown at 16 to 32)
  fs.writeFileSync(path.join(ROOT, 'icon.svg'), iconSVG({ small: true }).replace(/\n+/g, '').replace(/<!--.*?-->/g, '') + '\n');
  await b.close();
  console.log('icon.svg, desktop/build/icon.png (512), desktop/build/icon.ico (' + pics.map((p) => p.size).join(', ') + ')');
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { iconSVG, ico };
