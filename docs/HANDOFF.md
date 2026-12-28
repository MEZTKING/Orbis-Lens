# Handoff — how Orbis Lens works, for whoever continues it

> **Name (DEVLOG #81):** the app is called **Orbis Lens** (before: Epic 7 Engine). The desktop build still has `productName`
> "Epic 7 Engine", `appId` `app.epic7engine.desktop` and the package name `epic7-engine-desktop` ON PURPOSE: they set the
> data folder (%APPDATA%\\Epic 7 Engine), the install folder and the update channel. Shortcuts / Apps list say Orbis Lens
> (`nsis.shortcutName`, `uninstallDisplayName`); the installed .exe file keeps its old name.

Read this first, then `CLAUDE.md` (rules), `DEVLOG.md` (history, newest first), `docs/SOURCES.md` (every outside
source and where it's used), `docs/ROADMAP.md` (later plans) and, for anything about top players' games,
`docs/E7DAT_NOTES.md`.

## 0. Where things stand (end of DEVLOG #73, 2026-11-18) — read this before touching anything

**The owner** plays the Steam PC client on Windows (game window maximized, 2560×1392, not 16:9), is not a
programmer, wants everything automatic, and tests by installing the Windows build and sending screenshots. Write to
them in plain words; say what was tested and what was not.

**How work reaches the owner.** There is ONE branch, `ccr-2c9db930-kqvr1r` (it is the repository's default branch;
there is no `main`). Every push that touches the app builds a Windows release (`.github/workflows/desktop-build.yml`,
version `0.1.<run number>`) and the installed app offers it at its next start. So: **never push broken app code**,
run the suites first (§6), and one DEVLOG entry per commit.

**What exists and how far it is verified**

| Area | State | Verified on the owner's PC? |
|---|---|---|
| Desktop app, overlay on the game, updater | Works | Overlay shown over the game (screenshot, #35–#37). Update dialogs: not seen |
| Official record site: find me, import my matches, top-player update | Works | **Yes** (screenshots #46, #49: 97 games imported, 400 players, 33,953 games) |
| Top-player model (win rate, pick policy, bans, pre-bans, turn order), statistics tab, team plans | Works on real games here | Model fitted on their PC (58% on 6,006 unseen games). Statistics tab / plans / turn order: **not yet looked at by the owner** |
| Seasons (History → Seasons, statistics per season) | Works in tests | No |
| RTA draft read from the screen without calibration | **Whole real match since #63** (owner's pictures, 2000×1070): pre-bans 4/4, picks 10/10, both bans, first pick, opponent's name from the battle, guildmate → for fun | Before #63 on the owner's PC: heroes 10/10, 6/10, 0/10, pre-bans never. #63 itself not yet seen on their PC |
| Guild War: overview → war starts by itself, fortress maps (names in any writing), enemy defense / stronghold screen (name + 6/6), standby page, changed defenses, "working…" card | Works on the owner's real screenshots | Auto-war seen working (#46). Names in a running war were wrong on their PC before #55 / #56; **not yet confirmed fixed there**. Standby / reminder / beaten marking: not yet |
| Gear Sorter, screen gear reader | **Built-in item panel since #74** (owner's 2000×1070 inventory pictures: 7/7 items exact); verdict + whom it suits on the overlay. **Full format (#77):** a whole screen at once, 32/32 tiles exact on two pictures | Not yet seen on their PC |
| Guild sharing through Firebase | Built; local mode tested | No real Firebase project connected |

**Waiting on the owner (ask for these; they unblock the most):**
1. **A diagnostic report after a few RTA matches with #63** (pre-bans, bans, opponent name, "for fun"); pictures
   of MY turn with a hero hovered (shown on my card) before Confirm are still missing (the owner's match had only the opponent's turn).
   Whether DeepSeek may be used inside the app for unsure names (DEVLOG #63, Open).
2. Guild War, **as files** (a picture sent while a reply is still being written reaches the session only as a
   picture, not as a file, and cannot become a fixture: ask for it again in a normal message):
   - the END of a Guild War fight (the Victory / Defeat screen after each round) and round 2 of a fight
   - a map with a note bubble (megaphone) on a badge, whole screen, and the window that opens when a note is
     WRITTEN
   - a right-hand fortress map during a war (the list of fixed places has only one map of it)
   - a result window titled "Attack Draw", and one where a single ROUND is a draw (open a row with crossed swords in front on a member's Season
     Log, or a shield row on an enemy's), one with a Draw, one with a round won and a round lost
   - the screen right after a war ends; an enemy map with at least one beaten defender; a map with Korean names
   (Received as files 2026-11-16: guild hall, VS screen, overview of a running war, maps of a Japanese guild, the
   check-in windows, an enemy stronghold screen, two "Successful Attack" and one "Failed Defense" window, a
   member's tower page, our own map, the Offense Team screen, two moments of a fight, a note window → DEVLOG
   #55–#58.)
3. A report of how #46–#59 behave on their PC: first the names on a map, the "working…" card and the battle
   results logged by themselves (#56, #57); then the standby banner, reminder notification, statistics tab, team
   plans, "you move first in about X%".
4. "Copy report for Claude" (RTA → Auto, Live, Gear, Guild War, or the Developer menu) whenever something misbehaves.

**Good next steps without the owner** (details in `docs/ROADMAP.md`): team plans and standby note on the in-game
overlay; similar-team records from E7DaT (the ban forecast is done, #127); the correction of turn order from my own
matches; moving the old RTA reader (`js/auto.js`) into
`js/vision/readers/`.

**Things that bite**
- `window.prompt()` throws in Electron → use `E7Ask` (`js/ask.js`); `tests/no-prompt.test.js` guards it.
- A new file in `desktop/` that `main.js` requires must be listed in `desktop/package.json` `build.files`, or the
  installed app does not start (`tests/desktop.test.js` guards it).
- Any element with `data-hero` opens the app's hero card on click; use another attribute for own click targets.
- Displayed portraits are plain `<img>`; pixel reading uses `PORTRAIT_URL_CORS` (mixing both on one URL breaks loading).
- A reader that takes more than a moment says so: `ctx.busy(text)` / `ctx.done(text, { ask })` (the card on the game,
  DEVLOG #56). Do not call `busy` from a reader that runs on every screen.
- A saved Guild War defense is "as last seen": players change them at any time. Never attribute an attack to the
  target's current team; use `attack.defense` (`GW.defenseOf`).
- `E7Bus.publish` payloads may hold small pictures (`pic` of a name): keep them small (JPEG, 40 px high).
- The repository is public: screenshots and fixtures must not show real player or guild names (replace them), and
  collected games (`tools/dev/out/`) are never committed.
- The record site's lookups are undocumented and were approved by the owner on 2026-11-14 (DEVLOG #44). Keep the
  0.35 s spacing and never send names (only player numbers). A cloud session's safety check may refuse the first
  outside request until the owner says yes again; do not work around a refusal.
- Commits: session's default no-reply identity; no model names, no personal details anywhere in the repository.

## 1. What it is

**Orbis Lens** is a fan-made Epic Seven toolkit (the owner's name for it; not "RTA Engine"). Since DEVLOG #37 it is
a **desktop app** (Electron, `desktop/`) that shows the static pages of this repository (no build step for the
pages) and puts an overlay on top of the game. The web (GitHub Pages) only hosts the Guild War page for guildmates.

| Page | Module | Main files |
|---|---|---|
| `index.html` | Home (module picker + status per module + Homework checklist #155) | `js/home.js`, `js/homework.js` |
| `rta.html` | RTA helper (tabs: Draft, Auto, Speed + Speed Solver #156, Heroes, Teams, Players, History, **Top players**, Data) | `js/app.js` (UI + storage), `js/dmgcalc.js` (Speed Solver), `js/auto.js` (old screen reader, follows the watcher), `js/records-app.js` (official record site), `js/topstats-ui.js` (statistics tab), `js/pip.js` (mini window) |
| `summon.html` | Summon simulator (#133): the summons with their rates (yours over the built-in ones), pity, today's pools, a planner (chance with what you have); **Selector ticket** card (#139): which hero to take from a hero selector; heroes typed or read from screenshots (#140: button, paste, drop; sure ones added, unsure ones shown to check) | `js/summon.js` (pure), `js/summon-app.js`, `js/selector.js` (pure), `js/selector-app.js` |
| `cards.html` | Cards (#154): E7gear's **Profile Card Gallery** (`e7gear.github.io/e7-profilecard`) shown in a walled-off frame (`sandbox`, no referrer) only after "Show the gallery" (or with "each time" ticked), and E7gear's **card program** ("Profile Card Auto-Placer", a separate Windows program that places a card's shapes in the game by itself): Download (pinned ZIP) / Start / My cards folder / Remove, locked until the risk is ticked. Orbis Lens' own code sends nothing to the game here | `js/profilecard.js` (pure), `js/cards-app.js`, `desktop/profilecard.js` |
| `library.html` | Library (#155, #156): **Hero Library** (color-coded & dual-role borders, skill-effect search, side-by-side build comparison, direct E7 Codex hero links), **Artifact Library** (inline effects toggle, identical-effect grouping, hero users), customizable **Hero Tier List** (drag/click move, custom tiers, PNG export), and **Models & Art** opt-in sandboxed E7 Codex viewer | `js/library.js` (pure), `js/exttools.js` (pure), `js/library-app.js` |
| `pve.html` | PvE (#124, #156): own setups per content / stage, runs logged, "can I field it" from the RTA store's roster and speeds (read only), **Labyrinth Camping Morale Optimizer** (built-in PvE set + on-demand CeciliaBot `CampingData.json` + opt-in simulator frame), Artena's Idle Forge helper, and risk-gated **Epic7 Assist Bot (EAB v1.9.2)** launcher | `js/pve.js` (pure), `js/morale.js` (pure), `js/exttools.js` (pure), `js/pve-app.js`, `desktop/profilecard.js` |
| `gear.html` | Gear Sorter + Gear Lab + screen gear reader; tabs since #117 (`.gtab[data-gtab]`: items / heroes / upgrades / tiers (#132) / setup, `GearApp.showTab`, remembered in `localStorage['e7-gear-tab']`; since #142 the Upgrades tab's lists are drawn only while it shows (`upStale` / `renderUpTab`) and a clean-up group's rows when the group is opened (`clFill`): a test that reads them opens the tab first); since #155 Enhance Assist, Gear Owner Finder, Farming Priorities, speed-tuning max cap, and Epic7Coach Tool support; since #156 Skill Damage Calculator & Graph, Hero Roll-Budget Planner, Build Score & 1-Mod-Gem optimizer, Gear Evaluator v2.1 (`SELL E` scarcity, Reset Stone, Stat Check), Bulk 16-Piece Evaluator, and Fribbels JSON export + risk-gated E7 Gear Planner v3.10; since #157 Rust/WASM gear optimizer core (`rust/gearopt/` → `js/wasm/gearopt.wasm`, ~10–17× faster with JS fallback) | `js/gear-app.js`, `js/gearauto.js`, `js/wasm/gearopt.wasm`, `rust/gearopt/src/lib.rs`, `js/gearcoach.js` (pure), `js/geareval.js` (pure), `js/dmgcalc.js` (pure), `js/exttools.js` (pure), `js/coachfile.js` (pure), `js/gear-scan.js`, `js/settiers-app.js` (Set tiers tab, #132) |
| `guild.html` | Guild War (tabs: War, Counters, Members, Enemies, Setup), shared via Firebase; since #156 1-click Discord Scout Reports + Weekly Fortress Defense Rotation Planner (`e7-gw-rotation`) | `js/guild-app.js`, `js/gwtools.js` (pure), `js/guild-pip.js`, `js/guild-watch.js`, `js/sync.js` |
| `live.html` | Live: screen detector, overlay preview, teach heroes, desktop app info | `js/live.js` |
| `vision.html` | The game watcher (hidden window in the desktop app) | `js/vision/hub.js` + readers |
| `overlay.html` | The overlay layer (transparent, on top of the game) | inline script |

Every page shares the same **app bar**: the brand links to home, then the module switcher in three groups since #139 (`.modgroup` with a `.modgroup-k` label): **PvP** RTA · Arena · Guild War, **PvE** PvE, **Both** Gear · Library · Summon · Cards · Live. The home page shows the cards in the same three groups (`.modsec`).
A module's own tabs sit underneath. **A new module needs** a page, a card on `index.html` (+ status in `js/home.js`),
a link in its group of every page's `.modules` nav (mark it `desktop-only` on `guild.html`; a group whose links are all desktop-only is `desktop-only` too) and an entry in `desktop/package.json`
`extraResources` if it adds top-level files. **Web (GitHub Pages) = Guild War only** (DEVLOG #37): `pages.yml` publishes
`guild.html` + `css/` `js/` `icon.svg` `firestore.rules` `docs/GUILD_SETUP.md`, the retired `sw.js` (clears old installs) and
`tools/web/moved.html` as `index/rta/gear/live.html` (offers "Save my RTA data" for old browser data, else goes to Guild War).

## 2. Owner's standing rules (also in CLAUDE.md)

1. **Privacy:** never put the owner's email, real name or personal details in commits, code, issues, PRs, artifacts
   or requests to outside services. Commits use the session's no-reply identity.
2. **Separate sources:** every data source is stored apart, can be switched off or deleted alone, and every suggestion
   reason is labeled with its source. Never merge one source into another.
3. **Fribbels:** use the RexQian fork (`github.com/RexQian/Fribbels-Epic-7-Optimizer`) for data and formats.
4. **Devlog:** every change gets a `DEVLOG.md` entry in the same commit (template at the bottom of that file).
5. **Sources doc:** every new outside source goes into `docs/SOURCES.md` in the same commit.
6. **Read only:** screen readers only READ the screen. Orbis Lens' own code never sends input to the game, never
   sniffs or decodes game network traffic, never handles the user's game login. **One exception since #144 (owner's
   decision, 2026-12-15):** the Secret Shop refresher starts a separate, downloaded program that clicks in the game
   while a run the owner started is going (see "Secret Shop refresher" in §3 and CLAUDE.md). **Second exception since
   #152 (owner's request, 2026-12-19):** the Idle Forge helper, whose clicks are Orbis Lens' own (`desktop/forgebot.js`),
   only in the picked game window, only during a run the owner started (see "Idle Forge helper" in §3). Nothing else may.
7. Later ideas go to `docs/ROADMAP.md`.

## 3. Code map

**Pure modules** (no DOM; `window.X` in the browser, `require()` in Node; unit-tested by `npm test`):

| File | Global | Does |
|---|---|---|
| `js/ask.js` | `E7Ask` | Questions inside the page (`E7Ask(msg, value)`, `.form(title, fields)`, `.show(msg, text)`). **`window.prompt()` does nothing in Electron**: never use it (`tests/no-prompt.test.js` checks) |
| `js/records.js` | `E7Records` | Official record site, pure part: `parseBattle` (one game → row), `toMatch` (row → one of my matches), `summary` (a player's habits and builds), seasons (`latestSeason`, `seasonTable`, `seasonForDate`, `seasonOfMatch`), `crawl` (ranking → players → games), `toStatsMatches` (DEVLOG #44, #48); `heroRates`, `againstHeroes` (a player's win rate per hero and against my heroes; `summary` also returns `heroes`, `against`; #127) |
| `js/topmodel.js` | `E7TopModel` | The model on top players' games (port of E7DaT's `stats.py` / `model.py` / `policy.py` / `recommend.py`): `build(rows, opts)` → stored statistics (format 2); `Model` (`logit`, `gain`, `winrate`, `pFirst`, `turnZ`), `Policy` (`slot`, `pair`), `Engine` (`rows`, `prebans`, `firstPicks`, `bans`, `turnInfo`, `speedThreats`); `turnOf`, `select`, `seasonPlan` (DEVLOG #45, #48, #51) |
| `js/teamplan.js` | `E7TeamPlan` | Whole-team plans (port of the core of E7DaT's `plan.py`): `search(engine, { own, enemy, taken, meFirst, pool })` → choices now + two plans (DEVLOG #52) |
| `js/topstats.js` | `E7TopStats` | Tables of the statistics tab: `overview`, `heroes`, `sortRows`, `partners`, `matchups`, `topPairs`, `topCounters`, `prebans`, `openers`, `builds`, `trends`, `sameBuild`, `turnLists` (DEVLOG #47, #49, #51); `pickNumber`, `atPick`, `atPosition`, `boardBefore`, `kindFilter` (by draft position, element / class filters; #129) |
| `js/banforecast.js` | `E7BanForecast` | Which of my five the opponent bans: `options` (loss per bannable hero, my win chance if banned), `calibrate` (softmax weights β·loss + γ·log of the usual ban rate, fitted on stored top-player games, needs ≥ 200 bans), `chances`, `banHabits` (a looked-up player's bans), `myBanned` (my matches), `fromCounts`, `forecast` (DEVLOG #127) |
| `js/weekly.js` | `E7Weekly` | The home page's "This week" line: `build(read, now)` → `{ since, parts: [{ id, label, from, won, lost, text }], guildShared, empty }` from RTA (own matches only), Arena, Guild War (records kept on this PC) and PvE (DEVLOG #125) |
| `js/gwlookup.js` | `E7GWLookup` | Guild War "Look up all enemies": `pending` (who still needs a record-site lookup, in order), `summary` (one line per enemy card), `progress` (DEVLOG #126) |
| `js/pvescreen.js` | `E7PvEScreen` | PvE screens read from the game: `contentName`, `levelName`, `number`, `levels`, `levelFor` (the Start cost picks the difficulty), `bossName`, `teams`, `stageInfo` (DEVLOG #130) |
| `js/pveprogress.js` | `E7PvEProgress` | Expedition and Trial of Constellation as the game showed them: `clean`, `count`, `duration`, `expedition`, `seeBoss`, `nameBoss`, `constellation`, `normalize` (DEVLOG #131) |
| `js/knowledge.js` | `E7Know` (`E7Knowledge` = built from `RTASources.e7datKnowledge`) | Hero mechanics as their own source 'E7DaT knowledge': `mechanics`, `versus`, `notesFor` (reasons / cautions with E7DaT's record-based filters), `threats`, `builds`, `opener` (DEVLOG #42) |
| `js/wide.js` | `E7Wide` | RTA pick cards from the heroes' wide portraits (`{code}_l.png`, skins; mirrored on my side): `slotBox`, `patchRect`, `template`, `match`, `isConfident` (DEVLOG #41, method from E7DaT) |
| `js/draftscreen.js` | `E7Draft` | RTA draft stage: text templates (`matchTemplate`, `tint`), confirmed-card check (`lockScore`), `Tracker` (stage, turn, first pick, picks, pre-bans, held), `toBoard` |
| `js/frame.js` | `E7Frame` | Where the game is inside a captured window / screenshot: title bar and thin borders found from the pixels (`detect`), any size (DEVLOG #38) |
| `js/gwmap.js` (also: `barKind`, `nameMask`, `pickRead`, `cleanCjk`, `serverOf`, `langFor`, `worldFor`, standby helpers) | `E7GWMap` | Guild War: defender badges with state (enemy / ours / beaten), `sideOf`, name boxes, letter mask, name cleaning/matching, which fortress (pager), overview switch (`toggleSide`) and fortress names (`fortNamesFromWords`); `DEFAULT_FORTS` |
| `js/teach.js` | `E7Teach` | Hero faces you taught (Live → Teach heroes; UI in `js/teach-ui.js`): add/remove/switch/export/import, `templates(F)` for the face matcher (source 'taught by you') |
| `js/roster.js` | `RTARoster` | Official list parsing, name matching, Fribbels `gear.txt` roster, CSV match import, `epic7xUrl`, `tagSources` |
| `js/learn.js` | `RTALearn` | Learning from matches: hero/matchup/pair stats, player profiles, combos, scouting summary, sessions, suggestion follow-through, `gameHelpStats` |
| `js/logic.js` | `RTALogic` | Draft rules/state, `boardToDraft`, suggestion scoring (`scoreCandidate` with per-source `bySource`), pairs, postban risk, prebans, `TAG_GROUPS`/`TAGS`, `compositionWarnings`, speed maths, `speedsFromCR` |
| `js/tune.js` | `RTATune` | Logistic-regression weight tuning ("Tune from my matches") |
| `js/vision.js` | `RTAVision` | 16×16 portrait features, `classify`, confidence rule, calibration layout (slots, drafting-help strip), OCR name cleanup |
| `js/gear.js` | `RTAGear` | Hero stats/artifacts normalisation, `extractBuilds` (gear.txt → equipped items per hero), `computeBuild` (speed) |
| `js/gearsort.js` | `RTAGearSort` | WSS, reforge, rolls left, inventory slimming, hero stat profiles, fit, Keep/Enhance/Reforge/Extract/Sell; `evaluateAll(…, { tiers })` takes the set tier lists (#132). **The owner's speed rule (#145):** rules `speedRollEpic` (2) / `speedRollOther` (3), 0 = off: an item below +15 with that much speed in its substats is always `enhance` (`speedRoll(item, rules)`; the result carries `speedRoll { speed, from, red, color, only }`, `only` = poor by its score, the rule alone says enhance). `rollsLeft` goes by the enhance level alone since #145 |
| `js/selectorpic.js` | `E7SelectorPic` | Reading a hero selector's grid from a screenshot (#140): `find(imageData)` → round icons by their tan ring (Hough circles that line up in a grid; size and place free), `cut` (scroll area), `selected` (yellow frame); `merge(lists)` (several scrolled screenshots: each hero once, in order); `playable`; browser `read(source)` names the icons with `RTAFaces` + `E7Icons.base()` (class symbol filter from `js/sources/class-templates.js`), `canvasOf` |
| `js/selector.js` | `E7Selector` | Selector tickets (#139): `rank(codes, data, { focus })` → heroes best first with `parts [{ points, text, source }]` from `top players` (pick + half the pre-ban rate, win rate from ≥ 30 games), `my matches` (share of your counted RTA matches, win rate from ≥ 8), `arena`, `my PvE setups`, `my notes` (tier), `your roster` (+30 for a hero you don't have), `your mark` (imprint full: ×0.1 and always last); focus rta / arena / pve counts the other contents at a third; `normalize` |
| `js/theme.js` | `E7Theme` | The look (#141): draws the decoration when a page opens (seeded, pure, tested in `tests/theme.test.js`): `nebula` (noise → PNG data URL, cached in sessionStorage `e7-theme-nebula-2:<page>`), `skySVG` (stars, constellations, orbit rings), `cornerSVG`, `dividerSVG`, `emblemSVG` (modules, groups, brand); `apply(document)` sets `--e7-sky`, `--e7-nebula`, `--e7-corner-*`, `--e7-divider`, `--e7-ico-*`, `--e7-glyph-*` and the class `e7t` on `<html>`. `css/styles.css` decorates only under `html.e7t`; loaded by the 8 module pages, never by `overlay.html` / `vision.html` (the overlay must stay see-through); no sky in pop-outs (`body.pip`) |
| `js/gearplan.js` | `E7GearPlan` | The roster board's plan (#147), pure: a hero's target `{ order: [{ k, min, cap }], set4, set2 }` (`target` also reads the older `{ goal, min, set4, set2 }`; by class with "not slower and no less crit chance than now"), `toOpts` (→ `E7GearAuto.optimize` with `order` / `cap`), `setRows`, `autoArrange`, `summary`, `journey`, `progress` |
| `js/gear-board.js` | `GearBoard` | The roster board on the Gear page's Heroes tab (#147; draws into `#rb-out`, uses the Gear page's helpers handed in by `js/gear-app.js`: `GearBoard.init(ctx)`, `.render()`) |
| `js/ariafile.js` | `E7AriaFile` | Aria Importer's inventory file as a gear source (#146): `TOOL` (the exporter release the app works with: address, bytes, SHA-256, `folder` / `files` it writes in Documents), `is`, `version`, `toGearFile` (→ the shape of a Fribbels gear.txt: heroes `{ id = unit_id, code }`, items with `ingameEquippedId`, plus `aria.units` = per copy of a hero `{ code, stars, awaken, imprint, artifact { code, level, att, hp }, ee { code, stat, value } }`), `read(text)` (any gear file's text → `{ data, text, aria }`) |
| `js/coachfile.js` | `E7CoachFile` | Epic7Coach Tool's inventory file (`Epic7Coach.json`, #155): `TOOL` (pinned v1.0.8 release: URL, bytes, SHA-256), `is`, `version`, `toGearFile` (equipped, bag, and Gear Storage items with `stored: true`, plus hero extras), `coverageOf(items, units)`, `read(text)` |
| `js/gearcoach.js` | `E7GearCoach` | Gear Lab analysis (#155): `coherence` (stat-synergy check & split-roll warning), `project90` (lv85→90 reforge projection), `nextRollImpact` (low/avg/high next-roll preview), `enhanceAssist` (+15 pre-reforge target odds vs Equipment Score), `ownerFinder` (ranked hero candidates + exact remaining stat budget per piece), `farmingPriorities` (slot-by-slot +15 set coverage & Hunt/Rift ranking) |
| `js/library.js` | `E7Library` | Hero Library, Artifact Library & Tier List (#155): `ROLES`, `heroRoles` (single & dual-role border colors), `filterHeroes` (name & skill-effect search), `heroBuilds` (separate build variants side-by-side without blending), `groupIdenticalArtifacts`, `defaultTiers`, `moveHero` |
| `js/library-app.js` | (page script) | UI for `library.html` (Hero Library, Artifact Library with optional CeciliaBot effects + identical grouping, Tier List with drag/click move, custom tiers via `E7Ask`, and PNG export) |
| `js/homework.js` | `E7Homework` | Daily / Weekly / Rotation (2–3w) / Monthly homework checklist (#155): `SERVERS`, `PERIODS`, `DEFAULT_TASKS`, `periodKey`, `nextReset`, `formatCountdown`, `normalize`, `tasks`, `summary`, `toggle`, `addCustom`, `removeTask` |
| `desktop/ariatool.js` | (main process) | External Windows gear-exporter manager (#146, generalized for Epic7Coach Tool in #155): `install` (download with `net.fetch`, SHA-256 against the pin, kept in `<userData>/<slug>/<slug>-<ver>/`), `start` (`shell.openPath`), `remove`, `exportFile()`, `defaultExport`. `ipcMain 'e7:aria'` / `'e7:coach'` (only `e7://app/` frames), `E7Desktop.aria` / `E7Desktop.coach` |
| `js/profilecard.js` | `E7ProfileCard` | The Cards page's pure part (#154): `TOOL` (the one release of E7gear's card program the app downloads: address, bytes, SHA-256, `exe` / `cards` paths inside it, the gallery `site`), `safeName` (a ZIP entry's name as a relative path, '' when it would leave the folder), `readZip` (the ZIP's central directory; stored / deflated only, no ZIP64, no encryption), `say(status)` |
| `desktop/profilecard.js` | (main process) | The card program itself (#154): `install` (download with `net.fetch`, SHA-256 against the pin, then every file unpacked unchanged with its own small unzip (`zlib.inflateRawSync`) into `<userData>/profilecard/program.new`, renamed to `program/` only when complete; not again while it is there: it updates itself), `start` (`shell.openPath` on `program/E7ProfileCard/E7ProfileCard.exe`), `cards` (opens its `my_cards` folder), `remove` (deletes the program and its `my_cards`, the page asks first). `ipcMain 'e7:pcard'` (only `e7://app/` frames; also `page` / `site` → the browser), `E7Desktop.pcard` |
| `js/shopbot.js` | `E7ShopBot` | Secret Shop refresher, the pure part (#144): `ENGINE` (the one release of "E7 Secret Shop Refresh" the app works with: address, bytes, SHA-256, the program inside, what it must say it can do), `ITEMS` / `REFRESH_COST` / `RATES` (buys per skystone, source label `E7 Secret Shop Refresh`), `check(settings)`, `args(settings, { dryRun })` (the engine's own argument names as release 0.3.0 reads them), `commandLine`, `capabilities("--verify" text)`, `parseLine` (`E7GUI_…` = the engine, `E7LENS_…` = the app's starter), `start` / `reduce` / `ending` (a run's state: starting / running / paused / stopping / done, counters only from the engine's reports), `estimate`, `row` / `addRow` / `totals` (history) |
| `js/shopbot-app.js` | `E7ShopApp` | The card `#shop-card` on the Summon page: warning, engine line (download / remove), budget form, estimate, "Test first" (dry run) / Start / Stop, live counters, history. Start is locked until a test run passed with this engine version AND the risk box is ticked. Talks only to `E7Desktop.shop`; in a browser it says "desktop app only" |
| `desktop/shopbot.js` | (main process) | Fetches, starts and stops the engine: `install` (download with `net.fetch`, SHA-256 against the pin, unpack with Windows' `tar.exe` or `Expand-Archive`, `--verify`), `start` (writes `job.json` + `run-engine.ps1` (`WRAPPER`) and asks Windows to run it as administrator: `elevatedArgs`, system PowerShell by full path; the script runs the engine, copies its lines to `run.log`, sends `STOP` when the file `stop` appears, ends it after 20 s if it does not listen), `stop`, `dispose` (app closing stops a run), `status`. `test` option (tests only, `E7_SHOP_TEST`): a stand-in engine run directly |
| `js/summon.js` | `E7Summon` | Summon simulator (#133): `BANNERS` (rates with source + `sure`, cost, pity 120 / 200, Moonlight summon's free summon every 20), `pools` (CeciliaBot tags or the hero list), `ratesOf` (own numbers + the "rest" row), `pull` / `pullMany`, `chanceWithin`, `expected`, `pullsFor`, `budget`, `rateFor`, `normalize` |
| `js/settiers.js` | `E7SetTiers` | Set tier lists picked by hand (#132): lists = sources (name, link, trust ×0.5/1/1.5, on/off), rows `{ set, use rta/pve/gw/any, grade top/good/niche/avoid/helps, heroes }` (#137: `helps` = "Triggers it for others": gives the effect that triggers the set, does not wear it; shown in look-ups, skipped by `sortMap`); `forHero`, `forSet`, `sortMap` (code → set → `{ bonus, why }` for the Gear Sorter), editing helpers. #134: `BUILTIN` lists (read-only, own source names), `all(s)` = built-in + own, `setOn` / `setTrust` (both kinds), `copyList` |
| `js/facefine.js` | `E7FaceFine` | Fine round-icon matcher for pictures that show plain hero icons (#138, tier-list reader only; the game readers keep `js/faces.js`): `template(rgba32)` (whole circle `full` r 0.9 + `core` r 0.6, plus 16×16 copies), `match(patch, templates, { group })` (coarse grid of places / sizes over every template, then a hill climb of place and size for the best 24), `isSure` (score ≥ 0.93 and lead ≥ 0.05 over the next hero; `group` = story copies count as one hero), browser `thumbOf(img)`, `patchOf(canvas, rect)` |
| `js/tierpic.js` | `E7TierPic` | Reading a tier-list picture (#134): `find(imageData)` → label column, rows (by label colour) and round icons (edges right of the labels, size + step, packed from the left); `parseLabel(text, RTAGear.SETS)` → `{ set, use, grade }` (#137: "procs" / "triggers" → `helps`; a `helps` row without a set takes the set of the row above it) |
| `js/guildwar.js` | `RTAGuildWar` | Guild records → state; war summary; counter book; counters/assignments; verdict dots; player profiles; `matchPlayer` Since #143 `suggestCounters` / `recordVs` find the defenses near a team through an index of the book (`nearDefenses`, one per book); the page keeps one book per set of records (`bookNow` in `js/guild-app.js`) |
| `js/sync.js` | `RTASync` | Shared storage: `local` (localStorage + BroadcastChannel) and `firebase` (Firestore); invite links |
| `js/screens.js` | `RTAScreens` | Screen detector (32×18 fingerprints, detect, stabilizer, gating) |
| `js/statparse.js` | `RTAStatParse` | OCR text → gear item (stat lines, set, slot, enhance, level, rank) |
| `js/ceciliabot.js` | `CeciliaBot` | CeciliaBot API: effect list → automatic tags, skill text rendering (pure parts tested) |
| `js/diag.js` | `E7Diag` | Diagnostic report ("Copy report for Claude"): `log(area,msg,data)` → `localStorage['e7-diag-log']` (300 lines), `report()`, `provider(name, fn)`; never includes sync key / Firebase settings / guild codes (DEVLOG #29) |
| `js/layouts.js` | `E7Layouts` | Built-in screen positions (Steam 16:9: draft by eye, result exact), `effective` (built-in + yours), per-part `status`, `ownOnly` (DEVLOG #25) |
| `js/faces.js` | `RTAFaces` | Round hero-icon matcher: masked 32×32 NCC vs official portraits (+ face corrections), confidence = score ≥0.80 and lead ≥0.10 (DEVLOG #23) |
| `js/vision/core.js` | `E7VisionCore` | Game-watcher event bus (`createBus`: publish/on/request/handle, fact log), `repeatGate` (`push`, `peek`, `reset`) and, since #149, `brightMask` / `maskDiff` ("is this the same panel of text?": the bright pixels, how many differ) |

**Game watcher (vision service, DEVLOG #21):** one watcher captures the game, detects the screen and runs readers; modules
only receive events.
- `js/vision/hub.js` (`E7Vision`): the watcher. Hosted by `vision.html` (desktop: hidden window started with the app,
  `data-vision-host="always"`) or `live.html` in a browser (`data-vision-host="browser"`); does nothing elsewhere.
  Answers `start`, `stop`, `status`, `snapshot`, `teach`; publishes `vision:status` (3 s), `vision:started`/`stopped`,
  `vision:warning`, `screen:changed`, `vision:busy` (a reader is working on something slow or needs the user,
  DEVLOG #56). One tesseract worker per language (English always; others loaded when a name needs them).
- `js/vision/bus.js` (`E7Bus`, BroadcastChannel `e7-vision`), `js/vision/client.js` (`VisionClient`: status, ensure,
  teach, snapshot for drawing boxes), `js/vision/panel.js` (status/readers/events panel).
- Consumer `js/vision/consumers/gear.js` (runs next to the watcher) saves items via `js/gearstore.js` (`GearStore`) and
  publishes `gear:added` / `gear:dup`. The Guild War page itself consumes `guild:name-read` (it needs the guild data).
- **RTA reader:** `js/auto.js` still captures on its own, but in the desktop app it **follows the watcher** (starts/stops with
  it, same window; `followWatcher`, DEVLOG #28). Moving its readers into `js/vision/readers/` is step 1b part 2.
- Developer tool (desktop menu **Developer**): the watcher saves PNG + JSON notes on scene changes (`devTick` in hub.js);
  `E7Desktop.dev()/saveDevShot()`; main writes to `Pictures/Orbis Lens/<date>/`.
- Gear art: `js/gear-icons.js` (`E7GearIcons.slot/set`), original SVG (not game art).
- **App icon** (#150; original art, the brand sign of `js/theme.js` on the app's night sky): drawn by `node tools/make-icon.js`
  (Playwright's Chromium) into `icon.svg` (page icon, vector), `desktop/build/icon.png` (512; window icon, packed with the
  app) and `desktop/build/icon.ico` (16–256; `build.win.icon`: the program, the installer, the taskbar). Change the
  drawing in the tool and run it again; `tests/icon.test.js` checks that the files are what the tool draws.

- **Shared by readers:** `js/vision/names.js` (`E7Names.read`: one player name in any writing, DEVLOG #56; loaded
  before the readers). A reader's `ctx`: `source, w(), h(), crop, ocr(canvas, { line, lang, full }), ocrWords,
  publish, note, busy(text), done(text, { ask }), soon(ms), freeze(), live()`. Since #149: the watcher makes a pass every 250 ms (`TICK`; a pass with nothing to read is a few ms, readers keep their own `every`); `soon(ms)` asks for a pass of its own after `ms` (a reader waiting for the picture to hold still); `freeze()` gives a ctx on a kept copy of the picture, so a whole reading is of ONE picture; one text reader is started with the watcher (`E7Vision._loop(on)` runs the pass timer in tests). Quick snaps (#109): `E7Vision.snap()` (desktop hotkey
  Ctrl+Shift+D, menu Game window) keeps the picture; `runSnaps` reads each with 6 forced ticks, then the live source
  again; card "📸 Reading snaps: n left"; `vision:snaps-done`; since #110 also on right-click in the game (desktop,
  window mode: wintrack `rclick`, `config.rclickSnap`), a snap while reading is of `liveSource`, at most 40 wait; #111: each read keeps its picture
  (`ctxFor(r, src)`), `runSnaps` waits for busy readers, `gen` guards stop/start, a ring of 5 recent pictures (100 ms,
  desktop) gives `snap(null, { at })` the picture from before the click, the same screen within 5 s is dropped (soon, #91: look again after 0.4 s instead of the whole
  interval, while a list scrolls). Since #91 English text is read by a pool of up to 4 workers (cores − 1) in
  parallel (`pools` in `js/vision/hub.js`); other languages keep one worker each. The Full-grid reader reads its 16
  tiles at once. Reading speed `e7-vision-speed`: fastest ×0.25 / fast ×0.5 / normal / slow ×2.
- **All readers** (`js/vision/readers/`, loaded by `vision.html` and `live.html`):

  | Reader | Publishes | Reads |
  |---|---|---|
  | `gear-item.js` | `gear:item`, `gear:gone` | Item details panel, built-in positions (`gear*` in `js/layouts.js`, #74), recognised by the yellow "Equipment Score"; drawn boxes still win. Since #149: a look every pass (`every: 250`; the panel's text pixels at 384 × 192, "the same" = at most 3 differ: `current` / `seenPanels` / `notItem` / `bad`), and a new panel that held still for two looks 150 ms apart is read ONCE from a frozen picture, its lines side by side on the pool; two agreeing readings only when something in the reading is doubtful or the picture never holds still |
  | `gear-grid.js` | `gear:grid { slot, tiles }`, `gear:grid-gone` | The inventory in the **Full** display format: every tile at once (stat icons `js/geargrid.js`, numbers, enhance, level, worn / locked / selected, set badge learned from the details panel; #77) |
  | `hero-gear.js` | `gear:hero { hero, stats, slots }`, `gear:hero-gone` | A hero's equipment screen: name, real stats, six item pictures (enhance, level, set, design); linked to known items by the consumer (#84) |
  | `craft-result.js` | `gear:craft { tiles: [{ item, rect }] }`, `gear:craft-gone` | The Steel Workshop after crafting ("Success", up to 10 items; also "Arrange": the reading just before is reused). Rarity from the picture's background, set badges against `E7GearSetSeedCraft` (Speed / Hit / Critical so far), +0 value ranges fix "4%" read as "49". The consumer marks ENHANCE / EXTRACT on each (overlay layer `gear-craft`); items are not stored (#96) Since #150: a look every 0.5 s (`every: 500`) and `soon(150)` while it is not still. NOT read from `ctx.freeze()`: the set badges are compared as pictures and a copy scaled differently lost two of ten on the test picture |
  | `guild-name.js` | `guild:name-read { text, rect, options?, pic?, lang? }` | A player's name on a defense / stronghold screen, in any writing (`js/vision/names.js`) |
  | `guild-defense.js` | `guild:defense` | The six hero icons of a player's two defense teams (faces, no calibration; 3 of 4 places per team, stronghold shift) |
  | `guild-fortress.js` | `guild:fortress { side, index, fort, players, keep }` | A fortress map: which fortress, each defender's name and badge state (enemy / ours / beaten). Since #89 only when the page indicator is a map's (`E7GWMap.barKind` = 'map') and at least one name was read |
  | `guild-overview.js` | `guild:forts { side, names, ourGuild, enemyGuild, ourServer, enemyServer, endsIn, endsAt }` | The overview: three fortress names, which side, both guild names and servers, "War Ends in …". A guild name in Chinese / Japanese / Korean script (server Asia / Japan / Korea) is read again in that script, up to the server tag's pill, the same twice (#97); the Guild War page accepts 2-character names in those scripts. `E7GWMap.matchName` joins alike-looking readings of one such name (same length, half the characters in place, one candidate), #103 |
  | `guild-standby.js` | `guild:standby { minutes, beginsAt, season }` | The standby page: no war running, time to the next one |
  | `guild-offense.js` (three readers) | `guild:offense { enemy, rect, mine, theirs }`, `guild:battle { round, left, right }`, `guild:note { author, text }` | The Offense Team screen (their defense, my teams; read once per enemy, again on 'cmd:offense-reread' = "Read again", #102), the fight ("Round 1" pill + names), a note window ("…'s Record") (DEVLOG #58) |
  | `guild-result.js` | `guild:result { type, ok, side, left, right, rounds }` | A battle-result window ("Successful Attack" / "Failed Defense" …): both players, both sides' two teams, each round's result (DEVLOG #57) |
  | `rta-draft.js` | `rta:draft`, `rta:draft-end`, `rta:stage` (every 4 s) | The RTA draft without calibration (stage texts, pick cards from wide portraits, pre-ban icons, my pre-bans in the pre-ban window, both bans from the formation screen, first pick) |
  | `rta-battle.js` | `rta:battle { me, opp, sameGuild }` | The battle's top bar after an arena draft: both names, servers, guilds (DEVLOG #63) |
  | `rta-cr.js` | `rta:cr { readings: [{ code, side, cr }] }` | The CR bar at the start of an arena battle (built-in place; DEVLOG #69) |
  | `rta-art.js` | `rta:art { names: [{ name, n, server }], sim }` | The opponent's profile art on the versus screen, looked up among arts seen before (DEVLOG #70) |
  | `pve-team.js` (four readers) | `pve:expedition` (texts of the posters, sweeps, refresh), `pve:boss { diff, slot, q, pic, clear, other, name }` (Trial of Constellation, #131), `pve:team { content, cost, places: [[{ code, score, sure } | null ×4] ×3] }`, `pve:stage { content, boss, levels: [{ name, cost }] }` | The PvE team screen with three teams (Advent: white "Team 1/2/3" labels, the Guild War face reader) and the difficulty screen ("Choose a difficulty level."); consumer `js/pve-log.js` saves the team in `e7-pve` (DEVLOG #130) |
  | `arena.js` (three readers) | `arena:opponents { list }`, `arena:prep { name, pts }`, `arena:result { result, points, delta, mine }` | The Arena: opponents list, team set-up, result (DEVLOG #71) |

**Page parts for the official record site and top players** (not pure; `rta.html`, the first also `guild.html`):
- `js/records-app.js` (`E7RecordsApp`): settings, find me, import my matches, opponent panel, Guild War "Arena
  record", top-player update (by hand and at start), seasons cache, model storage and fitting (`loadModel`,
  `modelFor(season)`), draft-tab model line. Talks to the site only through `E7Desktop.records` (tests replace it with
  `window.__e7RecordsTest`).
- `js/topmodel-worker.js`: fits the model off the page's thread.
- `js/topstats-ui.js` (`E7TopStatsUI`): the Top players tab.

**Desktop app** (`desktop/`, Electron main process; every file here must be in `package.json` `build.files`):
`main.js` (windows, overlay, menu, IPC), `preload.js` (`window.E7Desktop` bridge), `picker.html` (which window is
the game), `wintrack.js` (follows the game window, PowerShell, read-only), `updater.js` (GitHub Releases; checks at
start), `records.js` (the ONLY code that talks to the official record site), `reminder.js` (Guild War reminder).

**Browser-only helpers:** `js/screen-watch.js` (`E7Screens`), `js/overlay-bus.js` (`E7Overlay`), `js/heroinfo.js`
(`HeroInfo` card, `data-hero` attribute opens it anywhere).

**Built-in data copies** (generated; refresh with `npm run update-heroes` / `npm run update-fribbels-data`):
`js/sources/official-heroes.js`, `js/sources/fribbels-data.js`.

## 4. Storage (all on the user's device unless noted)

Where "the user's device" is: the desktop app's own data folder (Electron `userData`; by the package name
`%APPDATA%\epic7-engine-desktop` on Windows, not checked there; menu Orbis Lens → "Open the folder where the
app keeps its data"): the pages' localStorage and IndexedDB, `config.json`, `records/` (player lists and games
from the official record site). Developer screenshots: `Pictures\Orbis Lens\<date>`. Nothing of it is in the
repository. The RTA store (`localStorage['rta-helper-v2']`) also holds `walkovers` since DEVLOG #60.
Since #125 the desktop app also writes a daily backup to `<userData>/backups/orbis-lens-backup-YYYY-MM-DD.json`
(same format as the home page's "Save a backup", newest 10 kept, nothing else in the folder touched); `config.json` key
`autoBackup: { on (default true), lastAt }`.

| Key / place | Owner | Content |
|---|---|---|
| `localStorage['rta-helper-v2']` | `js/app.js` | RTA store: `official`, `custom`, `fribbels` (roster + `builds`), `fribbelsData`, `notes` (tier, counters, synergies, notes, **tags**, **skills**), `manualOwned`, `mySpeeds` (typed speed per hero, source `my speeds`; wins over gear.txt), `presets`, `matches` (each with `source`), `matchSources`, `meta`, `scouting`, `gameHelp`, `settings` (source switches, `sourceWeights`, …), `draft` (+ `id`, `suggestLog`), `pending`, `sim`, `auto` (calibration `regions`, thresholds, `corrections`, `helpCount`, `crEnd`…). The RTA page reloads it on the `storage` event, because other pages write it too |
| `localStorage['rta-helper-v1']` | legacy | First version's data; upgraded automatically (`migrateV1`) |
| `localStorage['rta-gear-v1']` | `js/gear-app.js` | Gear Sorter: `items` (gear.txt inventory; since #88 `design` = the game's design code and `unit` = which copy of the hero, from the auto importer), `scanned` (source `screen`; `fileId` = the gear.txt item it is, #88; such an item counts once in `GearStore.allItems`), `useScanned`, `rules`, `overrides`, `priority` (heroes you are gearing, #86; in order of importance since #95), `skip` (heroes you don't gear, #90; never on both lists), `targets` (per hero, #95: `{ goal, min, set4, set2 }` from the Auto-gear form, or since #147 the roster board's `{ order: [{ k, min, cap }], set4, set2 }`; both are read everywhere), `board` (#147: `{ runs: [{ id, at, heroes: [{ code, items: { slot: item id }, exact, lock }] }]` (the last 3), `done: { [run id]: { [item id]: time } }` (checklist ticks), `others`, `swaps` (#148: 0 / 4 / 10, default 4) }`; a board target may carry `lock: true`, #148), `cleaned` (done ticks, #100); since #146 `fileKind` (`'aria'` = the file came from Aria Importer, else `'fribbels'`; the source label on the page) and `units` (from an Aria file: `{ [unit id]: { code, stars, awaken, imprint, artifact, ee } }`, not used for stats yet) |
| `localStorage['e7-guild-conn']` | `js/guild-app.js` | `guildCode`, `guildName`, `myName`, Firebase `config`, `shareSpeeds`, `watchBox`, `planOverlay` (false = no war plan card on the game, #126) |
| `localStorage['rta-guild-<code>']` | `js/sync.js` local backend | Guild records when Firebase isn't connected |
| `localStorage['e7-guild-heroes']` | `js/guild-app.js` | Cache of guild hero notes for other pages (read-only there) |
| `localStorage['e7-screens']` | `js/screen-watch.js` | Screen fingerprints `[{screen, fp, at}]`, shared by all modules |
| `localStorage['e7-gear-arts']` | `js/vision/consumers/gear.js` (learns), `js/vision/readers/gear-grid.js` (looks up), `js/gear-app.js` (gallery, renaming) | Gear designs `[{ id, fp, codes (gear.txt design codes seen with it, #88), fps (variants, #85; since #87 stored packed: `'q'` + base64 of one signed byte per value, `E7GearArts.pack/unpack`; old number lists still read and repacked on the next learn), name, names (readings), gear, rank, n, first, last, named }]` (#79; one design = one name: joined by name + slot, #85); each design's picture is `art:<id>` in IndexedDB `e7-gear-pics`; screen items point to theirs with `item.art` |
| IndexedDB `e7-gear-pics` (store `pics`) | `js/gearpics.js` (written by the gear consumer, read by `js/gear-app.js`) | The game's pictures of each screen-read item `{ id, icon, shot, from: 'panel'|'grid', at }` (#78); a panel picture is not replaced by a grid one |
| `localStorage['e7-vision-speed']` | `js/vision-speed.js` (read by `js/vision/hub.js`) | Reading speed 'fast' / 'normal' / 'slow' (×0.5 / 1 / 2 of each reader's interval), #83 |
| `localStorage['e7-gear-setbadges']` | `js/vision/readers/gear-grid.js` | Set badges learned on this PC `[{ set, fp }]` (≤ 6 per set), next to the built-in ones in `js/gear-setseed.js` |
| `localStorage['e7-gear-setbadges-hero']` | `js/vision/readers/hero-gear.js` | Set badges learned on the hero equipment screen from gear.txt (#88), `[{ set, fp }]`; kept apart from the inventory's |
| `localStorage['e7-gearscan-boxes']` | `js/gear-scan.js` | Own item-panel boxes (fractions of the game area); optional since #74 (built-in positions otherwise) |
| `localStorage['e7-vision-log']` | `js/vision/core.js` | Last 200 game-watcher facts (`gear:*`, `guild:*`, `screen:changed`, `vision:started/stopped/warning`), shown on the Live / Gear pages |
| `localStorage['e7-pve']` | `js/pve-app.js` (`E7PvE.normalize`) → `js/home.js` | PvE: `contents [{ id, name, stages }]`, `setups [{ id, contentId, stage, name, heroes, targets { code: { speed, chc, chd, eff, efr, hp, note } }, note }]` (all targets optional whole numbers, #128; source `my notes`; since #130 optional `teams` = team sizes, and for a team read from the game `from: 'game'`, `key` = content|boss|difficulty, `seen { n, first, last }`, source `read from the game`), `runs [{ id, setupId, result: clear / fail, at }]` (source `learned`) |
| `localStorage['e7-pve-screen']` | `js/pve-log.js` | The last PvE difficulty screen read: `{ content, boss, levels: [{ name, cost }], at }` (a team screen within 12 h takes its boss and difficulty from it; #130) |
| `localStorage['e7-summon']` | `js/summon-app.js` (+ `js/home.js` reads the number of summons) | Summon page (#133): `banner`, `featured`, `chosen` (3), `wish` (≤7), `mine` (own rates per banner, label `my numbers`), `sim` (per banner `{ pulls, since (pity counter), spent, bonus, fives, featured, got, log }`), `plan` (per banner `{ items, skystones, since }`) |
| `sessionStorage['e7-theme-nebula-2:<page>']` | `js/theme.js` | The page's generated nebula picture (PNG data URL, about 37 KB), so a page opens faster the second time; drawn again when missing |
| `localStorage['e7-shop']` | `js/shopbot-app.js` (Summon page) | Secret Shop refresher (#144): `{ settings (budget, goldCap, covenant, mystic, friendship, stopKey, delay, jitter, random), agreed (the risk tick), tested (engine version a test run passed with), cleared, history: [{ at, seconds, refreshes, skystones, covenant, mystic, friendship, gold, ok, why }] }` (in the backup file like every `e7-` key) |
| `<userData>/aria/` (desktop app, files) | `desktop/ariatool.js` | `aria-0.1.7/AriaImporter.exe` (the downloaded exporter, #146), `download.part` while downloading. Its output is not here: `Documents\AriaInventory\aria-inventory.json` (or `maid-cecilia-inventory.json`), read through `config.gearFile` |
| `<userData>/coach/` (desktop app, files) | `desktop/ariatool.js` | `coach-1.0.8/Epic7CoachTool.exe` (the downloaded Epic7Coach Tool exporter, #155), `download.part` while downloading. Its `Epic7Coach.json` output is read locally when picked or watched through `config.gearFile` |
| `localStorage['e7-homework']` | `js/home.js` (`E7Homework`, #155) | Homework checklist `{ server, checks: { [periodKey]: { [taskId]: true } }, custom: [{ id, period, title, essential }], hidden: [ids] }`; only written after the user interacts |
| `localStorage['e7-tierlist']` | `js/library-app.js` (#155) | User's customized Hero Tier List `{ tiers: [{ id, label, color, heroes: [codes] }] }` (included in full backup) |
| `localStorage['e7-library-tab']` | `js/library-app.js` (#155) | Last opened tab on `library.html` (`heroes` / `artifacts` / `tiers`) |
| `localStorage['e7-cecilia-artifacts']` | `js/library-app.js` (#155) | Cached CeciliaBot artifact effect text `{ fetchedAt, byName }` (skipped by backup, re-fetched on demand) |
| `<userData>/profilecard/` (desktop app, files) | `desktop/profilecard.js` | `program/` (E7gear's card program, unpacked from the pinned ZIP, #154; it then updates itself there and keeps your cards in `program/E7ProfileCard/my_cards`), `installed.json` (`{ version, sha256, at }` of the download), `program.new/` while unpacking |
| `localStorage['e7-cards']` | `js/cards-app.js` (Cards page) | `{ auto (show the gallery each time), agreed (the risk tick) }` (#154) |
| `localStorage['e7-forge']` | `js/forge-app.js` (PvE page) | Idle Forge helper (#152): `{ settings (sell, sellAt, upgrade, order, keep, challenge, delay, jitter, minutes, stopKey), agreed (the risk tick), tested (when a test last saw the forge) }` |
| `<userData>/forge/` (desktop app, files) | `desktop/forgebot.js` | `job.json` (`{ hwnd, vk, scale, cmd, log, stop }`), `forge-clicker.ps1`, `cmd.jsonl` (the steps of the current run), `run.log` (its answers), `stop` |
| `<userData>/shop/` (desktop app, files) | `desktop/shopbot.js` | `engine-0.3.0/` (the unpacked release + `orbis-lens.json` = `{ version, sha256, at, verified, missing }`), `job.json`, `run-engine.ps1`, `run.log` (the last run's lines), `stop` (present = stop asked), `last-run.json` (the last finished run, for a page that was closed). Not in the backup file; the engine is downloaded again |
| `localStorage['e7-selector']` | `js/selector-app.js` (Summon page) | Selector ticket: `{ heroes: [codes], focus: all/rta/arena/pve, full: [codes marked imprint full] }`. Reads (never writes) `rta-helper-v2`, `e7-arena`, `e7-pve` and IndexedDB `e7-records` kv `model` |
| `localStorage['e7-summon-pools']` | `js/summon-app.js` | CeciliaBot's hero / artifact lists as used for the pools `{ fetchedAt, heroes: [{ id, name, rarity, attribute, tags }], artifacts: [...] }`, fetched again after a week or with "Get the newest lists" |
| `localStorage['e7-set-tiers']` | `js/settiers-app.js` (Gear page, Set tiers tab) → `js/gear-app.js`, `js/vision/consumers/gear.js` | Set tier lists (#132): `{ lists: [{ id, name (= the source label), url, trust, on, added, changed, rows: [{ id, set, use, grade, heroes }] }], uses: { rta, pve, gw }, builtins: { [built-in id]: { on, trust } } }` (#134: the built-in lists' rows are never stored) |
| `localStorage['e7-pve-progress']` | `js/pve-log.js` → `js/pve-app.js` | Source `read from the game`: `expedition { at, posters [{ area, boss, completed, found, fights }], sweepFriends, sweepMine, refreshAt, periodLeft }`, `bosses [{ diff, slot, q, pic, name, clear, seenAt, clearAt }]` (Trial of Constellation, one per difficulty + place), `names [{ name, q }]` (#131) |
| `localStorage['e7-arena']` | `js/arena-log.js` (next to the watcher) → `js/arena-app.js`, `js/home.js` | Arena: `now {at, list}`, `defs` (defenses by name, newest 300), `pending` (the fight being set up), `fights` (newest 2000: `{at, opponent, theirPts, defense, mine, result, points, delta}`) |
| `localStorage['e7-rta-arts']` + IndexedDB `e7-rta-arts` (store `pics`) | `js/vision/readers/rta-art.js`, `js/artstore.js` → RTA History gallery | Opponents' profile art: `[{ id, fp, names: [{ name, n, server, last }], first, last }]` (newest 400) and each art's picture `{ id, jpg, w, h, at }` |
| IndexedDB `e7-templates` (store `t`, keys `wide`, `icons`, `official` (#136: the official site's icons), `fine` (#138: 32×32 pixels of every game / skin / official icon for `js/facefine.js`; tier-list picture reader only); `round` is no longer written since #63) | `js/vision/readers/rta-draft.js` (wide), `js/vision/icons.js` (round icons + skins; official icons) | Computed hero-picture templates kept between app starts: `{ sig, items }` (valid for the same picture list and month); only a cache |
| `localStorage['e7-records']` | `js/records-app.js` | Official record site settings: `me {world, name, nickNo}`, `autoImport`, `autoScout`, `lastImportAt`, `lastImport`, `top {players, at, season, games, rows}` |
| `localStorage['e7-records-seasons']` | `js/records-app.js` → `js/app.js` | The record site's season list `{ at, list: [{ code, name, start, end }] }` (oldest first), refreshed once a day |
| `localStorage['e7-records-players']` | `js/records-app.js` | Looked-up players (newest 60 since #126, was 30; fresh for 12 h): name, server, grade, summary of their last games (since #127 also `summary.heroes`, `summary.against` and `bans [{ code, seen, banned }]`; older entries lack them until looked up again) |
| IndexedDB `e7-records` (version 2: stores `battles` by `seq`, `players` by `k`, `kv` by `k`) | `js/records-app.js` | Top players' games (parsed rows), the followed players with their newest stored game, and `kv` `model` = `{ sig, stats, at }` (the fitted top-player model, `js/topmodel.js`) plus `model:<season code>` (one season alone, for the statistics page) and `banfit` = `{ sig, fit: { beta, gamma, n, logLoss, logLoss0, top1, top1Base } | null, at }` (the ban forecast's fit, #127) |
| `<userData>/records/users_<world>.json` (desktop) | `desktop/records.js` | The record site's player list per server, re-downloaded after 3 days |
| `localStorage['e7-window-frame']` | `js/game-area.js` (`windowFrame`) → `overlay.html` | Where the game is inside the captured window `{x,y,w,h}` fractions (title bar cut), so the overlay lines up at any window size |
| `localStorage['e7-gw-forts']` | `js/vision/readers/guild-overview.js` → fortress reader, Guild War page | Fortress names per side `{ ours: [3], enemy: [3], side, ourGuild, enemyGuild (this reading only), at }` (read on the overview; also kept on the war record as `forts`) |
| `localStorage['e7-gw-standby']` | `js/vision/readers/guild-standby.js` → `js/guild-app.js`, `js/guild-watch.js` | The game's standby page as last read: `{ at, minutes, beginsAt (estimated), season }`; holds until `beginsAt` or until a war is started after it |
| `localStorage['e7-gw-standby-undone']` | `js/guild-app.js` | Time you undid "marked finished" after a standby reading: not done again for 12 hours |
| Firestore / local `settings`.`nextWar` (shared) | `js/guild-app.js` (`standbyFromGame`) | `{ at, beginsAt, season, by }`: the next war's time as a member's game showed it |
| `localStorage['e7-gw-dismissed']` | `js/guild-app.js` | `{ enemyGuild: time }`: wars you undid after they were started from the game; not started again by themselves for 5 days |
| `localStorage['e7-gw-known-names']` | `js/guild-app.js` → `js/vision/readers/guild-fortress.js` | Enemy player names you already have (for matching what's read on a fortress map) |
| `localStorage['e7-gw-fort-cache']` | `js/guild-app.js` → `js/vision/readers/guild-fortress.js` | This war's scanned fortresses by place: `{ warId, enemy: { <0..2>: [{ name, pos, keep }] }, ours: {…} }` (built from the shared records) |
| `localStorage['e7-gw-pending-attack']` | `js/guild-app.js` (`offenseFromGame`, `battleFromGame`) | The attack being prepared / fought: `{ warId, enemy, mine, theirs, at, started, round }` (3 hours) |
| `localStorage['e7-gw-results']` | `js/vision/readers/guild-result.js` → `js/guild-watch.js` (`takeResults`) | Battle results read from the game that the Guild War page has not logged yet: `[{ id, at, d }]` (newest 12, 12 hours) |
| `localStorage['e7-gw-result-undone']` | `js/guild-app.js` (`resultFromGame`) | `{ "<war id>|<battle key>": time }`: battle results you undid; not logged again (newest 100) |
| `localStorage['e7-gw-name-fixes']` | `js/guild-app.js` (`saveFortress`) → fortress reader | `{ readText(lowercase): name }`: names you corrected after a fortress read, used next time |
| `localStorage['e7-face-examples']` | `js/teach.js` (Live → Teach heroes, `js/teach-ui.js`); read by `js/auto.js` and `js/vision/readers/guild-defense.js` | Hero faces you taught: `{on, examples: [{id, code, q, thumb, from, at}]}`, source label 'taught by you', ≤ 12 per hero / 500 total. |
| `localStorage['e7-gw-face-corrections']` | `js/guild-app.js`, `js/vision/readers/guild-defense.js` | Guild War icons you named: `[{code, q}]` (face examples, newest 300) |
| `localStorage['e7-match-trace']` | `js/matchtrace.js` | Per match (draft id): timeline events + last slot snapshot (newest 15) |
| `localStorage['e7-gear-view']` | `js/gear-app.js` | Gear list view: `cards` (default, game-like tiles + details card), `table` or `heroes` (gear per hero) |
| IndexedDB `e7-pictures` | `js/pictures.js` | Saved game pictures (newest 24) to calibrate on after a match (choose the part first: draft, one box, CR, expanded CR, result, drafting help): Ctrl+Shift+S (desktop), "Save a game picture", or auto every 15 s while RTA isn't calibrated |
| `rta-helper-v2`.`auto.faceCorrections` | `js/auto.js` | Face-matcher copies of your corrections on round slots (`{code, q}`) |
| Desktop `config.devCapture` + `Pictures/Orbis Lens/<date>/` | `desktop/main.js`, `js/vision/hub.js` | Developer tool: automatic PNG + JSON notes when the scene changes |
| `localStorage['e7-frame-of']` | `js/game-area.js` | Which picture each module's calibration boxes were drawn on (`{rta, gear, guild}` → `window` / `area:x,y,w,h` / `full`); readers warn once when it changed |
| `localStorage['e7-game-area']` | `js/game-area.js` | Where the game is inside a whole-screen capture: `{x,y,w,h}` fractions + capture size `fw,fh`, or `{full:true,fw,fh}`. Asked again when the capture size changes; "Reset game area" buttons clear it. `overlay.html` reads it too |
| `localStorage['e7-cecilia-heroes']`, `['e7-cecilia-hero-<slug>']`, `['e7-use-cecilia']` | `js/ceciliabot.js` | CeciliaBot effect list (weekly), per-hero skills (weekly), on/off |
| BroadcastChannel `e7-overlay` | `js/overlay-bus.js` → `overlay.html`, `js/live.js` | Overlay layers `{layer, items}`; items use fractions of the game frame. Layers: `rta`, `guild`, `gear`, `gear-grid` (a label per inventory tile), `busy` (the working card, posted by the watcher) |
| BroadcastChannel `rta-guild-<code>` | `js/sync.js` | Live sync between tabs in local mode |
| **Firestore** `guilds/{code}/records/{id}` (shared) | `js/sync.js` | Records `member`, `war` (+`season`), `target` (teams may hold `earlier` line-ups), `attack` (+`speeds`, +`defense` = the line-up attacked), `defense`, `settings`, `hero`; soft deletes; rules in `firestore.rules` |

**Source labels used in the app:** `official`, `custom`, `fribbels`, `fribbels-data`, `Aria Importer`, `Epic7Coach Tool`, `my notes`, `learned`, `game rule`,
`presets`, `player`, `meta: <name>`, `speed`, `deny`, `scouting`, `game help`, `ceciliabot`, `guild`, `my speeds`,
`my corrections` / `auto-learned` (recognition templates), `screen` (screen-read gear), and match sources
`manual` / `auto` / `import:<name>` / `official record`; suggestion sources `E7DaT knowledge`, `top players`,
`official record`.

## 5. How the main flows work

- **RTA auto:**
  1. `js/auto.js` captures the emulator window (or uses a screenshot file), reads each calibrated slot at 7 crops, and
     calls `RTAVision.classify` against the official portraits plus corrections.
  2. A slot counts once it gives the same answer twice. The board becomes the draft through `RTALogic.boardToDraft`,
     which never shrinks the draft; new prebans mean a new match.
  3. Other readers: postbans (slot appearance change), the game's drafting-help strip (`gameHelp`), opponent name
     (OCR), Victory/Defeat (OCR → match source `auto`), the CR bar (normal or expanded) → `speedsFromCR` → scouting.
  4. Readers are gated by `E7Screens.allowed(screen)` once that screen has been taught. The overlay layer `rta` is
     posted from `postOverlay()`.
- **Suggestions:** `RTALogic.scoreCandidate` adds signals by source group (`SOURCE_GROUPS`): my notes, learned, game
  rule, presets, player, meta, speed, deny, game help, E7DaT knowledge, top players, official record.
  `sourceWeights` scales each group (sliders or `RTATune`). The context comes from `suggestionContext()` in
  `js/app.js` (`ctx.topModel`, `ctx.recordProfile`, `ctx.knowledge`, …).
- **Official record site and top players** (desktop only; DEVLOG #44, #45, #48, #51, #52):
  1. `desktop/records.js` does every lookup (allowed names only, one at a time, 0.35 s apart, retries); pages reach
     it through `E7Desktop.records`. Names are matched on the PC against the site's player list; only numbers are sent.
  2. My matches: `E7RecordsApp.importMine` → `store.matches` with source `official record` (deduped by `recordSeq`
     and against app-recorded twins). By itself at start and 4 / 12 minutes after a draft ends.
  3. Opponent: name known in the draft → `lookup` → panel `#records-opp` and `ctx.recordProfile`.
  4. Top players: `updateTop` (button, or by itself at start when older than 6 h) → `E7Records.crawl` → IndexedDB
     `e7-records` → `rebuildTop` → `loadModel` (stored copy, or a fit in `js/topmodel-worker.js`) → `topModel()`
     (an `E7TopModel.Engine`) → suggestions, draft line `#top-model-line`, team plans `#team-plans`, statistics tab.
  5. Seasons: list cached in `e7-records-seasons`; `settings.seasonScope` filters my matches in `derive()`.
- **RTA draft from the screen** (DEVLOG #41): reader `rta-draft` → `rta:draft` → `js/auto.js` `onWatcherDraft` →
  `applyBoard` → the draft in `js/app.js`. The old slot reader in `js/auto.js` stands back for 20 s after each event.
- **Guild War from the screen** (DEVLOG #38–#40, #46, #50): overview → `guild:forts` → `GuildApp.warFromGame` (selects
  or starts the war, Undo banner) and `saveFortNames`; fortress map → `guild:fortress` → the "Seen in game" panel
  (names checked, then saved as targets) and `markBeaten` (no button); enemy screen → `guild:defense`; standby page →
  `guild:standby` → `standbyFromGame` (banner, open war finished with Undo, `settings.nextWar`, desktop reminder).
- **Gear:** a gear file (`gear.txt` / the Fribbels autosave, or **Aria Importer's file since #146**: `E7AriaFile.read` turns it into the gear.txt shape first, in `js/gearfile.js` and in the RTA page's own import; desktop: "Use Aria Importer's file" sets `config.gearFile` to its export, watched even before it exists; "Download / Start Aria Importer" → `desktop/ariatool.js`) → `RTAGear.extractBuilds` (RTA speeds) and `RTAGearSort.slimInventory` (Gear Sorter). Screen
  reading: the game watcher's `gear-item` reader OCRs the item panel at built-in positions (colour masks for the slot
  line / badge / level, digits-only re-reads) → `RTAStatParse.itemFromReadings` → `gear:item` → gear consumer →
  `GearStore.addScanned` (source `screen`, not linked to heroes) → `gear:added` (or `gear:dup`) and a verdict card on
  the overlay's `gear` layer (left of the panel: verdict, reason, whom it suits); `gear:gone` clears it. The Gear page
  (`js/gear-scan.js`) can still draw own boxes on a watcher snapshot ("Items not read?") and reloads on `gear:added`.
  Full display format (#77): `gear-grid` reads every tile → `gear:grid` → the consumer saves each (dedup by key), judges
  them all at once and posts a label per tile on the overlay's `gear-grid` layer (WORN for items on a hero: the screen
  doesn't say which hero, so they are not judged) → `gear:grid-judged { read, added, counts, failed }`. Tiles not read get
  "✗ <why>" and the row cut off at the bottom "↓ scroll to read" (`status` in `gear:grid`, #82).
  Pictures (#78): both readers send `pics { icon, shot }` (JPEG data URLs) with each item; the consumer keeps them in
  IndexedDB `e7-gear-pics` (keyed by the item's id). Events over 4 KB go to the watcher log without their data.
  Gear page details (#78): "what to do" (`E7GearSim.advice`), the game's screenshot, every number of a screen item
  editable (`item.read` keeps the reading; the item's dedup key stays the reading, so a fix survives a new read;
  "Back to what was read"), the enhance simulator (`E7GearSim.outcomes` / `simulate`, `js/gearsim.js`) or the reforge
  for a +15 level-85 item. **An item opened in the game (#145):** the card on the game lists everything about what to
  do with it (`E7GearSim.details` → lines: what to do now, rolls left, how it usually ends at +15 and after reforge,
  how often it reaches the "keep" line, its speed now / at most / how often it ends at the "always keep" speed, the
  reforge with every number that changes, the weakest substat and what to change it to, a set tier list's reason, whom
  it suits); `js/gearsim.js` is loaded in `vision.html` and `live.html` for that; the Full format's labels say
  `ROLL SPD` for a piece only the speed rule keeps. Upgrades tab: a "Roll for speed" list (`upgradePlan().speed`). Screen items marked `worn` (from the Full grid) are always Keep.
  Designs (#79, `js/geararts.js`): the middle of the item picture is fingerprinted; the panel reader also reads the
  item's name (white text, `gearName`) and the consumer learns design → name / slot; the grid reader looks each tile's
  design up (name; slot when the "all" tab is open). Moves and presets (#79, `js/gearbuild.js`): hero stats = RexQian
  formula with the bundled base stats; with an Aria file also the artifact, exclusive equipment and imprint (#153:
  `withExtras` gives the base `extra` / `xv`; `js/gear-app.js` `BASE` is a Proxy that adds them per hero from `gs.units`,
  the copy wearing the most gear); a gear.txt has none of them; "Try it on a hero" in the item details; `gs.moves` (a to-do
  list, the app never changes the game) and `gs.presets` in the gear store (`GearStore.load` keeps them, so the
  watcher's saves don't drop them).
  Pictures for gear.txt items (#80): a design with the same name and slot (`designByName` in `js/gear-app.js`) gives its
  picture (`art:<id>`), shown zoomed to the middle with the item's own level / enhance / set / hero on top; drawn art
  only when no design matches. Since #88 also by the game's design code (`designByCode`: a design learns `codes`
  whenever a screen item matches a gear.txt item), and a gear.txt item read from the screen shows that reading's
  picture. gear.txt ↔ screen (#88, `js/gearmatch.js`): an item read with all its numbers is that gear.txt item
  (`fromFile`; the readers take its set and learn the badge, the consumer sets `fileId`); on the hero screen each
  slot is the one gear.txt item on that hero (copy told apart by `unitOf`) → set from it, badge learned in
  `e7-gear-setbadges-hero`, slot linked to it. "Item upgrades" (#80): `E7GearSim.upgradePlan` → enhance next / reforge / modify a
  substat, cached per evaluation; a row opens the item.
  Auto-gear (#92, `js/gearauto.js` `optimize`): per slot the ~11 most promising items (goal weights; wanted sets get
  places of their own), every combination tried with summed vectors (`finish` = `E7GearBuild.heroStats`, checked in the
  tests); minimums, a 4-piece and a 2-piece set; top 5, or the closest when none meets the minimums. Card "Auto-gear a
  hero" (pool: free + own / + heroes you don't gear or aren't gearing / + any hero), "Save as a preset", "Show the
  moves". Free up space (#93, `js/gearclean.js` `plan`): spare items only (the game counts no worn items): extract /
  sell verdicts and dominated duplicates, locked ones apart, parking on "don't gear" heroes' empty slots; never worn,
  preset, upgrade or enhance items. gear.txt's lock field `l` is read since #93. Since #100 the extract list is grouped by
  slot and set (the game's inventory filters) or least valuable first, with "done" ticks (`gs.cleaned` { id: at },
  dropped once the item is gone).
  Whole gearing list (#95): `E7GearAuto.planAll` in `gs.priority` order (▲▼ in the card), each hero from what is left
  (no item twice; heroes further down the list and "don't gear" heroes give items; others only when asked), per hero
  `gs.targets[code]` ({ goal, min, set4, set2 }, saved from the Auto-gear form) or by class with speed ≥ 97 % of now;
  "Save them all as presets", "Show all the moves". `wearing(code)` takes one copy of a hero (gear.txt `unit`). Since #151 a hero whose board target has `lock` is left out and gives no items.
  Roster board (#147, `js/gear-board.js` + `js/gearplan.js`; in the manner of e7rtabot's "Maid Cecilia's Inventory", our
  own code): the card on top of the Heroes tab. The heroes of `gs.priority` as a strip (the order = who picks first), one
  hero at a time: eight stats, "Stat priority" (the stats that matter in order, each with a minimum and a cap), the 4- /
  2-piece sets, the six items; "Set priority" on the side (a row per set with the heroes asking for it). "Put my geared
  heroes on" = every hero wearing six items, on the sets they wear (`autoArrange`; a set you chose stays). "Run" gears
  them one after another (`E7GearAuto.planAll` per hero with `opts.order` / `opts.cap`: the score is the listed stats in
  gear-score points, weighted 1, 0.8, 0.6, 0.45 … down the list; minimums and sets as before), from spare items, the
  heroes on the board, the "don't gear" heroes and, when ticked, every other hero. A run is saved as item ids
  (`gs.board.runs`, the last 3) and shown next to "Now"; "Swap checklist" (`journey`) lists what to put on, hero by hero,
  with ticks (`gs.board.done`). Since #148: "Swap items" (`E7GearPlan.SWAPS` → `optimize`'s `keep: { ids, bonus }`: an
  item the hero wears is worth that many score points, so it is only swapped for a bigger gain), "Keep this gear" on a
  hero (`lock` in their target: their items leave the pool before anybody picks) and "Stop" (a stopped run saves
  nothing). Nothing is changed in the game. The older one-line list, "Gear them all" and Auto-gear
  stay below and read the same targets (`targetOf` in `js/gear-app.js` turns a board target into optimizer options).
  Verdicts (#90): `evaluateAll` lets a hero be the upgrade target of at most `PER_SLOT` (2) items per slot, the best
  fitting (an empty slot used to make every item of that slot "an upgrade"); `skip` heroes are never targets. The
  presets card's "Now" tab draws `heroBoard` (the game's equipment-screen layout: picture, stats, set bonuses, two
  columns of items; a click opens the item).
  Score (#83): `RTAGearSort.gameScore` = the game's Equipment Score read from the screen (`item.gameScore`, panel and
  Full tiles) else WSS + 26 × main share − 1; `rules.scoreMode` 'game' (default) / 'wss' picks what the page and overlay
  show; rules stay in WSS (+25 shown in game mode). Readers keep a small picture per panel / tile already read and
  reuse the result (no second reading).
  Hero screen (#84): the consumer links slots to known items (`item.wornBy`) and keeps `gs.heroSeen[code]` (real stats,
  slots); the Gear page's `wearing(code)` uses it when newer than the gear.txt import; try-on / presets start from the
  real stats + the estimated change. Item windows opened there (#86, reader `hero-gear-item`; since #151 read as the inventory panel is since #149: strict "same window" check on the text pixels, two still looks, one reading from `ctx.freeze()` with the lines side by side; anchored on the yellow
  score line) publish `gear:item` with `wornBy`; the consumer matches by main stat + substats. `gs.priority` (#86): the
  heroes you are gearing; `evaluateAll(…, { only })` limits suggestions to them.
  Set tier lists (#132, `js/settiers.js`, Set tiers tab): the owner copies tier lists by hand (set + RTA/PvE/GW + Top /
  Good / Niche / Avoid + heroes), each list its own source with on/off and a trust weight. `E7SetTiers.sortMap` →
  `evaluateAll(…, { tiers })` (Gear page and the watcher's gear consumer) → `heroProfile(…, tier)`: `fit` adds the
  rating (Top +8, Good +6, Niche +3, Avoid −4, × trust; instead of the +5 for a set the hero wears when stronger);
  `best[]` entries carry `tier` (the reason with the list names), the item's reason gets it when it is kept / enhanced
  for that hero; ★ / ✗ next to the hero on the Items tab; Auto-gear shows the hero's rated sets (click = put in the form).
  `RTAGear.SETS.WeakeningSet` is a 4-piece set since #132, `WarfareSet` since #135 (both were 2 by mistake).
  #134 / #135: three BUILT-IN lists (`E7SetTiers.BUILTIN`, from the owner's pictures of videos: Weakening / Fervor,
  Riposte / Reversal, Warfare / Pursuit) count by default; only their on / off and trust are stored; "Make my own copy" for an editable list.
  **From a picture** (Set tiers tab: button, paste, drop): `E7TierPic.find` → icons matched with `E7FaceFine` (#138; before: `RTAFaces`)
  against `E7Icons.loadFine()` (game icons, skins, the official site's icons, the bundled epic7db.com icons that look
  different `js/sources/epic7db-icons.js`; progress "Naming the heroes: x of n"); `js/faces.js`, `js/facefine.js`, `js/sources/wide-portraits.js`, `js/sources/epic7db-icons.js`, `js/vision/icons.js` are loaded
  when first needed; a story copy `c0…` is mapped to the playable hero) → labels cut, made black on white, read with
  tesseract.js → `parseLabel` → a check panel (unsure heroes orange and not ticked) → saved as a new own list.
- **Guild War:** records go through `RTASync`; `RTAGuildWar.buildState` builds the state, the newest copy of each record
  wins. Dots come from `targetVerdict`/`teamVerdict`, using your roster and speeds (computed from the RTA store's
  `fribbels.builds` with `RTAGear`), the guild's attacks (`winSpeeds`) and the enemy's recorded speeds across all
  wars/seasons. The pop-out is `js/guild-pip.js`; "Watch game" (`js/guild-watch.js`) starts the game watcher, whose `guild-name`
  reader sends `guild:name-read`; the page matches it (`matchPlayer`) and posts the overlay layer `guild`.
- **Hero card:** `js/heroinfo.js` combines tags from `my notes` / `guild` / `ceciliabot` (`RTARoster.tagSources`),
  skill notes per source, CeciliaBot skill text (`CeciliaBot.loadHero`), and an epic7x link. Pages plug in storage with
  `HeroInfo.configure`.
- **Built-in layout** (DEVLOG #25): in window mode the title bar is cut off (`GameArea.window16x9`, same rule in
  overlay.html), so the game picture is 16:9; `js/auto.js` `regions()` = `E7Layouts.effective(own boxes, layoutFor(w,h))`.
  Your boxes (`rta-helper-v2`.`auto.regions`) only hold what differs from built-in. Auto tab card shows per-part status.
- **Game area** (`js/game-area.js`): every reader (RTA `auto.js`, Guild `guild-watch.js`, Gear `gear-scan.js`) passes its
  capture video through `GameArea.wrap(video)`. The first time (or when the capture size changes) the user boxes the
  game window; from then on readers get a canvas holding only the game (refreshed every 100 ms), so all calibration
  boxes are fractions of the game, not the screen. In desktop mode `overlay.html` maps overlay positions back to the
  real screen with the same box. Test: `tests/e2e/game-area.e2e.js`.
- **Desktop app** (`desktop/main.js`):
  - Serves the files at `e7://app/` (one origin, so storage and channels are shared).
  - Auto-approves `getDisplayMedia` for the chosen display.
  - Overlay window: transparent, click-through, always on top, `setContentProtection(true)` so readers never read it.
  - Ctrl+Shift+O / Ctrl+Shift+E.
  - **Gear file re-imported by itself** (#94): `config.gearFile` (the file the user chose: gear.txt or the Fribbels
    optimizer's `Documents/FribbelsOptimizerSaves/autosave.json`), watched with `fs.watchFile` (3 s, 2 s quiet), IPC
    `e7:gear-file` (info / choose / autosave / stop / read) and `e7:gear-file-changed`; preload `E7Desktop.gearFile`.
    The game watcher (`vision.html`) runs `E7GearFile.follow` (js/gearfile.js): imports when the file is newer than
    `gs.fileMtime` / another path than `gs.filePath`, publishes `gear:file-imported`; the Gear page follows through the
    storage event and shows the state (`#gf-box`). gear.txt items now keep the game's id first (`ingameId`).
  - **Capture** (`config.capture` in the app's `config.json`): `{mode:'window', id, name}` = only the game window
    (picked in `desktop/picker.html`, matched again by id then title), or `{mode:'screen', …}`. `null` → the picker
    opens on the first `getDisplayMedia`. Since #87 the picker opens BY ITSELF at most once per session (closed
    without a choice → never again by itself; "window not found" asked once); the menu / `pickWindow()` always opens
    it (`pickerDeclined`, `notFoundAsked` in `desktop/main.js`). Pages see it through `desktop/preload.js` → `window.E7Desktop`
    (`capture()`, `pickWindow()`, `onCapture()`, `zoom()`/`onZoom()`); `js/game-area.js` skips the box in window mode, `overlay.html` uses no
    mapping. Menu **Game window**.
  - **Overlay follows the game window** (Windows): `desktop/wintrack.js` runs one PowerShell loop reading
    `DwmGetWindowAttribute` / `IsIconic` / `GetForegroundWindow` (read-only); the overlay is moved to the window
    (`screen.screenToDipRect`) and hidden when it's minimized or another program (not the game's process, not this app) is in front.
    The script runs from `<userData>/e7-wintrack.ps1` with `-File`; a failure (stderr + exit code) comes back as `{failed}`.
    Third argument `1` (#110, `config.rclickSnap`, menu Game window): while the game is in front it also reads the right
    mouse button (`GetAsyncKeyState`, ~25 ms; the left one when buttons are swapped) and prints `rclick <ms>` (pointer on the
    game at that moment) → `rightClickSnap(at)` → 'snap' { at } to the watcher.
  - **Updater** `desktop/updater.js`: installed app = electron-updater (GitHub provider, asks before download, restart to
    install); portable = GitHub API `releases/latest` → download `*-portable.exe` as `<exe>.update` → `.cmd` swaps it
    after exit. Checks 3 s after start (retry after 5 min, again every 6 h) and from the menu; the menu line under
    "Check for updates…" says when the last check was and what it found (DEVLOG #48).
  - Pop-outs (`js/pip.js`, `js/guild-pip.js`) use `window.open` in Electron: Document PiP's `requestWindow` hangs there.
  - **Zoom is per origin** in Chromium, so all `e7://app` windows share `config.zoom`. The overlay therefore never calls
    `setZoomFactor`; `overlay.html` scales items by `overlayZoom / zoom`.
  - Window mode on Windows: the overlay is hidden until the game window is found (retried every 4 s). If the tracker fails
    or doesn't answer within 5 s, the overlay covers the game's display instead (`ovStatus.fallback`), the tracker is retried
    at most once a minute, and the reason is shown by Overlay → Overlay status / `e7:overlay-status`.
    `E7_TEST_WIN=1` makes the app behave as on Windows (tests: `tests/desktop/overlay-status.js`).
  - Text size: pages open at 125% zoom (`config.zoom`, saved in the app's config file). View menu: Ctrl+= bigger,
    Ctrl+- smaller, Ctrl+0 back to 125%. Overlay menu: bigger/smaller overlay text (`config.overlayZoom`).

## 6. Testing

**Before every push: `bash tests/check-all.sh`** (DEVLOG #112; in a cloud session run it in the background and wait for
it). One command for all of the below:
- unit tests;
- browser tests, 3 at a time, with a failed one run once more alone and named as flaky;
- the desktop build and its 6 routine checks (one retry each);
- the browser output compared with the committed `tests/e2e/expected.log`. Times, dates and ids are left out by
  `tools/normalize-log.js`, so only real changes show; read them;
- the commit rules: DEVLOG.md changed, no e-mail address in the diff.

Logs go to `.check/` (git-ignored). Use `--quick` (no desktop) while working, `--only <part of a test name>` for one
area, and `--accept` when the new output is right (commit `tests/e2e/expected.log` with the change).

Counts at DEVLOG #63: **180 unit tests, 41 browser tests, 14 desktop checks.** Unit and browser suites were green at
that commit; which desktop checks were run is in the devlog entry.

- **Unit:** `npm test` (Node 18+; `node --test tests/*.test.js`), a few seconds. One file per pure module;
  `tests/_world.js` is a made-up world with planted effects shared by the model and planner tests.
- **Browser end-to-end:** `bash tests/e2e/run-all.sh` (about 25 minutes since #59; in a cloud session start it in
  the background with a 30-minute limit, or it is cut off). It serves the repo on :8766 and runs every
  `tests/e2e/*.e2e.js` with Playwright (pre-installed in cloud sessions). Each test prints what it found and ends with
  `errors: []`; the runner fails otherwise. **The tests print, they do not assert:** `errors: []` only says nothing
  crashed, so read the printed lines of the tests that cover what you changed. They need internet (portraits, OCR library from jsDelivr, CeciliaBot).
  Run one alone: `python3 -m http.server 8766 &` then `node tests/e2e/<name>.e2e.js`.
  - Real screenshots of the owner (names replaced) are in `tests/fixtures/screens/`; tests that use them:
    `gw-fortress`, `gw-war-names`, `gw-scripts`, `gw-result`, `gw-offense`, `gw-states`, `gw-shared`, `gw-autowar`, `gw-standby`, `gw-defense`, `rta-draft`, `rta-match`, `rta-cr`, `rta-art`, `arena`, `gw-overlay`,
    `rta-real-screens`, `faces-real`, `teach`.
  - The record site is replaced by a stand-in (`window.__e7RecordsTest`) serving one real page of games
    (`tests/fixtures/records/battle-list.json`, names replaced): `records`, `seasons`. `topmodel` puts 6,000 made-up
    games into the records database and checks the model, team plans, turn order and the statistics tab.
  - Dialogs: `tests/e2e/_ask.js` (`autoAsk(ctx)`, `ask(page, value)`) answers the in-page questions.
- **Desktop app:** `tests/desktop/*.js` drive the **packaged Linux build** under Xvfb + Openbox:
  `cd desktop && npx electron-builder --linux dir --publish never`, then
  `xvfb-run -a bash tests/desktop/withwm.sh tests/desktop/<name>.js desktop/dist/linux-unpacked/epic7-engine-desktop`.
  Rebuild after every change to `desktop/` or the pages. `records-live.js` makes about 25 REAL lookups on the record
  site (not part of routine runs). `E7_TEST_WIN=1` makes the app behave as on Windows.
- **Real top-player games** (to judge changes to the model, planner or statistics): `node tools/dev/collect-top-games.js 100`
  (about 12 minutes of spaced lookups, writes the git-ignored `tools/dev/out/top-games.json`), then
  `node tools/dev/model-report.js`. The reference numbers are in that script's header and in DEVLOG #45 / #51 / #52.
- **Not possible here:** Windows, the real game, a real Firebase project. Say so in the devlog's "Not tested".
- After a change: `bash tests/check-all.sh` (see the top of this section), then write the devlog entry with what was
  tested and what wasn't.

## 7. Status notes per feature (newest first; §0 has the overview)

**PvE teams read from the game** (DEVLOG #130): `js/vision/readers/pve-team.js` (`pve-team`, `pve-stage`) → `js/pve-log.js`
(next to the watcher) → `E7PvE.fromGame` → `e7-pve` → the PvE page (storage event). Only the three-team screen (Advent)
is read, measured on 2000×1070; boss + difficulty from the last difficulty screen (Start cost = the difficulty's
cost). Not read yet: one-team screens (Hunt …), the result screen (runs are not logged by themselves).
Since #131 also the Expedition (parchment of the posters, then "Expedition Period") and the Trial of Constellation
(one glowing portrait of five, then "Info: Constellation" or "<difficulty> Difficulty" + "CLEAR") → `e7-pve-progress`
→ the PvE page's Progress card (`#pve-progress`).

**Five features built in parallel** (DEVLOG #125-#129, merged in one commit):
- **Daily automatic backup** (#125): the game watcher window (`vision.html`, always running, same `e7://app` origin) runs
  `E7AutoBackup.run()` 10 s after start and every 3 h: IPC `e7:auto-backup` `{ op: 'status' }` → when due (on, last one
  ≥ 20 h ago) `E7Backup.pack(localStorage)` → `{ op: 'save', text }`; main (`desktop/autobackup.js`: `fileName`, `due`,
  `pruneList`, `check`, `list`, `save`) writes `.part` then renames, keeps the newest 10, stores `config.autoBackup.lastAt`.
  Also `{ op: 'set', on }`, `{ op: 'open' }`; only `e7://app/` frames; the folder is built in main. Preload
  `E7Desktop.autoBackup.status / save / setOn / open`. Home Backup card `#autobackup` (desktop only); menu Orbis Lens →
  "Open the folder with the daily backups". Desktop test `tests/desktop/autobackup.js`.
- **Cards** (#154): the gallery frame and E7gear's card program are E7gear's; the app only shows / downloads (pinned) / starts them. Links that open new windows from any page now go to the browser when they lead to another site (`setWindowOpenHandler` in `desktop/main.js`).
- **Secret Shop refresher** (#144, the one part that clicks in the game; rule 6): Summon page card → `E7Desktop.shop.*`
  → `ipcMain 'e7:shop'` (only `e7://app/` frames) → `desktop/shopbot.js`. The clicking is the engine of "E7 Secret Shop
  Refresh" 0.3.0 (`runtime\E7ADBShopRefresh.exe --background-session --budget … --delay … --stop-key … --random-offset …
  --tap-jitter … [--gold-cap …] [--buy-friendship] [--skip-covenant] [--skip-mystic] [--dry-run]`; it prints
  `E7GUI_STARTED`, `E7GUI_STATS {refreshes, skystone_spent, covenant, mystic, friendship}`, `E7GUI_MOUSE_STOPPED
  {reason}`, `E7GUI_MOUSE_PAUSED` / `RESUMED`; `STOP` on its input (or the input closing) stops it; release 0.3.0 has no
  `--pause-limit`, and stops on any argument it does not know). The game runs as administrator, so the engine is started
  through Windows' administrator question each time; the app itself stays a normal program and reads `run.log`.
  Every change of a run is sent to all windows (`e7:shop-changed`). Tests: `tests/shopbot.test.js`,
  `tests/shopbot-desktop.test.js` (stand-in engine `tests/fixtures/shop/fake-engine.js`; the PowerShell script for real
  with `E7_PWSH`), `tests/e2e/summon-shop.e2e.js` (the card with a stand-in bridge), `tests/desktop/shop.js` (packaged
  app). **Never tested with the real engine, Windows or the game** (see DEVLOG #144 for what to check first).
- **Idle Forge helper** (#152, the second part that clicks; rule 6): PvE page card `#forge-card` (`js/forge-app.js`).
  Test / Start publish `forge:watch { on, ms }` every 2 s; the reader `forge` (`js/vision/readers/forge.js`, ready only
  then) reads text at places measured on the owner's 2000 × 1070 pictures (`E7ForgeBot.POS`, `CARDS`; anchors middle /
  left / right edge) and publishes `forge:screen { kind, t, silver, storage, full, total, level, cond, cards, at, texts }`
  once the same kind was seen twice; button places in `at` are where their text was found (`ocrWords`); the silver
  counts only when two filters read the same amount. The card runs `E7ForgeBot.decide` (one step: click / back =
  right-click / wait / stop; sells when full or at the chosen %, the cheapest affordable upgrade above the silver to keep,
  the challenge when the level bar is full and all conditions are met; stops on the same click 4× without change, 15 s
  off the forge, time up, an unknown question box), waits the pause, nudges the place up to 0.6 % of the height and calls
  `E7Desktop.forge.act({ fx, fy, button })` → `ipcMain 'e7:forge'` → main maps the place onto the tracked game window
  (`gameState`, as the overlay) → `desktop/forgebot.js`: an administrator PowerShell (`CLICKER`, started once per run with
  `elevatedArgs` from shopbot.js) reading `cmd.jsonl` and answering in `run.log` (`E7FORGE_READY` / `DONE {id, ok, why}`
  / `END {why}`). Before each click: game window exists, is in front, not covered at that pixel, the pointer where it
  was left (else "you moved the mouse": end); glide = the Secret Shop engine's (smootherstep 0.12–0.38 s, 16 ms steps),
  press 80 ms; the stop key ends it. "paused: …" answers (game behind / minimised) wait up to a minute. Tests:
  `tests/forgebot.test.js`, `tests/forgebot-desktop.test.js` (`tests/fixtures/forge/fake-clicker.js`),
  `tests/e2e/pve-forge.e2e.js` (the owner's five pictures, a whole run with a stand-in clicker). **Never tested on
  Windows or the game.**
- **This week** (#125): home card `#home-week` from `js/weekly.js` (local storage only; a guild shared live keeps its
  records in Firebase, so the line says only attacks kept on this PC are counted).
- **War plan on the game** (#126): overlay layer `guild-plan` (`js/guild-watch.js`, top left beside the game's "Guild
  War" title, click-through, `cls: 'ov-plan'`; `overlay.html` card items may carry `cls`), only while the gate
  `E7GWPlan.gateStep / gateOn` says a Guild War screen is on (taught GW screen; any Guild War reader fact or the new
  beat `guild:here { screen }` from the overview / fortress-map readers holds it 20 s; off on another taught screen, RTA /
  gear / arena readers, standby, watcher stop, 6 s after a GW page was left; snaps skipped), "Watch game" runs, the switch
  `e7-guild-conn.planOverlay` (default on) and something is planned. `guild:here` is not logged nor listed.
  `GuildApp.planNow()` gives the card, the overlay and the pop-out (`js/guild-pip.js`) the same plan; `GuildWatch.planGate()`.
- **Look up all enemies** (#126): `#gw-lookup` on the Guild War tab (desktop only, `E7RecordsApp.available()`):
  `E7GWLookup.pending` (each player once, none looked up in the last 12 h, standing defenders first, fortresses in game
  order, keep last) → one at a time through `E7RecordsApp.lookup` with a 1.5 s pause, Stop, stops after 3 errors in a row.
  Each enemy card shows `E7GWLookup.summary` from the cache, "more" opens the whole record without a request.
  `GuildApp.lookupAll / lookupSettings / lookupState`. The looked-up players' cache keeps 60 (was 30).
- **Ban forecast** (#127): `rebuildTop` → `loadModel` → `loadBanFit` (kv `banfit`) → `E7RecordsApp.banFit()` →
  `RTAApp.banForecast()` → panel `#ban-forecast` in the draft insights (all ten picks known, until their ban is in), the
  model line `#top-model-line` (likely ban with %), the overlay post-ban card (`js/auto.js`). Sources apart: top players,
  official record (the looked-up opponent's `bans`), learned (my matches). The model's "best ban" still assumes they ban
  the costliest hero, so the two can name different heroes.
- **Opponent per hero** (#127): `playerHTML(e, focus, { owned, mine })` in `js/records-app.js` adds "Their win rate
  with" (top 6) and "Against your heroes" (left out on the Guild War page); < 3 games greyed (`.oph-few`). Players tab
  details show a looked-up player's record strip (`.pl-record`).
- **PvE → Gear** (#128): `E7PvE.gearLink` → `gear.html#autogear=<code>&pve=<setup id>&spd=&chc=&chd=&eff=&efr=&hp=`;
  `js/gear-app.js` reads it on load and on `hashchange` (Heroes tab, Auto-gear filled and run at once; goal from the
  hero's remembered target, else by class), row `#ag-pve` steps through the setup's heroes (reads `e7-pve` only). PvE
  reads `rta-helper-v2` only (`E7PvE.myHeroes`: owned, speeds, full stats by `E7GearBuild.heroStats`). gear.html loads
  `js/pve.js`; pve.html loads `js/gearbuild.js`.
- **Top players by draft position** (#129): card `#ts-at` (selects `#ts-at-pick` = draft pick 1..10, `#ts-at-after` =
  `opp:<code>` / `own:<code>`) from the model's drafts table (`stats.drafts`, games with a known first pick, model
  weights; memo per model / position / "after"); element / class selects `#ts-el` / `#ts-role` (roster keys: `wind` =
  Earth, `assassin` = Thief, `manauser` = Soul Weaver) filter the hero table and that card. `E7TopStatsUI.view` has
  `element`, `role`, `at`, `after`.

**Seasons** (DEVLOG #48): season list of the record site cached in `localStorage['e7-records-seasons']`
(`js/records-app.js`, once a day); `E7Records.seasonTable / seasonForDate / seasonOfMatch`. `js/app.js` `derive()`
filters `cache.enabledMatches` by `settings.seasonScope` (`all` | `current` | a season code; `cache.sourceMatches` =
before the season filter, `cache.scopeCode`, `cache.nowSeason`); History card `#hist-season`. `js/records.js` is
loaded BEFORE `js/app.js` in `rta.html` for this. Top players: `TM.build(rows, { onlySeason })`,
`E7RecordsApp.modelFor(code)`, selector `#ts-season` on the statistics page.
**Updates at start:** `desktop/updater.js` (3 s after start, retry, every 6 h, `statusText()` in the menu);
`js/records-app.js` `autoTop()` (top players' games when older than 6 h; `cfg.top.auto`).


**Top players statistics tab** (DEVLOG #47): `rta.html` `#tab-top` / `#top-stats`; tables from `js/topstats.js`
(`E7TopStats`, pure) over the stored model (`E7RecordsApp.topModel().stats`) and, for builds, the stored games;
drawn by `js/topstats-ui.js` (`E7TopStatsUI.render`, hooked into `RENDER.top` in `js/app.js` and
`E7RecordsApp.onTop`). Rows use `data-ts` (not `data-hero`, which opens the app's hero card). Since #49: `TS.trends`
(week against week), column "Me" and block "You" from `RTAApp.cache.stats` / `cache.builds`; `#tab-top` is wider.


**DEVLOG #64–#65** (the owner's PC with #63):
- In the owner's game a hero is never clicked: the one HOVERED in the list is shown on the card; Confirm (or the
  time running out) makes it the pick. The tracker's `held` is that hovered hero.
- `rta-draft.js`: only a read scoring ≥ 0.80 may fix a side's card place (`anchor`); empty cards
  (`E7Draft.isEmptyLook`) are never heroes; `rta:draft.seen` = each card's last read (logged at ban / formation).
- `js/auto.js` `playedAt`: a draft that reached ban / formation is a played match; half-read ones are left to the
  official record import, never filed as walkovers.
- (#66) `E7Draft.toBoard` keeps an unread card BEFORE a read one as `?unseen-<side><i>`: never cut a pick list at
  the first gap (that emptied the whole RTA page). The Draft tab shows such places as "?"; count places with
  `draft.actions`, not `draftView` (which leaves placeholders out).
- (#67) The owner's game window can show its Windows title bar (maximised, not borderless), with a few black rows
  above it. `js/frame.js` skips those black rows; when card scores on the owner's PC are all low (0.5–0.7), suspect
  the frame first (all positions shift together).
- (#68) The owner can send at most 5 pictures / 30 MB per message: ask for Developer → "Pack the newest screenshots
  into one file for Claude" (one zip on their Desktop, `desktop/pack.js`) plus the text report. The RTA mini window's
  height is set by `desktop/main.js` (`setContentSize`), not by the page.
- (#69) CR bar: watcher reader `rta-cr.js` → `rta:cr` → `js/auto.js` `onWatcherCR` → scouting speeds. The game's bar
  has 100 % at the BOTTOM (`E7Draft.CR_BAR`). The old `readCR` on the RTA page (drawn box) is still there but is not
  needed. Speeds need the owner's own speeds (gear.txt builds or typed).
- (#70) Profile art: `rta-art.js` reads the opponent's card on the versus screen, remembers it with the battle bar's
  name (`localStorage['e7-rta-arts']` + pictures in IndexedDB `e7-rta-arts`), and `rta:art` names a known opponent
  before the draft (`draft.opponentFrom = 'profile art'` = a guess the battle replaces). Gallery: RTA → History.
- (#71) New module **Arena** (`arena.html`, `js/arena-app.js`, pure `js/arena.js`): readers in
  `js/vision/readers/arena.js` (opponents list, set-up, result), the log kept by `js/arena-log.js` next to the watcher
  (`localStorage['e7-arena']`). New pages must also go into `desktop/package.json` → `extraResources.filter`.
- (#72) Snow on Guild War pages: `E7GWResult.pageAt` counts the share of the strip in the slate colour (≥ 0.7),
  `guild-name.js` needs 3 misses before "left" (which clears the overlay card), `guild-defense.js` reads icons from
  the darker of two looks. Test with snow: `tests/e2e/gw-overlay.e2e.js`.
- (#73) Clickable overlay: item `kind: 'pin'` with `pin: { layer, id, key, name, lines, options, input }` (since #101 the Guild War
  markers sit beside the defender's red circle via `dxH`, an x offset in game heights; the card opens right of the marker, upwards); overlay.html
  sends `{ action: 'pick', layer, id, key, value }` on the 'e7-overlay' channel; the page that posted the pin handles it
  (Guild War: `js/guild-watch.js`). Desktop: `setIgnoreMouseEvents(true, { forward: true })`, IPC `e7:overlay-mouse` /
  `e7:overlay-focus` (overlay page only). Never send anything to the game.

**DEVLOG #63** (the owner's real arena match):
- Round icons for every reader come from `window.E7Icons` (`js/vision/icons.js`): the game's own icon files from
  the community repository (source `game icon`), the official site only as a fallback; skins flagged `skin: true`
  (`base()` without them, `all()` with them; `guild-defense.js` `readIcon` tries without skins first). The official
  site's icons are older artwork for about half of the heroes: never go back to them for reading the game.
- Draft tracker (`js/draftscreen.js`): `prePick` (pre-ban window), `banIdx` / `bans` (darkened cards on the formation
  screen, `cardLook` / `isBannedLook`), `toBoard` gives `postbans`; `js/auto.js` `applyBoard` applies them.
- RTA store: a match / draft may carry `fun` (+ `funWhy`); `derive()` leaves fun matches out of everything counted.
  `App.markFun(why)` (not again after "Count it after all": `draft.funOff`). `js/auto.js` `onWatcherBattle`.

**DEVLOG #62** (what the owner's PC showed after #61):
- Readers must not depend on screens the user taught (`screen:` in `V.register`): an old example from another
  window size silently switches the reader off. `guild-name` / `guild-defense` gate themselves with
  `window.E7GWPage.shown(ctx)` (`E7GWResult.pageAt`, the name panel's flat colour). `guild-fortress` still has
  `screen: 'gw-map'` (built-in signatures only; nobody can teach it from the UI).
- "Seen in game" card (`js/guild-watch.js`): `saveFort()` after every reading / change (no Save button);
  `whoIs(d)` + `fillFromPage(d)` put a page name on its defender; `unsure = E7GWMap.unsureName`; rows in
  `.gw-fort-rows` (css/styles.css). `GuildApp.saveFortress` identifies a defender by `fortIndex` + `pos` (keep:
  `fortIndex` + `keep`), renames (`aka`), keeps `nameSure`.
- Rarely needed buttons live in `<details class="more-tools">` (rta.html Auto tab, guild.html). Browser tests that
  click one of them open the fold first.
- The owner's wish, standing: **automate, fewer clicks, easy to read**. Before adding a button, ask whether the app
  can decide by itself and show the result with an undo or a correction instead.

**DEVLOG #61** (unsure names, shared scans, RTA results):
- Unsure name = not `known`, not `official`, not `fromPage`: ⚠ on the card (`askFort` = the box that waits),
  overlay layer `guild-fort`; `fillFromPage(d)` in `js/guild-watch.js` puts the next `guild:name-read` into it.
  The map reader sends `guild:fortress { away: true }` when the map is left.
- `E7Names.read(..., { clean: true })` for names on plain panels → `pickRead(..., { keepLatin: true })`.
- Places: players in `guild:fortress` carry `pos`; `saveFortress(fort, players, side, { index })` stores `pos`
  and `fortIndex`; `e7-gw-fort-cache` (written in the records' subscribe callback of `js/guild-app.js`) lets the
  reader reuse names (`fromGuild`). Targets saved before #61 have no place: they are read as before.
- RTA: `maybeReadResult` runs on `confirmShown()`; ten picks without bans → `recordResult(r, 'auto',
  { bansUnknown: true })`; `boardSummary()` shows the watcher's board; trace pictures per match.
- When the owner sends a diagnostic report ("Copy report for Claude"): the lines "draft from the game watcher"
  show what `js/vision/readers/rta-draft.js` saw (own / enemy = recognised heroes); the slot table below it is the
  PAGE's own old reader and is expected to be empty in the desktop app.

**RTA, DEVLOG #60** (a match that ends during the draft): `js/auto.js` `maybeReadResult` reads a result with an
unfinished draft only while `confirmShown()` (the result screen's green Confirm button, `rtaConfirm` in
`js/layouts.js`) and a match is going on → `RTAApp.recordWalkover(result, source)` → `store.walkovers` (apart from
`store.matches`; never used for statistics), draft cleared, card `#hist-walkovers` on History. Test hooks:
`RTAAuto._confirmShown()`, `RTAAuto._resultState()`. Loading a screenshot switches the reader's follow mode off:
tests call `RTAAuto._setLive(true)` after each load when they need "a match starts".

**Guild War, DEVLOG #59** (a war in progress):
- `findBadges` returns `{ x, y, r, state, busy?, dim? }`: `busy` = "Battle in Progress" badge; `dim` = a dark
  destroyed badge on the enemy's side (state `beaten`), kept by the reader only with a name under it.
  `FORT_PLACES[fort]` = the fixed places ([x from the middle, y], units of the picture's height);
  `placesToCheck` adds known places with a dark disc the finder missed (`byPlace`, also only with a name).
  When a new look of a badge turns up: measure it with the numbers in that function's comments, add a rule there.
- Map names are centred under the badge: `E7Names.read(..., { centred: true })` → `nameLetters({ tight, centred })`
  → `sym`; `pickRead` believes a centred tight reading over a longer loose one. Only the map reader passes
  `centred`; names on pages and windows are left- or right-aligned.
- Result windows: titles "Successful / Failed Attack", "Successful / Failed Defense", "Attack Draw", "Defense
  Draw"; round icons: swords for an attack (blue won, red lost), shields for a defense (green held, red lost).
- Players' game states seen on maps and pages, not used yet: "Cannot Battle" (I attacked them already), top bar
  "2/3" attacks left, tower hit points, note bubble (megaphone = none, sheet = a note exists; notes are per defender).

**Guild War, DEVLOG #58** (Offense Team screen, the fight, notes, snow):
- Readers in `js/vision/readers/guild-offense.js`; pixel checks `E7GWResult.offenseAt / battleAt / noteAt`; positions
  `gwOff…` (pinned left, centred as the alternative; icons read at three box sizes and the best kept), `gwBat…`,
  `gwNote…`.
- `GuildApp.offenseFromGame(d)`: `lineupsFromGame(enemy, lineups)` (target new / filled / updated with `earlier`),
  `setPending({ enemy, mine, theirs })`, current player set → `js/guild-watch.js` posts the overlay card above the
  name (`lastSide = 'above'`). `battleFromGame` marks the pending attack started → `#war-pending` ("how did it
  go?") → attack records with `token` = `E7GWResult.key(...)`, so the result window of the same battle is 'known'.
- `GuildApp.noteFromGame(d, suggest)` → `#war-note` (which enemy?) → a line on `target.notes`.
- Snow: `guild-fortress.js` keeps the look before (`before`) and reads names from `E7GWMap.darkerOfTwo(before, now)`.
- Order of a normal attack in the game, for whoever continues: map → tap a defender (their page: name, defense,
  Season Log) → Ready → **Offense Team** (pick two teams, Start costs 1 of 3) → fight round 1 → round 2 → (end
  screens not seen yet) → the row appears in both players' Season Logs → result window on tap.

**Guild War, DEVLOG #57** (battle results logged by themselves):
- **The window:** opens from a Season Log row on a player's page. LEFT = the player whose page it is, the title and
  each round's Victory / Defeat are from THEIR point of view, RIGHT = the opponent. Band colour: red = an enemy's
  page, green = one of ours. ✗ on a hero = dead. An enemy's "Successful Attack" is a lost defense of ours.
- **Chain:** `js/vision/readers/guild-result.js` (no screen gating; pixel check `E7GWResult.windowAt` +
  `roundResult` → same picture twice → title text → `E7Names.read` ×2 → 12 × `E7GWFaces.readIcon`) → bus
  `guild:result` (+ the waiting list `e7-gw-results`, so a closed Guild War page loses nothing) →
  `js/guild-watch.js` `takeResults` → `GuildApp.resultFromGame` → `E7GWResult.plan` → records:
  - defense of ours: `defense { warId, member, team, result: 'held'|'lost', attacker, attackerHeroes, heroes, draw?,
    fromGame, token, at }` ×2
  - attack of ours: `attack { warId, targetId, team, defense, by, heroes, result: 'win'|'loss', draw?, fromGame,
    token, at }` ×2 (+ the target created / filled / updated)
  - once per battle (`token` = `E7GWResult.key` of players + results; `#2` when round 1's attackers differ), banner
    `#war-result` with Undo, undone results remembered.
- **Tokens:** `GW.attacksUsed` counts attacks, not records (see its comment). `memberStats` still counts rounds.
- **Positions:** `gwResTitle`, `gwResHeader`, `gwResBand`, `gwResNameL/R`, `gwResRound1/2`, `gwResWindow`,
  `gwResL<round><n>` / `gwResR<round><n>` (`mid()` in `js/layouts.js`: boxes measured on a 2000×1070 picture of a
  centred window).
- **Names:** readings carry `cut: 'loose' | 'tight'`; `pickRead` drops a loose reading that only adds 1–2
  characters at an end and a tight reading that is only a piece of the loose one.

**Guild War, DEVLOG #56** (names anywhere, strongholds, the working card, changing defenses):
- **One name reader:** `js/vision/names.js` `E7Names.read(ctx, picture, box, { lang, world, offerOnly })` →
  `null | { name, raw, known, official, options, lang, pic }`. Steps: `E7GWMap.nameLetters` loose + tight → each read
  in English + the server language (+ `chi_sim` when a Chinese character was read; all three other scripts when
  there is no server language and English is poor) → `pickRead` (`.all` = candidates) → name fixes
  (`e7-gw-name-fixes`) / known names (`e7-gw-known-names`) → `records.near(world, candidate)` for up to 4
  candidates. Used by `guild-fortress.js` and `guild-name.js` (there with `offerOnly`: side unknown). The loaded
  page needs `js/vision/names.js` before the readers (`vision.html`, `live.html`).
- **Enemy / member screen:** teams stand on 3 of 4 places (`gwDef1..6` + `gwDef7`, `gwDef8`); a stronghold's banner
  shifts them down (`E7Layouts.GW_DEF_SHIFTS`); `guild-defense.js` reads every placement and keeps the best.
- **Working card:** `js/vision/hub.js` `setWorking` → overlay layer `busy` (items `{ kind: 'busy', title, done, ask }`,
  drawn top middle by `overlay.html` `.ov-busy`) and bus event `vision:busy { reader, text, done, ask }`
  (`js/guild-watch.js` shows it in `#gw-watch-read`). Auto-clear: 8 s after `done`, 15 s with `ask`, at once when
  the reader's pass ends without `done`, and on stop.
- **Changing defenses:** `attack.defense` (heroes at the time; `lineupOf` in `js/guild-app.js`), `GW.defenseOf`
  prefers it; `GW.defenseChange(target, seenTeams)`; a target team may hold `earlier: [{ heroes, speeds, build,
  until }]`; `#target-changed` in the edit window; `#gw-seen` says "Changed since it was saved".
- **Attacks:** `DEFAULT_RULES.attacksPerMember` = 3, counted per war (`GW.attacksUsed(attacks, warId)` without a day).
- **Game facts** worth knowing: 3 attack tokens per member per war; game day turns at 10:00 UTC (Global), the guild
  hall then shows "Guild Check-In Reward" (a new day is not a new war); "Havoc" = the war score; tower "Defense
  330/450" = its hit points (120 gone after one lost defense); the result windows: see DEVLOG #57 above.
- Fixtures: `tools/dev/redact-gw-screens.py <raw dir> <out dir>` (needs `fonts-noto-cjk`; finds map names with
  `tools/dev/name-boxes.js`); the raw screenshots are never committed.

**Guild War names and running wars** (DEVLOG #55; the name steps were replaced by #56 above):
- `E7GWMap.barKind` tells a map's page indicator (one third lit) from the overview's side switch (one half lit);
  both readers use it. Never start a war from one guild name alone.
- Names: `nameMask` → `letterSpan` → 96 px crop → `ctx.ocr(c, { line, full, lang })` in English + the side's server
  language (`e7-gw-forts`.`ourServer` / `enemyServer` → `langFor`), else all three when English is poor → `pickRead`
  → known names / fixes → `E7Desktop.records.near(world, text)` (official spelling; tests: `__e7RecordsTest.near`).
  Each player in `guild:fortress` may carry `pic` (JPEG of the name), `official`, `options`, `lang`.
- Overview: `guild:forts` also has `ourServer`, `enemyServer`, `endsIn`, `endsAt`; war records get `endsAt`,
  `enemyServer` (`GuildApp.warEndsFromGame`).
- Fixtures with replaced names are built by `tools/dev/redact-gw-screens.py` from raw screenshots (needs
  `apt-get install fonts-noto-cjk` for the Japanese ones; the raw pictures are not in the repository).

**Overlay rules** (DEVLOG #54): the RTA layer is posted only while `rtaOnScreen()` (js/auto.js; fed by the draft
reader's `rta:stage` heartbeat); every overlay layer is repeated by its page every 5 s and dropped by `overlay.html`
after 15 s of silence or on the page's `pagehide`.

**Team plans** (DEVLOG #52): `js/teamplan.js` (`E7TeamPlan.search(engine, { own, enemy, taken, meFirst, pool })`,
pure; uses `Engine.rows` per slot, `Policy.slot / pair`); shown by `renderInsights` in `js/app.js` (`#team-plans`)
on my pick turns when a model exists.

**Turn order** (DEVLOG #51): `js/topmodel.js` format 2: `turnOf`, `turnModel`, `meta.useTurn / ftCalib`, heroes
`sp / t1 / t0 / fast / tf / wr1 / wr0`, `stats.ftPair`; `Model.pFirst / turnZ`, `Engine.turnInfo / speedThreats`;
reasons in `js/logic.js` (`W.topFirstTurn`, `W.topTurnDep`); draft line and statistics lists.

**Guild War reminder + beaten from the map** (DEVLOG #50): `desktop/reminder.js` (config `warReminder`
`{ beginsAt, firedFor }`, IPC `e7:guild-standby` / `e7:war-reminder`, `E7Desktop.guildStandby / warReminder`);
`GuildApp.markBeaten(players)` on `guild:fortress` (enemy side) sets target `beaten / beatenAt / beatenBy`
(`beatenByHand` after "Not beaten"); `GW.targetStatus` treats `target.beaten` as cleared (`fromGame`).

**Guild War standby page** (DEVLOG #46): reader `js/vision/readers/guild-standby.js` (green-button check → title →
countdown; places in `E7GWMap.STANDBY`) → `guild:standby { minutes, beginsAt, season, text }` → `GuildApp.standbyFromGame`
(banner `#war-standby`, shares `settings.nextWar`, marks open wars finished with Undo) and `GuildApp.standby()`.
`js/guild-watch.js` applies the newer of the stored standby reading and the stored overview reading when a page opens.


**Guild War attack ideas** (DEVLOG #104): `js/gwsuggest.js` (`E7GWSuggest`, pure): `suggestBoth(defenses, pool, { model, know })`
-> one team of 3 per defense team (each with a damage dealer by class, #105) from MY heroes (4+ items in gear.txt: `rta-helper-v2` fribbels builds or the Gear
page's import), no hero twice; scored by the top-player model (`E7TopModel.Model` from IndexedDB `e7-records` kv `model`,
when fitted on this PC: hero, pairs, hero-vs-hero) and E7DaT knowledge (`notesFor`), reasons labelled with their source.
`GuildApp.attackIdeas(t)` / `ideaLine(t, i)`: "Try:" on each team card of the War tab and the pop-out. Since #106 also
'guild records' (`RTAGuildWar.heroAttackRecord`), 'battle records' (#107: every battle window read, any guild:
`js/gwbattles.js`, `localStorage['e7-gw-battles']`, also "Beaten in other battles by" on each team) and 'my notes' (👍 / 👎 per hero, `localStorage['e7-gw-heroprefs']`).

**RTA draft practice** (DEVLOG #123): `js/practice.js` (`E7Practice.fromRow / fromMatch / board / judgePick / judgeBan`),
card `#practice-card` and window `#practice-dialog` on RTA → History (`practice*` in `js/app.js`); nothing stored.

**Backup of everything** (DEVLOG #121): `js/backup.js` (`E7Backup.pack / parse / summary / plan`), card on the home page
(`js/home.js`); every `rta-` / `e7-` localStorage key except the `SKIP` list (logs, caches, queues); IndexedDB is not in it.
A new storage key holding the owner's data is included by itself; a new cache / queue key must be added to `SKIP`.
**Set-up checklist** (DEVLOG #122): `js/checklist.js` (`E7Checklist.build(read, { desktop, capture })`), "Set-up" card on
the home page; `rta.html#<tab>` opens a tab.

**Guild War members over the last wars** (DEVLOG #120): `js/gwmembers.js` (`E7GWMembers.build(state, { rules, last })`,
`text`), card `#members-wars` on Guild War → Members (`renderMembersWars` in `js/guild-app.js`); "thin" wars (under a
third of the attacks logged) are not counted as unused attacks.

**RTA drafts added up** (DEVLOG #118): `js/rtasummary.js` (`E7RtaSummary.summary(matches, reviewOf, { from, to })`, pure)
adds the reviews of a period up; card `#hist-review` on RTA → History (`renderReviewSummary` in `js/app.js`).
**Arena: which team to bring** (DEVLOG #119): `E7Arena.suggest(defense, fights)` in `js/arena.js` (own arena log
only: exact, similar defenses, usual team; `avoid`), shown per opponent by `js/arena-app.js`.

**RTA after-match review** (DEVLOG #116): `js/rtareview.js` (`E7RtaReview.review(match, engine, { owned })`, pure)
replays a recorded match's draft against `E7RecordsApp.topModel()` (`Engine.rows` per pick, `Engine.bans`). `js/app.js`:
`reviewOf`, `reviewHtml`, `openReview(id)` (`#review-dialog`, History → Review), `showLastReview(m)` (`#last-review`,
after `recordResult`). Matches with `teamsFrom: 'cr bar'` get the overall numbers only.

**Guild War war plan** (DEVLOG #114): quick snaps scout the enemy side.
- `js/vision/hub.js` tags events read from a snap with `snap` and sends `vision:snap-read`.
- `js/vision/gw-scout.js` (watcher window) pairs a snap's `guild:name-read` + `guild:defense` into `guild:scouted` and
  keeps it in `localStorage['e7-gw-scouted']`; fortress maps from snaps wait in `e7-gw-fortseen`.
- `js/guild-watch.js` `takeScouted()` takes the maps first, then the defenses -> `GuildApp.defenseFromSnap` (name
  matched to this war's targets, teams with 3 sure heroes saved through `lineupsFromGame`; the rest listed from
  `e7-gw-scoutlog`).
- `js/gwplan.js` (`E7GWPlan`, pure): `progress`, `myAttacks` (greedy over `E7GWSuggest.suggestBoth` with `exclude`; no
  hero twice; `conn.heroOnce`), `text`; since #126 `card`, `GATE0`, `gateStep`, `gateOn` (the overlay card). Card `#war-plan` (`renderPlan` in `js/guild-app.js`).

**Guild War end-of-war report** (DEVLOG #115): `js/gwreport.js` (`E7GWReport`, pure; loaded after `js/guildwar.js`):
`build(state, warId, { rules, nameOf })` from one war's `attack` / `defense` / `target` records, `text(report)`.
`GuildApp.openReport(warId)` draws it into `#hist-dialog` (button `#war-report-btn`; opens after "Mark finished" and
from the standby line). Only logged battles count; the report says so.

**Top-player model** (DEVLOG #45; port of E7DaT's statistical core, see `docs/E7DAT_NOTES.md`):
- `js/topmodel.js` (`E7TopModel`, pure): `build(rows, opts)` → stats `{ meta (games, calib, backtest…), heroes, syn,
  ctr, rule, drafts }` or null below 400 usable games; `engine(stats)` → `Engine` (`model`, `policy`, `rows(mine,
  enemy, taken, meFirst, slot, rEnemy)` cached per position, `prebans`, `firstPicks`, `bans`, `winrate`).
- `js/records-app.js` `rebuildTop()` → `loadModel(rows)`: stored copy (IndexedDB `e7-records` v2, store `kv`, key
  `model`, signature = row count | newest game | format) or a fit in `js/topmodel-worker.js` (falls back to the page
  thread); `E7RecordsApp.topModel()`, `topState().modelVia` (`worker` / `page` / `stored`).
- `js/logic.js`: `ctx.topModel` in `scoreCandidate` (needs `opts.first`, `opts.slot`, `opts.taken`, `opts.rEnemy`
  from `suggestPicks`; `opts.noTopModel` for callers that add their own model line), `suggestPostban` (third pick =
  ban guard, model ban), `suggestPrebans` (by role, `ctx.myUse`). With a model, #44's plain `ctx.topStats` reasons
  are not added.
- Draft tab `#top-model-line`; Data tab `#rec-model`.


**Official record site** (DEVLOG #44; desktop app only):
- Transport `desktop/records.js` in the main process (allowed lookups only, serial, 0.35 s apart, retries; player lists
  cached 3 days in `<userData>/records/users_<world>.json`), IPC `e7:records` → `E7Desktop.records {game, find, status}`.
  A new main-process file must be listed in `desktop/package.json` `build.files` (unit test guards this).
- Pure part `js/records.js` (`E7Records`: `parseBattle`, `toMatch`, `summary`, `crawl`, `toStatsMatches`); page part
  `js/records-app.js` (`E7RecordsApp`; tests replace the transport with `window.__e7RecordsTest`).
- Flows: RTA → Data → Official match records (find me, import → match source `official record`, deduped by
  `recordSeq` / twin of an app-recorded match); draft tab `#records-opp` (opponent looked up 1.5 s after the name is
  known; my server first); auto import at start and 4 / 12 min after `rta:draft-end`; top players → statistics
  (`RTALearn.buildStats` over Legend / Emperor games of the last 60 days) → `ctx.topStats`; `ctx.recordProfile` for the
  opponent's habits; Guild War enemy card "Arena record".
- Settings `useTopPlayers`, `useRecordProfile`; source groups 'top players', 'official record'.
- Live check (real site, public data): `tests/desktop/records-live.js` (not in the regular suites).
- The model on top of these games: see "Top-player model" above.


**Faces:** `RTAFaces.isConfident` also accepts score ≥ 0.86 with lead ≥ 0.07 (default call only). With the newest heroes
in the roster the real Guild War enemy screen reads 6/6. Hero-picture templates are cached in IndexedDB `e7-templates`.

**Hero mechanics** (DEVLOG #42): `js/sources/e7dat-knowledge.js` (built by `tools/make-e7dat-knowledge.py` from E7DaT's
frozen `knowledge.json`) → `js/knowledge.js`. Used by RTA suggestions (`ctx.knowledge` in `scoreCandidate`, source group
'E7DaT knowledge', setting `useKnowledge`), the hero card (mechanics, top-player builds, opener) and Guild War (defense
cards "Watch for", attack window `#atk-mech`).

**RTA draft without calibration** (DEVLOG #41, method and layout from E7DaT, see `docs/E7DAT_NOTES.md`): watcher reader
`js/vision/readers/rta-draft.js` → `rta:draft {stage, turn, firstPick, own, enemy, prebans, held, board}` /
`rta:draft-end`. `js/auto.js` `onWatcherDraft` applies the board (`applyBoard(board)`); its own slot reading stands back
for 20 s after each event. Wide portraits and round icons of the newest heroes come from CeciliaBot/E7Assets-Temp at run
time (list in `js/sources/wide-portraits.js`, `tools/update-wide-list.py`). **Roster:** `RTASources.allHeroes` = official
+ heroes only the Fribbels dataset has (`source: 'fribbels-data'`, `js/sources/all-heroes.js`, `RTARoster.extraHeroes`).
Draft model: unseen pre-bans are placeholders (`RTALogic.UNSEEN`, skipped by `draftView`). Displayed portraits are plain
`<img>` (no `crossorigin`); pixel reading uses `PORTRAIT_URL_CORS` / the asset repo.

**Wars start by themselves** (DEVLOG #40): the overview reader also reads both guild names (`gwOurGuild`, `gwEnemyGuild`;
two readings must agree, ≥ 3 characters) → `guild:forts {…, enemyGuild}` → `GuildApp.warFromGame`: selects the active war
vs that guild, else starts one (other active wars finished) with Undo; a recent war vs that guild (any status) or an
undone one is never restarted; one at a time (`warBusy`). New war by hand uses `E7Ask.form` (prompt() fails in Electron).

**Guild War, both sides** (DEVLOG #39): overview reader (`guild-overview`: fortress names + side → `guild:forts`, kept on
the war as `war.forts = {enemy, ours}`); fortress maps on either side (ring colour: red enemy, green ours, grey beaten);
our side saved on the war (`war.ourForts[fortress] = [{name, keep, state}]`, members added). Fortress names are per side
and war, never built in. Enemy defense panel verified pinned left at 2000×1070.

**Any window size** (DEVLOG #38): the game picture is found from the pixels (`js/frame.js`; title bar cut), built-in
positions are anchored left / middle / right and scale with the height (`js/layouts.js` `place`, `layoutFor` for any
shape, `alternatives` for unverified anchors), screen signatures use the middle 16:9 part (`RTAScreens.refCrop`).
Verified on the owner's Guild War screens (16:9 vs 2000×1070). RTA anchors are still guesses (no wide RTA screenshot).
**Guild War fortresses:** `guild-fortress` reader → `guild:fortress {index, fort, players, keep}` → Guild War page
"Save as this war's <fortress>" (targets get `tower` = fortress, `keep` flag); War tab filter by fortress.

**Desktop-only** (owner, DEVLOG #37): the browser/phone version, the offline web app (manifest, service worker) and My
devices sync are gone; the web keeps `guild.html` for guildmates. **Steam / Discord in-game overlays** draw inside the game
window, so the capture sees them: Guild War defense publishes only when two reads agree; covered-screen detection waits for
real screenshots (ROADMAP).

**Overlay (desktop):** never stuck hidden any more: if the window tracker (PowerShell) fails or is silent for 5 s, the overlay
covers the game's display. Why it is/isn't visible: Overlay → Overlay status, Live page "Overlay now", the `overlay:` line
in Copy report (`E7Desktop.overlayStatus()`). **Teach heroes** (Live page): your own face examples, `e7-face-examples`.

**Guild War from the screen:** fortress maps (which fortress + its defenders' names, `guild-fortress`), name (built-in box) + defense teams (`guild-defense` reader → `guild:defense` → "Save as …'s
defense"; learning in `e7-gw-face-corrections`). **Portraits for pixel reading must use `RTARoster.PORTRAIT_URL_CORS`.**


**Per-match debugging:** RTA → Auto → Match review (timeline, slot snapshot, pictures with boxes, download, copy for Claude;
`js/matchtrace.js`, `localStorage['e7-match-trace']`, pictures with `draftId`).


**Pick banners** are learned by naming them on a saved picture (`openLabel`); **teams** can come from the CR bar (`scanCRTeams`,
`draft.crTeams`). Overlay check: Overlay → Show a test card / Live → Show a test card on the overlay.


**Real screens (files) and what they showed:** see DEVLOG #31. Built-in screen signatures for menu, match found, match start,
pre-ban picker, draft (BAN). Pick banners don't match official portraits: they are learned from corrections.


**Debugging with the owner:** ask for **Copy report for Claude** (RTA → Auto, Live, Gear, Guild War, or desktop
Developer menu) and have it pasted into the chat. It shows what every RTA slot sees, the gate, layout status and a log.
**RTA draft gate:** live reading of picks only after ≥ 2 pre-bans are recognised, for 5 min after the match-start screen
(`rta-intro`, taught), or when the draft screen is taught; the RTA menu (`rta-lobby`) closes it; never on the pre-ban picker
(`rta-preban-pick`, **built-in signature**: `js/sources/screen-refs.js` from `tools/make-screen-refs.js`).


**Direction:** `docs/DESIGN_REVIEW.md` (two outside architecture reviews + the agreed plan: vision service, layout packs from real
screenshots, IndexedDB, glyph reader).


**Game client:** works with any PC window (Steam version, official PC client, Google Play Games, emulators), because
it only reads the screen; calibrate per client. **Fribbels' gear importer does NOT work with the Steam version**
(owner, 2026-11-12). Steam players get gear from the screen gear reader and type key hero speeds (RTA → Heroes → Edit
→ My speed) until the hero-gear-screen reader exists.

**Never tested on the real game or the owner's PC** (see §0 for what has been): the Gear Sorter's screen reader,
the old slot-based RTA reader on a live draft, CR-bar speed reading, Victory / Defeat reading on a live match, a real
`gear.txt`, a real Firebase project, the Windows update dialogs, the Guild War reminder notification.

## 8. Handy commands

```
npm test                                   # unit tests (157)
bash tests/e2e/run-all.sh                  # browser tests (32, ~8 min)
python3 -m http.server 8766 &              # serve locally, then: node tests/e2e/<name>.e2e.js   (one browser test)
cd desktop && npm install                  # once per fresh checkout (Electron, electron-builder)
cd desktop && npx electron-builder --linux dir --publish never      # packaged Linux build for the desktop checks
xvfb-run -a bash tests/desktop/withwm.sh tests/desktop/<name>.js desktop/dist/linux-unpacked/epic7-engine-desktop
                                           # names: cancel devshots newwar overlay-status overlay-test popout rta-follow
                                           #        topmodel update-check war-reminder watcher winpick zoom
                                           #        records-live (REAL lookups on the record site: only on purpose)
node tools/dev/collect-top-games.js 100    # real top-player games into tools/dev/out/ (git-ignored; ~12 min of lookups)
node tools/dev/model-report.js             # what the model, statistics and planner make of them
npm run update-heroes                      # refresh js/sources/official-heroes.js
npm run update-fribbels-data               # refresh js/sources/fribbels-data.js (RexQian fork data)
python3 tools/update-wide-list.py          # refresh js/sources/wide-portraits.js (new heroes' wide portraits / skins)
python3 tools/make-e7dat-knowledge.py      # rebuild js/sources/e7dat-knowledge.js from a newer E7DaT knowledge.json
cd desktop && npm start                    # run the desktop app from source (needs a display)
cd desktop && npm run dist                 # Windows installer + portable .exe (CI does this on every push)
git push -u origin ccr-2c9db930-kqvr1r     # the only branch; a push that touches the app ships a Windows update
```

**CI:**
- `.github/workflows/pages.yml` runs the tests and publishes **only the Guild War page** (GitHub Pages) from `main` **and the work branch** (the
  repo's default branch; there is no `main`). Needs Settings → Pages → Source = GitHub Actions (owner, one time).
- `.github/workflows/desktop-build.yml` runs the tests, then builds on `windows-latest` for every push that touches the
  app (on `main` and the dev branch). Version = `0.1.<run number>`. It publishes **Release `v0.1.<n>`** (latest) with
  `Epic-7-Engine-Setup-<v>.exe` (+ `.blockmap`, `latest.yml`) and `Epic-7-Engine-<v>-portable.exe`, and also uploads
  them as the artifact `Epic-7-Engine-windows`. The in-app updater reads these Releases, so **every push to the dev
  branch that touches the app ships an update to the owner**. Don't push broken app code.
