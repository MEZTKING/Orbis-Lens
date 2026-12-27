// Browser end-to-end test for Epic7Coach-inspired features (Library, Gear Lab, Homework, RTA Picker).
const __path = require('path');
const __fs = require('fs');
const OUT = process.env.E7_OUT || __path.join(__dirname, 'out');
__fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.E7_BASE || 'http://localhost:8766/';
const { chromium } = require('playwright');

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));

  // 1. Library page: Hero Library (role borders, skill-effect search, build comparison), Artifacts, Tier List
  await p.goto(BASE + 'library.html');
  await p.waitForSelector('.lh-card');
  const totalHeroes = await p.locator('.lh-card').count();
  const dualHeroes = await p.locator('.lh-card.dual').count();
  await p.fill('#lh-q', 'revive');
  const revivers = await p.locator('.lh-card').count();
  await p.fill('#lh-q', 'Arbiter Vildred');
  await p.click('.lh-card >> nth=0');
  const compareOpen = await p.isVisible('#lh-compare');
  const compareTitle = await p.textContent('#lh-compare h3');
  console.log('library heroes:', totalHeroes > 300, 'dual:', dualHeroes > 0, 'revive search:', revivers > 0, 'compare:', compareOpen, compareTitle);

  await p.click('#lib-tabs [data-ltab="artifacts"]');
  await p.waitForSelector('.la-card');
  const artCount = await p.locator('.la-card').count();
  await p.fill('#la-q', 'Tagehel');
  const tagCount = await p.locator('.la-card').count();
  console.log('library artifacts:', artCount > 50, 'Tagehel match:', tagCount >= 1);

  await p.click('#lib-tabs [data-ltab="tiers"]');
  await p.waitForSelector('.lt-row');
  const tierRows = await p.locator('.lt-row').count();
  console.log('library tier rows:', tierRows);

  // Mobile hscroll check on library.html
  const m = await ctx.newPage();
  await m.setViewportSize({ width: 390, height: 844 });
  await m.goto(BASE + 'library.html');
  console.log('mobile library hscroll:', await m.evaluate(() => document.documentElement.scrollWidth > innerWidth));

  // 2. Gear page: Epic7Coach.json import + Enhance Assist + Owner Finder + Farming Priorities + Auto-gear max speed
  await p.goto(BASE + 'gear.html');
  const coachJson = JSON.stringify({
    source: 'Epic7CoachTool/1.0.8',
    heroes: [{ code: 'c2007', unit_id: '77', stars: 6, awaken: 6, imprint_grade: 5, artifact: { code: 'efa01', level: 30, att: 21, max_hp: 416 } }],
    items: [
      { id: 'c1', gear: 'Weapon', set: 'DestructionSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'Attack', value: 500 }, substats: [{ type: 'Speed', value: 12 }, { type: 'AttackPercent', value: 18 }, { type: 'CriticalHitChancePercent', value: 10 }, { type: 'CriticalHitDamagePercent', value: 18 }], equipped_unit_id: '77' },
      { id: 'c2', gear: 'Helmet', set: 'DestructionSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'Health', value: 2700 }, substats: [{ type: 'Speed', value: 10 }, { type: 'AttackPercent', value: 15 }, { type: 'CriticalHitChancePercent', value: 12 }, { type: 'CriticalHitDamagePercent', value: 15 }], equipped_unit_id: '77' },
      { id: 'c3', gear: 'Armor', set: 'DestructionSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'Defense', value: 300 }, substats: [{ type: 'Speed', value: 10 }, { type: 'CriticalHitChancePercent', value: 12 }, { type: 'CriticalHitDamagePercent', value: 18 }], equipped_unit_id: '77' },
      { id: 'c4', gear: 'Necklace', set: 'DestructionSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'CriticalHitDamagePercent', value: 65 }, substats: [{ type: 'Speed', value: 10 }, { type: 'AttackPercent', value: 16 }, { type: 'CriticalHitChancePercent', value: 12 }], equipped_unit_id: '77' },
      { id: 'c5', gear: 'Ring', set: 'TorrentSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'AttackPercent', value: 60 }, substats: [{ type: 'Speed', value: 10 }, { type: 'CriticalHitChancePercent', value: 12 }, { type: 'CriticalHitDamagePercent', value: 18 }], equipped_unit_id: '77' },
      { id: 'c6', gear: 'Boots', set: 'TorrentSet', rank: 'Epic', level: 85, enhance: 15, main: { type: 'Speed', value: 45 }, substats: [{ type: 'AttackPercent', value: 18 }, { type: 'CriticalHitChancePercent', value: 10 }, { type: 'CriticalHitDamagePercent', value: 15 }], equipped_unit_id: '77' },
    ],
    storageItems: [
      { id: 'cs1', gear: 'Weapon', set: 'SpeedSet', rank: 'Epic', level: 85, enhance: 6, main: { type: 'Attack', value: 260 }, substats: [{ type: 'Speed', value: 7 }, { type: 'AttackPercent', value: 8 }, { type: 'CriticalHitChancePercent', value: 5 }, { type: 'CriticalHitDamagePercent', value: 12 }] },
    ],
  });
  const tmpFile = __path.join(OUT, 'coach-sample.json');
  __fs.writeFileSync(tmpFile, coachJson);
  await p.click('#gear-tabs [data-gtab="setup"]');
  await p.setInputFiles('#gs-file', tmpFile);
  await p.waitForSelector('.gtile');
  await p.click('#gear-tabs [data-gtab="setup"]');
  const kind = await p.textContent('#gs-kind');
  const cov = await p.textContent('#gs-cov');
  console.log('coach import:', kind, '|', cov);

  // Check Upgrades tab: Farming Priorities + Enhance Assist / Owner Finder
  await p.click('#gear-tabs [data-gtab="upgrades"]');
  const farmText = await p.textContent('#farm-out');
  await p.selectOption('#b-gear', 'Weapon');
  await p.selectOption('#b-set', 'DestructionSet');
  await p.fill('#b-enh', '6');
  await p.selectOption('[data-sub="1"]', 'AttackPercent'); await p.fill('[data-subv="1"]', '8');
  await p.selectOption('[data-sub="2"]', 'Speed'); await p.fill('[data-subv="2"]', '7');
  await p.selectOption('[data-sub="3"]', 'CriticalHitChancePercent'); await p.fill('[data-subv="3"]', '5');
  await p.selectOption('[data-sub="4"]', 'CriticalHitDamagePercent'); await p.fill('[data-subv="4"]', '12');
  await p.click('#b-check');
  const bOut = await p.textContent('#b-out');
  console.log('farming has sets:', /Destruction|Torrent/.test(farmText), '| enhance assist:', /Enhance Assist:/.test(bOut), '| owner finder:', /Gear Owner Finder/.test(bOut));

  // 3. Home page: Homework checklist ticking & timer
  await p.goto(BASE + 'index.html');
  const hwTimer = await p.textContent('#hw-timer');
  const hwBefore = await p.textContent('#hw-count');
  await p.click('#hw-list input[type="checkbox"] >> nth=0');
  const hwAfter = await p.textContent('#hw-count');
  console.log('homework:', /reset in/.test(hwTimer), '| changed:', hwBefore !== hwAfter);

  // 4. RTA page: skill-effect search + hover tooltip toggle
  await p.goto(BASE + 'rta.html');
  await p.fill('#hero-search', 'revive');
  const rtaRev = await p.locator('#hero-grid .hero-btn').count();
  await p.check('#filter-tips');
  await p.hover('#hero-grid .hero-btn >> nth=0');
  const tipVisible = await p.isVisible('#draft-tip');
  console.log('rta effect search:', rtaRev > 0, '| hover tooltip:', tipVisible);

  console.log('errors:', errs);
  await b.close();
})();
