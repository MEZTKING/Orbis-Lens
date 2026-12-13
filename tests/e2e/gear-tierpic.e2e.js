// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh
// DEVLOG #134, Gear page "Set tiers" tab:
//  0) the built-in lists (from the owner's pictures of a video's set tier lists) are there and on; only their on / off is stored
//  1) one switched off and on again; "Make my own copy" makes an ordinary list and switches the built-in one off
//  2) From a picture: the owner's "Who Uses Riposte/Reversal Sets" picture (cameras and chat blacked out): rows, labels
//     (text reader) and heroes (round-icon matcher) shown to check; saved as a new list
//  3) the owner's "New Sets Tier List" picture: rows and heroes read, unsure ones marked; cancelled
//  4) DEVLOG #135: the owner's "New Set Users" picture (Warfare / Pursuit, 84 heroes; a row without a set is skipped)
//  DEVLOG #136: 3) and 4) count how many heroes agree with the owner-checked built-in lists (the official site's icons
//  are matched too)
//  Fine matcher (js/facefine.js; game, skin, official and the bundled epic7db icons): every hero of 3) and 4) is named
//  right and sure.
//  DEVLOG #137: the "Give effect that procs the set" row is in the built-in list as "Triggers it for others" (Pursuit):
//  looked up for Chloe; read from the picture with the set of the rows above it
const __path = require('path');
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  const errs = [];
  const g = require('./reveal')(await ctx.newPage());
  g.on('pageerror', (e) => errs.push(e.message));
  await g.goto(BASE + 'gear.html');
  await g.evaluate(() => localStorage.clear());
  await g.reload();
  await g.waitForTimeout(400);
  await g.click('#gear-tabs [data-gtab="tiers"]');
  // 0)
  const lists = () => g.evaluate(() => [...document.querySelectorAll('#st-lists .st-list')].map((l) => `${l.querySelector('b').textContent}${l.querySelector('.st-builtin') ? ' [built in]' : ''}${l.classList.contains('off') ? ' (off)' : ''}: ${l.querySelector('.st-head .hint').textContent.trim()}`).join(' | '));
  console.log('0) lists:', await lists());
  console.log('0) stored:', await g.evaluate(() => localStorage.getItem('e7-set-tiers')));
  await g.fill('#st-q-hero', 'Fern');
  console.log('0) look up Fern:', await g.evaluate(() => document.querySelector('#st-q-out').textContent.replace(/\s+/g, ' ').trim()));
  await g.fill('#st-q-hero', 'Chloe');
  console.log('0) look up Chloe:', await g.evaluate(() => document.querySelector('#st-q-out').textContent.replace(/\s+/g, ' ').trim()));
  // 1)
  await g.uncheck('[data-st-on="builtin-riposte-reversal-2026-12"]');
  console.log('1) off:', await lists(), '· stored:', await g.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('e7-set-tiers')).builtins)));
  await g.check('[data-st-on="builtin-riposte-reversal-2026-12"]');
  await g.click('[data-st-copy="builtin-new-sets-2026-12"]');
  console.log('1) copy:', await lists());
  console.log('1) stored own lists:', await g.evaluate(() => JSON.parse(localStorage.getItem('e7-set-tiers')).lists.map((l) => `${l.name}: ${l.rows.map((r) => `${r.set} ${r.use} ${r.grade} ${r.heroes.length}`).join(', ')}`).join(' | ')));
  // 2)
  const t0 = Date.now();
  await g.setInputFiles('#st-pic-file', __path.join(__dirname, '..', 'fixtures', 'screens', 'tierlist-riposte-reversal.jpg'));
  await g.waitForSelector('#st-pic-out .stp', { timeout: 300000 });
  const review = () =>
    g.evaluate(() => {
      const top = document.querySelector('.stp-top .hint').textContent.trim();
      const rows = [...document.querySelectorAll('.stp-row')].map((r) => {
        const v = (f) => r.querySelector(`[data-stp-f="${f}"]`).value;
        const hs = [...r.querySelectorAll('.stp-hero')].map((h) => `${h.querySelector('[data-stp-name]').value}${h.classList.contains('unsure') ? '?' : ''}${h.querySelector('[data-stp-use]').checked ? '' : ' (not ticked)'}`);
        return `${v('set') || '(skip)'} ${v('use')} ${v('grade')} [${r.querySelector('.stp-label').title}]: ${hs.join(', ')}`;
      });
      return [top, ...rows].join('\n   ');
    });
  // one line per picture (the check keeps the last 25 lines of each test): per row set · for what · grade, heroes / unsure
  // and how many heroes agree with the owner-checked built-in list of the same picture (row by row, in order)
  const summary = (listId) =>
    g.evaluate((listId) => {
      const want = (E7SetTiers.BUILTIN.find((l) => l.id === listId) || { rows: [] }).rows;
      const codeOf = (n) => (RTASources.allHeroes.find((h) => h.name === n && !/^c0/.test(h.code)) || {}).code;
      let agree = 0;
      let sureWrong = 0;
      let total = 0;
      [...document.querySelectorAll('.stp-row')].forEach((r, ri) => {
        if (!want[ri]) return;
        [...r.querySelectorAll('.stp-hero')].forEach((h, i) => {
          total++;
          const ok = codeOf(h.querySelector('[data-stp-name]').value) === want[ri].heroes[i];
          if (ok) agree++;
          else if (!h.classList.contains('unsure')) sureWrong++;
        });
      });
      const top = document.querySelector('.stp-top .hint').textContent.trim().split(/\(|\. Change/)[0].trim();
      const rows = [...document.querySelectorAll('.stp-row')].map((r) => {
        const v = (f) => r.querySelector(`[data-stp-f="${f}"]`).value;
        const hs = r.querySelectorAll('.stp-hero').length;
        const un = r.querySelectorAll('.stp-hero.unsure').length;
        return `${(v('set') || '(skip)').replace(/Set$/, '')} ${v('use')} ${v('grade')} ${hs}${un ? `/${un}?` : ''}`;
      });
      return `agrees with the checked list: ${agree} of ${total}, sure but wrong: ${sureWrong} · ${top} | ${rows.join(' | ')}`;
    }, listId);
  console.log('2) read in', Date.now() - t0 > 60000 ? 'over a minute' : 'under a minute', '\n  ', await review());
  await g.click('#stp-save');
  console.log('2) saved without a name refused:', await g.evaluate(() => document.querySelector('#stp-name').classList.contains('bad')));
  await g.fill('#stp-name', 'Riposte picture test');
  await g.click('#stp-save');
  console.log('2) saved:', await g.evaluate(() => { const l = JSON.parse(localStorage.getItem('e7-set-tiers')).lists.find((x) => x.name === 'Riposte picture test'); return l.rows.map((r) => `${r.set} ${r.use} ${r.grade} [${r.heroes.join(',')}]`).join(' | '); }), '· panel closed:', await g.evaluate(() => !document.querySelector('#st-pic-out .stp')));
  // 3)
  await g.setInputFiles('#st-pic-file', __path.join(__dirname, '..', 'fixtures', 'screens', 'tierlist-sets-crop.jpg'));
  await g.waitForSelector('#st-pic-out .stp', { timeout: 300000 });
  console.log('3) New Sets picture:', await summary('builtin-new-sets-2026-12'));
  await (await g.$('#st-pic-out')).screenshot({ path: __path.join(__dirname, 'out', 'gear-tierpic.png') });
  await g.click('#stp-cancel');
  // 4)
  await g.setInputFiles('#st-pic-file', __path.join(__dirname, '..', 'fixtures', 'screens', 'tierlist-warfare-pursuit.jpg'));
  await g.waitForSelector('#st-pic-out .stp', { timeout: 300000 });
  console.log('4) New Set Users picture:', await summary('builtin-warfare-pursuit-2026-12'));
  await g.click('#stp-cancel');
  console.log('4) cancelled, lists:', await g.evaluate(() => JSON.parse(localStorage.getItem('e7-set-tiers')).lists.length));
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})();
