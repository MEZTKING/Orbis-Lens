// The app icon (DEVLOG #150): the files in the repository are what tools/make-icon.js draws, and Windows gets every size.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { iconSVG, ico } = require('../tools/make-icon.js');
const ROOT = path.join(__dirname, '..');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];

test('the page icon is the tool\'s plain drawing: a vector picture without a bitmap in it', () => {
  const svg = fs.readFileSync(path.join(ROOT, 'icon.svg'), 'utf8');
  assert.equal(svg, iconSVG({ small: true }).replace(/\n+/g, '').replace(/<!--.*?-->/g, '') + '\n');
  assert.ok(svg.startsWith('<svg') && svg.includes("viewBox='0 0 1024 1024'"));
  assert.ok(!svg.includes('<image') && !svg.includes('NaN') && svg.length < 6000);
  // the full drawing has the sky picture, the stars and the fine rings; the plain one does not
  const full = iconSVG({ sky: 'data:image/png;base64,AAAA' });
  assert.ok(full.includes('<image') && !full.includes('NaN'));
  assert.ok(full.length > iconSVG({ sky: 'data:image/png;base64,AAAA', small: true }).length);
});

test('the Windows icon holds every size from 16 to 256 as PNG pictures, the big picture is 512', () => {
  const b = fs.readFileSync(path.join(ROOT, 'desktop', 'build', 'icon.ico'));
  assert.deepEqual([b.readUInt16LE(0), b.readUInt16LE(2)], [0, 1]);
  const n = b.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < n; i++) {
    const o = 6 + 16 * i;
    const size = b.readUInt8(o) || 256;
    const len = b.readUInt32LE(o + 8);
    const at = b.readUInt32LE(o + 12);
    const png = b.subarray(at, at + len);
    assert.ok(png.subarray(0, 8).equals(PNG), `size ${size} is a PNG`);
    assert.deepEqual(pngSize(png), [size, size]);
    sizes.push(size);
  }
  assert.deepEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
  const big = fs.readFileSync(path.join(ROOT, 'desktop', 'build', 'icon.png'));
  assert.ok(big.subarray(0, 8).equals(PNG));
  assert.deepEqual(pngSize(big), [512, 512]);
  // the build is told to use them, and the window icon is packed
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'));
  assert.equal(pkg.build.win.icon, 'build/icon.ico');
  assert.ok(pkg.build.files.includes('build/icon.png'));
});

test('ico(): the directory points at each picture', () => {
  const a = Buffer.from('first'), c = Buffer.from('second!');
  const b = ico([{ size: 16, png: a }, { size: 256, png: c }]);
  assert.equal(b.length, 6 + 32 + a.length + c.length);
  assert.deepEqual([b.readUInt8(6), b.readUInt8(22)], [16, 0]); // (256 is written as 0)
  assert.equal(b.subarray(b.readUInt32LE(6 + 12), b.readUInt32LE(6 + 12) + b.readUInt32LE(6 + 8)).toString(), 'first');
  assert.equal(b.subarray(b.readUInt32LE(22 + 12)).toString(), 'second!');
});
