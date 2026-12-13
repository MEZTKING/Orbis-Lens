// Browser end-to-end test (Playwright). Run all with: bash tests/e2e/run-all.sh
// DEVLOG #139, Summon page "Selector ticket": which hero to take from a hero selector.
//  1) nothing known: the heroes are listed with "nothing known" and a hint where to get data
//  2) made-up data on this PC (top players' statistics in IndexedDB, RTA matches, arena fights, PvE setups, a note, the
//     roster): ranked best first, every reason with its source; the best pick named
//  3) "Best for" PvE; "imprint full" puts a hero last; removing a hero; everything kept after a reload
//  4) the app bar's groups (PvP / PvE / Both)
//  5) DEVLOG #140: the owner's selector screenshot read with the file button: the 9 whole heroes added
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 950 } });
  const errs = [];
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + 'summon.html');
  await p.evaluate(async () => {
    localStorage.clear();
    await new Promise((r) => { const q = indexedDB.deleteDatabase('e7-records'); q.onsuccess = q.onerror = q.onblocked = r; });
  });
  await p.reload();
  const list = () => p.evaluate(() => [...document.querySelectorAll('.sel-table tbody tr')].map((tr) => `${tr.querySelector('.sel-hero').textContent.trim()} ${tr.children[2].textContent}${tr.classList.contains('sel-full') ? ' (imprint full)' : ''}: ${[...tr.querySelectorAll('.sel-why > div')].map((d) => d.textContent.trim()).join(' / ') || tr.querySelector('.sel-why').textContent.trim()}`));
  // 1)
  for (const n of ['Mercedes', 'Yulha', 'Frieren', 'Briar Witch Iseria']) {
    await p.fill('#sel-hero', n);
    await p.press('#sel-hero', 'Enter');
  }
  await p.fill('#sel-hero', 'Nobody At All');
  await p.click('#sel-add');
  console.log('1) unknown name refused:', await p.evaluate(() => document.querySelector('#sel-hero').classList.contains('bad')));
  console.log('1) nothing known:', await p.textContent('#sel-out p.hint'));
  console.log('  ', (await list()).join(' | '));
  // 2)
  await p.evaluate(async () => {
    const matches = [
      { source: 'auto', myPicks: ['c1131', 'c1005'], result: 'win' },
      { source: 'auto', myPicks: ['c1131'], result: 'loss' },
      { source: 'auto', myPicks: ['c1131', 'c2024'], result: 'win' },
      { source: 'auto', myPicks: ['c1172'], result: 'win', fun: true },
    ];
    localStorage.setItem('rta-helper-v2', JSON.stringify({ matches, matchSources: { auto: { enabled: true } }, notes: { c2024: { tier: 'A' } }, manualOwned: ['c1131', 'c1005', 'c2024'], settings: {} }));
    localStorage.setItem('e7-arena', JSON.stringify({ fights: [{ mine: ['c1005', null, null, null], result: 'win' }] }));
    localStorage.setItem('e7-pve', JSON.stringify({ setups: [{ name: 'Hunt 13', heroes: ['c1005'] }] }));
    await new Promise((res) => {
      const q = indexedDB.open('e7-records', 2);
      q.onupgradeneeded = () => { for (const s of ['battles', 'players', 'kv']) q.result.createObjectStore(s, { keyPath: s === 'battles' ? 'seq' : 'k' }); };
      q.onsuccess = () => {
        const tx = q.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put({ k: 'model', v: { sig: 'test', at: '2026-12-13T10:00:00Z', stats: { meta: { games: 4000 }, heroes: { c1131: { n: 900, pick: 0.21, wr: 0.53, preban: 0.12 }, c2024: { n: 60, pick: 0.015, wr: 0.47, preban: 0 } } } } });
        tx.oncomplete = () => { q.result.close(); res(); };
      };
    });
  });
  await p.reload();
  await p.waitForSelector('.sel-verdict');
  console.log('2) verdict:', (await p.textContent('.sel-verdict')).replace(/\s+/g, ' ').trim());
  console.log('2) from:', (await p.textContent('#sel-out p.hint')).trim());
  for (const l of await list()) console.log('  ', l);
  // 3)
  await p.selectOption('#sel-focus', 'pve');
  console.log('3) for PvE:', (await p.textContent('.sel-verdict')).replace(/\s+/g, ' ').trim(), '·', (await list()).map((l) => l.split(':')[0]).join(' | '));
  await p.check('[data-sel="c1005"] [data-sel-full]');
  await p.click('[data-sel="c1172"] [data-sel-del]');
  console.log('3) imprint full + removed:', (await list()).map((l) => l.split(':')[0]).join(' | '));
  await p.reload();
  await p.waitForSelector('.sel-table');
  console.log('3) after a reload:', (await list()).map((l) => l.split(':')[0]).join(' | '), '· stored:', await p.evaluate(() => localStorage.getItem('e7-selector')));
  // 5) DEVLOG #140: the owner's screenshot of a "Special 5★ Covenant Hero Selector", read from the file button
  await p.click('#sel-clear');
  await p.setInputFiles('#sel-pic-file', require('path').join(__dirname, '..', 'fixtures', 'screens', 'selector-covenant-phone.jpg'));
  await p.waitForFunction(() => /Read \d+ hero/.test((document.querySelector('#sel-pic-out') || {}).textContent || ''), null, { timeout: 180000 });
  console.log('5) screenshot:', (await p.textContent('#sel-pic-out')).replace(/\s+/g, ' ').trim());
  console.log('5) list:', (await list()).map((l) => l.split(':')[0].replace(/ [-\d.]+$/, '')).join(' | '));
  // 4)
  console.log('4) app bar:', await p.evaluate(() => [...document.querySelectorAll('.modules .modgroup')].map((g) => `${g.querySelector('.modgroup-k').textContent}: ${[...g.querySelectorAll('a')].map((a) => a.textContent + (a.classList.contains('active') ? '*' : '')).join(', ')}`).join(' | ')));
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})();
