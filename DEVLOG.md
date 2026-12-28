# Devlog

A running record of every change to the Epic 7 Engine (formerly the RTA Live Helper): what changed, why, what was found while researching,
bugs found and fixed, how it was tested, and what is still open. Newest entries first.

**Rule:** every change to the project adds an entry here **in the same commit**. Use the template at the bottom.

---

## 2026-12-28 · #158 · Use self-hosted Windows GitHub runner for desktop builds · this commit (previous: `cf5cfba`)

**Asked for:** Switch the Windows desktop build workflow to run on the owner's local self-hosted Windows GitHub Actions runner (`[self-hosted, windows]`) and push `feat/epic7coach-features` to open a PR.

**Changed:**
- `.github/workflows/desktop-build.yml`: switched `build-windows` from `windows-latest` to `[self-hosted, windows]` (keeping the fast `test` job on `ubuntu-latest`), and guarded the Rust `wintrack.exe` compile step with `Get-Command cargo` so if Rust is not yet installed on the local Windows runner it cleanly removes any stale `desktop/bin/wintrack.exe` and lets the app use its built-in PowerShell fallback.
- `docs/SOURCES.md`: updated the GitHub Actions workflow row to note `ubuntu-latest` (tests) + `[self-hosted, windows]` (desktop build).

**Tested:**
- Verified YAML structure of `.github/workflows/desktop-build.yml` and ran `tests/desktop.test.js` + `tests/rust-accel.test.js`.
- **Not tested:** Running the workflow on the owner's local Windows runner itself (will run once the PR is merged into `ccr-2c9db930-kqvr1r` or triggered via **Actions → Build Windows app → Run workflow**).

**Open / unverified:**
- Confirm the local Windows runner picks up the `build-windows` job cleanly and check whether `cargo` is installed on it (if installed, `desktop/bin/wintrack.exe` is compiled and bundled automatically).

## 2026-12-28 · #157 · Rust/WASM gear optimizer core & native Rust Windows window tracker · this commit (previous: `0f3fdc2`)

**Asked for:** Evaluate rewriting the app base in Rust; after recommending keeping the Electron + HTML/JS UI and adding Rust only where speed and native Windows integration matter (Option 1: Rust → WebAssembly gear optimizer + native Rust Windows window tracker), user replied "do the recommended".

**Research / architecture decision:**
- Rewriting all ~80 HTML/JS modules and Electron overlay windows in Rust/Tauri would stall feature delivery for weeks and risk breaking the transparent click-through overlay, `desktopCapturer` vision pipeline, and existing 434 tests, while most of the app is UI/DOM/vision I/O that gains little from Rust.
- Two narrow hot paths benefit immediately from Rust with zero external crates (`crates.io`-free, deterministic offline builds in <1s):
  1. **Gear Optimizer combinatorial search (`js/gearauto.js`)** — compiles to a 32 KB WebAssembly module (`js/wasm/gearopt.wasm`), served by `e7://app/js/wasm/gearopt.wasm` and bundled automatically by `desktop/package.json`'s `js/**` `extraResources`, with automatic JS fallback.
  2. **Windows game-window tracker (`desktop/wintrack.js`)** — compiles on Windows CI into a tiny native Win32 binary (`desktop/bin/wintrack.exe`) that replaces the PowerShell + `Add-Type` C# startup overhead and RAM usage, with seamless automatic fallback to PowerShell if the `.exe` is absent or fails to start.

**Changed:**
- **Rust → WebAssembly gear optimizer (`rust/gearopt/Cargo.toml`, `rust/gearopt/src/lib.rs`, `js/wasm/gearopt.wasm`, `js/gearauto.js`, `js/gear-app.js`):**
  - Zero-dependency Rust crate (`cdylib`, LTO + `opt-level = 3`, compiled to 32 KB `js/wasm/gearopt.wasm` committed in git so users and Node tests do not need Rust installed).
  - Flat `f64` typed-array ABI supporting all 6 scoring modes (`damage`, `speed`, `tank`, `bruiser`, Roster Board `order`+`cap`, and `E7DmgCalc` `skill` damage), `min`/`max` constraints, `strict` vs near-miss fallback, `keep` own-item bonus, pre-modded candidate vectors (`allowMod`), branch-and-bound set pruning, and an unrolled innermost `slot == 5` loop.
  - `js/gearauto.js` loads `js/wasm/gearopt.wasm` synchronously in Node and asynchronously via `fetch` in browsers/Electron, exposes `loadWasm()`, `wasmReady()`, `opts.engine` (`'auto' | 'js' | 'wasm'`), and returns `engine: 'rust-wasm' | 'js'`.
  - `js/gear-app.js` expands the per-slot candidate pool (`perSlot: 13` vs `11`) when WASM is ready and shows a `Rust/WASM` badge on Auto-gear results.
- **Native Rust Windows window tracker (`rust/wintrack/Cargo.toml`, `rust/wintrack/src/main.rs`, `desktop/wintrack.js`, `desktop/package.json`, `desktop/bin/.gitkeep`, `.github/workflows/desktop-build.yml`, `.gitignore`):**
  - Zero-dependency Rust binary calling Win32 directly (`dwmapi.dll`, `user32.dll`, `kernel32.dll`: `DwmGetWindowAttribute`, `GetWindowRect`, `IsWindow`, `IsIconic`, `GetForegroundWindow`, `GetWindowThreadProcessId`, `GetAsyncKeyState`, `GetSystemMetrics`, `GetCursorPos`, `OpenProcess`, `WaitForSingleObject`) with 1:1 stdout protocol parity with PowerShell (`<x> <y> <w> <h> <front>`, `min`, `gone`, `rclick <unix_ms>`).
  - `desktop/wintrack.js` checks `resources/bin/wintrack.exe` (installed) or `desktop/bin/wintrack.exe` (dev) and falls back cleanly to PowerShell if missing, on spawn error, or on non-zero exit before emitting data.
  - Added `{ from: "bin", to: "bin", filter: ["**/*"] }` to `desktop/package.json` `extraResources`, ignored `rust/*/target/` and `desktop/bin/wintrack.exe` in `.gitignore`, and updated `.github/workflows/desktop-build.yml` (`paths: rust/**`, `cargo test` in the `test` job, and compiling `rust/wintrack` into `desktop/bin/wintrack.exe` on `windows-latest` before `npm run dist`).
- **Tests (`tests/rust-accel.test.js`):**
  - Parity tests comparing Rust/WASM vs JS engine across all 6 scoring modes, `extras` (artifact/EE/imprint), `max` ceilings, `strict`/near-miss, and `allowMod`, plus native `wintrack.exe` happy-path & PowerShell-fallback tests.

**Measured speedups (1,800-item inventory, 11^6 = 1.77M combinations, exact score parity):**
- `damage`: JS `1,375.0 ms` → Rust/WASM `99.5 ms` (**13.8× faster**, score `10701 == 10701`)
- `skill + Speed+Pen + 1-Mod-Gem`: JS `182.5 ms` → Rust/WASM `19.1 ms` (**9.6× faster**, score `29840 == 29840`)
- `order + caps` (Roster Board): JS `2,093.8 ms` → Rust/WASM `122.7 ms` (**17.1× faster**, score `1042 == 1042`)

**Tested:**
- Rust unit tests & cross-check: `cargo test --manifest-path rust/gearopt/Cargo.toml` (1/1 passed), `cargo test --manifest-path rust/wintrack/Cargo.toml` (1/1 passed), and `cargo check --target x86_64-pc-windows-gnu --manifest-path rust/wintrack/Cargo.toml` (0 errors, 0 warnings — full Windows Win32 module verified).
- Full Node unit test suite (`npm test`): **434 passed, 0 failed** (1 skipped PowerShell test), including `tests/rust-accel.test.js` and `tests/desktop.test.js`.
- Headless Google Chrome E2E on `gear.html` (Python Playwright): confirmed `js/wasm/gearopt.wasm` fetched with HTTP `200`, `E7GearAuto.wasmReady() === true`, Auto-gear ran via `rust-wasm` with exact JS parity (`5456 == 5456`), rendered the `Rust/WASM` badge, `0` horizontal overflow at 390px, and `0` page errors.
- **Not tested:** Running the compiled `wintrack.exe` natively against a live Steam Epic Seven window on Windows, or executing the `windows-latest` GitHub Actions job (if anything unexpected happens on Windows, `desktop/wintrack.js` automatically falls back to PowerShell).

**Open / unverified:**
- Confirm the next GitHub Actions `Build Windows app` run produces `desktop/bin/wintrack.exe` cleanly and that the overlay tracks the Steam Epic Seven window smoothly on Windows without spawning PowerShell.

## 2026-12-28 · #156 · Skill Damage Calculator & Graph, Speed Solver, Gear Evaluator v2.1, Build Score & Mod-Gem Optimizer, Bulk 16-Piece Evaluator, GW Discord Reporter & Rotation Planner, EAB v1.9.2, E7 Gear Planner v3.10, E7 Codex & Labyrinth Morale · this commit (previous: `aa73941`)

**Asked for:** Search r/EpicSeven for community GitHub repositories useful to Orbis Lens, identify which ones fit, then "add them all".

**Research:**
- Surveyed Epic Seven community repositories across GitHub and verified licenses, releases, SHA-256 checksums, iframe headers, and API endpoints:
  1. `argheth/epic7-damage-calc` & `tyopoyt/e7calc-beta` (no license — public Epic Seven damage & CR formulas used as design reference only, no code copied).
  2. `Dearnees/Dearnees.github.io` (Gear Evaluator v2.1; no license — Equipment Reset Stone check, Scarcity `SELL E`, Stat Check, Roll-Budget Planner with leftover roll reinvestment used as design reference only, no code copied).
  3. `fribbels/Fribbels-Epic-7-Optimizer` (Build Score & Mod-Gem optimization concepts — original implementation in `js/gearbuild.js` & `js/gearauto.js`).
  4. `iAL-2/e7-enhancement-helper` (no license — bulk 16-piece grading & Mod-Gem qualification concept used as design reference only, 100% original code).
  5. `Apen/epicseven` (no license) & `Hanro0812/e7-gw-rotation-bot` (MIT) — Discord GW scout report formatting and conveyor-belt weekly fortress defense rotation.
  6. `pelierze/EAB` (**GPL-3.0**, `v1.9.2`, `EAB-v1.9.2.zip`, 209,291,867 bytes, SHA-256 `3c971b70a8bfd3c1de30a9308cc599f707566a33ec7521f87507da2bd02731ed`, launcher `EAB.exe`) — separate Windows program, never bundled in this repo.
  7. `thejufowup-oss/e7-auto-equip-and-gear-planner` (**MIT**, `v3.10`, `E7-Gear-Planner-3.10.zip`, 85,066,735 bytes, SHA-256 `a32e12aec0f0b361d0801f7b076bbfb3902c65af89185d7414b4697f28c19a61`, launcher `Start E7 planner.bat`) — separate Windows program, never bundled in this repo.
  8. `Aikiooo/e7codex` (`https://e7codex.com/`, HTTP 200, no `X-Frame-Options` / `frame-ancestors` block) & `CeciliaBot/CeciliaBot.github.io` (`CampingData.json` with `Access-Control-Allow-Origin: *`, and `camping-simulator/`, HTTP 200, no `X-Frame-Options`).

**Changed:**
- **Skill Damage Calculator, Damage Graph, Speed Solver & Skill-Damage Optimizer (`js/dmgcalc.js`, `js/gearauto.js`, `gear.html`, `js/gear-app.js`, `rta.html`, `js/app.js`):**
  - New pure module `js/dmgcalc.js` (`E7DmgCalc`): Epic Seven damage formula, ~28 hero skill presets + custom fallback, 7-point target Defense curve (`600–2400 DEF`), `speedSolver()` (5% CR RNG guaranteed outspeed, follow-up speed-tune cap, CR push/cut math, observed CR speed range), and `skillScoreForStats()`.
  - Wired `#dc-card` (Skill Damage Calculator & Damage Graph with "Fill stats from my gear") on Gear → Heroes tab, `'skill'` goal in `E7GearAuto`, and `#spd-solver` on RTA → Speed tab.
- **Gear Evaluator v2.1, Build Score, Mod-Gem Optimizer & Bulk 16-Piece Evaluator (`js/geareval.js`, `js/gearbuild.js`, `js/gearauto.js`, `gear.html`, `js/gear-app.js`, `js/vision/consumers/gear.js`):**
  - New pure module `js/geareval.js` (`E7GearEval`): `statCheck()` (protects standout non-Speed rolls), `resetCandidate()` (flags low-rolled synergistic +12/+15 Epics for Equipment Reset Stones), `scarcityFlags()` (`SELL E` warnings when mass-selling drops a set/slot bucket below `minKeep`), `modQualify()`, `bulkEvaluate()` (up to 16 pieces → `KEEP`/`CONTINUE`/`BORDERLINE`/`MOD`/`STOP`), and `rollPlanner()` (54-roll budget + leftover roll reinvestment, works offline without a gear file).
  - Added `E7GearBuild.buildScore()` (Fribbels-style Build Score shown in By-Hero view and Auto-gear) and `allowMod: true` in `E7GearAuto.optimize()` (`#ag-mod`, suggests 1 Greater Mod Gem swap per piece).
  - Added `#rp-card` (Hero Roll-Budget Planner) on Gear → Heroes, `#bulk-card` (Bulk 16-Piece Evaluator) on Gear → Upgrades, `#r-scarcity` & `#r-statcheck` rules on Gear → Import & rules, `SELL E` / `RESET` / `MOD` badges on tiles/detail view and screen-read inventory grid overlay labels.
- **Guild War Discord Scout Reporter & Weekly Fortress Defense Rotation Planner (`js/gwtools.js`, `guild.html`, `js/guild-app.js`, `js/backup.js`):**
  - New pure module `js/gwtools.js` (`E7GWTools`): `formatDiscordReport()`, `formatWarSummary()`, `normalizeRotation()`, `lineupFor()`, `advanceRotation()`, `formatRotationDiscord()`.
  - Wired 1-click `Discord` copy button per enemy defense card, `Copy Discord report` war summary button on War tab, and `#gw-rot-card` Weekly Fortress Defense Rotation Planner on Members tab (`e7-gw-rotation`, only written after Save/Advance; summarized in `js/backup.js`).
- **Pinned External Windows Tools — EAB v1.9.2 & E7 Gear Planner v3.10 (`js/exttools.js`, `desktop/profilecard.js`, `desktop/main.js`, `desktop/preload.js`, `gear.html`, `pve.html`, `js/gear-app.js`, `js/pve-app.js`):**
  - New pure module `js/exttools.js` (`E7ExtTools`): SHA-256 pins for `TOOLS.eab` and `TOOLS.gearPlanner`, `E7CODEX.heroUrl()`, and `exportFribbelsPlan()` (exports items + Roster Board assignments as `orbis-lens-fribbels-plan.json`).
  - Generalized `desktop/profilecard.js` (`findExe` supporting root or 1-level-nested ZIP launchers and `T.name` labels) and wired `e7:eab` / `E7Desktop.eab` and `e7:planner` / `E7Desktop.planner` in `desktop/main.js` and `desktop/preload.js` (no new desktop files needed, keeping `tests/desktop.test.js` green).
  - Added risk-gated Download / Start / Open folder / Remove cards (`#planner-card` on Gear → Heroes and `#eab-card` on PvE): Download & Start stay disabled until the explicit click-automation risk checkbox is ticked.
- **Labyrinth Camping Morale Optimizer & E7 Codex Live Model Viewer (`js/morale.js`, `pve.html`, `js/pve-app.js`, `library.html`, `js/library-app.js`, `js/backup.js`):**
  - New pure module `js/morale.js` (`E7Morale`): built-in offline PvE/Raid starter set + on-demand CeciliaBot `CampingData.json` loader (cached in `e7-cecilia-camping`, skipped in backups) + 4-hero team optimizer (`optimizeTeams`) + opt-in sandboxed `camping-simulator` iframe on PvE.
  - Added 4th tab **Models & Art** (`data-ltab="codex"`) on Library with an opt-in sandboxed `https://e7codex.com/` viewer (nothing loaded until clicked) plus direct `E7 Codex ↗` links on every Hero Library comparison card.
- **Responsive styling (`css/styles.css`):** added responsive styles for Damage Graph, Bulk 16-Piece grid, Rotation cards, Morale rows, opt-in frames, and fixed `.rb-setname .setb` inline positioning.

**Bugs found and fixed:**
- IEEE-754 float rounding in `js/dmgcalc.js` (`0.575 * 100 = 57.49999999999999` → `57` instead of `58`) → added `1e-9` epsilon before `Math.round`.
- `js/geareval.js` passed `item` instead of `item.subs` to `RTAGearSort.wss()` and referenced old field names on `E7GearCoach.coherence()` → aligned with exact signatures and return fields.
- `renderSpeedSolver()` in `js/app.js` double-divided `store.settings.variance` by 100 (`5%` became `0.05%` → `0%` CR RNG), caught by Chrome E2E → passed `Number(store.settings.variance) || 5` directly.
- `.rb-setname .setb` inherited `position: absolute; right: -6px` from `.setb`, causing a 6px horizontal overflow (`396 > 390`) on Gear → Heroes at 390px mobile width, caught by Chrome E2E → set `position: static; width: 20px; height: 20px; flex: none;`.

**Tested:**
- Syntax check (`node -c`) on all 17 modified/new JS files: **all OK**.
- Unit tests (`npm test`): **432 passed, 0 failed** (1 skipped PowerShell test), including 4 new test files (`tests/dmgcalc.test.js`, `tests/geareval.test.js`, `tests/gwtools.test.js`, `tests/exttools-morale.test.js`) plus `tests/desktop.test.js`, `tests/profilecard-desktop.test.js`, `tests/backup.test.js`, `tests/no-prompt.test.js`, `tests/theme.test.js`.
- Headless Google Chrome E2E (Python Playwright across `index.html`, `gear.html`, `rta.html`, `guild.html`, `pve.html`, `library.html`): verified Roll-Budget Planner offline without gear file, Damage Calculator + 7-point Defense Graph, `SELL E` / Equipment Reset Stone / Stat Check / By-Hero `BS`, Auto-gear Skill Damage goal + 1-Mod-Gem + `BS` + Fribbels JSON export, Bulk 16-Piece Evaluator, RTA Speed Solver with exact 5% CR RNG, Guild War Discord copy & Fortress Rotation conveyor belt (verifying no `localStorage` write on load), PvE Morale Optimizer & opt-in simulator + EAB risk gate, Library E7 Codex hero links & opt-in Models & Art tab, and **390px mobile zero horizontal overflow (`scrollWidth=390`) with 0 page errors**.
- **Not tested:** Windows itself, downloading/launching the real `EAB.exe` or `Start E7 planner.bat` on Windows, live game clicks, live network fetches to `ceciliabot.github.io/data/CampingData.json`, or rendering live external iframes (`e7codex.com` / `camping-simulator`) inside an Electron window on Windows.

**Open / unverified:**
- Test downloading and starting `EAB v1.9.2` and `E7 Gear Planner v3.10` on Windows in the installed Electron app, and verify `orbis-lens-fribbels-plan.json` imports cleanly into E7 Gear Planner's Fribbels mode.

## 2026-12-27 · #155 · Epic7CoachTool v1.0.8 scanner, Library & Tier List, Gear Lab (Enhance Assist / Owner Finder / Farming), Homework Checklist, and RTA upgrades · this commit (previous: `9fcd3ad`)

**Asked for:** "https://github.com/Epic7Coach/Epic7CoachTool  https://github.com/MEZTKING/Orbis-Lens  Improve my orbis lens using all the features from the other place".

**Research:**
- Inspected `github.com/Epic7Coach/Epic7CoachTool` (README + releases `v1.0.2`–`v1.0.8`; closed Windows program `Epic7CoachTool.exe`, 16,391,328 bytes, SHA-256 `2daef3cf6418d69d75ff3a3d3cedb7677bab79b8c1d69335b1819a0d63e849ae`, measured from the v1.0.8 release) and its companion web app `epic7coach.com` (Epic7Coach 2.0) as a design reference only (no code, text, images, or data copied; nothing sent to `epic7coach.com`).
- Key features identified from Epic7CoachTool v1.0.8 and Epic7Coach 2.0:
  1. Windows gear scanner (`Epic7CoachTool.exe` v1.0.8: automatic Windows receiver fallback when Npcap gets 0 KB, Gear Storage scanning, `Epic7Coach.json` export, scan coverage counts).
  2. Hero Library (color-coded role borders including dual-color borders for dual-role heroes, search by skill effect/mechanic, side-by-side build variant comparison without blending stats).
  3. Artifact Library ("Show effects inline" toggle, group artifacts with identical effects into one entry, show which heroes use each artifact).
  4. Hero Tier List (default RTA tiers from top-player / E7DaT data, custom tiers, drag-and-drop or click-to-move, PNG export).
  5. Enhance Assist (+15 pre-reforge target odds vs in-game Equipment Score, level 90 reforge projection, stat-synergy coherence check warning on split rolls, low/avg/high next-roll impact preview).
  6. Gear Owner Finder (ranked hero candidates with exact remaining stat budget across the other 4–5 pieces).
  7. Farming Priorities (slot-by-slot +15 coverage against optimizer targets / popular RTA builds, short-slot flags, ranked Hunts/Rift).
  8. Build Optimizer & By-Hero upgrades (hard `max` Speed cap for speed tuning, strict vs close matches toggle, "Keep current speed" floor button, per-hero average Equipment Score, set filter in By-Hero view).
  9. Homework Checklist (Daily / Weekly / Rotation 2–3w / Monthly tasks, server reset timezone, live countdown timer, automatic rollover reset, custom tasks).
  10. RTA Draft & Match Analysis upgrades (skill-effect search in Draft picker, optional hover Skill Tooltips, "Show more recommendations" 8→14 expansion, First vs Second Pick win rate & Playstyle breakdown in History).

**Changed:**
- **Epic7Coach Tool v1.0.8 & `Epic7Coach.json` support:**
  - New pure module `js/coachfile.js` (`E7CoachFile`): pins `v1.0.8` (`TOOL`), forgiving `Epic7Coach.json` reader (equipped, bag, and Gear Storage items marked `stored: true`, plus hero artifacts/EE/imprints), `coverageOf()`.
  - Generalized `desktop/ariatool.js` (`slug`, `T.name`) to manage both Aria Importer and Epic7Coach Tool; added `coachTool()`, `e7:coach` IPC, `E7Desktop.coach`, and `e7:gear-file` `'coach'` action in `desktop/main.js` and `desktop/preload.js`.
  - Updated `js/gearfile.js`, `js/gearstore.js`, `js/gearsort.js`, `js/gear-board.js`, `js/app.js`, `vision.html`, `rta.html`, `gear.html`, and `js/gear-app.js` (Import & rules card, `#gs-kind` label `Epic7Coach Tool`, `#gs-cov` scan coverage summary).
- **Gear Lab — Enhance Assist, Gear Owner Finder, Farming Priorities & Speed Tuning:**
  - New pure module `js/gearcoach.js` (`E7GearCoach`): `coherence()`, `project90()`, `nextRollImpact()`, `enhanceAssist()`, `ownerFinder()`, `farmingPriorities()`.
  - Updated `js/gearauto.js` (`optimize()` hard `max` ceilings and `strict` matching flag), `gear.html`, and `js/gear-app.js`: item detail Synergy / Next-roll impact / collapsible Gear Owner Finder; Upgrades & space tab Farming Priorities (`#farm-card`, `#farm-meta`) and Enhance Assist + Owner Finder (`#b-target`, `#b-check`); Auto-gear `#ag-spd-max`, `#ag-strict`, `#ag-keep-spd`; By-Hero average Equipment Score & `#f-set` filter.
- **New Library module (`library.html`):**
  - New pure module `js/library.js` (`E7Library`), UI `js/library-app.js`, and page `library.html` with 3 tabs: Hero Library (role-colored & dual-role borders, skill-effect search, side-by-side build comparison), Artifact Library (inline effects toggle, identical-effect grouping, hero users, optional CeciliaBot artifact effects cached in `e7-cecilia-artifacts`), and customizable Tier List (drag/click move, custom tiers via `E7Ask`, PNG canvas export).
  - Added `library.html` to `desktop/package.json` `extraResources`, to `.modules` nav across all module pages (marked `desktop-only` on `guild.html`), and as a card on `index.html`.
- **Homework Checklist (`js/homework.js`, `index.html`, `js/home.js`):**
  - New pure module `js/homework.js` (`E7Homework`) with Daily / Weekly / Rotation (2–3w) / Monthly tasks, server reset hours (Global/Europe/Asia/Korea/Japan), automatic rollover keys, live countdown timer, and custom tasks (`e7-homework`, only written after interaction). Updated `js/backup.js` to skip `e7-cecilia-artifacts` and summarize `e7-homework` and `e7-tierlist`.
- **RTA Draft & Match Analysis (`js/rtasummary.js`, `rta.html`, `js/app.js`):**
  - Added `pickOrder` and `playstyle()` to `js/rtasummary.js`; wired skill-effect search, optional hover Skill Tooltips (`#filter-tips`, `#draft-tip`), "Show more recommendations" (`#suggest-more`, 8 → 14), and First vs Second Pick + Playstyle cards in History (shown even before a top-player model is fitted).
- **Styling & Docs:** responsive CSS in `css/styles.css`, updated `docs/SOURCES.md`, `docs/HANDOFF.md`, `CLAUDE.md`.

**Bugs found and fixed:**
- `GearStore.load()` in `js/gearstore.js` coerced any non-`'aria'` `fileKind` to `'fribbels'`, stripping `'coach'` on reload → preserved `'coach'`.
- Initial dual-role threshold (`1.8`) in `js/library.js` tagged 376/395 heroes as dual-role → raised secondary threshold to `2.2` (222/395 dual-role).
- Typing a hero in Auto-gear `#ag-hero` and clicking `#ag-keep-spd` blurred `#ag-hero`, inserting `#ag-tiers` above `.btn-row` and shifting the button away before `mouseup` → moved `#ag-tiers` below `.btn-row`.
- History First vs Second pick and Playstyle cards were hidden when no top-player model was fitted → rendered them in `#hist-review` whenever enabled matches exist.
- Fixed dropped edits in `js/gear-app.js` (`#gs-kind` / `#gs-cov`) and `js/app.js` (`#draft-tip` / `#suggest-more`) caught by headless Chrome E2E verification.

**Tested:**
- Unit tests (`npm test`): **416 passed, 0 failed** (1 skipped PowerShell test), including 4 new suites: `tests/coachfile.test.js`, `tests/gearcoach.test.js`, `tests/library.test.js`, `tests/homework.test.js`, plus `tests/no-prompt.test.js`, `tests/desktop.test.js`, `tests/theme.test.js`, `tests/backup.test.js`, `tests/ariatool-desktop.test.js`.
- Browser E2E (headless Google Chrome via Python Playwright across all 10 module pages; Node Playwright test also added at `tests/e2e/epic7coach-features.e2e.js`): verified all 10 pages + Library nav link, `guild.html` web-mode hiding, clean `index.html` backup + Homework checklist (4 periods, custom task, server timezone, live countdown), `library.html` (395 heroes, 222 dual-role, 32 revive matches, Arbiter Vildred compare, 120 artifacts, Tagehel search, Tier List + custom tier), `gear.html` (`Epic7Coach.json` import, scan coverage, item detail Synergy/Next-roll/Owner Finder, By-Hero avg score, Farming Priorities, Enhance Assist + Owner Finder, Auto-gear Keep current speed / max speed / strict), `rta.html` (skill-effect search, hover Skill Tooltips, Show more 8→14, History First vs Second pick & Playstyle), and 390px mobile zero horizontal overflow — **0 page errors**.
- **Not tested:** Windows itself, launching the real `Epic7CoachTool.exe` on Windows, importing a real `Epic7Coach.json` produced by the game, live Electron Windows build, or live CeciliaBot artifact fetch against the network.

**Open / unverified:**
- No real `Epic7Coach.json` file was available to inspect (Epic7CoachTool is closed-source), so `js/coachfile.js` uses a forgiving parser across common JSON shapes. Once the owner exports a real `Epic7Coach.json` on Windows, verify all items, Gear Storage pieces, and hero extras import cleanly and share any mismatched field names if needed.

## 2026-12-20 · #154 · Cards: E7gear's profile card gallery and card program in the app · this commit (previous: `18f19ce`)

**Asked for:** "https://e7gear.github.io/e7-profilecard/ integrate this into our app".

**Research:**
- The site is E7gear's **Profile Card Gallery** ("EPIC SEVEN · FAN ARCHIVE"): in-game profile card designs (shape layers on a
  378×558 card) people upload, plus an editor. Its gallery is read from E7gear's own Supabase database.
- Its Windows program, **Epic Seven Profile Card Auto-Placer** (release `v2026.12.19.2`, `E7ProfileCard-Windows.zip`,
  19,799,878 bytes, SHA-256 `dfa62b0c…2575`, measured here), is now one ready-made program (PyInstaller; no Python needed):
  it makes and edits cards and **places a card's shapes in the game's card editor by itself** (its read-me: "This tool sends
  input to the game automatically … use it at your own risk"). It checks for updates and updates itself in its folder.
- Its license is **"All rights reserved"**: personal, non-commercial use; the original unmodified ZIP may be passed on; no
  modified version or any part of it may be distributed. The shape outlines are game assets. So nothing of it (code,
  shapes, pictures, card files) can be in this repository; the app may only show their site and get their own download.
- Their site does not forbid being shown in a frame (no X-Frame-Options / CSP frame rule, checked 2026-12-20).

**What changed:**
- New module page **`cards.html`** ("Cards", app bar group "Both", home card):
  - **Gallery**: their site in a walled-off frame (`sandbox`, no referrer) only after "Show the gallery" (or each time, if
    ticked); "Open in the browser".
  - **Card program**: the risk warning (it sends clicks to the game; Orbis Lens itself does not), Download it / Start the card
    program / My cards folder / Their page / Remove it; Download and Start are locked until "I understand the risk" is ticked.
- `js/profilecard.js` (pure, `E7ProfileCard`): the pin (`TOOL`), `safeName`, `readZip`, `say`.
- `desktop/profilecard.js`: downloads the pinned ZIP (`net.fetch`), checks its SHA-256 (anything else is deleted), unpacks
  every file unchanged with its own small unzip (no new library) into `<userData>/profilecard/program/`, starts the program
  with `shell.openPath`, opens its `my_cards` folder, removes it. It does not download again while it is there (it updates
  itself). `desktop/main.js` ipc `e7:pcard`; `desktop/preload.js` `E7Desktop.pcard`; `desktop/package.json` ships it and
  `cards.html`.
- `desktop/main.js` `setWindowOpenHandler`: a new window to **another site** now opens in the browser instead of an app window
  (needed for links in the gallery frame; also applies to the other pages' outside links).
- CLAUDE.md: the card program written down as a separate program the owner asked for (like Aria Importer), the new page, the
  tests. HANDOFF (page, modules, `e7-cards`, `<userData>/profilecard/`), SOURCES (gallery, program).

**Bugs found and fixed:** the hidden "Hide it" / "Remove it" buttons still showed (the button style beats `hidden`): a rule for
the page's two cards.

**Tested:**
- `tests/profilecard.test.js` (4): the pin, safe names (`..`, absolute, drive letters, odd names refused; Korean names kept),
  the ZIP directory (UTF-8, stored / deflated, LZMA and encrypted refused), the page's lines.
- `tests/profilecard-desktop.test.js` (3), with a ZIP made in the test (`tests/fixtures/profilecard/zip.js`): download →
  unpacked unchanged → start → cards folder → not downloaded again → removed; a different fingerprint, a bigger download, a
  refused one, a ZIP with `../` (nothing written outside), a ZIP without the program: nothing installed; not Windows.
- The real release (in the session's scratch folder only, not in the repo): unpacked with the app's own unzip, all 56 files
  identical to `unzip`'s.
- `tests/e2e/cards.e2e.js`: app bar and home card; nothing fetched from their site before the button (a stand-in page answers
  it); the frame cannot see the page; hide; "each time"; the desktop part with a stand-in: locked until the risk tick,
  download, start, folder, their page, kept after a reload, remove asks first.
- **Not tested:** Windows and the real program (does it start from the app's folder, find its files, update itself there; the
  game placing), the real gallery inside the app's window.

**Open questions / assumptions:**
- If the owner would rather not have the button that starts their program (it clicks in the game), the Download/Start part
  can be removed and the gallery kept.
- A newer release needs its fingerprint pinned here before the app downloads it; an installed copy updates itself anyway.

## 2026-12-20 · #153 · Gear: the owner's real Aria Importer file; artifact, exclusive equipment and imprint counted into the stats · `18f19ce` (previous: `4b3558a`)

**Asked for:** the owner sent their real Aria Importer file (`maid-cecilia-inventory.json`) and six screenshots of
Maid Cecilia's optimizer (e7rtabot.com) taken during its run over their roster (Heroes: Frieren, Unbound Knight
Arowell, Guard Captain Krau, Rhianna and Luciella; Inventory: "Should enhance", "All pieces"). No words besides
"these pics were during the optimiser's run". Taken as: check Orbis Lens against the real file and against Cecilia.

**Research**
- The file: schema `e7rb_inventory/1`, `aria-importer/0.1.7`, 402 heroes, 2,774 items (Cecilia shows "2,774 pieces"),
  1,604 worn. Items have `rolls` on substats but no "modified" flag (Cecilia marks modified substats; the file
  doesn't say which). The app's reader (#146, written without a real file) reads it whole: 2,774 items, 402 units,
  import in about 2 s.
- Our stats against Cecilia's for heroes whose shown stats are with the gear in the file: Arowell ours 1,341 attack /
  29,255 health vs 1,373 / 30,465; Krau 1,922 attack / 2,342 defense vs 1,985 / 2,546; everything else equal. The
  differences are exactly:
  - the artifact: the file's `att` / `max_hp` × (1 + 0.4 × level) (Arowell's at +9: 7 → 32 attack, 63 → 290 health;
    Krau's at +15: 9 → 63 attack);
  - exclusive equipment: Krau def_rate 14 = +14 % of base defense;
  - the imprint: the hero data's `self_devotion` (Arowell max_hp SSS +920; Krau def_rate SS +18 %), with Aria's
    `imprint_grade` counted from the hero's lowest grade (a 5★: 1 = B … 5 = SSS; Arowell, a 3★: 7 = SSS; Cecilia's
    badges SSS / SS agree).
  With these, both heroes are exact in every stat.
- The bundled Fribbels hero data did not keep `self_devotion`; refreshed from the same source (3 heroes added: Bunny
  Girl Maid Cecilia, Nil, Psyche; 3 changed: Death Dealer Ray, Holiday Yufine, Ruiza).
- Cecilia leaves crit chance uncapped on its stat line (Rhianna 165 %); Orbis Lens keeps the game's 100 % cap.

**Changed**
- `js/gear.js` `normalizeHeroStats`: keeps `imprint: { type, grades }`; `js/sources/fribbels-data.js` regenerated.
- `js/gearbuild.js`: `extras(unit, base)` (artifact, exclusive equipment, imprint as gear-like stat lines, each with
  where it comes from), `withExtras(base, unit)` (`extra` for `heroStats`, `xv` for Auto-gear), `gradeName`;
  `heroStats` adds `base.extra`.
- `js/gearauto.js`: the search starts its sums from `base.xv` (no cost per combination); `finish` adds it too.
- `js/gear-app.js`: `BASE` hands out each hero's base with its extras from the Aria file (`gs.units`; two copies of a
  hero: the one wearing the most gear), so the hero stats, "Try it on a hero", Auto-gear and the roster board all
  count them. A gear.txt has none: nothing changes there.
- `js/gear-board.js`: under a hero's stats, what they include ("artifact +15 +63 attack, exclusive equipment +14 %
  defense, imprint SS +18 % defense", labels `Aria Importer` / `fribbels-data`), or why not.
- `docs/SOURCES.md`, `docs/HANDOFF.md`, `docs/ROADMAP.md` (0u).

**Tested**
- `tests/gear-extras.test.js` (new, 3): Arowell and Krau with the six items each wore (from the owner's file, only
  the items' stats: `tests/fixtures/aria-two-heroes.json`) give Cecilia's numbers exactly, and not without the
  extras; grades; Auto-gear's fast sums equal `heroStats` with them.
- By hand here with the owner's whole file on the Gear page (the file itself is not put in the repository): import
  2,774 items; the board shows Arowell and Krau exactly as Cecilia; "Put my geared heroes on" + Run over 198 heroes:
  about 63 s, 197 geared, 182 reaching every minimum.
- Not checked: other heroes' exact numbers (only these two had stats with the file's gear on the screenshots);
  4★ imprint grade names (assumed C…SSS); the RTA Helper's speeds and the PvE page still leave them out.

---

## 2026-12-19 · #152 · Artena's Idle Forge helper: sells when the storage is full, buys upgrades, takes the challenge · `4b3558a` (previous: `9bb0f8b`)

**Asked for:** "add an application to automate artena idle forge by being able to sell all when needed, auto upgrade
and do challanges, use the same mouse movements from the auto ss farm", with five screenshots of the forge (the forge,
Storage with "Sell All", Crafting Info, the Upgrade sheet, the Promotion challenge). This is the owner asking for a
second part that clicks in the game (CLAUDE.md / HANDOFF rule 6 said "no other input-sending feature … unless the
owner asks"); both now name it.

**Research**
- The Secret Shop engine (E7 Secret Shop Refresh 0.3.0, read from its repository's tag v0.3.0) only knows the Secret
  Shop, so it cannot be reused for the forge. Its way of moving the mouse (`e7_native_mouse.py`): an eased glide
  (smootherstep), 0.12–0.38 s by the distance at the game's size, a point every 16 ms as absolute `SendInput` moves in
  physical pixels, the pointer checked to have arrived (else placed), the press held 80 ms; at least 0.3 s between taps
  with a little variation (`e7_timing.py`); a random offset inside the button; before every input: the game in front,
  the target not covered. That method is rewritten here (C# inside a PowerShell script, and the same formula in
  JavaScript for the tests); none of its code is copied (it is GPL-3.0; this repository has no licence of its own).
- The screenshots are 2000 × 1070 like the owner's other PC pictures (the Steel Workshop reader was measured on the
  same size), so the forge's texts and buttons were measured on them. Read here with the app's own text reader:
  the title, "Upgrade" under the round button, "1790/1790" and "Full", the level bar "1060 / 1060", the dialog titles,
  "Tap to close.", "Sell All", "Challenge", "Promotion Challenge Condition (4/4)", all five upgrade names and costs
  (270.10M, 304.70M, 275.30M, 289.65M, 160.20M) — exactly. The silver (98.86M: thin white figures on a pale sky) read
  "9886M" with the usual filter (a hundred times too much); two other filters read it right, so it now counts only when
  both agree.
- Not in the pictures, so not known: what "Sell All" asks (if anything), how the Upgrade sheet closes, what follows
  the challenge, whether clicking the storage counter opens Storage.

**Changed**
- `js/forgebot.js` (new, pure): the measured places (`POS`, `CARDS`, kept with the middle or an edge of the game when
  the window is narrower), amounts ("98.86M", "5.94B"), counters, which screen it is, the settings, and `decide`: one
  step at a time from the screen just read. Forge: storage full (or at the chosen %) → open it; level bar full →
  open the challenge; enough silver for the cheapest upgrade seen (above the silver to keep) → open the upgrades.
  Storage opened to sell → "Sell All" → (a question box right after Sell All: confirm it) → close. Upgrade sheet → the
  cheapest affordable card (or left to right); none → right-click (the game's back) and remember the cheapest; a card
  clicked twice without the silver going down is left alone. Challenge window with all conditions met → "Challenge",
  otherwise close and wait 5 minutes. Any other window with "Tap to close." → close it. Stops: the same click 4 times
  with nothing changing, 15 s not on the forge, time up, a question box it does not expect, a click the clicker
  refused. No picture from within 0.7 s after a click is used.
- `js/vision/readers/forge.js` (new; in `vision.html` and `live.html`): reads the forge only while the helper asks
  (`forge:watch`), and only after the same kind of screen showed on two pictures; button places are where their text
  was found.
- `desktop/forgebot.js` (new) + `desktop/main.js` (`e7:forge`), `desktop/preload.js` (`E7Desktop.forge`),
  `desktop/package.json` (file list): the clicker. Started once per run through Windows' administrator question
  (the game runs as administrator); the app hands it one click at a time (`cmd.jsonl`) and it answers (`run.log`).
  Before every click it checks itself: the game window is in front, nothing covers that pixel, the pointer is where it
  left it — if you moved the mouse, the run ends; the stop key ends it, also during a glide. The place on the game
  picture is turned into a screen pixel by the main process with the tracked game window (as the overlay does), so the
  helper needs "Pick the game window…".
- `pve.html` + `js/forge-app.js` (new): the card "Artena's Idle Forge helper": the risk warning, what to do (sell at %,
  upgrades with order and silver to keep, challenge), pause between clicks (≥ 0.3 s), stop after N minutes, stop key,
  the risk tick, "Test (looks only, no clicks)" (30 s: what it sees and what it would click), Start (locked until the
  tick and a test that saw the forge), Stop, counters and the last steps. In a browser: Start locked.
- `CLAUDE.md` (the second exception; the test list), `docs/HANDOFF.md` (rule 6, code map, storage), `docs/SOURCES.md`
  (the mouse method, the screenshots), `docs/ROADMAP.md` (0v).

**Bugs found and fixed while building**
- The silver misread by 100× (above): two readings must agree, otherwise no upgrade is opened.
- The level bar read "1060 / 106048" (the ring's decoration) and the Storage window was taken for an unknown window
  ("Sell All" read as "celal +" in a box that included the button's frame): both boxes made tighter.
- The INPUT structure first had an extra field (48 bytes instead of Windows' 40): `SendInput` would have refused
  every move. A test now checks the structure. A line range in the script (`0..-1` in PowerShell counts backwards)
  would have read a half line as a command: replaced by a plain loop.

**Tested**
- `tests/forgebot.test.js` (9): amounts, screens, settings, a full sale, upgrades (cheapest, silver to keep, a card
  that never takes), the challenge (met / not met, not reopened for 5 minutes), every safety stop, the glide, places.
- `tests/forgebot-desktop.test.js` (4): with a stand-in clicker: ready, clicks answered one by one, Stop, "you moved
  the mouse", Windows only, stop keys, and the PowerShell script's checks being there.
- `tests/e2e/pve-forge.e2e.js` (new): the five pictures read (screen, numbers, places, next step); the reader quiet
  without the helper; a whole run on the PvE page with a stand-in clicker where each click shows the next picture:
  storage → Sell All → close → right-click on the Upgrade sheet → Challenge → close; the card in a browser.
- **Not tested, and cannot be here: Windows, the administrator question, the real mouse, the game.** PowerShell is not
  installed here, so the clicker script itself never ran (only checked as text).

**Open / to check on the owner's PC, in this order**
1. The game in its own window, picked with Overlay → "Pick the game window…", the forge open. PvE → Idle Forge helper
   → "Test": it should say "Sees: the forge" with the silver, storage and level bar, and what it would click. Open
   Storage / Upgrade / the challenge in the game during the test: each should be recognised. A screenshot of the card
   helps.
2. Start with only "Sell all" ticked when the storage is full, hands off the mouse; Windows asks for administrator
   rights. Watch: the pointer glides to the storage counter, then "Sell All". If "Sell All" asks something, say what.
3. Then upgrades and the challenge. Stop with Esc, and by moving the mouse.
- Assumptions: the storage counter opens Storage; right-click closes the Upgrade sheet; after the challenge a window
  with "Tap to close." or the forge again. If one is wrong the helper stops (it never guesses twice), with the reason
  on the card.

---

## 2026-12-16 · #151 · Overlay: a hero's item window read once from a still, frozen picture; "Gear them all" respects "Keep this gear" · `9bb0f8b` (previous: `d75eaaf`)

**Asked for:** "keep improving the app". Taken: the two open points named in #149 and #148.

**Research** (measured here on the owner's pictures, the pass timer running)
- The reader for an item window opened from a hero's equipment screen (`hero-gear-item`) had the same "is it the one
  read before" check as the inventory panel had before #149: the average of a 40 × 24 grey picture under 3. It read
  at once, without waiting for the window to hold still, every line of text after the other from whatever the game
  showed at that moment, and looked every 1.5 s.
- Times with the old reader: a new window 0.72–0.95 s, a window read before 0.5–1.0 s (longer when windows are
  opened one right after the other: up to 1.5 s before the first look).

**Changed**
- `js/vision/readers/hero-gear.js` (`hero-gear-item`), the pattern of #149:
  - "the same window" = at most 3 of the stats' text pixels differ (256 × 192);
  - a look twice a second; a new window that held still for two looks 150 ms apart is read once, from a frozen
    picture, the lines and the head (rarity, name, enhance, level) side by side; first the "Equipment Score" line
    alone (a window that is no item costs one reading, once);
  - a window that changed while it was read publishes nothing; an unreadable one is retried after 1.5 s; a picture
    that never holds still is read anyway after 4 looks, not more than every 1.2 s.
- `js/gear-app.js`, "Gear them all" under the roster board: a hero with "Keep this gear" (#148) is not geared there
  and nothing is taken from them; a line says who.
- Tests, docs (HANDOFF).

**Bugs found and fixed:** none in shipped behaviour. (While working, a `git checkout` of the test file to undo a
timing hack also undid the new test section; written again.)

**Tested**
- Times with the new reader: a new window about 0.73 s, a window read before 0.33–0.52 s.
- Browser: `tests/e2e/gear-fast.e2e.js` +2 lines (a hero's necklace window: one reading; the weapon window again: at
  once, no text read); `tests/e2e/hero-gear.e2e.js` unchanged output (the same items read and linked);
  `tests/e2e/gear-board.e2e.js` +1 line ("Gear them all" with Eligos keeping his gear: only the other hero geared,
  nothing taken from him). `bash tests/check-all.sh` before the push.
- NOT tested: Windows and the real game (as #149: whether a still window is pixel-for-pixel the same from one look
  to the next; if not, the reader falls back to reading anyway after 4 looks).

**Open / unverified**
- A new window is not much faster in the measurement (the old reader read at once); what is gained is the safer
  "same window" check, no reading while the window is still opening, one picture for the whole reading, and less
  waiting between windows.
- The hero equipment screen itself (`hero-gear`, six slots and the stats) and the Guild War readers are unchanged.

---

## 2026-12-16 · #150 · An app icon (the lens with its orbit), and the Steel Workshop result read sooner · commit `d75eaaf` (previous: `b50a80e`)

**Asked for:** "keep improving the app also add a icon image for this".

**Research**
- The desktop build had no icon at all: `desktop/package.json` named none and there was no `desktop/build/` folder,
  so the program, the installer, the shortcut and the taskbar showed Electron's own icon. The pages' `icon.svg` was
  a placeholder from before the redesign (a gold blade on a dark square).
- The Steel Workshop reader (`craft-result`) already waits for a still picture and reads its tiles side by side;
  what was left to gain after #149 was the waiting: a look every 1.5 s and 0.4 s between "is it still" looks.

**Changed**
- `tools/make-icon.js` (new): draws the icon from the app's own procedural pieces (`js/theme.js`: the nebula, the
  stars, the four-point star): a gold lens with an orbit and a small moon on a night-sky tile with a gold rim.
  Original art, no game art. Sizes up to 32 get a plainer drawing (thicker ring, bigger star, no fine lines).
  Writes `icon.svg` (page icon, vector), `desktop/build/icon.png` (512) and `desktop/build/icon.ico` (16, 24, 32,
  48, 64, 128, 256).
- `desktop/package.json`: `build.win.icon` = `build/icon.ico` (program, installer, shortcut, taskbar),
  `build.linux.icon`, and `build/icon.png` packed with the app. `desktop/main.js`: the main window's `icon` (for the
  systems that do not take the program's own).
- `js/vision/readers/craft-result.js`: a look every 0.5 s (one small crop while it is another screen) and 150 ms
  between "is it still" looks. The reading itself is as it was.
- Docs: HANDOFF (app icon, the reader), CLAUDE.md (test list).

**Bugs found and fixed**
- The first drawing had no stars (the tool read fields `starField` does not give) → fixed before anything was written
  to the repository.
- Caught by the full check: reading the Steel Workshop tiles from a frozen copy of the picture (`ctx.freeze()`, as
  the item card does since #149) dropped the test from 10/10 items exact to 8/10: two set badges were no longer
  known. The badges are compared as small pictures, and a crop scaled from a copy differs slightly from one scaled
  from the picture itself (here: a decoded image; in the app: the video) → taken out again; only the waiting changed.

**Tested**
- Unit: `tests/icon.test.js` (3): `icon.svg` is exactly the tool's plain drawing (vector only); the `.ico` holds the
  seven sizes as PNG pictures of the right size and the big picture is 512; the build is told to use them; `ico()`.
- Looked at: the 512 picture, the 256 and the small sizes on dark and light (the lens, the star and the orbit can
  be told apart down to 16).
- `bash tests/check-all.sh` (the Steel Workshop browser test with the reader's new pace; the Linux build with the
  icon packed).
- NOT tested: Windows. Putting the icon into the `.exe` happens in the Windows build (it cannot be done here), so
  the first build shows whether the program, the installer and the taskbar carry it. Windows keeps old icons in a
  cache: a shortcut made before may show the old one until it is made again or the PC restarts.

**Open / unverified**
- Whether the owner likes the drawing: colours, the rounded tile, the lens. It is one script to change.
- The hero equipment screen and the Guild War readers still read the older way (#149's list).
- From the badge finding: `ctx.freeze()` is fine for text (the item card of #149 reads the same in every test), but
  readers that compare small pictures (set badges, faces, designs) should keep reading from the picture itself. The
  item card learns an item's design from the frozen copy: in the app both are scaled from video frames and should
  match; say if designs of opened items stop being recognised in the inventory list.

---

## 2026-12-16 · #149 · Overlay: the card for an opened item in under a second (was about 2.6 s), and never another item's card · commit `b50a80e` (previous: `bb4d3fe`)

**Asked for:** "keep improving the app overlay and make sure its as fast and accurate as possible".

**Research** (measured here, on the owner's Inventory pictures in `tests/fixtures/screens`, at the watcher's real pace)
- From a new item on screen to its card: about **2.6 s**. The reading itself was 0.4–0.7 s; the rest was the rule
  "read the whole item twice, the readings must agree", the two 1.5 s apart, and every line of text read one after
  the other although the pool has up to four text readers. An item clicked right after a card waited up to another
  1.5 s for its first look.
- **A wrong card:** `gear-ring-wide.jpg` (Epic Ring, Defense 12 %) was shown as the boots read before it (Defense
  29 %). The "read before" shortcut of #83 compared a 48 × 24 grey picture of the panel and called an average
  difference under 3 "the same": boots / ring measured 2.93, armor / ring 3.45. It was in `tests/e2e/expected.log`
  that way since then. On the bright (text) pixels at 384 × 192, different items differ in 45 % or more of them and
  the same item in none.
- A pass of the watcher with nothing to read: 4–8 ms (median), so more passes cost next to nothing.

**Changed**
- `js/vision/core.js`: `brightMask`, `maskDiff` (pure), `repeatGate.peek`.
- `js/vision/hub.js`: a pass every 250 ms (`TICK`, was 500); `ctx.soon(ms)` (a pass of its own after `ms`),
  `ctx.freeze()` (a ctx on a kept copy of the picture), `ctx.live()`; one text reader started with the watcher (the
  first reading no longer waits for it); `_loop(on)` for tests.
- `js/vision/readers/gear-item.js`:
  - "the same panel" = at most 3 of the text pixels differ (`current`, `seenPanels`): a look-alike item is read, not
    taken for the one before;
  - a look every pass; a new panel that held still for two looks 150 ms apart is read **once**, from a frozen
    picture (every line from the same moment), the lines side by side; first the "Equipment Score" line alone (a
    screen that is no item costs one reading, and the same still picture is not read again: `notItem`);
  - two readings that agree are still needed when something in the reading is doubtful (`problems`) or the picture
    never holds still (4 looks): then it works as before #149, not more often than before;
  - a panel that changed while it was read publishes nothing; an unreadable still panel is retried after 1.5 s
    (`bad`), not on every look.
- Tests, docs (HANDOFF).

**Bugs found and fixed**
- The wrong card above (since #83).
- While building: the count of "different looks in a row" was not reset after a still panel, so from the fourth item
  on every item took the slow two-readings path (1.8 s) → reset when it holds still.

**Tested**
- Timing here (headless Chromium, pictures as the source, the pass timer running): **0.65–0.87 s** to the card,
  7 items, twice (worst case of when the pass falls); the first item after a start about 1.7 s (the other text
  readers of the pool start then); an item read before: at once.
- Unit: `tests/vision-core.test.js` +2 (`peek`; same picture / a changed digit / a stray pixel / yellow text).
- Browser: `tests/e2e/gear-fast.e2e.js` (new): boots → one reading (10–12 lines of text; the count moves with which text
  reader gets which line, so the test prints "one reading"), the ring right after → the ring's card, the boots again → at once with no text read, the panel closed → the card goes; three runs gave
  the same output. `tests/e2e/gear-panel.e2e.js`: the ring is now a ring (one more saved item, design and card
  line). Every other browser test unchanged (70 clean with the quick check), then `bash tests/check-all.sh`.
- NOT tested: Windows and the real game. In particular whether the live picture of a still panel is pixel-for-pixel
  the same from one look to the next (it should be: the capture is not compressed). If it is not, the reader falls
  back to the old two-readings way by itself: slower, not wrong.

**Open / unverified**
- Only the opened-item card was reworked. The same pattern (freeze, lines side by side, one reading of a still
  picture) would speed up the craft result, the hero's equipment screen and the Guild War readers; the RTA draft
  readers work on pictures, not text, and already look every 0.6–0.7 s (now on a 250 ms pass).
- Say if the card ever shows while the panel is still sliding in, or does not show at all on an open item.

---

## 2026-12-16 · #148 · Roster board: how freely a run swaps, a hero who keeps their gear, Stop · commit `bb4d3fe` (previous: `9a74c6e`)

**Asked for:** "keep improving the app and did you rebuild our own version of trhe maid cecilia inventory". (Yes: the
roster board of #147.) This round takes the first open points of #147 off the list.

**Research:** none outside the project. The 8-hero test file showed the problem: a run changed 46 of 48 items.

**Changed**
- `js/gearauto.js` `optimize`: `opts.keep = { ids, bonus }`. Each item the hero already wears is worth `bonus` score
  points when builds are compared, so it is only swapped for a gain bigger than that; with a bonus the hero's own
  items are always among the candidates (in place of the last ones, so the search is no bigger). A build says how many
  it kept (`own`); its `score` stays the plain one.
- `js/gearplan.js`: `SWAPS` (0 "whenever it is better", 4 "only for a clear gain", 10 "only for a big gain"; a point
  = a gear-score point of the hero's most important stat: half a speed, or 1 % of the base attack), `meets`, a
  target's `lock`, `summary().kept`.
- `js/gear-board.js`:
  - "Swap items" choice next to Run (saved as `gs.board.swaps`; **"only for a clear gain" is now the default**, taking
    an item off costs gold in the game);
  - "Keep this gear" on a hero (`gs.targets[code].lock`): a run leaves their six items and takes them out of the pool
    before anybody picks; the portrait is marked, the summary says "N keep their gear", and a run made before the
    lock says "run again";
  - "Stop" while a run is going (nothing is saved from a stopped run).
- `css/styles.css`: the lock mark and note. Docs: HANDOFF, ROADMAP 0u.

**Bugs found and fixed** (while building)
- Adding the hero's own items to the candidates made every run about 1.7 times slower (12 in place of 11 per slot,
  to the sixth power) → they take the place of the last candidates, and only when a bonus is set.

**Tested**
- Unit: `tests/gearplan.test.js` +2 (7): an item a little better stays and one much better is taken at bonus 4, both
  taken freely, none at a big bonus, own items are candidates in a slot full of better ones, the plain score; lock,
  `meets`, `SWAPS`, `kept`. `npm test` in full.
- Browser: `tests/e2e/gear-board.e2e.js` +2 lines: a second run swapping freely, a hero keeping their gear (marked,
  their items theirs, none taken by the others), Run then Stop (no run added, not busy). 8-hero test file by hand:
  47 / 45 / 44 items to change at 0 / 4 / 10, about 5 s a run as before; the lock looked at in a screenshot.
- `bash tests/check-all.sh` before the push.
- NOT tested: Windows; the owner's real gear. In the test files the worn gear is far worse than the bag, so the swap
  choice changes little there: how much it saves on well-geared heroes is to be seen.

**Open / unverified**
- Whether 4 and 10 points are the right steps: the owner's runs will tell (say if runs still swap too much).
- The older "Gear them all" under the board does not know "Keep this gear" or the swap choice.
- Still open from #147: artifact / exclusive equipment / imprint in the stats, a second build per hero.

---

## 2026-12-15 · #147 · The roster board: every hero you gear on one board, geared together, in the manner of Maid Cecilia's Inventory · commit `9a74c6e` (previous: `f628390`)

**Asked for:** "make it like made cecilias inventory https://e7rtabot.com/tools/gear-optimizer".

**Research** (2026-12-15)
- Their page was opened with made-up data (a file in Aria Importer's layout built from a test gear.txt; a raw gear.txt
  is refused). What it does: tabs Heroes / Inventory; a hero at a time (portrait, previous / next, the sets, eight
  "Current Stats", "Stat Priority" = the stats in order, each with Min / Cap, "Current Gear" = six items); a "Set
  Priority" panel (4-piece / 2-piece, a row per set with the heroes on it, "Auto arrange", "Clear"); "Run optimizer"
  → "Cecilia geared N heroes" with counts, the runs as tabs next to "Current", "View gear journey" (the swaps hero by
  hero with stat changes), "Run again".
- Taken over: the idea and the flow. Not taken: code, texts, pictures, numbers. The optimizer is ours
  (`js/gearauto.js`), the look is the app's. Listed in `docs/SOURCES.md` as a design reference.

**Changed**
- `js/gearplan.js` (new, pure, `E7GearPlan`): a hero's target `{ order: [{ k, min, cap }], set4, set2 }`; `target`
  (cleans a saved one, reads the older `{ goal, min, set4, set2 }` of #95, else by class with "not slower than 97 % of
  now" and "no less crit chance than now"), `toOpts`, `setRows`, `autoArrange`, `summary`, `journey`, `progress`.
- `js/gearauto.js`: `optimize` takes `opts.order` (the stats that matter, most important first) and `opts.cap` in place
  of a goal. The score is then each listed stat in gear-score points (1 speed = 2, 1 % crit chance = 1.6, 1 % crit
  damage = 8/7, 1 % of the base attack / health / defense = 1), weighted 1, 0.8, 0.6, 0.45, 0.35 … down the list, a
  capped stat counted up to its cap; candidates per slot are picked with the same weights. Goals work as before.
- `js/gear-board.js` (new, `GearBoard`) + the "Roster board" card on top of the Gear page's Heroes tab:
  - the heroes of the gearing list as a strip of portraits (the number = the place in line, 1 picks first), add a hero,
    "Put my geared heroes on" (every hero wearing six items, best gear first, on the sets they wear now; a set you
    chose yourself stays);
  - one hero at a time: previous / next, earlier / later in line, take off; the 4-piece and two 2-piece sets; eight
    stats (with the change against now when a run is shown); "Stat priority" rows with min and cap, ▲▼, ✕, "+ Add a
    stat" (a minimum that is not reached is marked); the six items, new ones outlined and tagged "from the bag" /
    "from <hero>", a click opens the item;
  - "Set priority" on the side: 4-piece / 2-piece, a row per set with the heroes asking for it, + / − for the shown hero;
  - "Run" / "Run again": the heroes are geared one after another (a line says who is being geared), no item twice,
    from spare items, the heroes on the board, the "don't gear" heroes and, when ticked, every other hero. A summary
    (geared, how many reach every minimum, items to change, from the bag / from heroes); the last three runs stay as
    tabs next to "Now"; "clear runs";
  - "Swap checklist": per hero what to put on, where it comes from and what comes off, what the hero gains and loses,
    a tick per step (kept; "x of y done").
  Nothing is changed in the game: it is a list to follow there.
- `js/gear-app.js`: hands its helpers to the board, redraws it with the page; `targetOf` / `targetText` understand a
  board target, so the one-line list, "Gear them all", Auto-gear's "target filled in" and the PvE link keep working.
- `js/gearstore.js`: `board` (`runs`, `done`, `others`). `gear.html`: the card, the two scripts. `css/styles.css`: `.rb-*`.
- Docs: CLAUDE.md (test list), HANDOFF (code map, storage, flow), SOURCES, ROADMAP 0u.

**Bugs found and fixed** (while building)
- The first default run made the first hero in line worse where it counts: a crit hero went from 92 % to 78 % crit
  chance for more attack → stats in a list add up, damage multiplies them → a hero whose class list has crit chance
  gets "no less crit chance than now" as the default minimum.
- The one-line list under the board kept a hero's old target text after an edit on the board → redrawn with each edit.
- A stat name in "Stat priority" was cut ("Crit C…") and the set labels wrapped → min / cap as boxes without labels,
  wider column, no wrapping.

**Tested**
- Unit: `tests/gearplan.test.js` (5: targets old and new, set rows and arranging, the order / cap score against the
  older goals, a whole run with summary / journey / progress). `npm test` in full.
- Browser: `tests/e2e/gear-board.e2e.js` on the three-hero test file: empty board → heroes put on → a target edited
  (minimum, cap, a stat added and moved, a set from the side panel; saved in the new form, shown on the one-line
  list) → Run (summary, stat changes, "from …" tags, a missed minimum marked, no item twice) → "Now" → checklist, a
  tick, a reload (run, tick and target still there) → a second run, a hero later and off the board, runs cleared →
  the older "Gear them all" with a board target. Looked at in screenshots with the 8-hero test file (a run of 8
  heroes: about 4.5 s here).
- `bash tests/check-all.sh` before the push.
- NOT tested: Windows; the owner's real gear (about 2,000 items and far more heroes: a run is expected to take around
  half a second per hero, so maybe half a minute for 50); whether the builds it picks are what a player would pick.

**Open / unverified**
- Stats leave out artifact, exclusive equipment and imprint (as everywhere on the Gear page): close, not exact. So a
  minimum typed from the game's own number is a little off. Aria files carry those values (`gs.units`): roadmap 0u.
- A run swaps freely; unequipping costs gold in the game. A "change as little as possible" choice is on the roadmap.
- Sets asked for are a must: with too few pieces of a set a hero gets weak items of it (the run says when a minimum
  is missed). One build per hero for now (their page has two).
- The older one-line list and "Gear them all" stay under the board until the board has proven itself.

---

## 2026-12-15 · #146 · Gear without Fribbels: Aria Importer's file is read, re-imported by itself, and the exporter is fetched and started from the app · commit `f628390` (previous: `2f8446e`)

**Asked for:** "make it like made cecilias inventory https://e7rtabot.com/tools/gear-optimizer" and, while that was
being looked at, "https://github.com/E7-RTA-Bot/aria-importer/releases/tag/v0.1.7 use this for the exporter without
fribells". This entry is the exporter; the Gear page in the manner of Maid Cecilia's Inventory is the next one.

**Research** (2026-12-15)
- Aria Importer is E7 RTA Bot's exporter for their gear optimizer. Its repository holds a README only: no source, no
  licence. A Windows console program; it uses Npcap (as the Fribbels scanner does) to read what the game sends when
  you log in, and writes one file to `Documents\AriaInventory` (README: `aria-inventory.json`; the site also says
  `maid-cecilia-inventory.json`). Steps: close the game, start it, start the game, go to the lobby.
- Release v0.1.7: `AriaImporter.exe`, 18,468,864 bytes, SHA-256 `321d0101…9aebf` (the same as in its `SHA256SUMS.txt`;
  downloaded here to check). The program is packed, nothing readable inside.
- The file's layout is not documented. It was taken from e7rtabot.com's own reader (the scripts of its Gear Optimizer
  page): `schema: e7rb_inventory/1`, heroes by `code` and `unit_id` with artifact (code, level, attack, health),
  exclusive equipment (stat, value) and imprint grade; items with `equipped_unit_id`, the game's design `code`, and
  main / substats named as in a Fribbels gear.txt. A file built that way was accepted by their page ("Your gear is
  in: 248 gear imported"). **No real file has been seen.**

**Changed**
- `js/ariafile.js` (new, pure): the pinned exporter release, `is`, `version`, `toGearFile` (into the shape of a
  gear.txt, so every reader the app has takes it as it is), `read(text)` for any gear file. Forgiving: lower-case
  words, a set without "Set", no level (88, marked `levelGuessed`), no enhance (+15), no id.
- `js/gearfile.js`, `js/app.js` (the RTA page's own import), `js/gearstore.js`: an Aria file is converted first; the
  store keeps `fileKind` ('aria') and `units` (per copy of a hero: stars, awaken, imprint, artifact, exclusive
  equipment; kept for the hero stats, not used yet). The RTA Helper's roster and speeds follow as with a gear.txt.
- `desktop/ariatool.js` (new) + `desktop/main.js` (`e7:aria`, gear-file action `aria`), `desktop/preload.js`
  (`E7Desktop.aria`, `gearFile.useAria`), `desktop/package.json`: "Download Aria Importer" (only the pinned file is
  kept), "Start Aria Importer" (its own window), "Use Aria Importer's file" (watched even before it is written, then
  imported by itself on every new version).
- `gear.html`, `js/gear-app.js`, `rta.html`: the Import card names both ways in, the source label reads
  "Aria Importer" (also on an item's details), the Aria box with what the program is and how to use it.
- `CLAUDE.md` (gear comes from a file another program writes; the exporter is separate, pinned, started only on the
  owner's button), `docs/SOURCES.md` (§2 the exporter, §3 the file layout, §5), `docs/HANDOFF.md`, `docs/ROADMAP.md` (0u).

**Tested**
- `tests/ariafile.test.js` (4): told apart from a gear.txt; converted (two copies of a hero, lower-case words,
  "Shield", missing level / enhance / id, the lock); the app's readers on the converted file (`slimInventory`,
  `extractBuilds`, `parseFribbels`); the pin.
- `tests/ariatool-desktop.test.js` (4): only the pinned download is kept (another fingerprint, a bigger file, a
  refused download: deleted); started through the opener, Windows saying no; not Windows; the newest of the two names.
- `tests/e2e/gear-aria.e2e.js` (new): import on the Gear page (248 items, 48 worn on 8 heroes, artifacts / exclusive
  equipment / imprints kept), the RTA Helper's roster, its own import button, back to a gear.txt, the Aria box in a
  browser and with a stand-in desktop bridge. Fixture `tests/e2e/fixtures/aria-inventory.json`: made from the
  made-up `gear3.txt`, not a real export.
- `tests/desktop/gearfile.js` (packaged Linux app, +3 lines): the Aria file chosen before it exists → written →
  imported by itself with the label "Aria Importer".
- **Not tested: Windows, the real program, a real file.** Unknown: whether real files carry `level`, `rank`, an item
  id and the lock under these names (the app falls back as listed above); whether Windows starts the program from
  the app's data folder without a question; antivirus.

**Open / to check on the owner's PC**
1. Gear → Import & rules → "Download Aria Importer" → "Start Aria Importer": its window opens (it may ask for Npcap
   the first time, as its README says).
2. Close Epic Seven, start the importer, start the game, go to the lobby: the Gear page shows the items by itself,
   source "Aria Importer". Send a screenshot of the Items tab and of one hero's gear if something looks off (levels,
   worn items, locks): that tells which field names the real file uses.

---

## 2026-12-15 · #145 · Gear: the owner's speed rule (always roll a piece with speed), and full "what to do" on the game for an opened item · `2f8446e` (previous: `316c401`)

**Asked for:** "when upgrading gear piece, if it has 2 or more speed on a red piece or 3 or more speed (configurable),
you should always roll it for speed even if the gear is trash" and, while that was being built, "when a piece of gear
is fullscrened you should give a full details about what to do with that gear piece".

**Read as** (assumptions, say so if wrong): red = Epic; "3 or more" = any other rarity; the speed is the speed
substat; "upgrading" = below +15. "Fullscreened" = an item opened in the game (its details panel), where the card on
the game so far had two lines (the reason, whom it suits).

**Changed**
- `js/gearsort.js`: rules `speedRollEpic` (2) and `speedRollOther` (3), 0 = off. An item below +15 with that much
  speed is always **Enhance**, with the reason "Roll it for speed: N speed on a red piece (your speed rule: from 2)";
  a piece that was worth enhancing anyway keeps its reason and gets "· roll it for speed (your speed rule)". At +15
  the rule is over and the usual lines judge what came out. Worn pieces stay Keep (the rule is noted on them).
- `js/gearsim.js`: `outcomes` also gives the speed outlook (now, the most it can reach, how often it ends at the
  "always keep" speed) and `chanceAt15` (the keep line reached before reforge); `advice` has the speed sentence;
  **`details`** (new): everything about one item line by line; `upgradePlan().speed`: the pieces the rule names.
- `js/vision/consumers/gear.js`, `vision.html`, `live.html`, `overlay.html`: the card for an opened item now lists
  what to do now, the rolls left, how it usually ends at +15 and after reforge, how often it reaches the keep line,
  the speed outlook, at +15 the reforge with every number that changes and the weakest substat with what to change it
  to, a set tier list's reason, and whom it suits. Numbers are the Gear page's simulation (same seed), in the score
  the owner chose. The Full format and the Steel Workshop label a piece only the speed rule keeps `ROLL SPD`.
- `gear.html`, `js/gear-app.js`, `css/styles.css`: the two lines under Import & rules → Rules; a "Roll for speed" list
  on the Upgrades tab (12 likeliest shown, with the count); the simulator's speed sentence uses the owner's line.

**Bugs found and fixed while building**
- "N rolls left" was capped by the rolls counted in the substats, which for screen-read items are only estimated
  from the values: the owner's +7 boots fixture read "2 rolls left" with +9, +12 and +15 to come. Now by the enhance
  level alone (one roll every 3 levels).
- A poor unfinished piece always read "Even a good outcome (~64) stays below 60", also when 64 is above 60. Now
  "Usually ends around 54, below 60 (a lucky one ~64)" in that case.
- "Keep it: good gear score (66)" next to "score 91" (the game's score): the sentence now uses the shown score.

**Tested**
- `tests/gearsort.test.js` (+1 test, +1 case): red from 2, others from 3, level-72 pieces, moved lines, 0 = off, over
  at +15, a good piece keeps its reason, worn pieces, the wording of poor pieces, rolls left by the level.
- `tests/gearsim.test.js` (+2): the speed outlook (also Heroic: one roll is the new substat), the sentence, the list;
  `details` for a speed-rule piece, an extract, a +15 keep (reforge numbers, weakest substat), a +15 extract, the
  game's score, a worn piece.
- Browser: `gear-panel` now prints every card line for the owner's seven item pictures (4b); `gear-grid` shows
  `ROLL SPD` on the owner's Full-format pictures; the Gear page's rule inputs, list and details by hand.
- **Not tested: the real game.** The card is longer now (up to 8 lines, 360 px wide); whether it covers something
  the owner wants to see in the inventory is for them to say.

**Open**
- The rule says "roll" until +15, also when speed did not rise (the card shows the most it can still reach and how
  often it ends at 12+). A "stop when it can no longer reach N speed" line could be added if the owner wants it.
- Unfinished pieces are judged by the score before reforge, +15 pieces by the score after reforge (as before); the
  card shows both numbers.

---

## 2026-12-15 · #144 · Secret Shop refresher: the app refreshes the shop and buys bookmarks, through a separate engine · `316c401` (previous: `f247df3`)

**Asked for:** "incorprate this https://github.com/NitrogenSulfide/Epic-Seven-E7-Secret-Shop-Refresh/releases/tag/v0.3.0".
That tool is a bot (it clicks in the game), and the app's rule was "only read the screen, never send input". The
owner was asked how to bring it in (read-only helper / helper plus a button for their tool / build the clicking in,
with the ban risk, the administrator need and "cannot be tested here" spelled out) and chose **"Build the
auto-clicking in"**. The rule in CLAUDE.md and HANDOFF §2 now names this one exception.

**Research** (the tool's repository and its 0.3.0 release, read here on 2026-12-15)
- It is GPL-3.0, by Blue Natto on Solunium's engine; its own page warns that Smilegate's terms forbid it.
- It has two parts: a window (GUI) and an **engine** (`runtime\E7ADBShopRefresh.exe`, a console program) that the
  window starts with arguments and that reports in lines (`E7GUI_STARTED`, `E7GUI_STATS {…}`, `E7GUI_MOUSE_STOPPED
  {reason}`, paused / resumed) and stops on `STOP` on its input. It has a `--dry-run` that opens the shop, recognises
  everything and never buys or refreshes. The engine checks every screen and dialog before each click (item name,
  price, the "Use Skystone to refresh?" prompt) and stops rather than guess; the maintainer reports it live-tested on
  Steam (Windows 11) and STOVE.
- The game runs as administrator on Steam / STOVE; Windows lets only an administrator program click in it.
- Release 0.3.0's engine reads these arguments (its `runtime/e7_background_refresh.py`): budget, gold cap, delay
  (at least 0.3 s), stop key, random offset, tap jitter, buy friendship, skip covenant / mystic, dry run. It has no
  `--pause-limit` (that is in the repository's newer, unpublished 0.3.1) and stops on an unknown argument.
- The release file: 112,091,257 bytes, SHA-256 `c66084f2…080b9`, the same as in the release's `SHA256SUMS.txt`.

**Decision taken here (differs from how the option was worded to the owner, "I would write it fresh"):** the clicking
is not rewritten. A fresh clicker could not be tested here at all (no Windows, no game, no Secret Shop pictures from
the owner's PC) and every mistake would cost the owner's skystones or gold; the tool's engine is built to be driven by
another program and is already tested on the real game. So Orbis Lens is a second front end for that engine: it
downloads exactly that release from its own page, checks the fingerprint, and starts and stops it. Nothing of its code
is copied into this repository or the installer (a separate GPL program, run as its own process).

**Changed**
- `js/shopbot.js` (new, pure): the pinned release, prices and rates, settings check, the engine's arguments, the report
  lines, a run's state, the estimate, the history.
- `desktop/shopbot.js` (new) + `desktop/main.js` (`e7:shop`), `desktop/preload.js` (`E7Desktop.shop`),
  `desktop/package.json` (file list): download → SHA-256 check (anything else is deleted, nothing unpacked) → unpack →
  `--verify`; a run is started through Windows' administrator question with a small PowerShell script that runs the
  engine, copies its lines to a log the app reads, passes on Stop, and ends the engine after 20 s if it does not listen;
  closing the app stops a run; a run cut off by a crash is told to stop at the next start.
- `summon.html` + `js/shopbot-app.js` + `css/styles.css`: the card "Secret Shop refresh": the warning, the engine line,
  skystone and gold budget, what to buy, stop key, what the budget buys on average (label `E7 Secret Shop Refresh`),
  "Test first (spends nothing)", Start, Stop, live counters, history. **Start is locked until a test run passed on this
  PC with this engine version and the risk box is ticked.**
- `CLAUDE.md`, `docs/HANDOFF.md` (rule 6, code map, storage, flow), `docs/SOURCES.md` (§2 the engine, §3 prices and
  rates, §5), `docs/ROADMAP.md` (0t), `tests/check-all.sh` (8 desktop checks).

**Bugs found and fixed while building**
- The arguments first included `--pause-limit` (read from the repository's newest code); release 0.3.0 does not know it
  and would have stopped at once → removed, and the arguments were run through the release's own argument list.
- The stand-in engine did not end after STOP while its input stayed open → the desktop test hung; it now leaves after
  its last line (the real engine ends by itself).

**Tested**
- `tests/shopbot.test.js` (8): settings, arguments, lines, runs (budget used, stopped by the engine / by me, paused,
  counters never go backwards, test runs), estimate, history.
- `tests/shopbot-desktop.test.js` (6): with a stand-in engine (`tests/fixtures/shop/fake-engine.js`): a run, Stop, a
  test run, an engine that gives up, closing the app, the download with a right and a wrong fingerprint and a redirect,
  the administrator command (paths with spaces and a quote), and **the PowerShell script itself under PowerShell 7 on
  Linux** (run, Stop, an engine that is missing, an engine that does not listen and is ended). That last test runs only
  with `E7_PWSH=<pwsh>` (no PowerShell in the normal check here; run by hand: passed).
- `tests/e2e/summon-shop.e2e.js` (new): the card in a browser and with a stand-in desktop bridge.
- `tests/desktop/shop.js` (new, packaged Linux app): the real bridge with the stand-in engine; "Windows only" without it.
- My arguments parsed by release 0.3.0's own argument definitions (run here in Python): accepted.
- **Not tested, and cannot be here: the real engine, Windows, the administrator question, the game.** Unknowns on
  Windows: Windows PowerShell 5.1 instead of 7 (the script avoids newer syntax; a test checks that), the unpacking
  with Windows' `tar.exe`, antivirus reactions to the engine, a PC where scripts are blocked by policy.

**Open / to check on the owner's PC, in this order**
1. Summon → Secret Shop refresh → "Download the engine" ends with "Engine 0.3.0 is on this PC".
2. Epic Seven in English on the home screen, no pop-ups → "Test first": Windows asks for administrator rights → the
   test ends with "Test passed". Nothing is bought or refreshed in a test.
3. A small real run (budget 9 = 3 refreshes): counters move, the game shows 9 skystones less.
4. Stop and the stop key (Esc) during a run.
- If something fails: the message on the card and "What the engine said" are what to send.

---

## 2026-12-15 · #143 · Guild War page with months of wars kept: the Enemies tab and every redraw made fast · `f247df3` (previous: `9cb0ace`)

**Asked for:** "keep improving the app". Taken first: the pages #142 had not been measured with a lot of data
(Guild War, Arena, PvE, home, Summon).

**Research** (headless Chromium here, not slowed; made-up data: 60 wars = about five months, 30 members, 1,800 enemy
defenses, 4,200 attacks, 6,090 records, heroes picked mostly from 40 "meta" ones)
- **Guild War → Enemies tab: 1.7 s to open.** For each of the 300 enemy players the whole counter book (every attack
  of every war) was built again, and each player's newest defense was found by going through all defenses.
- **Guild War → War tab: 140-170 ms for every redraw** (it redraws whenever a guildmate saves something). Half of it
  was the hero chips: each chip read and parsed CeciliaBot's saved hero list from storage again. The rest: finding
  the defenses "sharing two heroes" by walking the whole counter book for every team on the page.
- The overlay's and the pop-out's verdict per player (`GuildApp.verdict`) also built the book each time and parsed the
  whole RTA store for "my heroes" each time (30 times per map read).
- **Fine as they are:** Arena with its full 2,000 fights (63 ms), the home page, Summon and PvE with big stores
  (under 40 ms of work each), Guild War's Counters, Members and Setup tabs (under 25 ms).

**Changed**
- `js/guildwar.js`: an index of the counter book (which defenses hold each hero), built once per book;
  `suggestCounters` and `recordVs` use it instead of walking the whole book. Same answers, same order.
- `js/guild-app.js`: one counter book per set of records (`bookNow`), used by every tab, the overlay's and the pop-out's
  verdicts; the Enemies tab goes through the defenses once; "my heroes" from the RTA store is read once and again only
  when the RTA page saves (the typed speeds are then read again too, they were kept until a reload before).
- `js/ceciliabot.js`: the saved hero list is parsed once per drawing instead of once per chip.

**Result** (same data): Enemies tab 1,691 → 33 ms; a War tab redraw 136-174 → 26-35 ms; the page's first drawing
408 → 93 ms.

**Tested**
- `tests/guildwar.test.js` (+1, 18): 300 teams against a random book, the indexed answers against a plain walk through
  the whole book (wins, games, which attack teams, exact or similar, the similar-defense record).
- The measurements above, before and after on the same data.
- Full check: unit 340, browser 67 clean, desktop build + 7 checks clean; the browser output is the expected one
  (but for the three lines that move with the run and the time of day, see #142).
- Not tested: Windows; the owner's real guild data; Firebase with a big guild (the reading itself is the service's).

---

## 2026-12-14 · #142 · Performance check: the Gear page with a big inventory was slow; the new look is cheap · `9cb0ace` (previous: `bb43ec6`)

**Asked for:** "check for performance issues" (right after the new look of #141).

**Research** (measured here in headless Chromium, the commit before the new look (`67b8104`) next to the current one;
CPU slowed 4× for the page-open and drawing numbers to look like a weak PC; scripts kept out of the repo)
- **The new look, opening a page** (4× slowed; divide by about 4 for a normal PC): first picture on screen about 50 to
  100 ms later the first time a page opens in a session, about 50 ms later after that. Where it goes: drawing the
  decoration (`E7Theme.ms`: 75-100 ms the first time, 11-18 after), and the browser reading the small SVG pictures
  (the home page has about 24 of them: emblems and corners; the big sky and the nebula cost almost nothing).
  Tried: handing the pictures over as blob addresses instead of data addresses: slower overall, not kept.
- **Scrolling:** the same before and after on all 8 pages (the sky is a fixed layer, not redrawn). The RTA page's first
  scroll is slow in both (hero pictures arriving), later ones are not.
- **Resizing the window / moving over the home cards:** about 4 to 5 times more drawing than before (the sky is drawn
  again at the new size; the cards' glow), still far inside one frame per step on a normal PC.
- **While nothing happens:** every page uses no CPU (the Live page for its first ~10 s, loading its reference pictures;
  the same before). The overlay page is unchanged (it does not load the decoration).
- **Gear page with 1,984 items** (the test file's 248 items × 8): **a click on an item took about 0.6 s of work
  (1.0-1.6 s measured with the click), a reload 1.7 s, and the page held 120,000 elements.** Cause: every redraw also
  built the two lists of the Upgrades tab while that tab was hidden, the clean-up list with every row of every closed
  group (103,000 elements). Older than the new look (#93 / #100), found here.
- **RTA page with 1,500 matches kept:** a pick 41 ms of work, opening any tab under 50 ms: fine (it only draws the tab
  that shows).

**Changed**
- `js/gear-app.js`: the Upgrades tab's lists (`renderUpgrades`, `renderClean`) are drawn only while that tab shows;
  hidden, they are marked old and drawn when the tab opens (`showTab`). The clean-up list builds a group's rows when
  the group is opened (click, keyboard or script), not before.
- `desktop/main.js`: the main window and pop-outs start in the pages' new night colour (`#090c1c`) instead of the old
  grey, shown for the moment before a page has drawn.
- Tests: `gear-auto` and `gear-upgrades` open the Upgrades tab before reading it (as a person would); two new lines in
  `gear-auto` (rows built while the groups are closed: 0; after opening one) and one in `gear-cards` (lists of the
  hidden Upgrades tab: 0).

**Result** (same 1,984 items, not slowed): a click on an item 546-658 → 63-71 ms of work; a reload 1.7 → 0.5 s;
elements on the page 120,759 → 15,193; "tick all done" in a group 1.3 → 0.25 s.

**Tested**
- The measurements above; `gear-auto`, `gear-upgrades`, `gear-cards` browser tests.
- Full check: unit 339, browser 67 clean, desktop build + 7 checks clean. New in the expected output: the three new
  lines. Not taken over: the records test's lookup count (moves between runs, #138) and two rta lines whose text is
  cut after a date and time (one character more or less by the time of day).
- Not tested: Windows; the real desktop app with the owner's own data (gear, matches, Guild War history, the top
  players' games); Guild War, Arena and PvE pages with a lot of data; the game watcher while the game runs (not changed).

**Open questions**
- The hidden table of the Items tab (150 rows) is still drawn next to the cards: small, left alone.

---

## 2026-12-13 · #141 · A new look: night sky, gold trims and emblems, all drawn by the app · `bb43ec6` (previous: `67b8104`)

**Asked for:** "Change the app design and ui to be more unique to epic seven looking design use procedural image
generation". A preview (screenshots of all 8 pages) was shown first; the owner answered "Sure" to putting it in as it is.
Built by a Fable helper session in its own copy (branch `wip-fable-redesign`, which ships nothing), checked and wired in here.

**Design**
- Colours: deep night blue background (`#090c1c`), indigo panels (`#111735` / `#1a2248`), gold accents (`#d9b25c`,
  light `#f8e2a4`, dark `#8f6a2a`). Element colours unchanged.
- Cards, dialogs and the suggestion box: a thin double gold edge with drawn corner pieces. Buttons indigo, the main one
  gold. The active tab / module: gold text and edge with a soft glow.
- Headings, the brand, module card titles and dialog titles in Cinzel (a bundled font, see SOURCES §2); body text,
  tables and inputs stay in the system font.

**Procedural pictures** (`js/theme.js`, `E7Theme`; no picture files, nothing from the game)
- Behind every page: a nebula (layered noise, 160×100 pixels stretched by CSS, about 37 KB, kept in sessionStorage
  `e7-theme-nebula-2:<page>`) and an SVG sky on top (300 stars, made-up constellations, tilted orbit rings, dials).
  Each page has its own sky (the seed is the page name); resizing never redraws it; nothing animates.
- Gold filigree corners, a divider, and emblems for the 7 modules, the PvP / PvE / Both groups and the brand, made from
  stars, rings, blades, a shield and a crystal.
- Handed to the style sheet as custom properties on `<html>` plus the class `e7t`; the decoration rules only apply under
  `html.e7t`, so `overlay.html` and `vision.html` (which don't load the script) stay plain and the overlay stays see-through.
  Pop-out mini windows (`body.pip`) get no sky. If the script does not run, the page works with the plain colours and the emoji.
- Speed (headless Chromium here): first open of a page 19 ms median, 43 ms worst; later opens about 3 ms.

**Changed**
- `js/theme.js` (new), `css/styles.css` (palette, components, an `html.e7t` block at the end), `css/fonts/` (Cinzel
  woff2 + its licence), the 8 module pages load `js/theme.js` in `<head>`. No element was added, removed or renamed.
- Docs: SOURCES §2 (the font), HANDOFF (code map, storage, the look), CLAUDE.md test list.

**Tested**
- `tests/theme.test.js` (new, 7: same seed → same picture, valid SVG, star counts, emblems); `npm test` 339.
- The helper compared 14 browser tests against the commit before, identical; here the full check (below).
- Screenshots of all 8 pages and of the overlay over a grey page looked at here and sent to the owner.
- Full check: unit 339, browser 67 clean, desktop build + 7 checks clean. The only difference from the expected output is
  the records test's "lookups made in total" (21 now, 20 last time; it moves between runs on the same code, see #138),
  so the expected output was left as it is.
- Not tested: Windows. To look at there: Cinzel may look lighter (DirectWrite); at 125 % / 150 % display scaling the
  thin gold lines and card corners may look softer; the pop-out windows; the overlay over the real game.

**Open questions**
- `<meta name="theme-color">` in the pages still says the old `#12131a` (unused by the desktop app).

---

## 2026-12-13 · #140 · Selector tickets: the heroes read from screenshots of the selector · `67b8104` (previous: `7877cc1`)

**Asked for:** the selector suggestions of #139 ("Make an option to give suggestions for a selection tickets like this",
with a screenshot); reading the selector's hero list from screenshots, so the names need not be typed. Built by a
Fable helper session in its own copy (branch `wip-fable-selector-reader`, which ships nothing), checked and wired in here.

**Research** (helper's, checked here on the owner's screenshot `tests/fixtures/screens/selector-covenant-phone.jpg`,
added in #139's commit)
- The selector's icons: a thin tan ring, the class symbol over its top left, stars over its bottom, no element badge;
  the picked one has a pale yellow square frame; the scroll area cuts a row. Found by the ring colour and circles that
  line up (no fixed places), so other window sizes and the PC version should work.
- On the screenshot: 12 icons, 3 cut; the 9 whole ones named and sure with the game readers' matcher (leads
  0.12-0.28): Baal & Sezan (picked), Bomb Model Kanna, Hwayoung, Flan, Melissa, Fenne, Nahkwol, Setsuka, Taeyou; the
  fine matcher (#138) independently the same. Same heroes at 1280 and 900 wide (one unsure at 900) and cropped to
  16:9; two scrolled pieces merged into the 9, each once.

**Changed**
- `js/selectorpic.js` (new, `E7SelectorPic`: `find`, `merge`, `playable`, browser `read`; see HANDOFF).
- `js/selector-app.js` + `summon.html`: "From screenshots…" (several at once), paste (Ctrl+V) or drop on the card; sure
  heroes are added, unsure ones shown with their picture and a name box to check and add. The reader's scripts load
  when first needed.
- `css/styles.css`: `.sel-pic-status`, `.sel-unsure`, `.sel-u`.

**Tested**
- `tests/selectorpic.test.js` (new, 7, drawn grids); `tests/e2e/selector-pic.e2e.js` (new: the screenshot, other sizes,
  two pieces merged); `tests/e2e/summon-selector.e2e.js` step 5: the screenshot through the button adds the 9 heroes.
- Full check: unit 332, browser 67 clean, desktop build + 7 checks clean; only the new tests' lines were added.
- Not tested: Windows; a screenshot from the Steam PC version; other selectors (4★, owned marks on the icons).

**Open questions**
- The big name on the left (the picked hero) is not read; the yellow frame marks it.

## 2026-12-13 · #139 · Selector tickets: which hero to take; the app in PvP / PvE groups · `7877cc1` (previous: `72226cd`)

**Asked for:** (with a screenshot of a "Special 5★ Covenant Hero Selector") "Make an option to give suggestions for a
selection tickets like this, as i dont know which hero to get myslef since i have everyone, so what is the most optimal
etc"; then "Separate the app between pve and pve" — asked back, the owner chose "Two groups, one app": PvP and PvE
groups, Gear / Summon / Live for both. (Also asked meanwhile: a more Epic Seven-looking design with procedural images:
next, not in this commit.)

**Research**
- What another copy of an owned hero gives: it is used for the hero's Memory Imprint (5★ start at B, up to SSS;
  Imprint Concentration also takes a copy). The newer "Imprint Circuit" rules changed details no source settled, so the
  app does not model grades: it ranks by how useful the hero is to you and lets you mark "imprint full" (SOURCES §3).
- What the app already keeps that says how useful a hero is: the top players' statistics (IndexedDB `e7-records`
  `model`: pick, pre-ban and win rates), your RTA matches, arena fights, PvE setups, note tiers and roster.
- Reading the selector's hero list from screenshots is being built separately (a helper session); this commit has
  typing the names.

**Changed**
- `js/selector.js` (new, pure, `E7Selector.rank`): points per source, each reason with its source label (see
  HANDOFF); "Best for" Everything / RTA / Arena / PvE; a hero you don't have is worth more than a copy; "imprint full"
  always last.
- `js/selector-app.js` (new) + `summon.html` card "Selector ticket": add heroes by name, the best pick and the ones close
  behind, a table with every reason, "imprint full" ticks, remove, clear; kept in `localStorage['e7-selector']`; reads
  the other modules' data without writing it. Portraits fall back to the asset repository's icon for the newest heroes.
- App bar on every page: the modules in groups PvP (RTA, Arena, Guild War), PvE (PvE), Both (Gear, Summon, Live);
  `index.html`: the module cards in the same three groups. `css/styles.css`: `.modgroup`, `.modsec`, `.sel-*`.

**Tested**
- `tests/selector.test.js` (4): parts and sources, matches / fights for fun left out, too few games for a win rate,
  focus, roster, imprint full last, normalize.
- `tests/e2e/summon-selector.e2e.js` (new): nothing known; made-up data (top-player statistics in IndexedDB, matches,
  fights, setups, a note, owned ticks) ranked with reasons; PvE focus; imprint full; remove; kept after a reload; the app
  bar's groups.
- Full check: unit 325, browser 66 clean, desktop build + 7 checks clean; besides the new test only the home page's
  status line changed (the same lines in the new card order).
- Not tested: Windows; real data (the owner's own statistics).

**Open questions**
- Guild War use is not a source yet (the war records are shared through the guild's database); imprint grades.

## 2026-12-13 · #138 · Tier-list picture reader: a fine icon matcher (every hero on the owner's pictures right and sure) · `72226cd` (previous: `08f2779`)

**Asked for:** "can we get all the images correct with high confidence as we will need it anyways when going through
the game", then "Use fable to help". The work was done by a Fable helper session in its own copy (saved on the branch
`wip-fable-face-matching`, which ships nothing), checked and brought in here. The owner chose to keep the bundled
epic7db.com icons ("Sure", to "with the 26 epic7db pictures included, or without them?").

**Research** (helper's measurements, checked here where marked)
- Before: 14 of the owner's 146 tier-list icons unsure, 2 of them wrong (Silver Blade Aramintha read as Jena, Briar
  Witch Iseria as Montmorancy). Not mostly look-alikes: `js/faces.js` is made for the game's icons (fixed steps of 7 %,
  the game's ring offset, a mask that leaves out the badge and star areas). Tier lists show the plain round picture:
  comparing the WHOLE circle and sliding / zooming each candidate until it fits gives 0.97-0.99 for the same artwork;
  the best other hero anywhere scored 0.900.
- Chloe and Silver Blade Aramintha matched neither the game's nor the official icon (0.80 / 0.81 at best): the video's
  lists use epic7db.com's icons (0.985 / 0.976). That site sends no CORS header, so the app cannot read its pictures;
  the 26 of its icons that differ from the game's / official ones are bundled (32×32, 107 KB).
- Leave-one-out (the right hero's pictures removed): sure of another hero 0 of 181. Icons at half size: 181 of 181
  right and sure; at a quarter size all right, 62 sure, none sure-but-wrong. 80-100 ms per icon (84 icons ≈ 8 s).

**Changed**
- `js/facefine.js` (new, `E7FaceFine`): the fine matcher (see HANDOFF); sure = score ≥ 0.93 and lead ≥ 0.05.
- `js/vision/icons.js`: `E7Icons.loadFine()` / `fine()` / `fineCount()` / `fineTotal`: every game icon, skin and official
  icon (where it is another file) plus the bundled epic7db icons as fine templates; cached in IndexedDB `e7-templates`
  key `fine`. Only added: what the game readers use is unchanged.
- `js/sources/epic7db-icons.js` (new, generated) and `tools/make-epic7db-icons.js` (new) to make it again.
- `js/settiers-app.js`: the picture reader uses only the fine matcher (story copies grouped with the playable hero),
  shows "Naming the heroes: x of n" and lets the page breathe every 4 icons.
- `tests/facefine.test.js` (new, 10 tests on made-up pictures); `tests/e2e/gear-tierpic.e2e.js` (comment; the summary
  line is cut before "Change a row's…").
- Docs: HANDOFF (module, cache key, flow), SOURCES (epic7db.com, row 14), CLAUDE.md test list, ROADMAP 0q.

**Tested**
- Here, on the helper's branch before bringing it in: `npm test` 321 passed; `gear-tierpic` reads New Sets 35 of 35
  and New Set Users 84 of 84, all sure, none sure but wrong, Riposte 27 of 27, `errors: []`; `rta-cr` and `rta-match`
  (the other tests that use `E7Icons`) unchanged.
- Full check: unit 321, browser 65 clean; the gear-tierpic lines changed as above. The desktop "watcher" check first
  failed with "No windows found": this session moved to a new machine without the `openbox` window manager the
  desktop checks use (it was installed by hand on the old one); installed again, the watcher check passes.
- `tests/e2e/records.e2e.js`: "lookups made in total" is 20 now (was 21); the same with the previous commit's code, so
  it comes from the new machine or the date, not from this change (the top-player update looks up 900001-900010
  without 900009). Accepted in `tests/e2e/expected.log`.
- Not tested: Windows / the Electron app; tier lists from other makers (the three pictures come from one video
  maker; other looks only in the made-up unit tests). The first picture after the update loads the hero pictures once
  more for the new cache.

**Open questions**
- `E7Icons.loadOfficial()` (#136) is no longer called by the picture reader; kept (small) in case a reader needs it.
- Why the records test now makes one lookup fewer (see Tested) is not looked into yet.

## 2026-12-12 · #137 · Set tiers: "Triggers it for others" (the "Give effect that procs the set" row) · `08f2779` (previous: `de740ac`)

**Asked for:** after a sheet of the 13 heroes the picture reader was not sure about (sent as a picture, not kept in the
repo), the owner: "Lua and Tenebria are right, add that row too and chloe is right aswell" (the New Set Users row
"Give effect that procs the set", left out in #135).

**Research**
- That row lists heroes who give teammates the effect that triggers Pursuit; they do not wear the set. Putting them
  in as Pursuit Top / Good / Niche would make the Gear Sorter keep Pursuit pieces for them, which is wrong.
- The row as read now, with the owner's checks (#135: Chloe, Setsuka, Abigail; now Chloe, Lua, Witch of the Mere
  Tenebria): Young Senya, Dragon King Sharun, Chloe, Setsuka, Lua, Elvira, Shepherd of the Dark Diene, Witch of the
  Mere Tenebria, Melissa, Abigail, Hellion Lua (11).

**Changed**
- `js/settiers.js`: a fifth grade `helps` = "Triggers it for others" (bonus 0). It shows in look-ups ("Chloe: Pursuit ·
  Triggers it for others"), lists and the grade choice of own lists; `sortMap` skips it, so it never keeps a set for
  that hero (the gear page's "Set tier lists" buttons already show only bonuses above 0). The New Set Users built-in
  list has the row (Pursuit, any content, 11 heroes); its note says so.
- `js/tierpic.js` `parseLabel`: "procs" / "triggers" / "give effect" → `helps`. `js/settiers-app.js`: such a row with no
  set in its label takes the set of the row above it (the picture says "the set").
- `css/styles.css`: dashed blue outline for "Triggers it for others" tags.

**Tested**
- `npm test` (311): the row's heroes are not in `sortMap`, `forHero` gives Chloe `Pursuit helps 0` and Setsuka Riposte
  Top then Pursuit helps; labels "Give effect that procs the set" → helps; counts 4 + 19 rows, 5 + 62 + 84 picks.
- `tests/e2e/gear-tierpic.e2e.js`: Chloe looked up; the New Set Users picture reads the row as "Pursuit any helps"
  by itself, 83 of 84 agree with the checked list, none sure but wrong (Briar Witch Iseria is the one left).
- Full check (unit 311, browser 65, desktop build + 7 checks): only the gear-tierpic lines changed, plus an empty
  overlay name in `tests/e2e/gw-overlay.e2e.js` while the machine was busy; that test run again on its own shows the
  name as before, and its expected lines are unchanged.
- Not tested: Windows.

**Open questions**
- None.

## 2026-12-11 · #136 · Tier-list picture reader: also the official site's hero icons (finds the "zoomed-in" heroes) · `de740ac` (previous: `2a3aa41`)

**Asked for:** "Can you make the picture reader find the zoomed-in heroes too" (the heroes the reader missed on the
owner's pictures, which looked closer than the game's icon).

**Research** (on the owner's four tier-list pictures, with every hero's right answer from the owner's checks: 181
icons)
- Templates cut 15 % and 25 % tighter from the same game icons: no change at all (same right, same missed).
- Each missed hero against its own game icon cut many ways (zoom 0.6-1, shifted ±20 %): 0.45-0.78 → at best
  0.57-0.81; not enough, and the best cuts differed per hero, so not a zoom.
- The same heroes against the **official site's icon** (`static.smilegatemegaport.com …/hero/{code}_s.png`, the older
  artwork the app stopped using for the game's own screens in #63): 0.85-0.96 for 11 of 13. The tier-list site uses
  those pictures for these heroes, and they are drawn closer, which is why they looked zoomed in.
- Matching with game icons, then skins, then game icons + official icons, on all four pictures: right 31 → 34 / 30 →
  33 (two copies of the New Sets picture), 26 → 27 of 27, 77 → 83 of 84; sure 24 → 31, 23 → 31, 25 → 27, 65 → 75;
  sure-but-wrong 0 before and after. Still missed: Briar Witch Iseria (both pictures, 0.68), Silver Blade Aramintha
  once. Loading the 392 official icons took about 24 s here; kept afterwards.

**Changed**
- `js/vision/icons.js`: `E7Icons.loadOfficial()` / `official()` / `officialCount()` / `officialTotal`: the official
  icon of every hero as templates (source `official`), cached in IndexedDB `e7-templates` key `official` (same month
  and hero count). Loaded only when asked; the game watcher's readers do not use them.
- `js/settiers-app.js`: the picture reader loads them after the game icons (progress shown: "Loading the official hero
  icons too…") and matches game icons → with skins → with official icons.

**Tested**
- `tests/e2e/gear-tierpic.e2e.js`: the Riposte / Reversal picture now reads all 27 heroes sure and saves exactly the
  built-in list; steps 3 and 4 now count how many heroes agree with the owner-checked built-in lists: 34 of 35 and
  72 of 73, none sure but wrong (unsure 11 → 4 and 19 → 9).
- Full check (unit 311, browser 65, desktop build + 7 checks): clean except the expected gear-tierpic lines and one
  empty line in `tests/e2e/home-modules.e2e.js` ("an RTA-only export is refused:"): that test read `#backup-msg`
  before the message was shown when the machine was busy. Fixed in the test (an existing test: it now waits for the
  message); home-modules and gear-tierpic were then run again on their own, both without errors, and their sections
  put into `tests/e2e/expected.log`. The home-modules line is the same as before.
- Not tested: on Windows (the first picture read will take longer once: about 400 more small pictures).

**Open questions**
- Briar Witch Iseria is still read wrong (unsure, so not ticked): her picture on that site matches neither icon well.

## 2026-12-11 · #135 · Set tiers: Warfare / Pursuit list (owner-checked portraits); Warfare is a 4-piece set · `2a3aa41` (previous: `15407b2`)

**Asked for:** a fourth picture, DiscordWulf's "New Set Users" (Warfare / Pursuit): "Here's the last extra set. And let
me see if you got every portrait right first one by one". Check sheets (the picture's icon next to the matched game
icon, per picture) were sent; the owner corrected: Pursuit usable due to artifact 5.1 Belian (not Closer Charles), 5.12
Champion Zerato (not Benevolent Romann), 5.18 Summer Break Charlotte (not Gloomyrain); Special Tech 6.2 Briar Witch
Iseria (not Frieren); "procs the set" 7.3 Chloe (not Mascot Hazel), 7.4 Setsuka (not Afternoon Soak Flan), 7.10
Abigail (not Crozet). Then for the earlier pictures: the unknown elf girl (New Sets, Weakening Good PvE, 2.3) is
**Kiris**, and Riposte BIS 1.4 is **Setsuka**, not Requiem Roana. Every other portrait stands as shown.

**Research**
- The reader found all 84 icons in the 7 rows (3 / 3 / 24 / 6 / 19 / 18 / 11) and read all labels. Sure matches were
  all right; the 7 wrong ones were all marked unsure (so not ticked in the check panel).
- Riposte BIS 1.4 was matched "Requiem Roana" (unsure) and I had called it right by eye: wrong, it is Setsuka (the
  same closer-art problem as below). Kiris (the unknown of #134) scored low for the same reason.
- Why the five missed: the tier-list site shows those heroes closer (the same art, zoomed in) than the game's round
  icon; against their own icon they scored 0.45-0.78 (Setsuka 0.78, Belian 0.66, Abigail 0.57, Chloe / Summer Break
  Charlotte 0.45-0.46). Not changed now (roadmap 0q: tighter templates for the picture reader).
- Sets: the RexQian fork's optimizer counts Warfare and Riposte as 4-piece sets and Pursuit and Fervor as 2-piece
  (`OptimizationRequestHandler`, set counters `/ 4` and `/ 2`); `RTAGear.SETS.WarfareSet` said 2 → 4 (`js/gearbuild.js`
  already used 4 for its health bonus).

**Changed**
- `js/settiers.js`: New Sets list + Kiris (Weakening Good PvE, 35 heroes now, nothing missing); Riposte / Reversal list:
  Setsuka instead of Requiem Roana in Riposte BIS.
- `js/settiers.js`: third built-in list "New Set Users (DiscordWulf video, Dec 2026)": Warfare BIS = Top (3), Warfare
  Can be used = Niche (3), Pursuit BIS = Top (24), Can be good = Good (6), usable due to artifact = Niche (19), Special
  Tech or MLM = Niche (18); any content. The row "Give effect that procs the set" is left out (those heroes trigger
  Pursuit for others, they do not wear it; said in the list's note).
- `js/tierpic.js` `parseLabel`: "can be used" / "usable" = Niche; a label without a set name (the "procs" row) gives no
  set, so the row is skipped unless one is chosen.
- `js/gear.js`: Warfare 4 pieces; `js/gear-app.js` `SET_SIZE` no longer lists it as a 2-piece set (Auto-gear's 4-piece list).
- Fixture `tests/fixtures/screens/tierlist-warfare-pursuit.jpg` (the streamer's camera blacked out).

**Tested**
- `npm test`: `tests/settiers.test.js` (the new list: Belian / Summer Break Charlotte / Champion Zerato / Briar Witch
  Iseria in, Chloe / Setsuka / Abigail not rated for Pursuit; Kiris and Setsuka in, Requiem Roana out of Riposte),
  `tests/tierpic.test.js` (the new labels).
- `tests/e2e/gear-tierpic.e2e.js` step 4: the new picture read (7 rows, 84 heroes, 19 unsure, the "procs" row
  skipped) and cancelled; the three built-in lists listed. Pictures 3 and 4 now print one summary line each (rows,
  heroes, unsure) so the test stays inside the 25 lines the check keeps. Full check: 311 unit, 65 browser tests
  clean, desktop build + 7 checks clean; this test was run again alone after shortening its output.
- Not tested: on Windows.

**Open questions**
- The by-eye check missed one (Setsuka as Requiem Roana): unsure matches should be checked by the owner too, as here.

## 2026-12-11 · #134 · Set tiers: read a tier list from a picture; built-in lists from the owner's pictures · `15407b2` (previous: `3db1777`)

**Asked for:** after #132 (lists by hand) the reader for tier-list pictures was offered; the owner: "Sure add it and
use those settings by default for warfare and riposte set for now". Asked which sets, the answer was "As in the
picture": Weakening and Fervor as the two pictures label them. While it was being built the owner sent a third
picture, "Who Uses Riposte/Reversal Sets" ("Here's one for the other two sets").

**Research**
- The pictures: 2354×1080, a pastel label column on the left, round hero icons packed from the left in each row; the
  video's other things around them (a pool of unranked icons on the right, streamers' cameras, chat).
- The heroes' icons in such lists are the game's own round icons, so the matcher of #63 (`E7Icons`, game icons +
  skins) names them. Sure matches were never wrong on the three pictures (61 heroes): 23-27 of 34 sure on the first
  two (the others were mostly right but unsure), 24 of 26 sure on the third. Smaller or larger crops of the icon were
  tried (factors 0.64-1.16): the existing "wide" crop set was best.
- Checked by eye, with the game icons side by side: all 26 of the Riposte / Reversal picture; 34 of 35 of the New Sets
  pictures (Architect Laika, Challenger Dominiel, Silver Blade Aramintha and Lilibet only after looking: the matcher
  was unsure). One hero is still unknown (Weakening Good PvE, a blonde elf girl with a hair clip); every hero of the
  CeciliaBot list is in the roster and has a game icon, so it is a matching problem, not a missing hero.
- Story copies: the matcher named "Mercedes" from the Fribbels story copy (c0002); the playable hero is c1005 → the
  picture reader maps `c0…` codes to the playable hero of the same name.
- The text reader read 11 of 12 labels at first; "RIPOSTE BIS" on red came back as "=". Made black on white first:
  12 of 12.

**Changed**
- New pure module `js/tierpic.js` (`E7TierPic`): `find` (label column = the longest run of mostly pastel columns; rows
  = runs of the same label colour, lines of text skipped, only longer stretches make and join rows; "drawn" = local
  edges blurred 7×7; icon size = how tall the drawn part stands over each row's own background, step between icons by
  autocorrelation; borders between touching icons at the dip one step on; a row ends at the first empty place, so a
  camera or the unranked pool further right is not taken); `parseLabel` (set name, RTA / PvE / GW, Top incl. BIS,
  Good, Niche incl. tech / copium / cope, Avoid).
- `js/settiers.js`: `BUILTIN` lists "New Sets tier list (video, Dec 2026)" (Weakening / Fervor × Good RTA, Good PvE,
  GW-Niche; 34 heroes) and "Riposte / Reversal tier list (video, Dec 2026)" (Top / Good / Niche, any content; 27
  heroes). Each is its own source, on by default; only on / off and trust are stored (`builtins`); `all`, `setOn`,
  `setTrust`, `copyList`; look-ups, `sortMap` and `count` use the built-in lists too.
- Set tiers tab (`js/settiers-app.js`, `gear.html`): built-in lists shown read-only with "built in", on / off, counts
  and **Make my own copy** (an ordinary list, the built-in one switched off). **From a picture** (button, Ctrl+V or
  drop): rows and heroes read, labels read; a check panel with each row's label picture, set / for what / how good,
  and per hero the cut-out icon, a tick and the name (unsure ones orange and not ticked); "Save as a new list" needs
  the source name. The matcher's files load only when a picture is read.
- CSS `/* gear: built-in tier lists and reading a tier-list picture (#134) */`.
- Fixtures: `tests/fixtures/screens/tierlist-sets-frame.jpg`, `tierlist-sets-crop.jpg`, `tierlist-riposte-reversal.jpg`
  (the owner's pictures; streamers' cameras and chat blacked out).

**Tested**
- `npm test`: new `tests/tierpic.test.js` (4 tests on a drawn picture: rows, icon places, pitch, an icon far right
  left out, a background with detail of its own (fails on the code before the fix), no label column, labels of all
  three pictures); `tests/settiers.test.js` +1 (built-in lists: on by default, names in the reasons, only on / off and
  trust stored, the PvE switch, copy) and the old tests switch the built-in lists off.
- New `tests/e2e/gear-tierpic.e2e.js`: built-in lists listed and looked up, one switched off / on, a copy made; the
  Riposte / Reversal picture read (6 rows, 27 heroes, all labels, 2 unsure but right) and saved; the New Sets picture
  read (6 rows, 35 heroes, all labels, 11 unsure) and cancelled. Looked at in a screenshot.
- Not tested: on Windows; pasting from the Windows clipboard (Ctrl+V) and dropping a file there; pictures of other
  tier-list sites or other screen sizes.

**Open questions**
- The unknown hero in Weakening Good PvE: if the owner knows who it is, it can be added to the built-in list.
- The built-in Weakening / Fervor ratings fill the Gear Sorter's fit by default; if they keep too much, switch the list
  off or set it to "a little".

## 2026-12-11 · #133 · Summon simulator with the game's rates, pity and today's heroes · `3db1777` (previous: `b1e2d38`)

**Asked for:** "make a built-in summoning simulator using the real values and up to date with the new heroes too".

**Research** (a helper searched the web; every address is in docs/SOURCES.md, section 3)
- **Rate-up / limited banner, from the game's own notices** (copied word for word on epic7db.com / e7baron.com, Frieren
  2025-09, Bunny Girl Mafia Yufine 2026-10, Knight class banner): featured 5★ hero 1 % (no other 5★ hero), featured 5★
  artifact 1.05 %, other 5★ artifacts 0.7 %, 4★ hero 4.5 %, 4★ artifact 6.5 %, 3★ hero 41.25 %, 3★ artifact 45 %; after
  120 summons without the hero the 121st is it, the count starts again when it comes; no Moonlight heroes. Custom group
  summon: 3 chosen 5★ heroes a third of 1 % each, no pity.
- **Not confirmed** (community guides; the official forum's pages load by script and could not be read): Covenant 5★
  1.25 %, 5★ Moonlight 0.15 %, 4★ Moonlight 0.5 %, 4★ 4.5 %, artifacts 1.75 / 6.5 / 45 %, 3★ hero what is left
  (40.35 %); Mystic featured 5★ Moonlight 0.625 %, 4★ Moonlight 0.9 %, 5★ artifact 1.75 %, the 201st summon is the
  featured hero; Moonlight (Galaxy) summon 5★ 2.5 %, 4★ 27.5 %, a free 4-5★ Moonlight summon after every 20. Wish
  List (since 2025-12): every 5★ hero of a Covenant summon is one of your 7. Sources disagree on whether the rate-up
  pity carries over between banners. 50 Covenant Bookmarks = 950 Skystones (95 a summon).
- **Pools:** CeciliaBot's public lists (392 heroes, 282 artifacts today) carry type tags: 0 = in the game, 1 limited,
  2 / 9 collab, 5 specialty change, 8 event, 6 one other; light / dark 4-5★ heroes are the Moonlight ones. That gives
  88 5★, 69 5★ Moonlight, 26 4★, 37 4★ Moonlight, 74 3★ heroes. The project copies nothing from CeciliaBot into the
  repository (rule of `js/ceciliabot.js`), so the page fetches the lists and keeps them a week; a hero newer than the
  lists (only in the official / Fribbels list) goes in by element, marked "not checked". The Fribbels data has a story
  copy of Mercedes under another code: matched by name too.

**Changed**
- New module page **`summon.html`** (app-bar link "Summon" on every page, home card with the number of summons tried,
  in the desktop build's file list) with `js/summon-app.js`:
  - **Summon**: Rate-up / limited banner (choose the featured hero), Custom group (3 heroes), Covenant (optional wish
    list of 7), Mystic (featured 5★ Moonlight hero), Moonlight summon. ×1 / ×10 / ×100; tiles with picture, stars,
    "featured" / "Moonlight", free summons outlined; tally: summons, bookmarks / medals (≈ Skystones), 5★ heroes,
    featured, pity counter n/120 (n/200); every 5★ so far. "Start again".
  - **Can I get it?**: what you have (bookmarks or medals, Skystones for Covenant summons, summons already done on the
    pity counter) → the chance, the average and the most it can take, and a table for 10 / 30 / 50 / 100 / pity / 300.
  - **Rates**: the table with its source ("game notice" or "community guides · not confirmed"); any number can be
    changed to what the game's Drop Rate screen shows (label `my numbers`, the "what is left" row follows, the total
    is shown), "Back to the built-in numbers".
  - **Who can come out**: where the pools come from, the counts, the heroes not checked; "Get the newest lists".
- New pure module `js/summon.js` (`E7Summon`): `BANNERS`, `pools`, `ratesOf`, `pull` / `pullMany` (pity, free summons,
  wish list), `chanceWithin`, `expected` (with the pity), `pullsFor`, `budget`, `rateFor`, `normalize`.
- Storage `e7-summon` and `e7-summon-pools` (docs/HANDOFF.md). CSS `/* summon simulator (#133) */`.
- `tests/e2e/gear-tiers.e2e.js` (#132) ends with `errors: []` like the other browser tests (the check reads that line).

**Tested**
- `npm test`: new `tests/summon.test.js` (6 tests): pools from tags (Moonlight, limited / collab / specialty change /
  story / event out, newer heroes by element, the hero-list fallback), every banner adds up to 100 % and own numbers
  win, the pity (121st summon; 100 000 summons: never more than 121 apart, one per ~70 as worked out), the Moonlight
  summon's free summons, the planner's numbers (1 % → 50 % after 69, 70 % after 120, sure on 121; budget with
  Skystones), cleaning of stored settings.
- New `tests/e2e/summon.e2e.js`: with CeciliaBot blocked the hero list is used; the banner asks for its hero, ×10 = 50
  bookmarks ≈ 950 Skystones with the pity counter; 600 bookmarks → 120 summons → 70 %, 100 done → sure on 21; own
  Covenant 5★ rate 1.5 → 3★ 40.1, total 100 %; Moonlight ×100 → 5 free summons; then the real lists (from CeciliaBot,
  60+ 5★ heroes, kept); the home card. Looked at in a screenshot.
- Not tested: on Windows. The not-confirmed rates: a screenshot of the game's Drop Rate screen for Covenant, Mystic and
  Moonlight summons would make them sure.

**Open questions**
- Is the featured hero's pity kept when a banner ends? (The page counts per summon type; "Start again" resets.)
- Mystic's other results are one lump ("not published here") until the Drop Rate screen is seen.

## 2026-12-11 · #132 · Gear: set tier lists (which set is good on which hero) feed keep / enhance / sell · `b1e2d38` (previous: `dd7f641`)

**Asked for:** with two pictures of a "New Sets Tier List" from a YouTube video (rows "Weakening Good RTA", "Weakening
Good PvE", "Weakening GW, Niche or Cope", the same for Fervor, each with hero portraits): "add a system so that for
gears you can add in a tier list or a weight for which gear is better for which hero, so I know which gear to keep,
upgrade and sell, using data from places like this". While it was being built: "we don't have to use an image, we
should be able to select it out" → lists are made by hand in the app.

**Research**
- How such a list looks: a coloured label column (set + what for + how good) and rows of round hero icons. A first try at
  reading the picture (label colours give the rows; the icons sit at a fixed pitch found by autocorrelation of the
  rows' edge density; packed from the left, so the first empty place ends a row) found 6 rows and all 35 heroes (2 / 7
  / 12 / 4 / 1 / 9) on both pictures, the streamer's camera left out. Not built, because the owner prefers picking by
  hand; kept on the roadmap (0q) with these notes.
- The Gear Sorter already gave +5 to the fit for a set the hero wears (2+ pieces); a tier list's rating replaces that
  when stronger.
- Bug seen on the way: `RTAGear.SETS.WeakeningSet` said 2 pieces, but the game says "Weakening Set (1/4)" (fixture of
  DEVLOG #88) and #92 already counted its +15 % speed at 4 pieces. Now 4 (Auto-gear's 4-piece list, set bonus counts on
  the hero board). Fervor stays 2 (not checked).

**Changed**
- New pure module `js/settiers.js` (`E7SetTiers`, `localStorage['e7-set-tiers']`): lists = sources (name shown on every
  reason, optional link, "counts" a little / normal / a lot = ×0.5 / 1 / 1.5, on / off), rows { set, RTA / PvE / Guild
  War / any, Top / Good / Niche / Avoid, heroes }; which contents count (RTA / PvE / GW switches); `forHero`, `forSet`,
  `sortMap` (strongest rating per hero and set; the reason names every list that rated it), editing helpers.
- `js/gearsort.js`: `evaluateAll(…, { tiers })` → `heroProfile(…, tier)` → `fit` adds Top +8 / Good +6 / Niche +3
  (× trust; instead of the worn-set +5 when stronger) or Avoid −4; each "best for" entry carries the rating, and an item
  kept or enhanced as an upgrade for a rated hero gets it in its reason ("… · Weakening set: good for RTA (Wulf video)").
  Used by the Gear page and by the game watcher's gear consumer (overlay verdicts), both load `js/settiers.js`.
- Gear page: new tab **Set tiers** (`js/settiers-app.js`): New tier list (name + link), per row set / for what / how
  good / heroes (type a hero, Enter adds; heroes you gear are outlined), Edit / Close, Rename / link, Delete list (type
  DELETE), on / off and "counts" per list, RTA / PvE / GW switches; **Look up**: a hero's sets or a set's heroes
  (heroes you gear first). Items tab: ★ (or ✗ for Avoid) next to a hero whose list rates the item's set, the reason in
  the tooltip. Auto-gear: the hero's rated sets as buttons, a click puts the set in the 4- or 2-piece box.
- CSS `/* gear: set tier lists (#132) */`.

**Tested**
- `npm test`: 300 pass (new `tests/settiers.test.js`, 3 tests: lists round trip and cleaning, strongest rating with
  every list named / off lists and contents count for nothing, a spare Weakening helmet that was "extract" becomes
  "keep" for the rated hero with the list in the reason, and "Avoid" lowers the fit).
- New `tests/e2e/gear-tiers.e2e.js` on the gear.txt fixture: a list made through the dialog, Weakening · RTA · Good with
  Eligos, an unknown hero refused, ★ with the list's name on the Items tab, look-ups, the Auto-gear button fills the
  4-piece set, the list switched off brings the verdict counts back. On this small file the verdict counts did not
  change (the Weakening items were kept already); the effect is in the fit / ★.
- Not tested: on the owner's PC and real inventory (Windows). The bonus sizes are a first guess: if too many or too few
  items are kept, change a list's "counts" or say so.

**Open questions**
- Should a list's rating also count for heroes you are not gearing (today only the heroes the sorter thinks of)?
- Grades per slot or main stat (e.g. "Weakening, speed boots") are not there.

## 2026-12-09 · #131 · PvE: Expedition and Trial of Constellation progress read from the game · `dd7f641` (previous: `d5c94b6`)

**Asked for:** three more screenshots: the Expedition page (three WANTED posters), the Trial of Constellation page
(Perdition, a boss chosen) and the same page with Magnar done ("Perdition Difficulty CLEAR"). Asked what to do with
them, the owner chose **track what's done**.

**Research**
- Expedition (2000×1070): the text reader reads every poster cleanly with tight boxes: area ("Frustration Swamp",
  "Regret Wilds", "Black Shroud Forest"), boss in two lines ("Pain Pursuer / Moroi", "Hopeless / Symaqus",
  "Destructive / Gigantes"; a stray "9" / "y" after the second line is dropped), "Completed: 1", the two small counts
  under it (magnifier 0, crossed swords 2), "Sweep Friends' Posters 18 time(s)", "Sweep my Posters 2 time(s)", "Time
  left until refresh 6h", "6h left" under "Expedition Period". The three posters' parchment has the same colour
  (136, 99, 58) and nothing on the other screens comes near: a cheap check before any text is read.
- Trial of Constellation: no boss name is written on the screen. Five portraits on an arc; the chosen one glows
  (blue over green 71-73 on its ring, the others under 25; Advent / Expedition screens under 25 too). The difficulty
  ("Perdition") reads cleanly from a tight box at the top of the right panel; under it either the rewards and "Info:
  Constellation" or "Perdition Difficulty" + "CLEAR". Reading the whole panel in one go (block mode) came back empty on
  the second screen in a row, single lines read every time → two line boxes.

**Changed**
- `js/layouts.js`: `pveExp*` (period, left, sweeps, refresh; per poster: parchment, area, boss lines, Completed, the
  two counts; middle-anchored by eye, 'l' tried too) and `pveCon*` (five portraits, difficulty, the two CLEAR lines,
  "Info: Constellation").
- New pure module `js/pveprogress.js` (`E7PvEProgress`, storage `localStorage['e7-pve-progress']`, source label
  `read from the game`): `clean`, `count`, `duration`, `expedition`, `seeBoss` (one record per difficulty + place:
  CLEAR / not yet, when seen, when first seen CLEAR, a small picture and the face fingerprint; another picture at that
  place = a new boss: record replaced), `nameBoss` (the name also kept with the picture), `constellation`, `normalize`.
- `js/vision/readers/pve-team.js`: two more readers. `pve-expedition` → `pve:expedition` (the raw texts) once the
  screen stands still; `pve-constellation` → `pve:boss { diff, slot, q, pic, clear, other, name }` (the picture is
  compared with the one kept for that place, and with the named pictures: score ≥ 0.85 takes the name, < 0.75 = another
  boss).
- `js/pve-log.js` writes both into `e7-pve-progress`, publishes `pve:progress`. vision.html / live.html / pve.html load
  `js/pveprogress.js`.
- PvE page: a **Progress** card (label read from the game) at the top: Expedition posters with Completed and the two
  counts, sweeps, about when it refreshes; Trial of Constellation per difficulty: each boss seen with its picture,
  CLEAR / not yet, a Name button (js/ask.js). Updated live from the watcher (storage event).

**Tested**
- `npm test`: 297 pass (new `tests/pveprogress.test.js`, 3 tests).
- New `tests/e2e/pve-progress.e2e.js` on the three real screenshots: the three posters as above, sweeps 18 / 2,
  refresh in 6 h, period 6h; Perdition boss 4 not cleared, boss 1 CLEAR (after the other screen, in a row); Advent team /
  difficulty, arena set-up and Guild War enemy screens give none of these events; the Progress card; naming boss 1
  "Magnar"; seen again after its record was gone → the name comes back by the picture; another picture kept at that
  place → a new boss; no sideways scroll on a phone width; `errors: []`. `pve-read.e2e.js` (#130) unchanged.
- Full check: 297 unit, 62 browser, desktop build + 7 checks clean. The records test's "lookups made in total" is 21
  again today (20 in #130): it moves with the date (see #130), not with this change.
- **Not tested:** Windows and the live game (still pictures only); other window shapes; what the counts under the
  posters mean exactly (shown as the game shows them, with the icons named in a tooltip); when a Constellation cycle
  starts again (a boss seen "not yet" after CLEAR simply shows "not yet").

**Open / unverified**
- A team screen for Expedition / Trial of Constellation (to save those teams like Advent's) needs its screenshot.
- Whether the five portraits stay in the same order across difficulties and cycles: a boss is its place + picture.

---

## 2026-12-09 · #130 · PvE: the Advent team screen is read and the team saved by itself · `d5c94b6` (previous: `c67437d`)

**Asked for:** the owner sent two screenshots, the Advent team screen (three teams) and the difficulty screen of
"Enraged Blazing Emissary" (Hard / Hell / Epic Hell): "this is my final working advent team for epic hell … it should
take it automatically".

**Research**
- The team screen's hero icons are the same round icons as on the Guild War enemy screen (gold ring, class symbol top
  left, level "60" top right, stars, four places per team of which three are used). The Guild War face reader
  (`E7GWFaces.readIcon`, the game's own icons) read all nine on the owner's 2000×1070 screenshot for sure (0.93-0.99):
  Afternoon Soak Flan, Setsuka, Tenebria · Haru, Diene, Ken · Sigret, Furious, Karin; the empty fourth places 0.35-0.55.
- The text reader reads the screen title ("Advent (2": the "?" button follows), the Start button ("40/76": the stage's
  cost first), the boss name on the difficulty screen ("Dazzled Magnar"), the difficulties ("Hard v": the tick reads as
  "v") and their costs (25 / 40 / 50) cleanly. The event's title art ("Enraged Blazing Emissary") does not read
  reliably with any filter tried ("Enraced", "(Blazirio.", "Emissary"), so the boss name stands for the stage.
- The difficulty is not shown on the team screen, but the Start button's cost is: matched to the costs on the
  difficulty screen. **On the screenshot the Start button shows 40, Hell's cost (Epic Hell is 50)**, so this team is
  saved as "Dazzled Magnar · Hell". Either the picture was taken on Hell, or the button shows something else on Epic
  Hell: open question for the owner.
- The three white "Team 1 / 2 / 3" labels tell the screen apart cheaply (78% white, no colour, dark above; the
  difficulty screen: 0-13% white).

**Changed**
- `js/layouts.js`: `pveTitle`, `pvePill0-2`, `pveHero{team}{place}` (3 × 4, ring 132 px at 1070 high), `pveCost`
  (pinned left by eye, 'c' tried too); `pveBoss`, `pveChoose`, `pveLevel0-2`, `pveLevelCost0-2` (right panel, pinned
  right by eye, 'c' tried too). Measured on the owner's 2000×1070 screenshots.
- New pure module `js/pvescreen.js` (`E7PvEScreen`): `contentName`, `levelName`, `number`, `levels`, `levelFor`,
  `bossName`, `teams` (sure heroes taken; a place under 0.6 is empty; an unsure hero above it stops the team from being
  taken), `stageInfo` (boss and difficulty from the last difficulty screen of the same content within 12 h).
- New readers `js/vision/readers/pve-team.js`: `pve-team` → `pve:team { content, cost, places }` once the screen stands
  still (again when the team changes); `pve-stage` → `pve:stage { content, boss, levels }` (one text read per screen that
  stands still, at most every 4 s; the words "Choose a difficulty level." decide). Neither runs during an RTA draft.
- New `js/pve-log.js` next to the watcher (vision.html, live.html; both now also load `js/pve.js`, `js/pvescreen.js`):
  keeps the last difficulty screen in `localStorage['e7-pve-screen']`, and puts a team into `e7-pve` only when every
  hero on the screen was recognised for sure; publishes `pve:saved`.
- `js/pve.js`: setups may have `teams` (team sizes, up to 4 teams / 16 heroes) and, when read from the game,
  `from: 'game'`, `key` (content | boss | difficulty), `seen { n, first, last }`. `fromGame` (one setup per content + boss
  + difficulty: the same team again is counted; another team replaces it unless runs were logged for it, then a new one
  is started; a stage name you gave is kept; an unknown content from the title is added), `teamsOf`. Editing such a
  setup keeps it "read from the game".
- `js/pve-app.js`: the card shows Team 1 / 2 / 3, the label **read from the game** (new colour `.src.game`) and "Seen on
  the team screen N times, last …"; the edit form has a team choice per hero for a setup with teams.
- Fixtures: `tests/fixtures/screens/pve-advent-team-wide.jpg`, `pve-advent-stage-wide.jpg` (the owner's screenshots;
  no player names on them).

**Bugs found and fixed (before shipping)**
- The form crashed for a new setup (no setup to take the teams from) → guarded.
- `fromGame` called `addContent` once per existing content while looking for the new one → called once.

**Tested**
- `npm test`: 294 pass (new `tests/pvescreen.test.js` 4 tests, `tests/pve.test.js` +1).
- New `tests/e2e/pve-read.e2e.js` on the two real screenshots: difficulty screen read (Advent · Dazzled Magnar · Hard 25,
  Hell 40, Epic Hell 50); team screen read (the nine heroes above, cost 40) and saved as "Dazzled Magnar · Hell" with
  teams [3, 3, 3]; seen again → same setup, seen 2; arena set-up, Guild War enemy and gear screens → no PvE event; the
  PvE page shows the teams; the edit form keeps them; a renamed stage stays for the next team of that boss; a team with
  an unsure hero is not taken; no sideways scroll on a phone width; `errors: []`.
- Full check (`tests/check-all.sh`): 294 unit, 61 browser, desktop build + 7 checks clean. One other line changed in
  `tests/e2e/expected.log`: records "lookups made in total" 21 → 20; the previous commit (`c67437d`) gives 20 too today, so
  it depends on the date, not on this change.
- **Not tested:** Windows and the live game (the screens were read from still pictures); other window shapes (only
  2000×1070 measured; 16:9 and other anchors are guesses with a wide search); other contents with a different team
  screen (Hunt, Abyss, … : not read yet); whether the Start cost differs on Epic Hell.

**Open / unverified**
- Epic Hell vs Hell (see Research). A run is not logged by itself yet: that needs a picture of the Advent result screen.
- Only screens with three teams are read; a one-team screen (Hunt etc.) needs its own screenshot.

---

## 2026-12-09 · #129 · Top players: what they pick at a draft position; element / class filters · `c67437d` (previous: `664ece7`)

*Built in parallel by helper sessions in separate worktrees (#125-#129, the owner asked "go ahead with all, run subagents"), merged here; the conflicts were only in css/styles.css (each kept its own block). Each entry's "Tested" is what the helper ran on its own branch; the combined check is in #129.*

**Asked for:** the next items of the statistics tab (docs/ROADMAP.md): "what top players pick at a given draft
position" (pick 1 … 10 of the draft, or my pick 1-5 as first / second pick, with pick rate, win rate and sample sizes;
optionally "after they opened with X"), and element / class filters for the hero table and the new view.

**Findings**
- The fitted model already keeps every usable draft: `stats.drafts` (js/topmodel.js) = the first-pick player's 5 and
  the second-pick player's 5 in pick order, whether the first side won, and the game's weight (Legend / Emperor,
  recent games count more, season blend). Only games where the first pick is known are in it. Using it (not the raw
  stored games) keeps the view in step with the rest of the tab and with the season choice, and needs no extra read
  of IndexedDB.
- Draft order 1-2-2-2-2-1 after the pre-bans: the first-pick player takes draft picks 1, 4, 5, 8, 9, the second-pick
  player 2, 3, 6, 7, 10. The other player's picks already made at each slot are the same as `OPP_SEEN` in
  js/topmodel.js (first: 0, 2, 2, 4, 4; second: 1, 1, 3, 3, 5).
- Hero element / class: `RTAApp.cache.byCode` (official list + newest heroes from fribbels-data), keys of
  `RTARoster.ELEMENT_LABEL` / `ROLE_LABEL`: the element "Earth" is stored as `wind`, Thief as `assassin`, Soul Weaver
  as `manauser`.
- The class `.ts-pos` is already taken (the blue "better" bar), so the new card uses `#ts-at` / `.ts-at-*`.

**Changed**
- `js/topstats.js` (pure): `pickNumber(first, slot)` / `atPick(n)` (draft pick 1..10 <-> { first, slot }),
  `atPosition(stats, pos, { after })` -> { pick, first, slot, games, weighted, rows: [{ code, rate, wr, n, w }] }
  (rate = weighted share of those drafts, wr = the picking side's weighted win rate, n = plain games),
  `after: [{ code, by: 'opp' | 'own' | 'any' }]` keeps only drafts where that hero was already picked before the
  position; `boardBefore(stats, pos, by)` (heroes already on the board there, most common first, for the "after"
  choice); `kindFilter(rows, heroOf, { element, role })` ('earth' accepted for 'wind').
- `js/topstats-ui.js`: element and class selects in the hero table's filter row (they filter the table and the new
  card); new card "By draft position" under the hero table: Position select (Picking first: your 1st … 5th pick ·
  draft pick 1/4/5/8/9; Picking second: … draft pick 2/3/6/7/10), "after" select (heroes already picked by the
  opponent / by you, most common first with their share of drafts; hidden at pick 1), the top 16 heroes in two
  columns: pick-rate bar, win-rate bar around 50 %, games; fewer than 20 games greyed out. Follows the season choice.
  Clicking a hero opens its details as elsewhere on the tab. Results are worked out once per model / position /
  "after" choice (memo), not on every key press in the search box. "1 hero" instead of "1 heroes".
- `css/styles.css`: one block at the end, `/* top players: by draft position, filters (#129) */`.
- Source label: the tab's `top players` label covers it (same data, same page).

**Tested**
- `tests/topstats.test.js`: 3 new tests (pick numbers 1-10, atPosition with weights / the second side's win rate /
  "after" by opponent, by own side, by either / boardBefore / pick 10 / no drafts table, kindFilter). `npm test`:
  262 tests, all pass.
- `tests/e2e/topmodel.e2e.js` extended (6,000 made-up games, the planted opener O is followed by B): pick 1 shows O
  first (47 %), pick 4 after my own O shows B first (76 %, 2,795 games), pick 2 after their O, a hero there opens
  its details, element filter (table rows and card rows all of that element, "4 of 19 heroes match"), element +
  class, filters off again (40 rows), `errors: []`. Looked at on screenshots (pick 1; pick 6 with "after" and the
  fire filter: greyed small samples).
- New lines in the topmodel section of `tests/e2e/expected.log` (not updated here, the lead runs
  `check-all.sh --accept`):
  ```
  by draft position, pick 1: ["ae-WINTER47%54%2,795","Abigail15%59%898","Abyssal Yufine11%55%687"] · 6,000 games · planted opener ae-WINTER first: true
    positions offered: ["Picking first: your 1st pick · draft pick 1","Picking first: your 2nd pick · draft pick 4","Picking second: your 1st pick · draft pick 2","Picking second: your 5th pick · draft pick 10"] · "after" hidden at pick 1: true
    pick 4 after my own ae-WINTER: ["Abyssal Yufine76%55%2,127","Abigail4%60%132","Adin3%50%93"] · 2,795 games with ae-WINTER already picked by you · Abyssal Yufine first: true
    pick 2 after their ae-WINTER: 2,795 games with ae-WINTER already picked by the opponent · rows 16
    a hero there opens its details: true
    element dark: {"table":10,"tableOk":true,"at":4,"atOk":true} · 2,795 games with ae-WINTER already picked by you · 4 of 19 heroes match the element / class choice · Abyssal Yufine still first: true
    + class knight: {"table":1,"ok":true} · heroes line: 1 hero
    filters off again: table rows 40
  ```

**Not tested & open**
- Not run: `tests/check-all.sh` (desktop build) and the other browser tests (only topmodel.e2e.js, which covers the
  tab). Windows and the owner's real stored games not tested: check RTA → Top players → "By draft position" (pick 1
  should match the "Opening picks" list) and the element / class selects next to the search box.
- Only games where the first pick is known count (the model's drafts table); the tiles' "Games in use" can be higher.
- Pick rate and win rate are weighted like the model (recent games count more); "games" is the plain count. Win rates
  are plain (not skill-adjusted, not shrunk); small samples are greyed out instead.
- Within a two-pick turn (picks 2-3, 4-5, 6-7, 8-9) the recorded order of the two is taken as the order picked.
- Only one "after" hero at a time in the UI (the pure function takes a list). Pre-bans are not a condition (the drafts
  table has no pre-bans).
- The filter choices are not remembered across restarts (in-memory `view`, like the sort and the search).

---

## 2026-12-09 · #128 · PvE: more stat targets per hero, "Gear this team" opens Auto-gear · `c67437d` (previous: `664ece7`)

**Asked for:** in a PvE setup, minimums per hero for crit chance, crit damage, effectiveness, effect resistance and
health as well as speed, checked against my heroes' stats; and a "Gear this team" button that opens Auto-gear on the
Gear page filled in for the setup's heroes, one after the other.

**Findings:**
- A full-stat function already exists: `E7GearBuild.heroStats(base, items)` (js/gearbuild.js, DEVLOG #79; the RexQian
  StatCalculator rules, no artifact / exclusive equipment / imprint). No new stat maths was needed.
- `RTAGear.computeBuild` (speed) counts only the Speed and Revenge 4-sets; heroStats also Reversal / Weakening. Speed in
  PvE stays the old source (computeBuild, then the speed typed on the RTA page wins) so nothing changes for speed.
- gear-app already chooses a goal: `targetOf(code)` = the hero's remembered target, else `AG.goalForRole(role)` (by
  class). The hand-off uses that.

**Changed:**
- `js/pve.js`: `STATS` (key, Auto-gear name, label, unit); targets `{ speed, chc, chd, eff, efr, hp, note }` cleaned
  by one `cleanTarget` in `saveSetup` and `normalize` (positive whole numbers only; unknown keys and heroes not in the
  team dropped; an old speed-only store still loads). `ready(setup, { owned, speeds, stats })` now returns
  `short: [{ code, stat, need, have }]` for every stat below its target, `unknown` = heroes with a target stat not
  known (never counted as short). New: `mine(code, key, ctx)`, `myHeroes(rta, snapshotStats)` (owned + speeds + full
  stats read from `rta-helper-v2`, base stats = built-in snapshot overlaid with the RTA page's updated ones),
  `gearMin`, `gearLink(setup, code)`, `readGearLink(hash)`.
- `pve.html` / `js/pve-app.js`: each hero row of the form has a folded "More targets" (open when one is set); the card
  shows each target with "yours N" in green / red (tooltip says the source: my speeds, or Fribbels gear.txt without
  artifact and exclusive equipment); readiness says "Below target: Eligos health 8,259 of 9,000, …" (was "Too slow");
  "Gear <hero>" link per hero and a "Gear this team" button (first hero). Loads js/gearbuild.js.
- `gear.html` / `js/gear-app.js`: reads `#autogear=<code>&pve=<setup id>&spd=&chc=&chd=&eff=&efr=&hp=` on load and on
  `hashchange`: Heroes tab, hero filled, minimums = the setup's targets (empty when none), goal and sets from the
  hero's remembered target, else goal by class and sets "any"; **runs Auto-gear at once** (no extra click). A row
  above the form ("PvE setup <name> · <stage> my notes: Gear Eligos | Gear Arbiter Vildred | … Next: … Back to PvE")
  steps through the team (it reads `e7-pve` read-only). An unknown hero code in the link is ignored. Loads js/pve.js.
- css: one block at the end, `/* pve: stat targets, gear link (#128) */`.

**Tested:** `npm test` all pass (pve.test.js: 9 tests, 4 new: more targets + old store, readiness with stats and
unknown, myHeroes from an RTA store, link round trip incl. bad input). `tests/e2e/pve.e2e.js` extended (gear-codes.txt
imported on the Gear page; targets vs mine, readiness, edit re-opens "More targets", all met with an unknown hero,
Gear this team landing, stepping to the next hero, remembered target's goal, a broken link, mobile no h-scroll):
`errors: []`. gear-auto, gear-plans, hero-gear e2e: `errors: []`; gear-auto and gear-plans output identical to
expected.log; hero-gear differs only in its vision lines' order / extra "stats exactly right" lines, nothing from this
change (no vision code touched).

**Not tested & open:** Windows / the desktop app (the e7:// scheme with a #hash link should behave like any page,
not tried); the real game. The pve e2e output changed (cards now show "Gear <hero>" links, "Below target" wording,
new #128 lines): `tests/e2e/expected.log` needs `--accept` by the lead. Open: should the "Remember as this hero's
target" on the Gear page also offer to copy back into the PvE setup? (Not done: sources kept apart.)

---

## 2026-12-09 · #127 · RTA: ban forecast (which of my heroes they ban), the opponent's numbers per hero · `c67437d` (previous: `664ece7`)

**Asked for:** (1) before / during the final ban, the chance the opponent bans each of my five picks, from three
separate, labelled sources (top-player model, this opponent's official record, my own matches), and what it means for me
("If they ban X, your team keeps Y% by the model"); also on the overlay ban card. (2) When the opponent is known and
looked up: their win rate with the heroes they play most and their record against the heroes I own, with sample sizes,
small samples greyed.

**Findings:**
- `Engine.bans()` (js/topmodel.js) already assumes their ban = the hero of mine whose loss hurts me most (never the third
  pick); it gives one hero, no chances. E7DaT's `_ban_model` (softmax over the four bannable cards with
  `θ_h + α[first][slot] + κ·Δz`, ≥ 200 samples) was listed as "not ported".
- Ported a simplified version: P(ban h) ∝ exp(β·loss_h + γ·log qban_h), loss_h = log-odds my side loses without h (the
  model), qban_h = the hero's usual ban rate among top players (already in the model's stats; stands in for θ_h). No slot
  term. β, γ fitted by maximum likelihood (Newton, weights kept ≥ 0) on both bans of the newest 3,000 stored Legend /
  Emperor games; fewer than 200 usable bans → no fit, and the forecast says it is a ranking.
- On the made-up world of `tests/_world.js` (bans at random): β = 0, log-loss = the even split (1.386), top guess right
  25% — the fit correctly finds nothing. With bans planted ("ban the costliest hero" 70% of the time): β ≈ 4.2, top guess
  right 77% (even 25%). The browser test's made-up games also ban at random: fit 6,000 bans, β 0.00, γ 1.37, top guess
  right 27% (even 25%) → chances near 25% each. **Real top-player games not tried here**: what β comes out on the owner's
  PC is unknown.
- A looked-up opponent's cached entry only kept `summary` (no rows), so their bans per hero had to be stored at lookup
  time (`entry.bans`). Entries looked up before this change lack the new lists until looked up again (the panel says so).
- `summary(rows).picks` already had wins per hero but counted games where the hero was banned; the new `heroRates`
  counts only games the hero played.

**Changed:**
- New pure module `js/banforecast.js` (`E7BanForecast`): `options`, `calibrate`, `chances`, `banHabits`, `myBanned`,
  `fromCounts`, `forecast`. Loaded in `rta.html` after `js/topmodel.js`.
- `js/records.js`: `heroRates(rows)` → `[{ code, games, wins }]` (banned heroes left out), `againstHeroes(rows, owned)` →
  `[{ code, games, theirWins }]`; `summary()` now also returns `heroes` and `against`.
- `js/records-app.js`: lookup stores `entry.bans = E7BanForecast.banHabits(rows)`; `loadBanFit` (fit cached in IndexedDB
  `e7-records` kv `banfit` = `{ sig, fit, at }`, same signature idea as the model) run by `rebuildTop`; `banFit()` export;
  `playerHTML(e, focus, { owned, mine })` adds "Their win rate with: …" (top 6 by games) and "Against your heroes: …"
  (my board picks first, then owned heroes by games; left out when neither is known, e.g. on the Guild War page), < 3
  games greyed (`.oph-few`); the draft-tab model line names the forecast's most likely ban (with %) when chances are fitted.
- `js/app.js`: `banForecast()` (exported on `RTAApp`) + panel `#ban-forecast` in `#insights` once all ten picks are known
  and until their ban is in: table (my hero · top players % or rank · official record % "banned a of b" · learned % ·
  "If banned" = my win chance by the model when they ban it and I make my best ban), third pick shown as safe, lines per
  source, an explanation with the fit's check. Players tab: a looked-up player's official record strip (`.pl-record`) in
  the player's details.
- `js/auto.js` overlay: the postban card gets a line "They may ban your X 45% · Y 25% (top players)".
- CSS block `/* rta: ban forecast, opponent per hero (#127) */` at the end of `css/styles.css`.
- Tests: `tests/banforecast.test.js` (6), `tests/records-heroes.test.js` (3); `tests/e2e/topmodel.e2e.js` step 4b (forecast
  table, sources, opponent per-hero panel, Players tab strip, overlay line text, hidden after their ban);
  `tests/e2e/records.e2e.js` one line (per hero + bans stored by the real lookup path).

**Tested:** `npm test` 268/268 pass. Browser (port 8773): topmodel, records, rta-basics, rta-match, rta-auto-full,
overlay-rta-gate, match-review all end with `errors: []`; rta-basics / rta-match / rta-auto-full / overlay-rta-gate /
match-review output equals `tests/e2e/expected.log` apart from dates. **expected.log needs `--accept`** for topmodel
(new step 4b lines; the "win chance line" at the final ban now reads "they will likely ban your Adlay (27%)" instead of
"your Ainz Ooal Gown") and records (new "per hero" line; the Guild War enemy card text now contains "Their win rate
with: …").

**Not tested / open:**
- Real top-player games (what β, γ the fit finds; whether the chances are sharp), Windows, the real overlay (the line is
  built in `postOverlay`; only its text was checked in the browser test, not drawn on a calibrated overlay).
- The model line's "best ban" is still computed by `Engine.bans` assuming their ban = the costliest hero, while "they will
  likely ban" now comes from the fitted chances; the two can name different heroes.
- The record / learned chances are each hero's ban share (pulled towards an even split with 4 pseudo-games) normalised
  over my four bannable heroes — a simple estimate, not a model of the opponent's choice.
- Old looked-up players (before this change) show "Look them up again for their numbers per hero" until refreshed.

---

## 2026-12-09 · #126 · Guild War: the war plan on the game; look up all enemies on the record site in one go · `c67437d` (previous: `664ece7`)

**Asked for:** (1) the war plan's "my next attacks" (DEVLOG #114) on the in-game overlay while a Guild War screen is on
the game, hidden elsewhere, small and click-through, sources named; the pop-out may show it too. (2) One button on the
Guild War tab that looks up every enemy of the war on the official record site, one at a time with a pause, with
progress, a Stop, and a short line on every enemy card afterwards.

**Findings**
- The Guild War readers only speak when what they read changes: the overview and fortress-map readers say nothing while
  you stay on the same screen. Only the name reader repeats itself (every 2 s). A "Guild War screen is on" signal from
  their events alone would go out after a while on the overview.
- The screen detector ('screen:changed') only knows screens the owner taught; untaught screens read as "none".
- The record site's transport (desktop/records.js) already runs one request at a time, 350 ms apart, with retries.
  `E7RecordsApp.lookup` checks up to 5 servers by name (on this PC) and reads 3 pages of games.
- The looked-up players' cache kept only the newest 30: a whole war of enemies (up to 30) would push out the RTA
  opponents and the first enemies.
- A test detail: the existing gw-overlay test fakes the watcher's status ("watching") while the Live page's real watcher
  says "not watching" now and then; under load that race can hide the enemy card (it passes alone; seen once when run
  with 5 other tests in parallel; not caused by this change).

**Changed**
- `js/gwplan.js` (pure): `card(plan, { left, nameOf, basis, max, empty })` -> the card's title and lines (my next 1-3
  attacks: player, fortress, each round with the team to use, attacks left, "From your heroes · <sources>").
  `GATE0`, `gateStep(st, type, data, now)`, `gateOn(st, now)`: is a Guild War screen on the game? On: a taught Guild War
  screen (as long as it is on), any Guild War reader's fact, and the new beat of the overview / map readers (20 s each).
  Off: another taught screen, an RTA draft / battle / gear / arena reader, the standby page, the watcher stopping, 6 s
  after a Guild War page was left. Events read from a quick snap are skipped.
- `js/vision/readers/guild-overview.js`, `guild-fortress.js`: a beat `guild:here { screen }` every time they see their
  screen (not for snaps). `js/vision/core.js`: `guild:here` is not written to the event log; `js/vision/panel.js`: not
  listed.
- `js/guild-watch.js`: overlay layer `guild-plan`: the card top left on the game, next to the game's "Guild War" title
  (x 0.215, y 0.012 of the game), only while the gate is on, "Watch game" runs, the switch is on, and something is
  planned. `GuildWatch.planGate()` for tests.
- `js/guild-app.js`: `GuildApp.planNow()` (the same plan as the War plan card; null when no war runs), the War plan
  card's switch "Show my next attacks on the game" (desktop only; `conn.planOverlay`, default on).
- `overlay.html`: a card item may carry `cls` (its own look); `css/styles.css` `.ov-plan` (smaller text).
- `js/guild-pip.js`: the pop-out shows the same plan at the bottom (also why nothing is planned).
- New pure module `js/gwlookup.js` (`E7GWLookup`): `pending` (who still needs a lookup: each player once, no fresh
  record (12 h, as records-app); standing defenders first, fortresses in the game's order, the keep last), `summary`
  (one line: grade, games, win rate, most picked heroes; or "not found"), `progress` ("3 of 12").
- `js/guild-app.js`: "Look up all enemies (N)" above the enemy cards (`#gw-lookup`, desktop only, only when the record
  site is available): one player at a time, 1.5 s pause between players on top of the site's own spacing, "Looking up
  3 of 12: <name>…", Stop (ends the pause at once; the lookup under way finishes), stops by itself after 3 errors in a
  row, a closing line (done / stopped, how many not found). Each card's record line is now the short summary from the
  cache with "more" (the whole record, from the cache, no new lookup); "Arena record" works as before.
  `GuildApp.lookupAll`, `lookupSettings` (pause, a stand-in lookup for tests), `lookupState()`.
- `js/records-app.js`: the looked-up players' cache keeps the newest 60 (was 30).
- `guild.html`: `#gw-lookup`, `js/gwlookup.js`.

**Tested**
- Unit: `tests/gwplan.test.js` +2 (card; gate: readers, beat, away, other modules, screen detector, status, snaps,
  standby, stop), new `tests/gwlookup.test.js` (2: pending order / dedupe / fresh cache; summary). `npm test`: 263 pass.
- New `tests/e2e/gw-plan-overlay.e2e.js`: a war with three scouted enemies and 15 geared heroes; the overlay page. The card
  appears on the overview's beat ("My next attacks · 3 left", 7 lines, drawn top left), goes on an RTA draft, comes back
  on a player's page (next to the enemy card), stays 2 s after leaving the page and is gone 8 s later; a taught fortress
  map holds it 25 s+, the RTA lobby (taught) hides it, a snap does not bring it back, gear hides it, the switch hides /
  shows it, 22 s without a sign hides it; after logging a win: "2 left", 6 lines. The pop-out shows the plan.
- New `tests/e2e/gw-lookup.e2e.js` (record site stand-in, the real fixture page of games): "Look up all enemies (5)"
  (one enemy cached an hour ago is skipped), "Looking up 1 of 5: RivalOne…", Stop in the pause after the first ->
  "Stopped after 1 of 5 … Press again to go on" with "(4)" left; again -> "Done: 4 looked up. 1 not found …"; order
  RivalOne, RivalTwo, RivalGhost, RivalFour, RivalFive (keep last); never more than 1 request at a time; every card
  shows "Legend · 10 arena games, 100% won · most picked: …" (or "no player … found"); "more" opens the whole record
  without a new request.
- Existing tests, output the same as tests/e2e/expected.log: gw-plan, gw-overlay (alone; see Findings), gw-report,
  guild-basics, guild-dots, guild-popout-watch, records, web-guild, gw-fortress, gw-autowar, snaps, gw-states,
  overlay-test.
- A screenshot of the card over the owner's fortress-map and enemy-page pictures at 1920 wide: clear of the names,
  portraits and the enemy panel.
- **Not tested:** Windows / the real game (where the card sits on the owner's screen and how it reads; the real record
  site with a whole war; how long 30 lookups take: about 3-8 s each plus the pause); the desktop build and its
  checks (tests/check-all.sh not run, per instructions); the new tests are not in tests/e2e/expected.log yet (the lead
  runs --accept).

**Open / assumptions**
- The card shows only when something is planned (no "nothing planned" / "no attacks left" card on the game; the pop-out
  and the War plan card say why).
- 20 s hold after the last Guild War sign; a beat comes every 2.5-4 s (×2 on "slow" reading speed).
- A "not found" player counts as looked up for 12 h (the record site lookup cannot tell "not there" from "the server
  did not answer" for the name search; errors reading games are counted as "could not be read").

---

## 2026-12-09 · #125 · Home: daily automatic backup in the desktop app; "This week" line · `c67437d` (previous: `664ece7`)

**Asked for:** (1) the desktop app saves a backup by itself once a day to a folder on the PC and keeps the newest 10;
the home page shows it (last one, how many, open the folder, on/off). (2) One compact line near the top of the home page:
the last 7 days across modules (RTA won/lost, Arena won/lost, Guild War attacks by me, PvE runs cleared/failed),
hidden parts when empty, hidden entirely when nothing happened.

**Findings:**
- The main process cannot read the pages' localStorage. The game watcher window (`vision.html`, hidden, always running)
  shares the `e7://app` origin, so it can read everything and pack it with `E7Backup.pack` (DEVLOG #121) — the same
  file as "Save a backup" on the home page, so "Restore a backup" reads the automatic ones unchanged.
- RTA matches imported from a data set (`source: 'import:<name>'`) get `date = import time` when the CSV has none, so
  they would show up as "this week": only the owner's own matches count (no `import:` source, no `fun`).
- Guild War records: `rta-guild-<guildCode>` in localStorage only holds the records when the guild is NOT shared live
  (`e7-guild-conn.config` empty). A guild shared live keeps its records in Firebase only (js/sync.js `firebase()`,
  nothing cached in localStorage). So the week line counts what is on this PC and, when shared live, says so in a note
  under the line ("only the attacks still kept on this PC are counted here; the Guild War page has them all").
  Attack record shape (js/guildwar.js): `{ id, type: 'attack', by, result: 'win'|'loss', at (ISO), updatedAt, deleted? }`;
  duplicates resolved by newest `updatedAt` like `buildState`.
- Arena `at` is ms (js/arena.js addFight), PvE `at` ISO (js/pve.js logRun), RTA `date` ISO.

**Changed:**
- `desktop/autobackup.js` (new; pure + fs, `node --test`-loadable): `fileName(now)` (PC-local date),
  `due(lastAt, now, hours=20)` (also true when the clock was set back), `pruneList(names, keep=10)` (only names matching
  `orbis-lens-backup-YYYY-MM-DD.json`), `check(text, maxBytes=20 MB)` (must parse, `app === 'orbis-lens'`, `keys` object),
  `list(dir)`, `save(dir, text, { now, keep })` (writes `.part` then renames, prunes, never deletes today's file).
  Added to `desktop/package.json` build `files`.
- `desktop/main.js`: `ipcMain.handle('e7:auto-backup', { op })` — `status` / `save` / `set` / `open`; sender frame URL must
  start with `e7://app/`; folder is `<userData>/backups` built in main (no path from the page); `config.autoBackup =
  { on (default true), lastAt }` via loadConfig/saveConfig. Menu: Orbis Lens → "Open the folder with the daily backups".
- `desktop/preload.js`: `E7Desktop.autoBackup.status() / save(text) / setOn(bool) / open()`.
- `vision.html`: loads `js/backup.js`; a small block runs `E7AutoBackup.run()` 10 s after start and every 3 h: asks main
  whether one is due (on, and last one ≥ 20 h ago), packs localStorage, skips when nothing is kept yet, sends it.
  Failures go to the watcher log as a `vision:warning` (reader `backup`). `window.E7AutoBackup.run(force)` is the test hook.
- `index.html` / `js/home.js`: Backup card gets a desktop-only block (`#autobackup`, hidden in a normal browser):
  checkbox + "Automatic backup: daily, last one <date> · N kept" (or "off"), "Open the folder", and where the folder is
  + "Restore a backup above and pick it in that folder". Refreshed on window focus.
  New "This week" card (`#home-week`) between the intro and the module cards; each part links to its module page and has
  a tooltip with its source; re-rendered on `storage` events.
- `js/weekly.js` (new, pure): `E7Weekly.build(read, now)` -> `{ since, parts: [{ id, label, from, won, lost, text }],
  guildShared, empty }`.
- `css/styles.css`: one block at the end `/* home: auto-backup, this week (#125) */`.
- `tests/check-all.sh`: `autobackup` added to the desktop checks; "6 checks" -> "7 checks".

**Tested:**
- `npm test`: 269 pass, 0 fail (new: tests/autobackup.test.js 5 tests, tests/weekly.test.js 5 tests).
- `tests/e2e/home-modules.e2e.js` (extended), `pve.e2e.js`, `arena.e2e.js`: all `errors: []`. New lines at the end of
  home-modules output (expected.log needs `--accept`):
  ```
  this week, nothing dated yet: shown: false · automatic backup line shown: false
  this week: RTA 1 won, 1 lost | Arena 1 won, 0 lost | Guild War 1 attack: 1 won, 0 lost · note shown: false
    guild shared live: Guild War: your guild shares its records online, so only the attacks still kept on this PC are counted here. The Guild War page has them all.
    mobile hscroll with the week line: false
  ```
- Desktop (Linux build, xvfb): new `tests/desktop/autobackup.js` clean — made by itself ~10 s after start, pruned 12 -> 10
  (two oldest gone, `notes.txt` kept), the file holds rta-helper-v2 + e7-arena but not e7-vision-log, lastAt stored, home
  line "Automatic backup: daily, last one <date> · 10 kept", not due again the same day, refused: non-backup / not JSON /
  21 MB, switched off via checkbox; 2nd launch off + last 30 h ago -> nothing; 3rd launch on + 30 h ago -> made at start.
  Existing `watcher` and `gearfile` desktop tests: `errors: []`.

**Not tested / open:**
- Windows: the real folder (`%APPDATA%\Epic 7 Engine\backups`), "Open the folder" (shell.openPath; only checked that
  the IPC answers), the menu item. Owner should check: home page Backup card shows the line after ~10 s of the app
  running; "Open the folder" opens Explorer there; a file appears each day.
- Backups are only as big as localStorage (Chromium's ~10 MB per origin), so the 20 MB limit is a guard only.
- The game watcher's own window was the choice (always running); if it is ever made optional, move the timer.
- Guild War shared live: the week line cannot count those attacks (Firebase only). A later option: the Guild War page
  could store a small "my attacks this week" summary locally when it loads the records.
- The automatic file uses the PC's local date; the manual "Save a backup" file name uses the UTC date (unchanged).

---

## 2026-12-09 · #124 · New module: PvE (your own setups, runs, "can I field it") · `664ece7` (previous: `fd5f855`)

**Asked for:** idea 7 of the list after #117 ("actually build all"): the PvE & events module of docs/ROADMAP.md.

**Findings**
- The roadmap asks for recommended teams, gear and stat targets per content. No such data exists in the project and
  none was taken from a guide: what clears depends on the owner's gear, and inventing recommendations would be wrong.
  So this first part is the part that needs no outside data: the owner's own notebook (`my notes`) and the runs logged
  for each setup (`learned`), kept apart.
- The content names in the roadmap are "as the owner listed them; check the exact current in-game names". They are a
  starting list only: every name can be renamed, removed or added on the page.
- Owned heroes and speeds are already on this PC in the RTA store (gear.txt import, owned ticks, typed speeds). The
  PvE page only reads them.

**Changed**
- `js/pve.js` (new, pure): the store (`contents` with stages, `setups`, `runs`), add / rename / remove content and
  stages, `saveSetup` (1-5 heroes, a speed target and a short "what it needs" per hero, a note), `logRun` (cleared /
  failed), `record`, `ready` (heroes not owned, heroes below their speed target, speeds not known), `list` (what I can
  field first, then what clears most), `normalize` (repairs a damaged store).
- `pve.html`, `js/pve-app.js`, `css/styles.css`: the page: content tabs, stage filter, a card per setup with the
  heroes, targets against my own speeds, "You can field it" / "You do not own" / "Too slow", the record, Cleared /
  Failed / Undo last / Edit / Delete, and the form.
- Storage: `localStorage['e7-pve']` (in the backup of #121 by itself).
- App bar link "PvE" on every page (hidden on the guildmates' web page), home card with a status line,
  `desktop/package.json` ships `pve.html`.
- `tests/check-all.sh`: nothing. Full check for #121-#124 together.

**Tested**
- `tests/pve.test.js` (5 tests), `tests/e2e/pve.e2e.js` (new), looked at on a screenshot.
- `bash tests/check-all.sh --accept`: 259 unit tests, 58 browser tests, desktop build + 6 checks, all clean. `tests/no-prompt.test.js` caught a `prompt()` in the new page ("Rename"): it now uses `E7Ask` (the desktop app has no `window.prompt`).

**Not done (stays on the roadmap)**
- Sharing setups with the guild, other stat targets than speed (effectiveness, crit, health), recognising the content
  screen and showing the setup on the overlay, any imported guide data.
- Needs from the owner: which content matters most, the right in-game names, and whether speed is the target that
  matters or which other numbers to check.

---

## 2026-12-09 · #123 · RTA: draft practice · `fd5f855` (previous: `679ccc2`)

**Asked for:** idea 6 of the list after #117: replay a recorded draft pick by pick and guess the next pick before
the model shows its answer.

**Changed**
- `js/practice.js` (new, pure): a draft from a top player's stored game (seat A of the record) or from one of my own
  matches with the pick order known; the board before each of the five picks (what was visible then: 0-2-2-4-4 enemy
  picks as first pick, 1-1-3-3-5 as second); `judgePick` / `judgeBan`: 2 points for the player's own choice or the
  model's first choice, 1 for the model's best three (ban: its second), 12 at most.
- `js/app.js`, `rta.html`, `css/styles.css`: "Draft practice" card on RTA → History with "A top player's draft" and
  "One of my own drafts"; a window that shows pre-bans and the board, takes a typed guess (or "Show me"), then shows
  the player's pick, the model's rank of both and its best three; the ban by clicking one of their five; the score
  and who won. Nothing is stored and nothing is learned from the guesses.
- `js/records-app.js`: `E7RecordsApp.topGames()` (the stored games).

**Tested**
- `tests/practice.test.js` (4 tests), `tests/e2e/topmodel.e2e.js` step 9. Full check: see the commit of #124.

**Not tested / open**
- With the real top players' games (the test uses a made-up world). A top player's draft is drawn at random from all
  stored games, any season.

---

## 2026-12-09 · #122 · Home: the set-up checklist · `679ccc2` (previous: `aecdf54`; committed with #121)

**Asked for:** idea 4 of the list after #117: a "what is set up, what is missing" list, so it is clear why a
feature shows nothing.

**Changed**
- `js/checklist.js` (new, pure): seven steps from what is stored: game window picked (the window, not the whole
  screen), gear.txt imported, top players' games loaded, own account found in the official records (optional), guild
  created or joined, sharing switched on (optional), name set. Each open step says what it switches on and where.
- `index.html`, `js/home.js`: the "Set-up" card replaces "Getting started"; every step links to its page. The Live
  card's status line says whether the game window is picked (it still spoke of teaching screens).
- `js/app.js`: `rta.html#top`, `#data`, … open that tab (links from the list).

**Tested**
- `tests/checklist.test.js` (2 tests), `tests/e2e/home-modules.e2e.js`. Full check: see the commit of #124.

**Not tested**
- "Pick the game window" being ticked in the real desktop app (the browser test has no game window).

---

## 2026-12-09 · #121 · One backup of everything on this PC · `679ccc2` (previous: `aecdf54`)

**Asked for:** idea 5 of the list after #117: one file to save and restore all data.

**Findings**
- RTA → Data → Export saves the RTA store only. Gear, arena, the guild's settings and local records, taught faces,
  named gear designs and all settings live under their own storage keys (docs/HANDOFF.md, Storage).
- Not worth saving: what is downloaded or worked out again (top players' games, hero pictures, caches, the watcher's
  log, queues of things just read). The pictures in the browser's database (saved game pictures, gear pictures,
  profile art) are large and left out for now.

**Changed**
- `js/backup.js` (new, pure): `pack` (every `rta-` / `e7-` key except logs, caches and queues, stored text kept as it
  is, so the sources stay separate), `parse` (refuses other files with a reason, drops keys that do not belong),
  `summary` (what is in it, in words), `plan` (what is replaced / added / left alone).
- `index.html`, `js/home.js`: "Backup" card on the home page: "Save a backup" (a `.json` file) and "Restore a backup",
  which first shows what the file holds and what it replaces, then replaces only the keys in the file and reloads.
- The file holds the guild's sharing settings: the card says not to post it publicly.

**Tested**
- `tests/backup.test.js` (4 tests), `tests/e2e/home-modules.e2e.js` (save, lose data, restore, a wrong file).

**Not tested / open**
- Saving the file in the real Windows app (the same download mechanism as RTA → Data → Export, which works there).
- After a restore, restart the app once: the game watcher runs in its own window and only the home page reloads.
- Pictures (saved game pictures, gear pictures, profile art) are not in the file: on the roadmap.

---

## 2026-12-09 · #120 · Guild War: the members over the last wars · `aecdf54` (previous: `3671e68`)

**Asked for:** idea 2 of the list after #117: per member, across the last wars, attacks used, win rate and who
leaves attacks unused.

**Findings**
- The Members tab counted attacks and wins over everything ever logged and "attacks left" for the open war only.
  Nothing showed a member war by war.
- An attack nobody logged looks exactly like an unused attack. So a war in which less than a third of the guild's
  attacks was logged is treated as "thin": shown (dimmed), never counted as somebody's unused attacks.

**Changed**
- `js/gwmembers.js` (new, pure; uses `js/gwreport.js` per war): the last five wars that have records, per member
  attacks used, unused of possible, rounds won, defense held / lost, attacks used in each war, and a flag: "no
  attacks" (none in two or more counted wars), "leaves attacks" (40 % or more unused over two or more wars),
  "reliable" (every attack used, 75 %+ of six or more rounds won). Members who left the guild are not listed.
- `js/guild-app.js`, `guild.html`, `css/styles.css`: card "Over the last wars" at the top of Guild War → Members,
  with "Copy as text" for the guild's chat. Source label `guild records`.
- Full check for #118, #119 and this entry together.

**Tested**
- `tests/gwmembers.test.js` (2 tests), `tests/e2e/gw-report.e2e.js` step 4.
- `bash tests/check-all.sh --accept`: 244 unit tests, 57 browser tests, desktop build + 6 checks, all clean. After it one line changed (a winning team with two recognised heroes is listed again on the Arena page): the arena test was run again alone and its expected output replaced.

**Not tested / open**
- Real wars: it only becomes meaningful once two or more wars are logged. Check that the flags match what you know
  about your members; the thresholds (40 %, 75 %) are my choice and easy to change.

---

## 2026-12-09 · #119 · Arena: which of your teams to bring · `3671e68` (previous: `cafa190`; committed with #118)

**Asked for:** "build 1 and 3", then "actually build all" (the list of seven ideas after #117). This is idea 3.

**Findings**
- The Arena page already showed the record against a defense and the teams that beat the very same four heroes.
  Nothing for a defense not fought before, although the log often has wins against defenses sharing heroes with it.
- Guild War's suggester builds teams of three for 3 v 3; the arena is four heroes. Not reused: the arena advice
  stays on the arena's own log (source `arena log`), nothing merged from elsewhere.

**Changed**
- `js/arena.js` `suggest(defense, fights)`: teams of yours that beat this very defense, then teams that beat
  defenses sharing two or more of its heroes (more shared first), and when nothing is known your most winning team
  (3+ fights, more wins than losses). A team that only lost to this defense is listed as "Lost to it with" and never
  suggested for it. Fights for fun and fights where fewer than two of your heroes were recognised do not count.
- `js/arena-app.js`, `css/styles.css`: "Bring" lines with the portraits under each opponent of "Opponents now".

**Tested**
- `tests/arena.test.js` (new test), `tests/e2e/arena.e2e.js` step 7. Full check: see #120's commit.

**Not tested / open**
- The real game: on the test picture only two of my four heroes on the result screen were recognised; such a team
  is shown with the two known heroes only. If "Bring" shows half teams after real fights, a screenshot of the result screen helps.

---

## 2026-12-09 · #118 · RTA: your drafts added up (weekly summary) · `3671e68` (previous: `cafa190`)

**Asked for:** idea 1 of the list after #117: the after-match reviews added up over a week.

**Changed**
- `js/rtasummary.js` (new, pure): over a period, how the drafts ended (ahead / even / behind and how many of each
  were won), losses that were behind after the draft against losses that were ahead (lost in the battle), the average
  cost of each of the five picks, heroes that were costly picks at least twice, heroes the model preferred at least
  twice, enemy heroes you picked into or were answered by at least twice, how often your ban was the model's.
  Matches played for fun are left out. Source of every number: `top players` (the model) applied to your own matches.
- `js/app.js`, `rta.html`, `css/styles.css`: card "Your drafts, added up" on RTA → History (last 7 days / 30 days /
  all matches, with one line about the period before). Hidden until the top players' games are loaded.

**Tested**
- `tests/rtasummary.test.js` (3 tests), `tests/e2e/topmodel.e2e.js` step 8. Full check: see #120's commit.

**Not tested / open**
- Real matches. The made-up test world gives extreme numbers (20+ points per pick); real ones should be single digits.

---

## 2026-12-08 · #117 · UI tidy-up: Gear tabs, RTA Auto / Data reordered, Live and home trimmed · this commit (previous: `3382db8`)

**Asked for:** "fix all the application ui so everything that is important and needed is there and everything
useless is gone".

**Findings** (every page and tab looked at on screenshots)
- Home: a "More coming" card that does nothing; bullets from the emulator days.
- Live: a "Desktop app: install Node.js…" card and a "How it works: four layers" card (developer text), a table of
  taught screens (rarely needed since the built-in screens), a 21-line list of readers above everything else.
- RTA → Auto: the slots the reader sees ("What I see") sat at the very bottom under calibration tables, screen
  teaching, the detection slider and recognition sources; a line about "this browser window next to the emulator".
- RTA → Data: "Suggestion sources" squeezed into a narrow column (labels wrapped, checkboxes shrank to dots);
  three rarely used tables (weights, meta datasets, match sources) took half the page.
- Gear: one very long page (import, rules, reading, items, lists, upgrades, presets, auto-gear, designs, shop check).
- Guild War, Arena and the other RTA tabs: nothing to remove.

**Changed** (nothing was deleted that does something; rarely needed tools are folded, not gone)
- `gear.html`, `js/gear-app.js`: four tabs: **Items** (summary, filters, items, moves), **Heroes** (heroes you gear /
  don't gear, gear them all, auto-gear, presets, what a hero wants), **Upgrades & space** (item upgrades, free up
  space, shop check), **Import & rules** (gear.txt, rules, reading from the game, designs seen). The tab is remembered
  (`localStorage['e7-gear-tab']`); with no gear it opens on Import & rules and goes to Items after an import; a link
  from one tab to something in another (an upgrade → the item, "moves") switches tab by itself (`revealTab`).
- `rta.html` Auto: status and Start, then "What I see", then "What the app saw in each match"; everything else
  (calibration, boxes table, screen teaching, detection, recognition sources) inside the folded "More tools".
- `rta.html` Data: "Suggestion sources" is a full-width grid; weights, meta datasets and match sources are folded.
- `live.html`: the two developer cards are gone, a "Shortcuts" card took their place (right-click snap, Ctrl+Shift+O /
  E / S, text size); the readers list and the taught screens are folded; shorter texts.
- `index.html`: "More coming" card gone; bullets say what the modules do today.
- `css/styles.css`: `.gtab`, `.src-grid`, `details.fold`.
- Tests: the browser tests that use folded tools or Gear tabs open them first.

**Tested**
- `bash tests/check-all.sh --accept`: 238 unit tests and 57 browser tests clean; desktop build + 5 checks clean, and
  the sixth (`gearfile`, which presses "Stop" on the Gear page) failed in that run because the button is now on another
  tab: the test opens the tab first and passes when run again on the same build. Only expected output change: the Gear
  page now lists its four tabs.
- Nine tests used folded tools or the old single Gear page: they now go through `tests/e2e/reveal.js`, which shows an
  element's tab / folded section before acting on it.
- Each changed page looked at on screenshots (1400 px wide, browser).

**Not tested / to check on Windows**
- Looked at here only in the Linux build and in the browser at 1400 px wide: check the Gear tabs with your real gear,
  and that nothing you use often ended up folded away (say which, and it moves back out).

---

## 2026-12-08 · #116 · RTA: the after-match review · `3382db8` (previous: `f83e396`)

**Asked for:** "build the after-match review for rta next" (idea 4 of the list after #111: after each match, the draft
against what the top-player model suggested at each pick, to see where a game was lost in the draft).

**Findings**
- A recorded match already has what is needed: both teams in pick order (when they came from the draft), the
  pre-bans, both bans, who picked first, the result.
- The model's engine (`E7TopModel.Engine.rows` / `.bans`) can be asked about any draft position, so a finished draft
  can be replayed pick by pick with the same numbers the live suggestions use.
- Teams filled in from the battle's CR bar (`teamsFrom: 'cr bar'`) are not in pick order. Those matches get the overall
  numbers only.
- Adding up what every pick "cost" gives nonsense (108 points in the test), because each number is measured against
  the best choice at that moment. The review names the single costliest choice instead.

**Changed**
- New pure module `js/rtareview.js` (`E7RtaReview.review(match, engine, { owned })`):
  - Per pick of mine: its rank among the heroes I own that were free then, what it cost against the best of them,
    up to two better heroes, enemy heroes already picked that are good against it ("picked into"), and enemy heroes
    picked after it that are ("answered later").
  - My ban against the model's best ban; their ban against the one the model expected.
  - The expected win chance before the bans and for the 4 v 4 that was played; the chance to move first.
  - A verdict in words: the draft was ahead, even or behind. For a loss with the draft ahead: "lost in the battle
    (gear, turn order or play), not in the picks".
- `js/app.js` + `rta.html`:
  - History: a **Review** button on every match, opening the review window (`#review-dialog`).
  - Right after a match is recorded: the three-line story under the suggestions (`#last-review`), with "Open the
    review".
  - Without the top players' games it says where to get them (Records).
- Source: 'top players' (the model fitted on this PC), named in the review. Nothing new is fetched or sent.

**Tested**
- `tests/rtareview.test.js` (5 tests, on the made-up world with planted effects): a pick that left the strong hero
  and the pair's partner is costly, with those offered as better; only owned heroes are offered; heroes I picked
  later are not; "picked into" and "answered later"; the best ban and its better win chance; ahead / behind / even;
  CR-bar teams; four heroes a side.
- `tests/e2e/topmodel.e2e.js`, new step 7: a 5 v 5 with bans recorded as a loss. The short review appears (27%
  after draft and bans, "behind before the first turn", costliest pick 5), the window lists all five picks with the
  planted partner / strong hero as better and "Picked into" the planted counter, and History → Review opens it.
- Full check (`bash tests/check-all.sh --accept`): 238 unit tests, 57 browser tests, desktop build + 6 checks, all clean. The first run caught two things: a stray quote in my edit of the History row had broken the "For fun / Count it" button (the `rta-match` output changed; fixed), and `web-guild` failed only because a leftover test server of mine held its port. `check-all.sh --accept` now refuses to keep the output of a run in which a browser test failed.
- **Not tested:** the owner's real matches (how the advice reads against real drafts).

**Open / assumptions**
- The review judges with today's model, not the one of the day the match was played.
- A pick counts as "costly" from 2.5 points of win chance; that threshold is my choice.

---

## 2026-12-08 · #115 · Guild War: the end-of-war report · `f83e396` (previous: `0027b39`)

**Asked for:** "build the end-of-war report next" (idea 2 of the list after #111: which of our defenses held and which
fell, who used their attacks, which enemy teams beat us most, what to change for the next war).

**Findings**
- Everything needed is already in the guild's records: `attack` (ours, with the defense it was made against) and
  `defense` (attacks on us, with the enemy's team when it was read from a battle window). Nothing looked at one war as
  a whole.
- The records only hold battles that were logged (battle windows read while the app watched, or typed in). The
  report has to say so, most of all where it lists who has attacks left.

**Changed**
- New pure module `js/gwreport.js` (`E7GWReport`), from one war's records (source 'guild records'):
  - `build`: totals (rounds won and lost, defenders cleared, attacks used, defense held and lost), members, members
    with attacks not logged as used, our defenses (most lost first), enemy teams that beat us and the heroes in them,
    our best attack teams, enemy defenses that stopped us, what was left standing.
  - Advice only from clear cases: a defense that lost 3 of 4 or more, one that held 60% of 3 or more, enemy heroes
    in 2+ of the teams that beat us, a defense we lost to twice, an attack team that won every time (2+).
  - `text`: the report as plain text for the guild's chat.
- `js/guild-app.js` `openReport(warId)`: the report in the wide window, with "Copy as text".
  - Opened by the new **War report** button on the War tab (any war in the list, also one still running: "so far").
  - Opens by itself after "Mark finished"; "Show the war report" on the line that says the game ended the war.
- `js/guildwar.js`: `defenseOf` exported. `guild.html`: the button and the script; `css/styles.css`: the tables.

**Bugs found and fixed**
- The report script was loaded before `js/guildwar.js`, so the button did nothing. Found by the browser test; the
  script is loaded after it now and looks the logic up when used.

**Tested**
- `tests/gwreport.test.js` (4 tests): this war only, totals, members, attacks left, our defenses (heroes from the
  record or the member's saved defense), who beat us, threats, best attacks, what stopped us, what stands, the advice
  lines, the text, an empty war.
- New `tests/e2e/gw-report.e2e.js`: a war with attacks and lost defenses logged in the page. The report shows 1-3,
  0/1 defenders cleared, 2 of 3 attacks used, 0 held and 3 lost, with the advice "Ann's round 1 defense … lost 3 of 3:
  worth changing" and "We lost 2 of 2 attacks against …". The text has 19 lines. "Mark finished" opens the report.
- Full check (`tests/check-all.sh`): 233 unit, 57 browser (none flaky), desktop build + 6 checks clean. The only other
  change in the output: the standby line now offers "Show the war report".
- **Not tested:** a real finished war's records on the owner's PC.

**Open**
- The final score of a war and each member's attacks used are not read from the game (no pictures of those screens
  yet; asked the owner for them).

---

## 2026-12-08 · #114 · Guild War: the war plan from quick snaps · `0027b39` (previous: `4918075`)

**Asked for:** "build the war plan from snaps" (idea 1 of the list after #111: right-click through every enemy defense
once; the app lists every enemy with its teams and what to attack with; shareable with the guild).

**Findings**
- A snapped player's page was read but never saved: the defense needed the "Save as … defense" button, pressed
  while that page was on screen. Flicking through 20 players with right-click saved nothing.
- The name and the defense come from two readers as two events. Nothing said they belong to the same picture.
- The defense and fortress readers only speak when what they see changes. The watcher has usually read a page live
  before you right-click out of it, so the snap of the same page said nothing.
- Fortress maps and defenses are saved by the Guild War page, which may be closed while you play. Only battle results
  had a waiting list.
- The "Try:" line is per defender. It does not look at your other attacks, so the same best heroes were suggested for
  every defender.

**Changed**
- `js/vision/hub.js`: events read from a snap carry `snap` (its number). `vision:snap-read { snap }` is sent when every
  reader has had that picture.
- New `js/vision/gw-scout.js` (watcher window):
  - puts a snap's name and defense together: `guild:scouted { qid, at, name, teams }`;
  - keeps them in `localStorage['e7-gw-scouted']` (12 h, at most 40) until the page takes them;
  - keeps fortress maps read from snaps the same way in `e7-gw-fortseen` (at most 8).
- `js/vision/readers/guild-defense.js`, `guild-fortress.js`: a snap of something already read live is said again, once
  per snap.
- `js/guild-watch.js`: takes waiting maps first (names and fortresses), then the defenses. `onFortress` is the old
  handler, now also used for waiting maps.
- `js/guild-app.js`:
  - `defenseFromSnap`: the name is matched to this war's defenders (also a slightly misread one); a new name makes a
    new defender. Only a team with 3 heroes sure is saved, through `lineupsFromGame`, so a changed defense keeps its
    earlier line-up.
  - What could not be saved goes on a "need a look" list (`e7-gw-scoutlog`, this PC). A click opens the defense form
    with what was seen.
  - The War plan card (`#war-plan`, `renderPlan`): scouting progress per fortress, the need-a-look list, my attacks,
    "Copy enemy defenses as text".
- New pure module `js/gwplan.js` (`E7GWPlan`):
  - `progress`: scouted / partly / not yet / cleared, per fortress.
  - `myAttacks`: the best defenses for the attacks I have left, one after another. No hero twice; heroes of my
    attacks so far are left out; defenders assigned to me come first, those assigned to others are left out; every
    standing team needs a team.
  - `text`: the enemy side as plain text for a chat.
- The plan uses the same sources as "Try:" (top players, E7DaT knowledge, guild records, battle records, my notes),
  named on the card. Nothing is merged or sent anywhere.
- Guildmates see the scouted defenses as before (shared records); their plan is worked out from their own heroes.

**Tested**
- `tests/gwplan.test.js` (4 tests): progress, attack order, no hero twice, used heroes, assigned defenders, one team
  left standing, too few heroes, the text.
- New `tests/e2e/gw-plan.e2e.js`, on the owner's pictures (names replaced):
  - With the Guild War page closed, a fortress map and a player's page were read live and then snapped; both waited
    in storage. On opening the page the 7 defenders were saved with their fortress and the defense (3 + 3 heroes) was
    on its player, whose name the snap had read with one wrong character.
  - Plan: 6 heroes for the first defender, 12 for two, none twice. After logging round 1 as won its heroes were not
    planned again and the plan showed one round left for that defender.
  - The rule switch, the text, the "need a look" list (a hero not sure; a name not read) and its form.
- Plan speed: 0.3 s for 21 defenders and 100 heroes (cached afterwards).
- Full check (`tests/check-all.sh`): 229 unit, 56 browser (none flaky), desktop build + 6 checks clean. The existing
  Guild War tests print the same as before.
- **Not tested:** a real war on Windows (how many defenders a right-click run through three fortresses really saves).

**Open / assumptions**
- "A hero attacks only once per war" is how I know the game's rule; the card has a switch for it.
- A name that matches no defender and is misread makes a new defender with the wrong name. It can be edited; the
  fortress maps normally give the names first.

---

## 2026-12-01 · #113 · The expected test output is committed after all · `4918075` (previous: `af023df`)

**Asked for:** part of #112. **Bug:** `.gitignore` leaves out every `*.log`, so `tests/e2e/expected.log` was not in
the #112 commit (git refused it, and the rest went in). A future session would then have had nothing to compare against.
**Changed:** an exception for `tests/e2e/expected.log` in `.gitignore`, and the file itself (the output of #112's
final run). **Tested:** `git check-ignore` no longer lists it; `bash tests/check-all.sh` reads it (run in #112).

---

## 2026-12-01 · #112 · Workflow: one command checks everything before a push, in a third of the time · `af023df` (previous: `8fee42a`)

**Asked for:** "optimise the claude workflow".

**Findings**
- Before each push a session ran four separate steps:
  - the browser suite, one test at a time, about 22-25 minutes;
  - the desktop build;
  - six desktop checks, one by one;
  - a hand-made comparison of the browser output with the previous run, with filters retyped each time.
- The browser tests and the desktop checks ran at the same time once, and a desktop check failed only because of the
  load.
- Two browser tests waited a fixed time instead of for the result: `guild-basics` (300 ms, the guild's name in the
  status line) and `gw-standby` (900 ms, the next war shared with the guild). Under load they printed other things:
  "My guild" instead of "Moonlight", `null` instead of the shared war. `guild-basics` had already timed out once
  before (#108).
- The second full run named `guild-basics` as flaky; reproduced with three other tests running. It was **a bug in the
  Guild War page**, not only in the test:
  - A refresh of the Setup tab in the background wrote the stored name back into the "Your name" box while it was
    being typed, so the name was lost.
  - With no name, "Won" / "Lost" asks "Who attacked?" and the attack window stays open.
  - A guildmate typing their name while the page was still loading could hit the same thing.
- The standby banner says "by Ann" once the shared war has arrived. The test read it before that, so it varied.

**Changed**
- New `tests/check-all.sh`, one command:
  - unit tests;
  - browser tests, 3 at a time, with a failed one run again alone and named as flaky;
  - then the desktop build and its 6 checks (one retry each);
  - the browser output compared with `tests/e2e/expected.log`; `--accept` keeps a new one;
  - warnings when DEVLOG.md is unchanged or an e-mail address is in the diff;
  - `--quick` (no desktop) and `--only <name part>`; logs in `.check/` (git-ignored).
- New `tools/normalize-log.js`: times, dates, days, durations, ids, guild codes and the watcher log's size are left out
  of test output, so two runs compare line by line.
- `tests/e2e/expected.log`: the normalised output of this run. The test files already contain the same fixture names
  (names replaced), so this adds no new names.
- `js/guild-app.js` `renderSetup()`: the name and guild-name boxes are not overwritten while you are typing in them (the
  Firebase box already worked like that).
- `tests/e2e/guild-basics.e2e.js`, `tests/e2e/gw-standby.e2e.js`: wait for the result instead of a fixed time: the
  name in the status line, the attack and target windows closed, the shared war before the banner is read.
- `tests/check-all.sh` keeps a failed try's log (`<test>.first.log`) before running it again.
- `CLAUDE.md`: a short Workflow section. `docs/HANDOFF.md` §6: the command and what it does.

**Tested**
- `bash tests/check-all.sh --accept`: 225 unit tests, 55 browser tests clean (3 at a time; slowest gw-offense 208 s),
  desktop build + 6 checks clean, 621 s in all (before: about 25-30 minutes).
- Its comparison against the run before (#111) showed only real changes: the two waits above, plus the number of hero
  portraits from the CDN (458 / 456, outside data).
- The two tests alone: they print the right values. The second full run found the flaky test above. After the fix,
  `guild-basics` ran 5 times out of 5 cleanly with three `gw-offense` runs beside it (before: 1 failure in 4).
- The final run with `--accept`: 225 unit, 55 browser (none flaky), desktop build + 6 checks clean, 764 s.
- Still varies between runs: the number of hero portraits downloaded from the CDN (456 / 458), which is outside data.
- **Not tested:** other machines. Outside data (portraits, the CeciliaBot API, record site lists) can change the
  output; that shows as a difference to read, not as a failure.

---

## 2026-12-01 · #111 · Snaps: fixes from a second review (picture before the click, mixed pictures, restarts) · `8fee42a` (previous: `33b075e`)

**Asked for:** "ask fable and continue working on this to fix all issues". A separate Fable agent reviewed #109 and #110
without seeing my reasoning; each finding was checked against the code before fixing.

**Findings (confirmed by reading the code unless marked)**
- A reader still reading text (OCR) when the picture was swapped for a snap finished on the snap, and finished again on
  the live picture when it came back. It could mix names from one screen with heroes from another. A reader still busy
  also missed the snap altogether, and the 500 ms timer kept starting live reads during a snap run.
- When the watcher was stopped or restarted during a snap run, it could end up on the old, stopped picture while
  saying "watching". Snaps left over from before a stop were read after the next start.
- With the mouse buttons swapped in Windows (left-handed), the game's right-click is the physical left button, and
  GetAsyncKeyState reads physical buttons.
- A right-click just after leaving the game (on another monitor) could still snap, because the "game in front" check
  was up to 0.4 s old. A very short tap could fall between two looks.
- Latency: the snap took the picture when the message arrived, so a busy app could catch the game already going back.
- Snaps could do nothing without a word: in whole-screen mode or with the tracker stopped the menu item looked fine.
  The "not watching" warning only showed in the hidden watcher window, and a second "back" within 350 ms was dropped.
- Turning the menu item on or off made the overlay blink (the tracker was stopped and started).
- Snap pictures lacked the frame key (window / area) that the calibration checks use.
- Not fixed (a guess, can't test here): if the game runs as administrator, Windows may hide the mouse button from
  the app.

**Changed**
- `js/vision/hub.js`:
  - Each read keeps the picture it started with (`ctxFor(r, src)`: `ctx.source`, `w`, `h` and `crop` are pinned).
  - Before each snap, `runSnaps` waits until no reader is busy (at most 15 s), and the timer does not start reads while
    snaps are read.
  - `gen` counts starts and stops: an old snap run never touches a new picture; `stop()` empties the queue.
  - Recent pictures are kept: 5, one every 100 ms (desktop only). `snap(null, { at })` takes the newest one from
    before `at`.
  - The same screen snapped again within 5 s is dropped (`'same'`). Two different battle windows of one layout measure
    about 0.93 on the owner's pictures; the limit is 0.99.
  - Snaps carry `areaKey` / `isGameArea`; the "n left" count is right while waiting for a busy reader.
- `desktop/wintrack.js`:
  - Buttons swapped (`GetSystemMetrics(23)`): the physical left button is read.
  - At the click, the game must still be in front and the pointer must be on the game window (`GetCursorPos`).
  - The "pressed since last look" bit catches short taps.
  - It prints `rclick <time ms>`; `parseLine` gives `{ rclick, at }`.
- `desktop/main.js`:
  - The click time goes to the watcher; clicks closer than 200 ms count once.
  - The menu line says when it can't work (whole-screen mode, tracker stopped, not Windows).
  - Turning it on or off swaps the tracker without moving or hiding the overlay, and starts a stopped one again.
- `vision.html` + `desktop/preload.js`: hotkeys carry data. A snap while not watching says so on the game (once for
  right-clicks).

**Tested**
- `tests/desktop.test.js`: `rclick <time>` parsed; the script has the swapped-button and pointer checks.
- `tests/e2e/snaps.e2e.js`, added:
  - With an item panel live, then the game "going back" to a hero screen 200 ms later, a snap at the click time read
    the item panel.
  - The same screen right after: `'same'`.
  - Stopping while snaps are read leaves none waiting and the watcher stopped.
  - 45 snaps in a row leave 40 waiting.
- Browser suite 55/55 clean (other differences: dates only). Desktop (packaged Linux build): watcher, overlay-test,
  popout, update-check, picker-once, gearfile clean.
- **Not tested:** the PowerShell part on Windows (no Windows here); the game running as administrator.

---

## 2026-11-23 · #110 · Right-click snaps: the game picture is kept when you go back · `33b075e` (previous: `a63c34b`)

**Asked for:** "or instead of that hotkey what about taking a screenshot after making a right click".

**Findings**
- In the PC game right-click is "back": a snap on right-click keeps each defense page or battle window just as you
  leave it, with no extra key.
- Electron can't see clicks outside its own windows, but the window tracker (`desktop/wintrack.js`, a PowerShell
  loop on Windows) can read the right mouse button with `GetAsyncKeyState`. That needs no hook and sends nothing to the
  game.
- A bug in #109: a snap taken while earlier snaps were being read copied the snap being read, not the game. With
  right-click snaps that would happen all the time.

**Changed**
- `desktop/wintrack.js`: a third script argument `1` turns on right-click snaps. Only while a window of the GAME is the
  active window (not this app, not other programs), the loop reads the right button about every 30 ms instead of
  sleeping 300 ms and prints `rclick` when it goes down. A button already held when the game comes in front doesn't
  count. `parseLine('rclick')` gives `{ rclick: true }`; `track(…, { rclick })`.
- `desktop/main.js`: `config.rclickSnap` is on by default, with a menu checkbox under Game window → "Snap on right-click
  in the game". Changing it starts the tracker again. An `rclick` sends the same 'snap' as Ctrl+Shift+D; clicks less
  than 350 ms apart count once. This only works when the app follows the game WINDOW (Pick the game window…); in
  whole-screen mode there is no tracker.
- `js/vision/hub.js`: a snap taken while snaps are being read is of the live picture (`liveSource`). At most 40 snaps
  wait; the oldest unread ones go.

**Tested**
- `tests/desktop.test.js`: `rclick` parsed, and the third argument is `0` / `1` (file and encoded command). The script
  reads `GetAsyncKeyState(2)`.
- `tests/e2e/snaps.e2e.js`: with an item panel as the live picture, the hero screen was snapped and then, while it was
  being read, a snap of the game: both were read (hero screen, then the item). 45 snaps in a row left 41 waiting.
- **Not tested:** the PowerShell loop itself on Windows (there is no Windows here). The owner should check that a
  right-click in the game shows "📸 Reading snaps" and that the snap is the screen before going back. If the game
  leaves the screen on the press (not on release), the snap may sometimes catch the next screen.

---

## 2026-11-23 · #109 · Quick snaps: a hotkey keeps the game picture, the app reads the snaps in turn · `a63c34b` (previous: `ab03b63`)

**Asked for:** "if you want faster image recording, should we make another system where I take quick screenshots of every
defence and you can automatically look over it instead of me waiting for each reading forever. Maybe a hotkey for that".

**Changed**
- `js/vision/hub.js`: `snap()` keeps the game picture as it is now (a copy); `runSnaps` reads the snaps one after another:
  each becomes the picture every reader sees for 6 forced passes (their "stood still" checks pass, each reads it once),
  then the live picture again; while it works, a card on the game: "📸 Reading snaps: n left"; `vision:snaps-done` when
  done; bus command 'snap'.
- `desktop/main.js` + `vision.html`: the global hotkey **Ctrl+Shift+D** (and Game window → "Quick snap of the game")
  makes a snap; a warning when the watcher is not watching.

**Tested**
- New `tests/e2e/snaps.e2e.js`: with the game's title screen as the live picture, three of the owner's pictures snapped at
  once (an item panel, Rhianna's equipment screen, the Steel Workshop's result): all three read (the necklace, the hero
  screen, 10 crafted items), the card counted, then the live picture was read again.
- Browser suite 55/55 clean; other differences: the new test (`guild-basics` passed again). Desktop (packaged Linux
  build): watcher, overlay-test, popout, update-check, picker-once, gearfile clean.
- **Not tested:** the hotkey itself on Windows (another program may already use Ctrl+Shift+D); Guild War screens as
  snaps (they read the same way; a fortress map's names take longer per snap).

---

## 2026-11-23 · #108 · Guild War: a stale warning goes away; incomplete attack teams shown as such · this commit (previous: `33dfe02`; committed with #105-#107)

**Asked for:** a screenshot of the Guild War page over a battle window: "this seems to be stuck on an older problem, and
there seems to be some struggle with reading heroes"; then the Counters tab: "is this being updated or not".

**Findings**
- The red line "The game shows a battle result, but a player name could not be read" came from an earlier battle and
  stayed: a warning stayed until something else was written there, although later battles were read fine.
- Counters → "Best attack teams overall" is worked out from every logged attack at each look (it does update). An entry
  "Setsuka 0-2" was attacks read with one attacking hero recognised: shown as if a one-hero team.
- Heroes shown as "?" on a player's page: not looked into yet (no picture of that page).

**Changed**
- `js/guild-app.js`: a warning in the status line goes away by itself after 20 s; it names whose name was read.
  "Best attack teams overall": a team with heroes not recognised shows "+ ?" for them.

**Tested**
- Browser suite (one run for #105-#108): 53/54 clean; `guild-basics` timed out once on a dialog still open while the
  machine was busy, then passed 3 times of 3 alone (none of its steps changed). Other differences: the new lines.
  Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once, gearfile clean. (The 20 s timer by reading; no test waits for it.)
- **Not tested:** on the owner's PC.

---

## 2026-11-23 · #107 · Guild War battle records: every battle window read counts, also fights between other guilds · this commit (previous: `33dfe02`; committed with #105, #106, #108)

**Asked for:** "you can use the battle records" (a picture of a "Defense Draw" window from an enemy player's Season Log).

**Findings**
- A battle window from anybody's Season Log is a real Guild War fight: the attacker's two teams, the defender's two,
  who won each round. Only fights of our own guild were used (the rest: "nothing logged").

**Changed**
- New pure `js/gwbattles.js`: `fromResult` (a battle window → attack vs defense rounds from the attacker's side; a draw
  is not a win; rounds with fewer than 2 heroes sure left out), `add` (the same battle once, newest first, at most 3000),
  `book`, `heroRecord`, `suggest` (attack teams that beat this defense or one sharing 2 of its heroes).
- `js/guild-app.js`: every battle read is kept on this PC (`localStorage['e7-gw-battles']`) before anything else; a
  defense team's card says "Beaten in other battles by: …" (source 'battle records'); the attack ideas use each hero's
  record in those battles (`js/gwsuggest.js` `battleRecord`, source 'battle records'). `js/guild-pip.js`: the same line in
  the pop-out. `guild.html` loads js/gwbattles.js.

**Tested**
- `npm test` 225 (new `tests/gwbattles.test.js`: the owner's "Defense Draw" read from the attacker's side, attack /
  defense sides, a draw, unsure heroes, the same battle once, what beat a defense (also a similar one), heroes' records).
- `tests/e2e/gw-result.e2e.js`: the battle windows of the test kept as 5 battles, 10 rounds, 20 attacking heroes.
- Browser suite (one run for #105-#108): 53/54 clean; `guild-basics` timed out once on a dialog still open while the
  machine was busy, then passed 3 times of 3 alone (none of its steps changed). Other differences: the new lines.
  Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once, gearfile clean.
- **Not tested:** on the owner's PC; shared with the guild (these records stay on the PC that read them).

---

## 2026-11-23 · #106 · Guild War attack ideas: Guild War itself counts (the guild's attacks, my 👍 / 👎) · this commit (previous: `33dfe02`; committed with #105, #107, #108)

**Asked for:** after #105: "she's fine, it's that this is guild wars so some units are better or worse than others
because of the 3 hero limit".

**Findings**
- Both sources of the ideas come from World Arena (5 v 5, bans). Guild War has its own sources: the guild's logged
  attacks (which heroes, won or lost) and the owner's own judgment.

**Changed**
- `js/guildwar.js` `heroAttackRecord(state)`: wins and games per hero over the guild's attacks.
- `js/gwsuggest.js`: `gwRecord` (a hero's smoothed Guild War win rate, from 2 attacks; source 'guild records') and
  `mine` (👍 / 👎 for Guild War; source 'my notes'; 👎 weighs 1.5× a 👍); ideas also from these alone.
- `js/guild-app.js` + `js/guild-pip.js` + `css/styles.css`: 👍 / 👎 next to every suggested hero (War tab and pop-out),
  saved on this PC (`localStorage['e7-gw-heroprefs']`), the ideas change at once.

**Tested**
- `npm test` 223 (new: a hero winning its Guild War attacks comes in, one losing goes out, 👍 / 👎 move heroes, reasons
  named; `heroAttackRecord`).
- `tests/e2e/gw-offense.e2e.js`: every idea has a damage dealer; 👎 on the first idea's first hero → gone from it, saved
  (-1).
- Browser suite (one run for #105-#108): 53/54 clean; `guild-basics` timed out once on a dialog still open while the
  machine was busy, then passed 3 times of 3 alone (none of its steps changed). Other differences: the new lines.
  Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once, gearfile clean.
- **Not tested:** on the owner's PC.

---

## 2026-11-23 · #105 · Guild War attack ideas: every team has a damage dealer · this commit (previous: `33dfe02`; committed with #106-#108)

**Asked for:** a screenshot of the pop-out with the ideas: "the first team is okay but the second team has no dps so how
am I supposed to kill it" (Empyrean Ilynav, a knight, with Ruele of Light and Sinful Angelica, two soul weavers).

**Findings**
- The ideas were ranked only by matchups (who shuts down whom, how heroes do against these defenders); nothing made
  sure a team can deal damage. Supports win most "matchup" notes (cleanse, barrier, immunity).

**Changed**
- `js/gwsuggest.js` `suggest`: with the heroes' classes (`roleOf`), every team has at least one damage dealer
  (warrior, thief, ranger or mage); the best four damage dealers are always among the heroes combined (a damage dealer
  further down the list could not be picked before). The owner was fine with two soul weavers and a damage dealer, so
  that stays allowed.
- `js/guild-app.js`: passes the classes from the hero list.

**Tested**
- `npm test` 222 (new: three supports with the best matchups → never a team without a damage dealer; one far down the
  list still taken).
- On the owner's file (Node, knowledge alone): the second team's idea now Desert Jewel Basar + Ruele of Light + Holiday
  Yufine (warrior); the first Moon Bunny Dominiel + Empyrean Ilynav + Little Queen Charlotte (warrior).
- Browser suite (one run for #105-#108): 53/54 clean; `guild-basics` timed out once on a dialog still open while the
  machine was busy, then passed 3 times of 3 alone (none of its steps changed). Other differences: the new lines.
  Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once, gearfile clean.
- **Not tested:** on the owner's PC.

**Open**
- A class is a rough sign of damage (some mages / rangers are debuffers); the hero's gear (attack, crit) is not looked
  at yet.

---

## 2026-11-23 · #104 · Guild War: what to attack a defense with, from your own heroes · this commit (previous: `9ff68fa`)

**Asked for:** a screenshot of the Offense Team screen with the pop-out saying "No information · Nobody in the guild has
fought this team": "I should get suggestions on what to use against this defence".

**Findings**
- The only suggestion was the guild's own record (who beat this team before); a new enemy's teams have none.
- Two sources the app already has: the top-player model (js/topmodel.js; fitted on this PC from World Arena games when
  the owner collected them on the Records page; hero strength, pairs, hero vs hero) and E7DaT's hero knowledge (who
  shuts down whom), bundled. World Arena is 5 v 5 with bans, Guild War 3 v 3: a guide, labelled as such.
- On the owner's file (knowledge alone, Node): for the two defense teams of the screenshot, 59 of the owner's geared
  heroes have something on record against the first; the ideas came with reasons such as "cuts defense penetration
  (vs Genesis Ras) · top players pick it 16× more here".

**Changed**
- New pure `js/gwsuggest.js`: `heroScore`, `suggest` (the best 3 of my heroes for a defense team: matchups first, pairs,
  the hero's own strength; different teams, not the same two heroes again), `suggestBoth` (one per defense team, no
  hero twice, as the game wants).
- `js/guild-app.js`: my heroes (4+ items in gear.txt), the top-player model read from the Records page's store when it
  exists, `attackIdeas` / `ideaLine`: "Try: A + B + C" with the two best reasons (source on each) on every open team of
  the War tab; `js/guild-pip.js`: the same in the pop-out window. `guild.html` loads js/topmodel.js and js/gwsuggest.js.

**Tested**
- `npm test` 221 (new `tests/gwsuggest.test.js`: matchups decide, a hero weak against the defense left out, pairs
  named, different teams, both teams without a hero twice, knowledge alone, nothing to go on → nothing).
- `tests/e2e/gw-offense.e2e.js`: with ten heroes of mine and the Offense Team picture's defense: a "Try:" line on both
  teams (from E7DaT knowledge, as no model is fitted in the test), no hero in both.
- Browser suite 54/54 clean; other differences: the new lines (record-site lookups 21 → 20). Desktop (packaged
  Linux build): watcher, overlay-test, popout, update-check, picker-once, gearfile clean.
- **Not tested:** with the owner's fitted top-player model (only on the owner's PC); how well these ideas actually win in
  Guild War (the guild's own records, logged as before, will show it).

---

## 2026-11-23 · #103 · Guild War: one player's name read differently in Chinese / Japanese / Korean script is one player · this commit (previous: `6165518`; committed with #100-#102)

**Asked for:** a screenshot of the Guild War page: "is this right" (the war shown, the names, "Seen in game").

**Findings (the owner's screenshots)**
- The war selected was the one before (the new war's guild name, in Chinese script, was not read: fixed in #97, not on
  the owner's PC yet).
- One enemy's 4-character name was read three ways: on the map / the Offense Team screen, on their page, and the game
  shows a fourth (rarer characters taken for ones that look alike). Names were matched with one character off per four,
  so these were three different players to the app.
- "Seen in game" (their page) showed other heroes than the Offense Team screen: not checked (no picture of that page).

**Changed**
- `js/gwmap.js` `matchName`: for names in those scripts, when nothing matched the usual way: the same length, at least
  half of the characters in the same places, and only one known name that close → that name. Latin names as before.

**Tested**
- `npm test` 218 (new: alike-looking readings join, another player's name doesn't, two names that close → neither,
  Latin as before).
- Browser suite 54/54 clean (one run for #100-#103; the run before found the sideways scroll, now gone); other
  differences: the new lines of these tests. Desktop (packaged Linux build): watcher, overlay-test, popout,
  update-check, picker-once, gearfile clean.
- **Not tested:** on the owner's PC; the heroes on that player's page (a picture of it would settle it).

---

## 2026-11-23 · #102 · Guild War: the Offense Team screen is read once per enemy, then on demand · this commit (previous: `6165518`; committed with #100-#103)

**Asked for:** a screenshot of the Offense Team screen with "Reading both teams…": "it keeps reading both teams as I'm
switching characters, change it so it's manual after the first scan".

**Changed**
- `js/vision/readers/guild-offense.js`: a new reading starts only when the ENEMY's side (their two teams and their name)
  changed and stood still, not when your own teams or your hero list change. 'cmd:offense-reread' on the bus reads both
  sides again.
- `guild.html` + `js/guild-watch.js`: "Read again" next to the watcher's status, shown while the Offense Team screen is
  open. (The heroes you actually fought with are still logged from the result window.)

**Tested**
- `tests/e2e/gw-offense.e2e.js` 1b: the owner's Offense Team picture with my side changed (darkened): 0 new readings;
  after "Read again": 1; the button shown on the Guild War page. The rest of the test as before.
- Browser suite 54/54 clean (one run for #100-#103; the run before found the sideways scroll, now gone); other
  differences: the new lines of these tests. Desktop (packaged Linux build): watcher, overlay-test, popout,
  update-check, picker-once, gearfile clean.
- **Not tested:** on the owner's PC.

---

## 2026-11-23 · #101 · Guild War markers on the game: off the red circle · this commit (previous: `6165518`; committed with #100, #102, #103)

**Asked for:** a screenshot of a fortress map with a defender's marker and its card: "move the buttons so it's not in the
way", then "keep it out of the red circle anyways, that's where people press to go in".

**Findings**
- The marker of each defender (DEVLOG #73) was drawn on the centre of the defender's red circle, the very place you tap
  in the game to go in; its card opened to the right of it, over the circle's edge and the name.

**Changed**
- `js/guild-watch.js`: the marker sits beside the circle, 0.065 of the game's height to its right (the ring's radius is
  about 0.04), at the circle's height.
- `overlay.html`: items can carry `dxH`, an offset in the game's height (the same at any window shape); the marker's card
  opens to the right of the marker going up from it (not down over the name).

**Tested**
- `tests/e2e/gw-overlay.e2e.js`: the marker and the open card are outside the defender's circle, the card above the
  marker's bottom; the rest of the test (hover, pick a spelling, type a name) as before.
- By eye on `steam-gw-map-stinger-wide.jpg`: the marker just right of the ring, clear of it and of the name.
- Browser suite 54/54 clean (one run for #100-#103; the run before found the sideways scroll, now gone); other
  differences: the new lines of these tests. Desktop (packaged Linux build): watcher, overlay-test, popout,
  update-check, picker-once, gearfile clean.
- **Not tested:** on the owner's PC.

---

## 2026-11-23 · #100 · Gear: free up space by slot and set (the game's filters), with "done" ticks · this commit (previous: `6165518`)

**Asked for:** "do that and continue" (after the history rewrite #99): the next of the gear ideas offered after #94 and
#95: the clean-up grouped by slot and set to match the game's filters, and "done" ticks.

**Changed**
- `js/gear-app.js` + `css/styles.css`: "Free up inventory space" shows the extract / sell list by slot and set
  (biggest groups first; each opens to its items; "tick all done"), or least valuable first (a switch). Every item of
  the three lists has a tick for "done in the game"; done items are struck through and not counted; the count of
  ticks is shown. Ticks are dropped by themselves once the item is gone from your items (the next re-import / reading).
- `js/gearstore.js`: `cleaned` ({ item id: when ticked }).

**Tested**
- `tests/e2e/gear-auto.e2e.js` step 3: 8 groups on the test file (Weapon · Weakening 2, the rest 1); "tick all done" on
  the first → 2 ticked, the group shown done (moved last); one item unticked → 1; kept after a reload; the other view
  counts 8 to do.
- Browser suite 54/54 clean (one run for #100-#103; the run before found the sideways scroll, now gone); other
  differences: the new lines of these tests. Desktop (packaged Linux build): watcher, overlay-test, popout,
  update-check, picker-once, gearfile clean.
- **Bug found and fixed:** the set badge in a group's heading kept its tile-corner position and stuck out of the
  page: the Gear page scrolled sideways (the suite's 390 px / 1400 px checks). It sits inline there now; no sideways
  scroll at either width.
- **Not tested:** on the owner's PC (482 items to extract on the owner's file: about 40 groups).

---

## 2026-11-23 · #99 · The branch history rewritten without the real guild names · this commit (previous: `859f77a`)

**Asked for:** "do that and continue" (after #98: the names were still in earlier commits; removing them needs a rewrite
of the branch's history and a force push).

**Changed**
- The whole history of this branch (97 commits) rewritten with git-filter-repo (`--replace-text`): the owner's guild
  name, another real guild's and the enemy guild's from #97 replaced by "TestHome", "SomeGuild" and "山風" in every
  file of every commit (commit messages had none). Every commit from DEVLOG #40 on has a new id.
- The commit ids quoted in this file ("previous: …") changed to the new ones (old → new from filter-repo's map).
- Pushed with a force push that only replaces the remote branch if it is still the one seen before (lease).

**Tested**
- `git log -S` finds none of the three names in any commit; the files are the same as before apart from those names
  and these ids. A backup bundle of the old history was kept outside the repository during the rewrite.
- **Open:** GitHub can keep unreferenced old commits reachable by their id for a while (and in any copy made before);
  only GitHub support can purge those.

---

## 2026-11-23 · #98 · Real guild names taken out of the notes · this commit (previous: `19ded1c`)

**Asked for:** nothing; found after #97: its entry and two code comments named the owner's guild and the enemy guild, and
an old entry (#40) and a comment in `js/gwmap.js` named the owner's guild and another real guild. The repository is
public and its rule is that real player and guild names stay out of it.

**Changed**
- `DEVLOG.md` (#97, #40), `js/guild-app.js`, `js/vision/readers/guild-overview.js`, `js/gwmap.js`: the names replaced by
  neutral words or made-up names. Comments and notes only; nothing the app does changed.

**Tested**
- A search of the repository (pages, scripts, tests, docs) finds none of those names any more. No test run (comments and
  notes only).
- **Open:** earlier commits in the history still contain them; removing them from the history needs a rewrite of the
  branch (a force push), which was not done.

---

## 2026-11-23 · #97 · Guild War: an enemy guild named in Chinese / Japanese / Korean script starts the war by itself · this commit (previous: `8f93626`)

**Asked for:** "more start of guild war pictures if you need": the VS screen and the overview of a new war against a
guild named in Chinese script (two characters) on the Asia server.

**Findings**
- On the owner's overview everything was read (fortresses, servers, "War Ends in 19h") except the enemy guild's name:
  the guild names were read in Latin letters only, so no war was started.
- Read with the server's script (chi_tra for Asia) the text reader gives the characters with spaces between them and "“@Asia" after them: the characters with spaces
  between them, and the server tag's globe icon can come out as one more character ("山風 多 Asia" on the test copy).
- The Guild War page ignored enemy guild names shorter than 3 characters (against misreads); that name has 2.

**Changed**
- `js/vision/readers/guild-overview.js`: a guild name not read in Latin letters, on a server with its own script
  (Asia / Japan / Korea), is read again in that script, only up to the server tag's coloured pill, at two sizes; the
  same name both times (2+ characters) counts.
- `js/guild-app.js` `warFromGame`: 2 characters are enough for a name in Chinese / Japanese / Korean script.

**Tested**
- New fixtures from the owner's pictures with the names replaced (our guild "TestHome", theirs a made-up "山風"):
  `steam-gw-overview-cjk-wide.jpg`, `steam-gw-versus-cjk-wide.jpg`. `tests/e2e/gw-war-names.e2e.js` step 5: "TestHome
  vs 山風 (asia) · ends in 19 hours", the war against 山風 started (the one before closed); the VS screen starts
  nothing.
- On the owner's original picture (not kept): both guild names read exactly (the enemy's two Chinese characters), server
  asia, 19 hours.
- Browser suite 54/54 clean; other differences: none of ours (record-site lookups 20 → 21, the online wide-portrait
  list 458 → 456). Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once, gearfile
  clean.
- **Not tested:** Japanese / Korean guild names (no picture); on the owner's PC.

---

## 2026-11-23 · #96 · Gear: the Steel Workshop's crafted items judged on the game (enhance or extract) · this commit (previous: `4e5ffa4`)

**Asked for:** four pictures of the Steel Workshop ("here's the steel workshop, where you craft gears"): the workshop, the
"Craft 10" question, the "Success" screen with 10 new weapons and "Arrange" (tick items to sell / extract). Taken as:
read the crafted items and say which to keep.

**Findings (the owner's pictures, 2000 × 1070)**
- Ten tiles (4 + 4 + 2): picture 125 px at x 242 / 630 / 1017 / 1405, rows y 312 / 485 / 657 (the last row the middle
  two); main stat (white) + the game's score (yellow) on top, up to four substats (grey) in two columns × two rows.
- The inventory's stat icons (js/geargrid.js) recognise these grey icons: attack, health, speed 0.7-0.85, crit chance /
  damage, resistance 0.5-0.75, effectiveness (crosshair) only ~0.38 but always first; an empty place ≤ 0.2.
- Numbers: "%" is often read as "9" ("4%" → "49"); a fresh (+0) item's values can only be 2-9 % / 1-5 speed / 140-210
  health / 30-50 attack / 25-40 defense, which tells them apart. The white padding around a number became black in the
  first try (white counts as text) and nothing was read.
- Rarity is the picture's background: Epic (99, 60, 51), Heroic (116, 59, 84), Rare (65, 82, 97); also dimmed.
- The set badges are smaller than the inventory's: against the inventory's badges Hit 0.79-0.82 but the Critical badges
  (no inventory sample) were taken for Hit. Badges of this screen itself (Speed, Hit, Critical: the craft's "Obtainable
  Sets") give the right set on all 10 (0.76-1.00, the next ≤ 0.80).
- "Arrange" dims the ticked items: some of their values can't be read.

**Changed**
- New reader `js/vision/readers/craft-result.js` (vision.html, live.html): the "Success" title (text), then all tiles
  (in parallel): main stat, substats, the game's score, level, rarity, set; "Arrange": the reading just before is used
  when what is readable agrees. Publishes `gear:craft` / `gear:craft-gone`.
- `js/gear-setseed.js`: `E7GearSetSeedCraft` (this screen's Speed, Hit, Critical badges).
- `js/vision/consumers/gear.js`: each crafted item judged with your gear and heroes (not stored: most are extracted at
  once), a mark under it on the game: ENHANCE (worth trying) / KEEP / EXTRACT with the game's score (layer
  `gear-craft`); the watcher log: "crafted items judged · n extract, n enhance".

**Tested**
- New `tests/e2e/craft.e2e.js`: the Success screen 10/10 exactly (rarity, set, score, every substat; all level 85,
  Attack 100); marks: all EXTRACT (weak at +0: no hero they'd improve, at most 3 speed); the inventory readers stay
  quiet; Arrange 10/10; the workshop and the inventory are not taken for it, and the marks leave.
- Browser suite 54/54 clean, nothing else changed. Desktop (packaged Linux build): watcher, overlay-test, popout,
  update-check, picker-once, gearfile clean.
- **Not tested:** on the owner's PC; other crafts (armor / accessories: their main stat decides the slot, necklace /
  ring guessed from it), other sets (unknown until their badge is added), a craft of 1 (another layout?).

**Open**
- Sets other than Speed / Hit / Critical show as unknown on this screen; a picture of other crafts would add them.

---

## 2026-11-23 · #95 · Gear: gear the whole gearing list at once (targets per hero, most important first, no item twice) · this commit (previous: `464d38a`)

**Asked for:** "build 2, gear the whole gearing list" (from the list offered after #94: "auto-gear your gearing list in
order of importance, without two heroes taking the same item").

**Findings**
- A first run on the test file showed two faults: a hero with no target got "damage by class" with no speed floor
  (Rhianna 319 → 151 speed), and a hero owned twice (two Arbiter Vildred) had both copies' 12 items added up as what
  he wears now (health 20 963).

**Changed**
- `js/gearauto.js`: `planAll(entries, items, { wornBy, allowed })` (in order; each hero the best build from what is
  left; items taken and from whom) and `goalForRole` (knights tank, soul weavers speed, the rest damage).
- `js/gearstore.js`: `targets` per hero (`{ goal, min, set4, set2 }`).
- `gear.html` + `js/gear-app.js` + `css/styles.css`: "Remember as this hero's target" in Auto-gear (typing a hero with a
  target fills the form); the gearing list numbered with ▲▼ and each hero's target; "Gear them all" (items: spare, the
  hero's own, heroes further down the list, heroes you don't gear; "also take items from heroes on neither list"):
  per hero now → new speed / crit / attack / health / defense, items to change and from whom, a click shows the board;
  "Save them all as presets", "Show all the moves". A hero without a target: by class, never slower than 97 % of now.
- `wearing(code)`: two copies of a hero → the copy with the most gear (gear.txt `unit`), not both added up.
- One hero at a time with "Gearing 3 of 10: <hero>…" on the page: on the owner's whole file 10 heroes took 9.3 s
  (Node), which froze the page when done in one go.

**Tested**
- `npm test` 217 (new: the whole list: first hero = a lone optimisation, no item twice, items not allowed left alone,
  taken items name their wearer, class goals).
- `tests/e2e/gear-auto.e2e.js` step 4: Eligos' target remembered (damage · speed 230+ · Speed); list Eligos, Rhianna,
  Arbiter Vildred (Eligos moved up with ▲); Eligos 239 → 236 speed, 87 → 100 % crit, attack 3 591 → 4 146 with 5
  items from Arbiter Vildred; Rhianna keeps hers (already her best at her speed); Arbiter Vildred re-geared from what
  is left at the same speed (crit 98 → 82 %: the cost of putting Eligos first); 3 presets, 18 items, none twice.
- Browser suite 53/53 clean; other differences: the gearing list's chips show each hero's target (hero-gear test),
  record-site lookups 20 → 21. Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once,
  gearfile clean.
- **Not tested:** on the owner's PC (10 heroes from the whole file: 9.3 s in Node here).

**Open**
- Greedy (one hero after the other), not a joint best for the whole list; the order decides who gets the contested
  items.

---

## 2026-11-22 · #94 · Your gear file re-imported by itself (gear.txt or the Fribbels optimizer's autosave) · this commit (previous: `4c4d1bc`)

**Asked for:** "yes build the auto re-import" (offered in #91: the app watches your gear file and re-imports it whenever
it changes).

**Findings**
- The RexQian fork saves everything it knows to `Documents/FribbelsOptimizerSaves/autosave.json` whenever its data
  changes (`saves.js` `autoSave`), and suggests the same folder for gear.txt. That file comes from its backend: items
  without the game's design code (`Item.java` has no `code`), with `ingameId`.
- Items were keyed by `id` first; the backend's ids are its own, the game's `ingameId` stays the same between saves.

**Changed**
- `desktop/main.js` + `desktop/preload.js`: the chosen file (`config.gearFile`) is watched (polled every 3 s; told to
  the windows once it has been quiet for 2 s); `E7Desktop.gearFile` info / choose (a file dialog) / useAutosave /
  stop / read / onChanged. Only that file is read; nothing is written or sent.
- New `js/gearfile.js`: `importText` (the import the Gear page had, now shared: gear store + the RTA Helper's
  Fribbels roster; a file without design codes keeps those of the last import, by the game's item id) and `follow`
  (desktop: import at start and on every change when the file is newer than the last import).
- `vision.html`: the game watcher follows the file (always running, so it works with the Gear page closed); the
  watcher log says "Gear: <file> re-imported by itself (n items)".
- `gear.html` + `js/gear-app.js`: under "Import gear.txt", "Re-import by itself": "Use the Fribbels optimizer's
  autosave" (when it exists) / "Choose a file…" / "Stop", and what is watched and when it was last imported; the
  import button uses the shared code.
- `js/gearstore.js` keeps `fileMtime`, `filePath`; `js/gearsort.js` `slimInventory` keys items by `ingameId` first.

**Tested**
- `npm test` 216.
- New desktop test `tests/desktop/gearfile.js` (packaged Linux build; a copy of `gear-codes.txt` as the chosen file):
  48 items imported at start, the Gear page shows what is watched; the file rewritten with 30 items and no design
  codes → re-imported by itself, 30 items, all 30 codes kept, the open page followed; after "Stop" a change is ignored.
- Browser suite 53/53 clean, nothing else changed. Desktop (packaged Linux build): watcher, overlay-test, popout,
  update-check, picker-once, gearfile clean.
- **Not tested:** on Windows (file watching there; the Documents folder; OneDrive-synced folders); "Use the Fribbels
  optimizer's autosave" (needs that file, not in the test machine's Documents).

---

## 2026-11-22 · #92 + #93 · Gear: auto-gear a hero; free up inventory space · this commit (previous: `c92f346`)

**Asked for:** "build the auto-gear a hero feature next and push anytime"; "I need to improve the gear management side
as well even further if possible … so I can reduce my inventory storage".

**Findings**
- The game's inventory count (1 199 / 1 200 on the owner's screenshot) is the SPARE items only: the owner's gear.txt
  has 2 773 items of which 1 563 are worn and 1 210 spare. Worn items take no space, so good items can be "parked"
  on heroes you don't use.
- The owner's gear.txt marks locked items with `l: true` (539 of the spare items); the import read only `locked`, so
  nothing was known as locked.
- The optimizer on the owner's file (Node): its stat sum equals `E7GearBuild.heroStats` on 200 random builds; 0.15-0.85 s
  per search (≤ 1.8 million combinations). Eligos, damage with Speed set, speed 230+ and 100 % crit: speed 239 → 275,
  crit 87 → 100 %.

**Changed**
- New pure `js/gearauto.js` (#92): `optimize(base, items, { goal, min, set4, set2, top })` (goals damage / speed / tank
  / bruiser), described in the file.
- New pure `js/gearclean.js` (#93): `dominates`, `plan` (remove: extract / sell verdicts + duplicates beaten on every
  number; locked apart; parking on the empty slots of heroes you don't gear; never worn, preset, upgrade or enhance
  items).
- `gear.html` + `js/gear-app.js` + `css/styles.css`: card "Auto-gear a hero" (hero, goal, 4- and 2-piece set, minimum
  speed / crit chance / crit damage / effectiveness / resistance / health, which items: free + the hero's own, + worn by
  heroes you don't gear or aren't gearing, + any hero): the five best builds, the best on the game-like board, compared
  with now, items worn by other heroes named, "Save as a preset", "Show the moves". Card "Free up inventory space":
  spare now / after, three lists (extract / sell, locked, park on a hero), a click opens the item.
- `js/gearsort.js` `slimInventory`: `locked` also from the auto importer's `l`.

**Tested**
- `npm test` 216 (new `tests/gearauto.test.js`: the stat sum equals `heroStats`; goals, minimums, sets, the closest
  builds when a minimum can't be met; duplicates, locked apart, worn / preset items never listed, parking; `l` read).
- New `tests/e2e/gear-auto.e2e.js` (`gear-codes.txt`): Eligos from free items + his own = what he wears (already the
  best); from any hero 100 % crit, attack 3 591 → 4 146, 5 items from other heroes named; preset saved with 6 items, 5
  moves; clean-up 24 → 15 spare.
- On the owner's whole file (by eye, screenshots not kept): 1 210 spare → 728 after the plan (482 to extract), 126 more
  once unlocked; the auto-gear card as above, 531 441 combinations in 360 ms.
- Browser suite 53/53 clean; other differences: none of ours (record-site lookups 20 → 21, one more hero skin in the
  online picture list). Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once clean.
- **Not tested:** on the owner's PC.

**Open**
- Artifacts and exclusive equipment are not in the stats (gear.txt has no artifact stats per hero).
- Parking needs heroes in "Heroes you don't gear" and knows only their empty slots.

---

## 2026-11-22 · #91 · Faster scanning (several text readers at once), and the item card on the game says who wears it · this commit (previous: `fcc60d5`; committed with #89 and #90)

**Asked for:** "can we increase the speed of scanning even more", "or is there another way to obtain this
information", and (a screenshot of the inventory with the card "KEEP · score 95 · Upgrade for Lots (+61.6), Fighter
Maya (+60.1)") "what is that middle keep xyz always suggesting or doing".

**Findings**
- Measured on the Full-format fixtures (this 4-core machine): reading one screen of 16 items takes 70-80 text
  readings, ONE after another (one text-reader worker for everything): 2.6-2.7 s of reading. Before that the reader
  waits for the list to stand still (the same picture twice, one look per 1.2 s, 0.6 s on Fast).
- The card is the verdict for the item open in the details panel. Its "+61.6" came from the empty-slot fault fixed in
  #90; and it judged the screen reading (which knows no hero) even when gear.txt says who wears the item.

**Changed**
- `js/vision/hub.js`: English text is read by a pool of up to 4 workers (the PC's cores − 1), each job on the least
  busy one; other languages keep one worker. `ctx.soon()`: a reader that saw the picture change looks again after
  0.4 s instead of its whole interval (used by the Full grid and the hero screen while waiting for a still screen).
- `js/vision/readers/gear-grid.js`: the 16 tiles are read at once (results taken in screen order).
- `js/vision-speed.js`: a "Fastest" setting (4× as often).
- `js/vision/consumers/gear.js`: an item that is in gear.txt is described as that item: "WORN · score … / On <hero>
  (gear.txt)", another hero only when it is a real upgrade for them ("would suit X (+n) better").

**Tested**
- Timing (same fixtures, same machine, the text reader already loaded): a Full screen 2.6 / 2.7 / 2.0 s of reading
  before, 1.5 / 1.7 / 0.7 s after (3 workers here).
- `tests/e2e/hero-gear.e2e.js` step 5: the necklace's window → "WORN · score 107 / On Rhianna and Luciella
  (gear.txt) · would suit Eligos (+10) better".
- Browser suite 52/52 clean (one run for #89, #90 and #91); other differences: the test inventory's summary (Keep 115 → 71, Reforge 6 → 16, Extract 76 → 108, Sell 20 → 28: fewer "upgrade" keeps), "Modify a substat" 12 → 10, the new buttons / hero view / speed option / card line. Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once clean.
- **Not tested:** on the owner's PC (more cores there: up to 4 workers; each takes some memory).

---

## 2026-11-22 · #90 · Gear: honest Keep / Reforge / Extract counts, heroes you don't gear, each hero's gear laid out like the game · this commit (previous: `fcc60d5`; committed with #89 and #91)

**Asked for:** a screenshot of the summary (Keep 2253, Enhance 730, Reforge 0, Extract 90, Sell 0): "it shows nothing
to sell"; "how do I prioritise heroes, for example I don't care about Sigret"; "also display the armours on each hero
just like the game in app".

**Findings (the owner's gear.txt, in Node)**
- Sell 0 is right in itself: only 15 spare items are below level 85; level 85+ is "Extract" (materials).
- The real fault: 572 spare +15 items were "Upgrade for a hero". 49 heroes wear fewer than six items, and an empty
  slot counted as fit 0, so EVERY item of that slot was "an upgrade" (54 items for Sigret's two empty slots; median
  "gain" 47). That verdict comes first, so nothing was ever "Reforge" either. The same made 1 561 worn items "an even
  bigger upgrade on another hero".
- The gearing list (#86) only says "only these heroes"; with almost every hero geared, "all but these" is easier.

**Changed**
- `js/gearsort.js` `evaluateAll`: a hero is the upgrade target of at most 2 items per slot (the best fitting); the
  others are judged on their own. On the owner's file: Keep 1 805 (1 563 of them worn), Reforge 217, Enhance 143,
  Extract 600, Sell 8 (before: 2 253 / 0 / 730 / 90 / 0); "upgrade for a hero" 20, "even bigger upgrade" 155.
- "Heroes you don't gear" (`gs.skip`; `evaluateAll` option `skip`): in the "Heroes you are gearing" card and as
  "⊘ don't gear" in a hero's presets; never a suggestion's target, their worn items stay theirs; a hero is never on
  both lists. Used by the Gear page and the overlay (`js/vision/consumers/gear.js`).
- `js/gear-app.js` + `css/styles.css`: the presets card's "Now" tab shows the hero like the game's equipment screen:
  the hero's picture (wide portrait, CeciliaBot assets as before), stats (the game's when seen, else worked out),
  set bonuses (complete ones lit), and the six items in two columns with main stat, substats (rolls) and set; a click
  opens the item below.

**Tested**
- `npm test` 212 (new: at most two upgrade candidates per hero and slot, the best two).
- `tests/e2e/hero-gear.e2e.js`: "don't gear" Rhianna → no hero left for suggestions; adding her to the gearing list
  takes her off the other list. A screenshot of the new "Now" view (Eligos, from `gear-codes.txt`) checked by eye; a
  click on the weapon opens it.
- Browser suite 52/52 clean (one run for #89, #90 and #91); other differences: the test inventory's summary (Keep 115 → 71, Reforge 6 → 16, Extract 76 → 108, Sell 20 → 28: fewer "upgrade" keeps), "Modify a substat" 12 → 10, the new buttons / hero view / speed option / card line. Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once clean.
- **Not tested:** on the owner's PC (with the whole gear.txt the page now judges 2 773 items the new way).

---

## 2026-11-22 · #89 · Guild War card on the game's title screen · this commit (previous: `fcc60d5`; committed with #90 and #91)

**Asked for:** a screenshot of the game's title screen with the overlay card "0 defenders: already in your guild's
war plan": "there's no guild war here".

**Findings**
- The fortress-map reader took the title screen for a fortress map: its check was only "one third of the page
  indicator's place brighter than the others" (the title art is bright there), and round dark shapes in the art
  were taken for defenders. No name was read under any of them; "0 of 0 names already known" counted as "all
  already in the war plan", and an empty fortress was sent to the Guild War page. On the same picture here it even
  took "es" from the art for a player name.
- `E7GWMap.barKind` (DEVLOG #55) already tells a real map indicator (one third a solid white pill, the rest dark) from
  the overview's switch; the fortress reader only used it to reject the overview.

**Changed**
- `js/vision/readers/guild-fortress.js`: a fortress map needs `barKind` = 'map'; a map where no name at all was read
  is not taken (nothing sent, no card).

**Tested**
- New fixture `steam-title-screen.jpg` (the owner's picture; the account number, the version line and the app's own
  overlay card blurred): `tests/e2e/gw-war-names.e2e.js` step 4: no event, "Not a fortress map (no fortress
  indicator)". All 12 fortress-map fixtures still read as maps with their defenders (checked one by one), the
  stronghold page is not one.
- Browser suite 52/52 clean (one run for #89, #90 and #91); other differences: the test inventory's summary (Keep 115 → 71, Reforge 6 → 16, Extract 76 → 108, Sell 20 → 28: fewer "upgrade" keeps), "Modify a substat" 12 → 10, the new buttons / hero view / speed option / card line. Desktop (packaged Linux build): watcher, overlay-test, popout, update-check, picker-once clean.
- **Not tested:** on the owner's PC.

---

## 2026-11-22 · #88 · Gear: your gear.txt matches the screen (sets on heroes, set badges learned, pictures by design code) · this commit (previous: `1a14596`)

**Asked for:** "you should have a way to use the fribbels data to match the gear icon, set on heroes and more". The
owner then sent their gear.txt (not kept in the repository).

**Findings (the owner's file)**
- Written by the RexQian fork's auto importer: 2 773 items, 379 heroes. Every item has the game's design code
  (`code`, e.g. `ecw6w_u`; 441 different), set, exact numbers and the hero copy wearing it (`ingameEquippedId` =
  `heroes[].id`, heroes with their game code `c2185` …). Item names are all "Unknown", so #80's match by name
  found nothing on this file.
- No picture exists for a design code in public sources: the community asset repository (CeciliaBot/E7Assets-Temp)
  has no equipment icons; the official image folders refuse (403). So the pictures are learned from the screen.
- 2 768 of 2 773 items have numbers no other item has. Rhianna's weapon and necklace read from the owner's pictures
  were each found exactly once, worn by Rhianna and Luciella. 45 hero + slot pairs have two items: two copies of a
  hero (e.g. two Arbiter Vildred).
- 1 563 items are on a hero by code (before, by name: the import missed heroes named differently).

**Changed**
- New pure `js/gearmatch.js`: `statKey` / `index` / `byStats` (an item by its numbers, substats in any order),
  `onHero` (the one item on a hero in a slot, enhance / level / set as shown), `unitOf` (which copy of a hero the
  screen shows: the copy whose items agree with the most slots), browser `file()` / `fromFile()` (the gear store's
  gear.txt items, indexed once per change).
- `js/gearsort.js` `slimInventory`: keeps `design` (the code) and `unit` (which copy); heroes by code first; the
  name "Unknown" is dropped.
- Readers: the inventory panel, the Full grid and the item window on the hero screen take the set from gear.txt when
  the badge wasn't read (or was read as another set); the grid learns that badge (`e7-gear-setbadges`), so the next
  tiles read it themselves. The hero screen: each slot is the gear.txt item on that hero (that copy); its set is
  used and the hero-screen badge is learned (`e7-gear-setbadges-hero`, kept apart: those badges look a little
  different). An item window with an unclear slot gets it from gear.txt.
- `js/vision/consumers/gear.js`: a screen item that is a gear.txt item points to it (`fileId`; the sources stay
  apart); its design learns the code (`js/geararts.js` `codes`, `byCode`; a design not recognised by its picture
  but seen with a known code becomes another picture of that design). Hero slots link to their gear.txt item.
- `js/gearstore.js` `allItems`: such an item counts once (as the gear.txt item, which knows its hero).
- `js/gear-app.js`: a gear.txt item gets the picture of its design code, or the picture of its own screen reading.

**Tested**
- `npm test` 211 (new `tests/gearmatch.test.js`: codes and copies kept, heroes by code, match by numbers in any order,
  a copy told apart, codes learned and joined).
- `tests/e2e/hero-gear.e2e.js` step 5 with `tests/e2e/fixtures/gear-codes.txt` (the owner's items of the three heroes
  in the fixtures + 24 others, every id replaced, no account data): all 18 slots linked with the right set (before:
  Eligos' armor and ring, Arbiter Vildred's armor, necklace and ring and Rhianna's helmet had none); the two Arbiter
  Vildred copies told apart; Critical badges learned on Eligos then read on Arbiter Vildred; without gear.txt the
  learned badges read all six sets; both item windows linked; 14 design codes learned; on the Gear page the four
  items with Eligos' boots design show its picture, the necklace its own reading, an unseen code the drawn art.
- Browser suite 52/52 clean; other differences: only dates (the suite shows each test's last 25 lines, so step 1's
  first hero dropped out of its log; run alone it reads as before). Desktop (packaged Linux build): watcher,
  overlay-test, popout, update-check, picker-once clean.
- **Not tested:** on the owner's PC; the inventory with the owner's whole file (the fixtures' inventory items are
  older readings).

**Open**
- A design's picture comes from the inventory or the item panel; hero-screen slots only teach the code.

---

## 2026-11-20 · #87 · Gear overlay missing (storage full), "War Ends in 5h" read as 8h, the game-window picker that kept opening · this commit (previous: `bce7abd`)

**Asked for:** "it seems the overlay doesn't really show at all anymore for the gears", and two pictures of the start
of a war (the overview with "War Ends in 5h" and the VS screen). Then: "the which window is the game keeps showing up
non-stop even though some users will cancel that window". Also asked (answered, not built yet): use the
Fribbels data to match gear pictures and sets on heroes.

**Findings**
- The readers and the overlay work on every gear fixture, in `live.html` and in the desktop watcher's `vision.html`
  (checked again: panel card, Full-grid marks, hero-screen marks). The item-window reader (#86) does not fire on the
  inventory panel.
- The likely cause is the app's storage: each design (#79) kept up to 7 picture fingerprints as lists of numbers,
  ~13 500 characters a design; a few hundred designs fill the browser storage (about 5 million characters for the
  whole app). Then saving a newly read item failed, and the consumer RETURNED before drawing the card, so new items
  showed nothing. Not seen on the owner's PC (assumption; the watcher log would show "Could not save the item").
- The RexQian fork's gear.txt has no picture code per item (`Item.java`: name, set, gear, rank, level, enhance, main,
  substats, ingameId, ingameEquippedId, equippedById/Name, locked); its app ships set icons (`app/assets/set*.png`,
  MIT). So gear.txt can match by name (pictures via learned designs, already #80), set and wearer, not by picture.
- The overview: the game's bold "5" was read as "B" → "Bh" → 8 hours. The VS screen and the overview start the same
  war (the overview, as before; the VS screen still starts nothing, tested in #55).

- The picker loop: while the game watcher watches, the RTA page (`js/auto.js` `followWatcher`) starts its own capture
  with every watcher status (every 3 s) while it has none. Each capture asks the desktop app for the game window
  (`resolveSource`), which opened "Which window is the game?" when the window wasn't found, and cancelling it made
  the next try open it again. Without a chosen window, any Start did the same.

**Changed**
- `desktop/main.js`: the picker opens by itself at most once per session: closed without a choice, it doesn't open
  by itself again; "the game window wasn't found" is asked once, later tries fail quietly. From the menu (Game window
  → Pick the game window…) or a page's pick button it always opens; a choice resets both.
- `js/auto.js`: a failed follow of the watcher is not tried again by itself until the watcher starts watching anew or
  Start is pressed ("Could not follow the game watcher (no game window). Press Start to try again.").
- `js/vision/hub.js`: desktop message "No game window to watch (not chosen, or not found). Choose it in the menu: Game
  window → Pick the game window…" instead of "Capture was cancelled."
- `js/geararts.js`: fingerprints stored packed (`pack` / `unpack`: one signed byte per value, base64, 'q' prefix;
  renormalised when read): a design with all variants under 3 500 characters (was ~13 500). Old saved lists are read
  as before and repacked the next time a design is learned, which frees the space by itself.
- `js/vision/consumers/gear.js`: an item that could not be saved still gets its verdict card on the game, with the
  line "⚠ Not saved: the app's storage is full".
- `js/vision/readers/guild-overview.js`: when the time after "War Ends in" has a letter that looks like a digit
  (B, S, O, I, l), the time alone is read again, digits only.

**Tested**
- `npm test` 207 (new: designs stored small; old lists still found; 7 variants of one design all found).
- `tests/e2e/gear-score.e2e.js` step 5: with saving made to fail, the necklace panel still shows "EXTRACT · score 27 →
  30 … ⚠ Not saved"; designs saved packed. `tests/e2e/gw-war-names.e2e.js` step 5: new fixture
  `steam-gw-overview-war5h-wide.jpg` (the owner's overview, guild names and notice replaced) → 5 hours.
- New desktop test `tests/desktop/picker-once.js` (packaged Linux build; the saved game window isn't running): the
  picker opens once by itself; after closing it, the RTA page and Start on the Gear page open none (the page shows
  the message); asked for, it opens. Desktop watcher, overlay-test, popout, update-check, cancel, rta-follow, winpick
  clean.
- Browser suite 52/52 clean; other differences: only times and made-up ids. (The suite was started before the
  `js/auto.js` / `js/vision/hub.js` changes; the RTA tests ran after them. The follow code runs only in the desktop
  app: covered by `rta-follow` and `picker-once`.)
- **Not tested:** on the owner's PC (whether storage was really full there; the picker on Windows).

**Open**
- Fribbels data for sets / wearers on the hero screen: waiting for the owner's gear.txt (or build it on the test file).

---

## 2026-11-20 · #86 · Gear: the item window on the hero screen read (the exact item on the hero), and the heroes you are gearing · this commit (previous: `90921e3`)

**Asked for:** the item windows from the hero screen, sent again as files (Rhianna and Luciella's necklace and weapon,
her artifact); "make it so that you can prioritise who you want to gear so it doesn't show recommendations for every
single unit in the game every time".

**Findings**
- The item window moves with the item clicked (necklace window at 838-1297 × 115-922, weapon at 803-1262 × 160-878),
  and its upper part grows with the description. Its yellow "Equipment Score" line (a yellow line 388 px wide) is the
  anchor: every stat line sits at a fixed distance from it in both windows (substats 56 / 95 / 134 / 172 px above, the
  main stat 233 above, the set 67 below). The yellow pixels per row of that line vary from 12 to 42.
- The "+15" pill and the item picture's level sit next to the red rarity text ("Epic Necklace"): found from that text,
  not from colour alone (the picture's red background and red bits of the hero art around it got in the way).
- The window shows no level badge clearly every time, so an item read there can get another key than the same item read
  in the inventory: items are matched by their main stat and substats.

**Changed**
- `js/vision/readers/hero-gear.js`: a second reader, `hero-gear-item`: finds the score line, reads the main stat, the
  substats, the game's score, the set, the rarity and slot, the name, the enhance and the level, and publishes
  `gear:item` with `wornBy` = the hero of the screen; an item window read before is not read again.
- `js/vision/consumers/gear.js`: an item from the hero screen's window is the item with the same main stat and substats
  if the app has it, else a new one; it is marked as worn by that hero (another item of that slot on that hero is not
  anymore) and fills that hero's slot.
- Heroes you are gearing: `gs.priority` (kept by `GearStore.load`); `RTAGearSort.evaluateAll(…, { only })`; the Gear
  page and the watcher's judgement use it, so "best for", "upgrade for", the overlay, try-on picks and item upgrades
  only think of those heroes (empty = every hero with gear). A "Heroes you are gearing" card (add, ✕, clear) and a
  "☆ gear this hero" button by the presets.
- Fixtures `hero-gear-popup-necklace / popup-weapon / artifact-wide.jpg` (no player names).

**Tested**
- `npm test` 206 (gearing list: only those heroes, a hero without gear included).
- `tests/e2e/hero-gear.e2e.js` + item windows: necklace "+15 level 90 Weakening 'Cross of Grudges' · crit damage 70 ·
  defense 18 %, attack 9 %, crit chance 5 %, speed 23 · game score 107 · on Rhianna", weapon "+15 level 90 Speed
  'Ancient Drake Bonesword' · attack 525 · attack 8 %, speed 19, crit chance 10 %, crit damage 6 % · game score 94";
  the artifact window reads nothing; her screen again: 2 of 6 known ("✓ known" on weapon and necklace), kept with a
  look-alike weapon added; the gearing list limits the suggestions to her, cleared again.
- Browser suite 52/52 clean; other differences: the presets row shows the new "☆ gear this hero" button. Desktop
  (packaged Linux build): watcher, overlay-test, popout, update-check clean.
- **Not tested:** on the owner's PC; item windows of other slots (same layout expected); a 3-substat item window.

---

## 2026-11-20 · #85 · Gear designs: one design = one name · this commit (previous: `963637e`)

**Asked for:** "The equipment design is always with the same name."

**Findings**
- Until now a design was only recognised by its picture: the same design drawn a little differently (another
  background colour 0.83-0.92, the hero screen's crop) could fall under the bar and be saved as a second, unnamed design.
- A misread name from one panel ("Bow ot Agony") replaced the name.

**Changed**
- `js/geararts.js`: a design keeps every picture variant it was seen with (`fps`, up to 6) and is recognised by any of
  them; when the details panel names an item and no picture matches, a design with that name and slot takes the
  picture as a new variant instead of a new design; `mergeByName` joins designs saved apart under one name and slot
  (pictures, counts, name readings) and says which ids were joined; the name is the one read most often (`names`
  counts the readings); a name you typed is never replaced.
- `js/vision/consumers/gear.js`: items of a joined design follow it (in the copy of the gear store the handler saves).
- `js/gear-app.js`: typing the name of another design of the same slot in "Gear designs seen" joins the two.

**Tested**
- `npm test` 205 (a variant joined by name and recognised, two designs merged with the items told where to go, a
  misread name outvoted, a typed name kept).
- Browser suite 52/52 clean, nothing else changed (the designs on the owner's pictures were already one per name).
  Desktop (packaged Linux build): watcher, overlay-test, popout, update-check clean.
- **Not tested:** on the owner's PC (designs saved there before this change get merged the next time one is learned).

---

## 2026-11-19 · #84 · Gear: the hero equipment screen read (who wears what, the hero's real stats) · this commit (previous: `d7ae23f`)

**Asked for:** "add the hero equipment screen reader", with pictures of three heroes' equipment screens (Arbiter
Vildred, Eligos, Rhianna and Luciella), the filter menu over it, and three item windows opened from it (an artifact,
a necklace, a weapon: those came as pictures in the chat, not as files, so they are not measured yet).

**Findings (2000 × 1070)**
- The screen shows the hero's name, the hero's REAL stats (artifact, exclusive equipment, imprint included) and the
  six items as pictures only (enhance, level, set badge; no item stats). Recognised by the three round blue buttons at
  the bottom (0.15-0.19 bright blue, 0 on every other screen seen); the filter menu covers the items (colour 0.02 against
  0.23-0.55), so at least 3 items must show.
- The item pictures (136 box at x 625 / 1357, y 408 / 565 / 720) have the "+15" badge, the level and the set badge in
  slightly other places than inventory tiles; measured at 3× zoom.
- Designs match across heroes (the same boots 1.00 on all three, the same ring 1.00, the same helmet design 0.83 with
  another background; different designs ≤ 0.08).
- Set badges look slightly different on this screen: the inventory's badges matched at most 0.83 (the bar is 0.9).
  Rhianna's item windows confirm her weapon is Speed and her necklace Weakening: those two badges, cut from this
  screen, are added to the known badges; speed badges then match 0.87-0.97 on the three heroes → here 0.85, when no
  other set comes within 0.1.
- The stats column read at once fails on a bright background and on red capped numbers (100.0 %, 350.0 %): read line
  by line then. All three heroes' stats exactly right.

**Changed**
- `js/vision/readers/hero-gear.js` (new): hero name (matched to the hero list), real stats, six slots (enhance, level,
  set, design) → `gear:hero`; `gear:hero-gone`.
- `js/vision/consumers/gear.js`: each slot linked to an item the app knows (same slot, enhance, level, set, design
  where known; with several alike, the one known on this hero, else none); screen items get `wornBy`; per hero
  `gs.heroSeen[code] = { name, at, stats, slots }` (kept by `GearStore.load`); marks on the game: "✓ known",
  "? not read yet", "? N alike".
- `js/gear-app.js`: what a hero wears now = the game's hero screen when seen after the gear.txt import; presets'
  "Now (seen in the game)" with the hero's real stats; "Try it on a hero" and presets start from the real stats + the
  estimated change (capped like the game: crit chance 100 %, crit damage 350 %), and say when the hero's current item
  in that slot is not known (the change is then too high); item details: "On <hero> (seen on their equipment screen)".
- `js/gear-setseed.js`: Speed and Weakening badges from the hero screen.
- Fixtures `hero-gear-av / eligos / rhianna / filter-wide.jpg` (heroes and currencies only, no player names).

**Tested**
- `npm test` 204.
- New `tests/e2e/hero-gear.e2e.js`: the three heroes' names and stats exactly right (5015 897 8003 238 98 294 9 8 3 …),
  every level right (88 / 90), sets: Speed on 3 + 4 + 4 items, Weakening on Rhianna's necklace; the filter menu reads
  nothing; with look-alike items added: Rhianna's weapon linked ("✓ known"), her boots "? 2 alike"; the Gear page
  "Now (seen in the game)" with her real stats; trying other boots on her starts from 319 speed and warns that her
  current boots are unknown.
- Browser suite 52/52 clean, nothing else changed. Desktop (packaged Linux build, the reader inside): watcher,
  overlay-test, popout, update-check clean.
- **Not tested:** on the owner's PC; the item windows opened from this screen (not measured: pictures needed as
  files); Arbiter Vildred's armor badge (0.83, under the bar); the Critical set badge (not known yet).

---

## 2026-11-19 · #83 · Gear: Epic Seven's own score by default, items read before not read again, a reading-speed option · this commit (previous: `c45fda7`)

**Asked for:** "add an option which is defaulting gear score to what Epic Seven uses"; "if something is already read
it shouldn't read it again"; "can we increase screen reading times … or make it an option".

**Research / findings**
- The game's "Equipment Score" is not published. From 41 of the owner's items whose score the game shows (the 32
  tiles of two Full screens, the score under each picture, read by eye, plus nine item panels) with their stats:
  game score = the Fribbels gear score of the substats (WSS) + the main stat weighed by how far it has grown,
  26 × (main ÷ its value at +15) − 1. All 41 within 1.3 (a +0 item's main stat adds ~4, a +15 one's ~25). The +15
  main values: attack 500 / 515 / 525, health 2700 / 2765 / 2835, defense 300 / 310 / 315 at level 85 / 88 / 90;
  % stats 60, speed 45 at 85 (88 / 90 for those: assumed, not seen).
- Where the game shows its number (the item panel's "Equipment Score", under every Full-format tile) it can simply
  be read; a hero portrait's lower edge reaches into the tile's number: the box starts 110 px under the main line.
- A Full screen took ~4 s to read; most of it the text reader. The same tiles again (scrolling back) need nothing new.

**Changed**
- `js/gearsort.js`: `gameScore(item)` (the number read from the screen, else the estimate), `gameAt15`, `mainShare`,
  rule `scoreMode` 'game' (default) / 'wss'.
- Readers: the item panel reads the game's score from its score line, the Full grid the number under each tile
  (`item.gameScore`, kept by the gear store, filled in for items read before). Items read before are not read
  again: the panel and each tile keep a small grey picture with their result; the same picture again gives the result
  at once (the panel's card still shows; a scrolled-back screen took 449 ms instead of ~4 s in the test).
- Gear page: "Score" in Rules: "Epic Seven's Equipment Score" (default) or "Fribbels gear score"; every score shown
  (cards, details, table, sorting, simulator ranges at +15, upgrades, advice, hero totals) follows it; "(estimated)"
  when the game's number was never read; the keep / reforge lines are shown in the chosen score (game: +25, the main
  stat at +15) and kept in gear score inside. The overlay's cards and tile labels follow it too.
- Reading speed: "Fast (reads twice as often)", "Normal", "Slow (lighter on the PC)" on the Live page and the Gear page
  (`js/vision-speed.js`, `localStorage['e7-vision-speed']`); the watcher applies it at once (each reader's interval
  × 0.5 / 1 / 2).

**Tested**
- `npm test` 204 (new `tests/gamescore.test.js`: the nine panels within 1 of the game's number).
- New `tests/e2e/gear-score.e2e.js`: the game's score read on 16/16 + 16/16 tiles and in the panels (55, 14); the
  first screen again after the second: 449 ms, nothing read again; the Bow of Agony panel again: published from what was
  read before; the Gear page: "55" and keep 85 by default, "45" and keep 60 with the Fribbels score; gear.txt items get
  estimates; the reading speed saved (×0.5).
- Browser suite 51/51 clean. Differences, all from the new default (the game's score): scores shown 55 instead of 45
  for the +6 Bow of Agony, keep line 85, the sorted lists start with other items (sorted by the game's score), the
  shop check "score 48", tile labels "ENHANCE 55" …; repeat panels say "Item already read". After a number is fixed the
  game's score stays (55): it is the game's own number. Desktop (packaged Linux build): watcher, overlay-test, popout,
  update-check clean.
- **Not tested:** on the owner's PC; the estimate on levels 88 / 90 for % and speed main stats (not seen).

---

## 2026-11-19 · #82 · Inventory (Full): a mark on every tile (read / not read and why / scroll), and a missed row read · this commit (previous: `680874b`)

**Asked for:** "when reading inventory it should show which ones it's reading so I can scroll to the appropriate
sections", with a screenshot from the owner's PC (the "all" tab; the done card said "7 items read").

**Findings (on that picture, the title bar cut off as the app does)**
- A whole row was never read: its white main-stat line broke in two where the letters are thin (544-549 and
  552-563 px), so the reader looked for two rows at the wrong heights and found no icons. Tiles that failed this way
  returned nothing, so they were silently missing (and the test log put their result on the tile before).
- With the "all" tab open, a crit chance / crit damage main stat can only be a necklace and speed only boots; only
  weapons, helmets and armors were known by their main stat before.
- The owner's screenshot also contains the app's own overlay (the item card covers one tile's last substat): the
  app's real capture doesn't see the overlay, so that tile's "numbers unclear" happens only in the test.

**Changed**
- `js/geargrid.js` `mainRows`: pieces of one line at most 8 px apart are one line.
- `js/vision/readers/gear-grid.js`: every tile gives a result (a reason when it is not read); crit chance / crit
  damage → necklace, speed → boots when no slot tab is open; `gear:grid` now also carries `status` (tiles not read, and
  the row cut off at the bottom) and is published for every still screen; the done card says "Inventory: 9 of 12 items
  read · ✗ 3 not read (red marks) · the bottom row is cut off: scroll down a little · …".
- `js/vision/consumers/gear.js`: besides the verdict on read tiles, "✗ open its slot tab" / "✗ not recognised" /
  "✗ numbers unclear" on tiles not read and "↓ scroll to read" on the row cut off at the bottom (grey dots, so they
  don't look like the red "extract").

**Tested**
- `npm test` 202 (a broken line read as one row).
- `tests/e2e/gear-grid.e2e.js` + the owner's PC picture (fixture `gear-view-full-all-pc.jpg`, title bar cut off; no
  names on it): 9 of 12 full tiles read, every number checked by eye against the picture; the other 3 marked (2 "open
  its slot tab": health % main stats in the all tab, 1 covered by the overlay in the screenshot); 4 "↓ scroll to
  read"; the two earlier Full pictures still 16/16; badges and learning as before.
- Browser suite 50/50 clean (only the new marks and the "failed" count in the outputs). Desktop (packaged Linux
  build): watcher, overlay-test, popout, update-check clean.
- **Not tested:** on the owner's PC; a row cut off at the TOP (its main line hides behind the tabs, so it gets no mark).

---

## 2026-11-19 · #81 · The app is now called Orbis Lens · this commit (previous: `7f2a7c6`)

**Asked for:** "Is there a better name for this application" → five names offered (the game's name is Smilegate's
trademark, a fan tool is safer with its own) → "go with Orbis Lens".

**Findings**
- The desktop build's `productName` decides the folder Electron keeps ALL saved data in (%APPDATA%\Epic 7 Engine:
  localStorage, IndexedDB pictures, config), and with the `appId` the Windows install folder and the update channel.
  Changing them would start the app with empty data or as a second app.
- The Windows installer can name the shortcuts and the "Apps" entry on their own (`nsis.shortcutName`,
  `uninstallDisplayName`). The portable updater finds its file by "-portable.exe" at the end, installed copies follow
  latest.yml: renamed release files keep updating. No code finds the app's windows by their title.

**Changed**
- Every name you see: page titles, the app bar, the home page ("An unofficial, fan-made toolkit for Epic Seven"),
  the guild web page, window titles, the menu, notifications, the diagnostic report, the overlay badge, the release
  names and files (`Orbis-Lens-Setup-<v>.exe`, `Orbis-Lens-<v>-portable.exe`), the shortcuts and the Apps entry.
- Kept on purpose: `productName` "Epic 7 Engine", `appId`, the package name (data, install folder, updates); the
  installed .exe keeps its old file name. The Pictures folder: an existing "Epic 7 Engine" folder keeps being used,
  else "Orbis Lens"; the zip for Claude is "OrbisLens-pictures-for-Claude-…".
- Docs: CLAUDE.md (the name and why the ids stay), HANDOFF (a note at the top), README and the other docs. Older
  devlog entries keep the old name (history).

**Tested**
- `npm test` 201. Browser suite 50/50 clean; the only differences are the name (page titles, app bar, diagnostic
  report, overlay badge). Desktop (packaged Linux build): watcher, overlay-test, popout, update-check clean; the data
  folder is the same as before.
- **Not tested:** the update on Windows from an "Epic 7 Engine" release to the first "Orbis Lens" one (the next
  automatic update on the owner's PC is that test).

**Open / unverified**
- The repository is still called Epic-seven-live-RTA-Helper (renaming it would change the update address).

---

## 2026-11-19 · #80 · Gear: real pictures for gear.txt items too, and a separate "Item upgrades" part · this commit (previous: `1b47c84`)

**Asked for:** whether the drawn art stays or is replaced by real images; the proposal (gear.txt items get the
picture of the design with their name) was accepted: "Heh build that", plus "add the item upgrade as a separate part
as well".

**Findings**
- gear.txt keeps every item's name (the Fribbels / RexQian export has `name`; the test file has dummy names), so an
  item can be matched to a design the game watcher learned with that name (#79), per slot.
- A design's stored picture carries the badges of the copy it was taken from ("+6"): only its middle may be shown.

**Changed**
- `js/gear-app.js` + `css/styles.css`: an item without its own picture gets its design's picture (its own design for
  screen items, else a design of the same name and slot), zoomed to the middle (1.55×), with the item's own level,
  enhance, lock, set and hero on top. The drawn art stays only when no design matches; renaming a design updates it.
- `js/gearsim.js` `upgradePlan`: across your gear, "Enhance next" (items below +15 by their chance to reach your keep
  line, then the usual gain; 300 simulated tries each), "Reforge" (+15 level 85, by the gear score reforging adds),
  "Modify a substat" (+15 items you keep: the weakest substat and the best other substat for it with as many average
  rolls, only when it adds 4+ gear score; a weapon never gets defense, an armor never attack; an estimate).
- `gear.html`: a separate "Item upgrades" card with the three lists; a row opens the item (filters cleared) with its
  simulator. Computed once per evaluation, not on every redraw.

**Tested**
- `npm test` 201 (`upgradePlan` added to `tests/gearsim.test.js`).
- New `tests/e2e/gear-upgrades.e2e.js`: after the watcher read the owner's pictures, gear.txt items named "Bow of
  Agony" (weapon) and "Ring of Agony" (ring) show the design's picture with their own "+15"; a helmet named "Bow of
  Agony" keeps the drawn art (another slot); "Item upgrades" lists 12 / 12 / 12 (first: the +6 Bow of Agony, "gear
  score 45 → usually 61–65 at +15"); a click opens that item with the simulator.
- Browser suite 50/50 clean, nothing else changed. Desktop (packaged Linux build): watcher, overlay-test, popout,
  update-check clean.
- **Not tested:** a real gear.txt from the owner (names in it), on the owner's PC.

**Open / unverified**
- Modification estimates use average rolls; the game's modification gems have their own value ranges.

---

## 2026-11-19 · #79 · Gear: designs learned and recognised, moving gear between heroes, gear presets · this commit (previous: `db73673`)

**Asked for:** "A lot of the gear designs can be similar and don't change, you can use this to your advantage, there
are also lots of unique and special gears so you might need to store all these images too." Then "yes build it, and
the moves and presets too" (both shown as mock-ups first: "try this item on a hero" with a to-do list of moves, and
gear presets per hero).

**Research / findings**
- The middle of the item picture (x 30-70 %, y 20-60 %) is clear of the level, the badges, the lock and a hero's
  portrait. On the owner's pictures (10×10 colour fingerprint): copies of one design 0.82-1.00 (red and purple
  backgrounds, the details panel against a grid tile, the Equipment Score view), different designs at most 0.56.
  The details panel's item picture had to be moved to (1402, 252, 136): before, the same item scored 0.62
  panel-to-grid, after 0.95-0.99.
- The item's name is white text under the red rarity line; a white mask leaves the rarity out. All 9 names read right
  on the owner's pictures ("Bow of Agony", "Hellish Essence Crown", "Palace Maid Headdress" on two lines, "Restraints
  of Agony", "Abyss Drake Bonesword" …).
- Hero stats: the RexQian fork's backend `StatCalculator.java` and `enums/Set.java` give the set bonuses (in
  docs/SOURCES.md): e.g. Attack +45 % (4), Destruction +60 crit damage (4), Weakening +15 % speed (4), Torrent −10 %
  health per 2. Base stats are the bundled fribbels-data snapshot (level 60, 6★, awakened). Artifacts and exclusive
  equipment are not known (not in gear.txt nor on these screens), so the numbers are close, not exact.

**Changed**
- `js/geararts.js` (new, pure): design fingerprint, lookup, learn (name / slot / rarity; a name you typed is kept),
  `cleanName`.
- Readers: the panel reader sends `art { fp, name }` (new region `gearName`, `gearPic` moved) and sets the item's name;
  the grid reader looks each tile's design up: the item gets the design's name, and its slot when the "all" tab is
  open. The consumer learns designs (`localStorage['e7-gear-arts']`), keeps one picture per design (`art:<id>` in
  IndexedDB `e7-gear-pics`, a details-panel picture preferred) and links items to their design (`item.art`, name).
  Names make the existing Gaveleet rule (not reforgeable) work for screen items too.
- `js/gearbuild.js` (new, pure): `heroStats` (the RexQian formula), `diff`, `withItem`, `movesFor`, `conflicts`.
- Gear page: in an item's details "Try it on a hero" (now vs with it for 8 stats and the sets; who loses it, with their
  stats and their best spare item; "Plan this move" / "Plan both moves"); a "Moves to make in the game" card (tick
  them off, "Clear the ticked ones"; the app never changes the game); "Gear presets": per hero "Now (gear.txt)" + your
  presets (start from what the hero wears; pick each slot from your items sorted by fit; compare with now; items shared
  with another preset or worn by another hero warned; "Fill empty slots with the best items", "Copy what they wear
  now", "Show the moves to wear this preset", rename, delete); "Gear designs seen" (each design once with its
  picture, name and item count; type a name to fix it and its items follow).
- `js/gearstore.js`: `presets` and `moves` kept by `load()` (the watcher saves the store too and would drop them).
- Docs: HANDOFF (storage keys, flow), SOURCES (the stat formula), CLAUDE.md test list.
- `tests/e2e/gear-details.e2e.js`: item pictures and design pictures counted apart.

**Bugs found and fixed while building**
- 100 × 1.15 is 114.999… in floating point: the speed rounded down to 114; a tiny tolerance added.
- A `prompt()` fallback for the preset name: the project's test caught it (prompt does nothing in the desktop app);
  only the app's own question box is used.
- The sets line only showed the current sets when their number differed (Speed → Immunity was not shown).

**Tested**
- `npm test` 200 (new `tests/gearbuild.test.js`: stats with sets and caps, try on, moves, shared items, designs).
- New `tests/e2e/gear-plans.e2e.js`: 23 designs from the owner's pictures, 9 named from the details panel; 11 Bows of
  Agony named on the tiles; all 16 tiles of a Full screen right (Agony bows named, the four other designs not); the
  gallery shows 23 pictures, renaming a design renames its 3 items; the speed is the same as the RTA helper's
  (`RTAGear.computeBuild`) for all 8 gear.txt heroes; Arbiter Vildred's weapon tried on Belian: 8-stat table, "would
  lose it: speed 160 → 156 …, best spare …", both moves planned, ticking + clearing works; a preset starts from what
  the hero wears (6 slots), empty / change / fill slots, compare with now, "Show the moves" lists 3 moves; presets and
  moves survive the watcher saving the store; delete works.
- Browser suite 49/49 clean. Differences: `gear-details` counted the design pictures with the item pictures (now
  counted apart: 33 item pictures, 17 design pictures); the Guild War standby banner's "by Ann" came and went (timing:
  run alone it is there; nothing Guild War changed). Desktop (packaged Linux build, the new files inside): watcher,
  overlay-test, popout, update-check clean.
- **Not tested:** on the owner's PC; names on non-English clients; designs in the Standard format's tiles (smaller).

**Open / unverified**
- Items read from the screen and the same items from gear.txt are two entries (the screen doesn't give the game's
  item id); both can show up when picking a preset's item.
- Hero stats leave out artifacts, exclusive equipment and imprints.

---

## 2026-11-19 · #78 · Gear page: the game's pictures, numbers you can fix, an enhance simulator and "what to do" · this commit (previous: `7ee2b20`)

**Asked for:** "Use a screenshot system for the gears instead of the art we currently have, and each of the numbers
configurable if it's wrong. Show me first." A mock-up (made from the owner's pictures, not committed) was approved:
"This is perfect", plus "when you click a gear you can simulate what it can do also, and when you click on one it
should show the suggested idea on what to do with it".

**Findings**
- The watcher log (`localStorage['e7-vision-log']`) keeps every event with its data: with pictures, one Full screen
  would add about half a megabyte and soon fill the browser storage.
- The desktop app serves every page from one origin (`e7://`), so the watcher can keep pictures in IndexedDB and the
  Gear page can read them (the same as the profile-art gallery, #70).

**Changed**
- Pictures: the item panel reader (new built-in regions `gearPic`, `gearShot` in `js/layouts.js`) and the Full-grid
  reader (`GEO.icon`, `GEO.tile` in `js/geargrid.js`) send `pics { icon, shot }` (small JPEGs) with each item; the gear
  consumer keeps them in IndexedDB `e7-gear-pics` (`js/gearpics.js`, new). A panel picture (the stats in words) is not
  replaced by a grid tile's. Grid items also remember `worn` / `locked`.
- `js/vision/core.js`: events over 4 KB are logged without their data.
- `js/gearsim.js` (new, pure): the enhance simulator (a roll on a random substat at +3 / +6 / +9 / +12 / +15; a new
  substat at +12 for Heroic, at +9 and +12 for Rare; never the main stat or one it has; no defense on a weapon, no
  attack on an armor; roll sizes at level 85 built in, approximate), the range of 1000 runs (25th-75th percentile,
  worst, best, after reforge, how often it reaches your "keep" line, how often it gets good speed), and `advice`: one
  sentence on what to do ("Reforge it (level 85 → 90): gear score 55 → 65.", "Worth a try. Enhance to +9, look at the
  new roll, then decide. …", "Keep it and put it on …", "Extract it …", "Keep it: one of your heroes wears it.").
- `js/gear-app.js` + `css/styles.css`: cards show the game's picture of the item (drawn art only when there is none,
  e.g. gear.txt items). The details panel: the "what to do" line first, the game's screenshot with its date, then
  every number of a screen item as a box (stat as a list, value, enhance, level, set): a changed one is outlined with
  what was read ("read: Speed 4"), "N fixed by you", the verdict and score recomputed at once, "Back to what was read",
  "Delete item". Then the gear score, the simulator with one example try ("Roll again") or, at +15 level 85, the
  reforge (each substat before → after). A worn screen item is always Keep.
- A fix is kept when the item is read again (the item is found by its first reading; the reading is in `item.read`).

**Tested**
- `npm test` 197 (new `tests/gearsim.test.js`: rolls at the right levels and sizes, the Heroic 4th substat, no defense
  on weapons, repeatable ranges, the advice per verdict).
- New `tests/e2e/gear-details.e2e.js` on the owner's pictures: 33 items read, 33 with pictures (2 from a details
  panel), the watcher log 2,937 characters; the Gear page shows 33 cards, all with the game's picture; the +6 Bow of
  Agony: "Enhance · Worth a try. Enhance to +9 …", the screenshot, 13 boxes, numbers 220 6 4 16 13, the simulator
  ("usual result 61–65, worst 57, best 69; after reforge ~74"); fixing speed 4 → 5: "1 fixed by you", "read: Speed 4",
  score 45 → 47, still 5 after the item was read again, back to 4 with "Back to what was read"; "Roll again" gives
  another try; a +15 level-85 bow: "Reforge it … 55 → 65"; a worn bow: "Keep it: one of your heroes wears it".
- Browser suite 48/48 clean; nothing else changed (the records test's "lookups made" swings between 20 and 21 with or
  without this change: timing). Desktop (packaged Linux build, new files inside): watcher, overlay-test, popout,
  update-check clean.
- **Not tested:** on the owner's PC; roll sizes for Heroic / Rare items (the same sizes are used), level 88 / 90 items
  being enhanced.

**Open / unverified**
- The roll sizes are approximate (players' knowledge of level-85 gear), not taken from the game's files.
- Items from gear.txt have no picture and their numbers are not editable here (they come back with the next import).

---

## 2026-11-18 · #77 · Gear: the inventory's Full format read a whole screen at once, a label on every item · this commit (previous: `951a331`)

**Asked for:** "yes do it": read the inventory in the game's **Full** display format (main stat and substats next to
every item) a whole screen at once, so items need not be clicked one by one. The owner also sent the Equipment Score
format sorted both ways, the filter menu, and a second Full screen.

**Research / findings**
- In the Full format each tile shows 5 lines: the main stat (white) and the substats (grey), each an ICON and a number.
  The 8 icons (attack, health, defense, speed, crit chance, crit damage, effectiveness, resistance) were cut from the
  owner's two Full pictures (160 icons, grouped by likeness: 8 groups) and checked against items whose details panel
  had been read (Bow of Agony, Bow of Grudges: four-point star = resistance, crosshair = effectiveness). Defense never
  appears on weapons; its icon was taken from the Standard format's tiles (the same icon).
- Rows scroll, so they are found by the white main-stat line (one per row, 191.3 px apart at 1070 high); substats at
  +35.5 / 66 / 96 / 127 px. Columns 254 px apart, pinned left.
- The set is only a small badge. The game's own set pictures in the asset repository already used (CeciliaBot
  E7Assets-Temp, `assets/img/icon_menu_set_*.png`) are plain menu glyphs without the badge and lack the newest sets
  (Weakening, Fervor, Riposte…): not used. Instead the app learns each badge from the details panel (see below).
- Text reading: a block of the five numbers changed big main values ("500" → "100" / "1100") and dropped lone
  single digits; digits touching the cut's edge were misread ("500" → "2100"); the "+" of "+9" became a "4" ("49");
  white above 190 lost the "6" of "+6".
- A worn item has the hero's round portrait with a pale beige ring (measured: worn 0.19-0.94 of the ring's points,
  not worn 0-0.06); it also showed that two swords in the bottom row are NOT worn, which I had missed by eye.
- The level's digits are often under the lock icon; a +15 weapon's attack gives it exactly (500 / 515 / 525 at
  85 / 88 / 90), a +15 helmet's health too (2700 / 2765 at 85 / 88).
- The picture's colour is no help for rarity (a teal bow looked "rare"): 4 substats = Epic, 3 = Heroic.

**Changed**
- `js/geargrid.js` (new, pure): positions, the 8 icon templates (16×14 grey), `classifyIcon`, `mainRows`, `statFrom`
  (icon + number → stat; a lost "%" put back when the value is too small for a flat stat), `levelFrom` /
  `levelFromMain`, `rankFrom`, set-badge fingerprints `badgePrint` / `badgeSet` / `learnBadge`.
- `js/vision/readers/gear-grid.js` (new): recognises the Full grid (main-stat icons sure in 3 of 4 columns), waits
  for the list to stand still, reads every complete tile: icons, the main number alone, the substats as one block
  (line by line when the block doesn't give one number per icon), numbers dark-on-white with a border, the enhance
  badge (no badge = +0; a first digit above 15 was the "+"), the level, worn / locked / selected (the gold frame's top
  edge), the slot from the selected tab (else from a weapon / helmet / armor main stat). Publishes `gear:grid` once
  per screen and `gear:grid-gone` when it leaves. Set badges: when an item is clicked, its panel's set (gear-item.js)
  and the selected tile's badge are remembered in `localStorage['e7-gear-setbadges']`.
- `js/gear-setseed.js` (new): the badges of Weakening, Riposte, Hit, Fervor and Immunity from the owner's pictures
  (each from the tile whose panel named the set), known from the start.
- `js/vision/consumers/gear.js`: `gear:grid` → each item saved once (source `screen`), all judged at once, a label on
  every tile on the overlay's `gear-grid` layer: "KEEP 76", "ENHANCE 45", "REFORGE 58", "EXTRACT 21" (coloured dot),
  "WORN" for items on a hero (the screen doesn't say which hero, so they are not judged). `gear:grid-judged`.
- `js/vision/readers/gear-item.js`: remembers the last item (for the badges); its level also from the +15 main stat
  (the Bow of Grudges' "90" under the lock read as 85, so the same item was saved twice, once per reader).
- `js/vision/hub.js`: `ctx.ocr(…, { lines: true })` keeps one line per row of text.
- `gear.html`: the hint tells to use the Full format and to click one item of each set once.
- `tests/e2e/live-gearscan-overlay.e2e.js`: the overlay's card checked while the item is on screen.
- Docs: HANDOFF (reader, events, storage key, overlay layer), ROADMAP 0p (the #76 entry called it 0o, a number
  already used), CLAUDE.md test list.

**Tested**
- `npm test` 193 (new `tests/geargrid.test.js`: icons, stat from icon + number, level, rows, badges).
- New `tests/e2e/gear-grid.e2e.js` on the owner's pictures (no player names on these screens), checked against what
  the tiles show (read by eye): +15 weapons 16/16 tiles exactly right (main, 4 substats each), 14 worn + 2 not,
  levels 88/90 from the attack, Riposte from its badge; +0..+15 weapons 16/16 exactly right (+6, +9, +15, flat health
  substats 184 / 170), the selected tile found, Weakening on 5 tiles; Standard, Equipment Score and the filter menu
  read nothing (labels taken off); every item saved once; with the built-in badges removed, clicking the Bow of Agony
  teaches the Weakening badge and the next read finds it on 5 tiles. About 4 s per screen.
- Browser suite 47/47 clean. Differences from #74: `gear-panel` also reads the Full picture's grid (more items saved) and
  the Palace Maid helmet is level 88 (from its health); `live-gearscan-overlay` now checks the card while the item is
  shown and that it is taken off on the other screen (it printed the card's text after that screen before).
- Desktop (packaged Linux build, the new files inside): watcher, overlay-test, popout, update-check clean.
- **Not tested:** slots other than weapons in the Full format (no picture yet; same icons and positions expected),
  other window sizes, scrolling on the owner's PC.

**Open / unverified**
- Sets other than the five above show "-" until one item of the set is clicked once.
- Heroic items at +12 or more (4 substats) count as Epic (a little off in the "rolls left" maths).
- Worn items get no verdict (which hero wears them is not on the screen).

---

## 2026-11-18 · #76 · Gear: the inventory's display formats checked · this commit (previous: `4ebca4d`)

**Asked for:** the owner showed the inventory's display formats ("I can also sort by equipment score or full"):
Equipment Score (a score under each item), Full (main stat + substats next to each item) and the filter menu.

**Findings:** the item details panel on the right is the same in every format, so the #74 reader reads the selected
item in each (Bow of Agony, exact). With the filter menu open the panel is half covered: "Not an item's details
panel", nothing read (right: half the numbers are hidden). The Full format could let a reader take 16 items per
screen without clicking: added to the roadmap (0o), not built.

**Changed:** fixtures `gear-view-score-wide.jpg`, `gear-view-menu-wide.jpg`, `gear-view-full-wide.jpg` (no names on
these screens); `tests/e2e/gear-panel.e2e.js` checks them; `docs/ROADMAP.md` 0o. No app code.

**Tested:** `tests/e2e/gear-panel.e2e.js`: Equipment Score and Full formats read the weapon; the menu reads nothing
and takes the verdict off the game; errors none.

---

## 2026-11-18 · #75 · Gear: the boots, necklace and ring pictures added to the gear test · this commit (previous: `c0880eb`)

**Asked for:** the owner sent the three item pictures that were missing at #74 (boots +7, necklace, ring).

**Findings:** all three read exactly with the #74 positions, nothing changed: "Otherworldly Epic Boots +7 · Defense
29% · Attack 14%, Crit Chance 10%, Speed 2, Crit Damage 7% · Weakening", the necklace (Crit Chance 11% main, Speed 2)
and "Epic Ring · Defense 12% · Health 8%, Effectiveness 4%, Attack 43, Crit Chance 5% · Fervor". So every slot is
now checked on a real picture.

**Changed:** fixtures `gear-boots-wide.jpg`, `gear-necklace-wide.jpg`, `gear-ring-wide.jpg` (no names on these
screens) and `tests/e2e/gear-panel.e2e.js` reads seven items. No app code.

**Tested:** `tests/e2e/gear-panel.e2e.js`: 7/7 items exact, 7 saved, errors none.

---

## 2026-11-18 · #74 · Gear: the item panel read with nothing to draw; a verdict and whom it suits on the game · commit `c0880eb` (previous: `3c347bb`)

**Asked for:** "for the gear section make a real-time gear analyser if its worth keeping/upgrading or for what unit
its good for" (then eight pictures: inventory items, a hero's helmet, the Substat Modification screen).

**Findings**
- The gear reader (since #21) only ran after boxes were drawn on the Gear page AND the item screen was taught; on the
  owner's PC it never ran ("gear-item: no boxes").
- On the owner's 2000×1070 pictures the item details panel has the same layout for every item (weapon, heroic helmet,
  equipped helmet, armor): slot line in the rarity's colour (red Epic, purple Heroic; "Otherworldly / Epic Armor" on two
  lines), item level and the "+6" badge on the picture, the main stat, up to four substats, the yellow "Equipment Score"
  line and the set. Measured once; the boxes fit all four pictures.
- The plain grey crop loses the red / purple slot line and the white "+6" on the orange badge ("Hheapon", "RK ]"), and
  a one-digit value ("Speed 3") vanished from the line.
- `parseSet("Immunity Set")` said Unity: "immunity set" contains "unity set".

**Changed**
- `js/layouts.js`: built-in `gear*` regions (slot line, level, badge, main stat, 4 substats, score, set), pinned to the
  right edge (centred tried as well).
- `js/vision/readers/gear-item.js`: works without drawn boxes (drawn boxes still win). Recognises the panel by the
  yellow "Equipment Score" words plus the text reader finding them there (no taught screen). Reads the slot line with a
  colour mask (any bright coloured text), the badge with a white mask and digits only (no badge = +0), the level with a
  cream mask; a stat line whose value is lost is read again as name + digits. Publishes `gear:gone` when the panel
  closes. With your own boxes (no score check) it reads the main stat first and stops there when it isn't a stat, so
  other screens cost one text read. Test hook `E7GearItem._raw()`.
- `js/vision/hub.js`: `ctx.ocr(canvas, { psm, chars })` (page mode, only these characters; reset for every other job).
- `js/vision/consumers/gear.js`: the verdict card goes on the LEFT of the panel (it is at the right edge), with a
  coloured dot (keep / reforge green, enhance yellow, extract / sell red) and "Upgrade for <hero> (+x), <hero> (+y)",
  else "Fits <hero> best (not an upgrade)", else "Import gear.txt … to see whom it suits". An item read before shows its
  verdict again (it is not saved twice); the item on screen is judged even when screen items are off for the sorter.
  `gear:gone` takes the card off the game.
- `js/statparse.js`: sets matched by whole words first (Immunity no longer Unity).
- `gear.html` / `js/gear-scan.js`: the "This is the item screen" button is gone; "Set boxes" and "Reset game area"
  moved under "Items not read?"; the status says "positions built in" or "your own boxes".

**Tested**
- `npm test` 188 (set / slot / rank / a whole item from the owner's weapon readings added).
- New `tests/e2e/gear-panel.e2e.js` on the owner's pictures (no names on these screens): weapon "Epic Weapon +6 ·
  Weakening · Attack 220 · Attack 6%, Speed 4, Effect Resistance 16%, Crit Damage 13%", heroic helmet (3 substats,
  Resist), equipped helmet (+15, Immunity, Speed 17), armor (Otherworldly Epic, Speed 3) all exact; the same weapon cut
  to 16:9 the same; the Substat Modification screen reads nothing; four items saved and four verdicts on the overlay;
  with a gear.txt roster the helmet shows "Upgrade for Lilias (+46.7), Tamarinne (+45.3)". The old drawn-boxes test
  (`live-gearscan-overlay`) still passes.
- Browser suite 46/46 clean (the others print the same as at #73; `live-gearscan-overlay` now says "Not an item's
  details panel" on the other screen and "Fits Lilias best" instead of "Not an upgrade for anyone"). Desktop (packaged
  Linux build): watcher, overlay-test, popout, update-check clean.
- **Not tested:** other window sizes on the owner's PC, the necklace / ring / boots pictures (not received as files),
  the shop and drop screens, the enhance screen.

**Open / unverified**
- The level under the lock icon (88) reads wrong and falls back to 85 (only the reforge maths use it).
- Whom it suits needs the owner's heroes (gear.txt); the screen cannot tell who wears the item.

---

## 2026-11-18 · #73 · Clickable markers on the game: hover a Guild War defender for what is known, fix the name in place · this commit (previous: `0230f1d`)

**Asked for:** "maybe the overlay some parts should be clickable or something where if you hover over it you load
those stats, because currently in guild war it takes a while to find and fix a player's name" (with a picture of the
"Seen in game" card next to the game: a row "(not read)", alternatives far to the right).

**Findings**
- The overlay window let every click through (`setIgnoreMouseEvents(true)`) and could not take the keyboard
  (`focusable: false`): nothing on it could be used. Only unsure names got a mark ("? tap: name not read").
- Electron can pass the pointer's moves to a click-through window (`forward: true`, Windows / macOS), so the overlay
  can see when the pointer is on one of its own elements and take the mouse only then.

**Changed**
- `overlay.html`: a new item kind `pin` (a round marker; "?" on an unsure name, else the verdict's colour). Hovering
  it opens a small card: the name, how sure it is / beaten / keep, the saved defense per team with your verdict, the
  other spellings as buttons, and a box to type the name (Enter). The choice goes back on the overlay channel
  (`{ action: 'pick', layer, id, key, value }`); the card says "✓ saved" and closes. The overlay is not redrawn while
  a name is being typed.
- `desktop/main.js` + `desktop/preload.js`: the overlay forwards the pointer's moves and takes the mouse only while it
  is on a marker or its card (`E7Desktop.overlayMouse`), and the keyboard only while a name is typed
  (`E7Desktop.overlayFocus`, `setFocusable`); only the overlay page itself may switch these. The game never gets
  input from the app: these clicks land on the app's own window.
- `js/guild-watch.js`: a marker on EVERY defender of the map read from the game (`fortMarks`, `pinLines`); a pick
  from the game renames that defender exactly like the "Seen in game" card (the record keeps everything logged on
  it; the earlier reading becomes an "other spelling"), and is saved. A marker of a map shown before is ignored.

**Tested**
- `npm test` 188.
- `tests/e2e/gw-overlay.e2e.js` (+ markers): a map with a sure and an unsure name → two markers on the overlay ("?"
  yellow on the unsure one); its card lists the two other spellings and a box; clicking "Rival8" → the Guild War
  page's row and the war plan say "Rival8" (the same record renamed, "Rlval8" gone) and "changed on the game, and
  saved"; the card closes; typing "Rival7b" + Enter on the other marker → renamed.
- Browser suite 45/45 clean (the overlay and Guild War tests print the same as at #72). Desktop (packaged Linux build): watcher, overlay-test, popout, update-check clean.
- **Not tested:** hovering on Windows (pointer moves are not forwarded to click-through windows on Linux, so the
  mouse switching was only checked for errors here); typing on the game with the game in front.

**Open:** the same markers for the RTA overlay (e.g. hover a suggestion for all its reasons) if the owner wants them.

---

## 2026-11-18 · #72 · Guild War in the snow: the player's page kept "disappearing" (card gone, 2 of 6 heroes); the overlay switch says ON / OFF · this commit (previous: `32f2372`)

**Asked for**
- "couldn't read some units and guild war overlay not visible" (a player's page in the game, the Seen-in-game card,
  a diagnostic report: "Defense: 2/6 heroes recognised")
- "when toggling between show overlay and hide overlay it should say what it's on"
- "maybe the overlay some parts should be clickable … hover over it you load those stats, because currently in guild
  war it takes a while to find and fix a player's name" (next: docs/ROADMAP.md 0o)

**Findings**
- The page is recognised by a strip of the name panel in one flat slate colour (#62). Snow drifts over this page:
  a few flakes on the strip and it was "not the page": the name reader said "page left" (seen in the report right
  after reading the name), which **clears the card on the game**, and the defense reader waited.
- Measured on every page and screen picture (41): player pages have 98–100 % of the strip in the slate colour, every
  other screen at most 35 %.
- On the owner's still picture of the same page the icons read 5 of 6; snowflakes over the icons lower the scores.
- Browser test of the overlay card: it reaches the overlay and stays (the page repeats it every 5 s).

**Changed**
- `E7GWResult.pageAt`: the page when ≥ 70 % of the strip is in the slate colour (was: all of it flat).
- `guild-name.js`: "page left" only after three looks in a row without the page.
- `guild-defense.js`: the icons are read from the darker of this look and the one before (snowflakes are bright and
  move), on the left part of the picture (`cleanSource`, `E7GWMap.darkerOfTwo`).
- `desktop/main.js`: Overlay menu "Overlay is ON: click to hide it" / "Overlay is OFF: click to show it"; switching
  (also Ctrl+Shift+O) shows a short Windows notice, and turning it on shows the overlay's ✓ badge.

**Tested**
- `npm test` 188 (the page test + snowflakes on a fifth of the strip = still the page; half of it = not).
- New `tests/e2e/gw-overlay.e2e.js`: the card for a player read on their page reaches the overlay, is still there
  16 s later, and goes when the page is left; then the owner's page (all names replaced) with two different sets of
  random snowflakes shown in turn: **never "left", name read every time, 5/6 heroes**. The same test on the code
  before this change: the page was not recognised at all (no name, no heroes, no card).
- Browser suite 45/45 clean (every Guild War test prints the same as at #71). Desktop (packaged Linux build): watcher, overlay-test, popout, update-check clean.
- **Not tested:** on the owner's PC; the Windows notice (Linux build).

**Open:** Arbiter Vildred and Vildred have nearly the same face (lead 0.04): stays "not sure" until named once.

---

## 2026-11-18 · #71 · A new module: Arena (opponents' defenses, every fight logged by itself, your record per defense) · this commit (previous: `07661b9`)

**Asked for:** "can we add a section for arena too" (five pictures: the Opponents list twice, the team set-up, a battle,
VICTORY). Also, during this change: "for the gear section make a real-time gear analyser if it's worth
keeping/upgrading or for what unit it's good for" (next; pictures asked for, task in docs/ROADMAP.md 0m).

**Findings** (measured on the owner's 2000×1070 screens)
- Opponents list: three rows 190 px apart, centred; each with the name, "5,036 pts." and four round defense icons
  (class top left, level top right, like the Guild War icons). The three magnifier buttons on the right look the
  same (correlation 0.99–1.00, dark): a cheap test for this screen that nothing else passes.
- Team set-up: a big flame-coloured VS in the middle; the opponent's name and points bright at the bottom right.
- Result: "VICTORY" / "DEFEAT", "Victory Points", the points and the change with a green / red arrow, your four
  heroes as portraits on the left (a heart covers each one's top), the green Confirm button. An RTA victory has the
  same button at the same place but not the words "Victory Points".
- The opponent's name on the result screen is faded; on the set-up screen it is bright, so the fight takes it from there.

**Changed**
- `arena.html` + `js/arena-app.js` (new page): opponents now (each defense with your record against it, the team
  that beat it, "best chance"), a summary (fights, last 7 days, the defense heroes you lose to most), every fight
  (delete with ✕). Home card, app-bar link on every page, desktop app's file list.
- `js/arena.js` (new, pure): points, change, result words, `defenseKey`, `addFight` (the same result twice within 2
  minutes is one fight), `record`, `heroRecord`, `advise`.
- `js/vision/readers/arena.js` (new): `arena-opponents` → `arena:opponents`, `arena-prep` → `arena:prep`,
  `arena-result` → `arena:result`; positions in `js/layouts.js` (`arena*`).
- `js/arena-log.js` (new, loaded with the game watcher): keeps `localStorage['e7-arena']` (opponents now, defenses
  by name, the fight being prepared, fights), so fights are logged with the Arena page closed.

**Tested**
- `npm test` 188 (+2: `tests/arena.test.js`).
- New `tests/e2e/arena.e2e.js` on the owner's screens (every player name replaced by a made-up one): opponents 3/3
  with points and 12 defense heroes (23 of 24 sure on the two lists); set-up → "RivalOne, 5036"; VICTORY → logged
  "RivalOne: win 5017 (+10)" with their defense and your heroes; the battle screen and an RTA victory log nothing;
  the page shows "1–0 against this defense, won with …", the home card counts the fight.
- Browser suite 44/44 clean (other tests print the same as at #70, the home page now lists Arena). Desktop (packaged Linux build): watcher, popout clean; arena.html is in the packaged app.
- **Not tested:** on the owner's PC; a DEFEAT screen (the red arrow); other window sizes.

**Open**
- Your heroes on the result screen: 2 of 4 recognised (Saria 0.87, Amid 0.93; Hecate and Pirate Captain Flan just
  under the bar, shown as "?").
- Names with "_" can lose it ("Rival_Two" read as "Rival").

---

## 2026-11-18 · #70 · The opponent's profile art: remembered with their name, names them before the draft, kept in a gallery · this commit (previous: `e6bcd53`)

**Asked for**
- "Profile art should be stored to figure out players in rta"
- "i also want to be able to copy that art if possible / make a system so that the engine can also draw profile art
  based on other people's art or a reference" → then: "just the gallery for now. Drawing new profile art: not inside
  the game. we can make it outside the game then, with the same method and limitations as the one in game, so anybody
  who wants to use it has to do it by hand or by tracing it" (put on the roadmap, 0l).

**Findings**
- The versus screen shows the opponent's card art at once; their name only shows in the battle ("Unknown Opponent"
  during the draft).
- A 12×18 colour fingerprint of the card's art, measured on the owner's versus screens: the same art in three matches
  (one an older, smaller screenshot) 0.99–1.00; different players' art at most 0.26. Same-art threshold 0.93.

**Changed**
- `js/artprint.js` (new, pure): card boxes (centred screen, units of the height), fingerprint, `remember` (one entry
  per art, every name counted), `lookup`, `entryFor`.
- `js/artstore.js` (new): the pictures in IndexedDB `e7-rta-arts` (`pics`).
- `js/vision/readers/rta-art.js` (new): on the versus screen the opponent's art is read (the same twice), looked up
  → `rta:art { names, sim }`; when the battle bar (`rta:battle`) gives the name, the art is remembered with it
  (`localStorage['e7-rta-arts']`, newest 400) and its picture kept (full size, JPEG).
- `js/auto.js` `onWatcherArt`: one name clearly with this art → the opponent is named before the draft
  (`App.setOpponent(name, { from: 'profile art' })`, so the official record lookup can start), with a status line;
  several names → listed. The battle bar's name replaces a guess (`draft.opponentFrom`); a name you type is not a
  guess.
- RTA → History: "Profile art seen" (folded): every art with its names and a "Save picture" button.

**Tested**
- `npm test` 186 (+2: `tests/artprint.test.js`).
- New `tests/e2e/rta-art.e2e.js` on the owner's versus screens: art read → remembered with the battle's name (picture
  450×675) → the next match with the same art names "Rival_77" before the draft → the battle's "Rival_78" replaces the
  guess → another art "not seen before" → the gallery shows the picture with both names and a Save button.
- Browser suite 43/43 clean (the other RTA, overlay and Guild War tests print the same as at #69).
- **Not tested:** on the owner's PC; versus screens at other window sizes than 2000×1070 / 1340×754; how many players
  share popular arts (the guess is labelled as one).

---

## 2026-11-18 · #69 · The CR bar read by itself at the start of every arena battle → the opponent's speeds · this commit (previous: `14c3d2b`)

**Asked for:** "also scouting for cr bar and artifact doesn't seem to work". Also: "where is all the profile art and
player names being stored for now" (answered in the reply; storage is in docs/HANDOFF.md §4).

**Findings**
- **CR bar:** the only reader was the old one on the RTA page (`js/auto.js` `readCR`): it needs a box the user draws
  (the owner's report: "cr=missing"; their own box is around the EXPANDED list, where a position means nothing), it
  matched heroes with the old 16×16 colour features against the official icons, and it read "top = 100 %" for a
  vertical bar, while this game's bar has 100 % at the BOTTOM. It never ran usefully.
- The owner's pictures of #63 hold two of the SAME moment of a battle: the normal bar, and the expanded list with the
  game's own numbers (Peira 16 %, Tywin 34 %, Jenua 50 %, Politis 74 %). Their portraits sit at y = 318, 432, 540, 693
  of 1070: a straight line (6.5 px per %), 0 % at 209, 100 % at 859. The hero acting now is not on the bar.
- The speeds come from the CR at the START of a battle, measured against your own heroes' speeds
  (`RTALogic.speedsFromCR`). The owner's report: gear.txt gives a full build for only one hero, so even a perfect
  reading would give no speeds until their heroes' speeds are known.
- **Artifacts:** never read from the game; the scouting table's artifact column is typed by hand. Needs a picture of
  where the game shows an opponent's artifact.

**Changed**
- `js/draftscreen.js`: `CR_BAR` (the bar's place, units of the picture's height, pinned left), `crFromY`,
  `barPeaks` (each hero's best place; one hero per place; score ≥ 0.64 and lead ≥ 0.08).
- `js/vision/readers/rta-cr.js` (new): after an arena draft, for 25 s after the battle's "VS" bar first shows, the
  left column is compared with the ten drafted heroes (the game's round icons); the same answer twice → `rta:cr
  { readings: [{ code, side, cr, score }] }`, once per match. No box to draw.
- `js/auto.js` `onWatcherCR`: CR → speeds → scouting (`method: 'cr-read'`, shown under the enemy picks, in the mini
  window and on the overlay). Without a known speed for any of YOUR heroes on the bar it says so and how to fix it
  (gear.txt with builds, or typing your speeds on the Data tab).

**Tested**
- `npm test` 184 (+1: the four heights against the game's numbers; one hero per place).
- New `tests/e2e/rta-cr.e2e.js` on the owner's battle picture (names and guilds hidden): **Peira 16.7, Tywin 34.3,
  Jenua 50.9, Politis 74.4 %** (the game: 16, 34, 50, 74); without your speeds the status says why; with Tywin typed
  at 200 their speeds come out (Peira ~97, Jenua ~297, Politis ~434: this picture is mid-battle, so the numbers only
  show the sums work); the same picture with no arena draft before it reads nothing.
- Browser suite 42/42 clean (the other RTA, overlay and Guild War tests print the same as at #67).
- **Not tested:** a picture of the very first moment of a battle (the bar with all eight heroes); on the owner's PC.

**Open:** artifacts (picture wanted); the hero acting first (100 %, the big picture bottom left) could be read by
its name to give one more yardstick.

---

## 2026-11-18 · #68 · A small RTA mini window that fits its content; screenshots packed into one file for Claude · this commit (previous: `3db1a26`)

**Asked for** (with a report and pictures of a match on 0.1.52):
- "make a smaller rta mini since it blocks view" (picture: the mini window over the game, 380×620, mostly empty)
- "i can't send more than 5 images here and i can't send anything over 30mb so sending logs to you is not easy"

**Findings**
- The report shows #67 working on the owner's PC: pre-bans 2 + 2, picks 5 + 5 (most cards 0.78–0.99), both bans,
  the opponent's name from the battle bar; the mini window showed the complete draft.
- The mini window opened at 380×620 with the app's menu bar, a row of "?" (enemy speeds not known yet), two lines of
  reasons per suggestion and a "Read CR" button (the turn order is read by itself).
- A page cannot resize its own window in the desktop app (`resizeTo` is ignored there).
- Collected screenshots are full-size PNGs (3–5 MB each): six of them already pass the 30 MB a message may carry.

**Changed**
- RTA mini (`js/pip.js`, `css/styles.css`, `desktop/main.js`): opens at 270 wide, no menu bar, text a step smaller
  than the main window; the app keeps its height to what it shows (checked every 0.7 s, `setContentSize`), and keeps
  where you put it and the width you give it (`config.miniBounds`). Content: the reason only under the first
  suggestion (all reasons on hover), enemy speeds only when known, buttons Undo (+ Win / Loss once the draft is
  complete); "Read CR" removed. The Guild War mini window keeps its size.
- Developer → "Pack the newest screenshots into one file for Claude (on the Desktop)" (`desktop/pack.js`, new): the
  newest collected screenshots of the last three days, as JPEG 1600 px wide with their notes, in ONE zip of at most
  ~25 MB (a plain zip Windows opens by itself), shown in its folder. Nothing is sent anywhere.

**Tested**
- `npm test` 183 (+2: `tests/pack.test.js`: CRC, the zip opened by Python's zip reader, newest first, the size
  limit, no pictures).
- Desktop (packaged Linux build): `popout` (+ the RTA mini's size and menu: 270×210, no menu bar; the Guild War one
  380×620 as before), `watcher`, `overlay-test`, `rta-follow`, `update-check` clean. `rta-auto-full`: same output as
  before except the suggestions' second reason (intended).
- **Not tested:** the pack menu item inside the packaged app (it opens a dialog; the packing itself is unit-tested);
  on Windows.

**Open:** "scouting for CR bar and artifact doesn't seem to work" (asked during this change): next entry.

---

## 2026-11-18 · #67 · The game window's title bar was read as part of the game: every RTA card ~2 % too high · this commit (previous: `0cdfb9f`)

**Asked for:** the owner sent four pictures of a match (versus, pre-ban window, BAN twice), the app's notes for each
and a diagnostic report (app 0.1.51): the draft was still read badly.

**Findings**
- The new report's watcher lines (added in #65) showed why: on the BAN screen the cards read at **0.51–0.72**
  (right cards 0.79–0.98), only 2 + 1 of them sure.
- The pictures show the Windows title bar ("Epic Seven", – □ ×) above the game: the game window is maximised but
  not borderless now (2560×1392 with the bar; 2560×1369 without it before). `js/frame.js` finds and cuts title bars,
  but here **4 black rows sit above the bar**, the search stopped at the first one, and nothing was cut. The window
  is wider than 16:9, so the 16:9 fallback cut nothing either. Every position was ~25 px of 1088 too high.
- The same picture with the bar cut by hand: **10 of 10 cards sure** (0.97–0.98 for most).
- The pre-ban window ("Selected Heroes") is recognised (0.91); its two heroes read right but just under the sure bar
  (Lisette 0.83, Lady of the Scales 0.77). They still come from the draft's own pre-ban row afterwards. Left as is.

**Changed**
- `js/frame.js` `detect`: up to ~1 % of black rows at the top are skipped when a title bar follows them; black rows
  without a bar after them are still the game's own band and stay. This is the one place that tells every reader
  and the overlay where the game is inside the window (`js/game-area.js` `windowFrame`).
- `rta-draft.js`: test / report hook `_popupScore` (how well the pre-ban window's title matches).

**Tested**
- `npm test` 181 (+1: black rows above a title bar; black rows without one are kept).
- All 92 screenshots in the repository and the session: only the owner's four new pictures are cut differently
  (25 rows of 1088); every older one exactly as before.
- `tests/e2e/rta-match.e2e.js` + the owner's BAN screen WITH its title bar (owner's name and guild blacked out): the
  bar found from the pixels, **mine 5/5, theirs 5/5**.
- Browser suite 41/41 clean (other results the same as at #66 apart from clock times). Desktop (packaged Linux build): watcher, overlay-test, rta-follow, popout clean.
- **Not tested:** on the owner's PC.

---

## 2026-11-17 · #66 · RTA: picks the watcher read now always reach the RTA page (an unread first card hid them all) · this commit (previous: `b9e98cb`)

**Asked for:** "for the rta i don't see any of the characters picked show up in app or any recommendations anywhere
so what is the point". Also two phone pictures of the Guild War end (DEFEAT with both guilds, and the "War Result"
window: guild names, levels, servers, Havoc 3,400 vs 4,740, attack and defense record, rewards).

**Findings**
- In the owner's report of #65 the watcher HAD read heroes (mine on cards 2, 4, 5; theirs on card 5), but the RTA
  page's draft stayed empty ("board: picks 0+0", "current draft: 0 actions"). Cause: `E7Draft.toBoard` handed over
  only the heroes BEFORE the first card it had not read, and the draft is rebuilt in pick order. Their first card
  unread → none of their heroes; my first card unread → none of mine. With an empty draft the app had nothing to
  suggest from beyond the first pre-ban, and the overlay card sat on the pre-ban box. One missed card (here caused by
  the wrong-place effect fixed in #65) emptied the whole page.

**Changed**
- `js/draftscreen.js` `toBoard`: a card not read before a card that was read becomes an unknown hero
  (`?unseen-…`, the placeholder unseen pre-bans already use); cards after the last read one are not there yet.
  `js/logic.js` already replays such placeholders (they take their step, `draftView` leaves them out).
- `js/app.js`: the Draft tab's boxes show every place in order, an unread one as "?" ("The app could not read this
  card"), so read heroes stay on their own box and the next box is right.
- `js/auto.js`: the overlay's suggestion card and the enemy speed labels count places the same way; a draft with an
  unknown pick is never recorded as a complete match (it would save half teams): it goes the way of #65 (the official
  record import brings the whole match).
- Guild War end screens: not read yet: the pictures are from the phone, whose window shape differs from the PC game;
  asked for the same two screens from the PC (DEVLOG Open).

**Tested**
- `npm test` 180 (the `toBoard` test: cards read at 2, 4, 5 and only at 5 → the draft has those heroes and is at
  the bans).
- In the browser: a watcher draft with my card 1 and their card 1 unread → Draft tab "? · Kayron" and "? · Zio",
  "Your pick (1 left)", three suggestions listed.
- Browser suite 41/41 clean (the RTA, overlay, face and Guild War tests print the same as at #65).
- **Not tested:** on the owner's PC.

**Open**
- Guild War end screens (DEFEAT + "War Result"): read them on the PC to close the war with its result and the final
  Havoc of both guilds. Needs the two screens as the PC shows them.

---

## 2026-11-17 · #65 · RTA on the owner's PC: one wrong "sure" card blinded a whole side; a played match filed as "ended early"; the battle bar read too early · this commit (previous: `5edebbb`)

**Asked for:** the owner sent three pictures of their own turn while hovering a hero (before Confirm) and a
diagnostic report of a match played with #63 (app 0.1.49).

**Findings**
- On the three pictures the hover rule works: the hovered hero is "held", the card turns solid blue (lock band
  0.47–0.54) once confirmed, and only then is it a pick. Also right at the small window size (693 high).
- **The live match** read 3 of my 5 heroes and **1 of theirs**, no pre-bans. The one enemy hero read was
  `c2128` (Bystander Hwayoung) on the LAST card, and the same false hero appeared on the owner's third picture,
  where that card is empty: on a window that is not exactly 16:9 the reader tries several places for the cards and
  KEEPS the first that gives a sure answer; an empty card read at the wrong place passed the weak rule of the
  wide-portrait matcher (0.62, kept for greyed-out cards), fixed the enemy side at the wrong place, and the other
  four enemy cards could never be read again in that match.
- That half-read match then reached the result screen and was filed as **"ended before the draft was finished"**,
  although it was played (the watcher had seen the final ban and the formation screen).
- The battle bar gave two wrong names and no server or guild: it was read one second after the draft, while the bar
  was still fading in.
- The report's "This match" section showed an old match (it follows the old slot reader, not the watcher).

**Changed**
- `js/vision/readers/rta-draft.js`: only a strong read (score ≥ 0.80; right cards score 0.79–0.98) fixes where a
  side's cards are. An EMPTY card is never a hero: `E7Draft.isEmptyLook` (flat and colourless; measured on the
  owner's screens: empty 8–14 spread / 0–14 colour, the empty "Ban Protection" placeholder 25–26 / 0–9, an empty card
  seen off its place 23 / 7; cards with a hero: faded hovered 31 / 13, banned 18–20 / 30–64, the rest higher).
  `cardLook` now also gives `spread` and `sat`.
- The `rta:draft` event carries `seen` (what each card looked like at its last read: hero + score, "empty", "-");
  the RTA page logs it at the final ban and the formation screen, so a report shows why a card was not taken.
- `js/auto.js`: a match whose draft reached the final ban or formation is a PLAYED match. If its draft was only
  partly read, it is no longer filed as an early end and not recorded half empty: the draft is cleared and the
  status says the whole match comes from the official record site's import (on for the owner), or to record it with
  Win / Loss when that import is off.
- `js/vision/readers/rta-battle.js`: names count only when a server ("Global" …) is read on both sides (the bar is
  fully shown); up to 12 looks per match.

**Tested**
- `npm test` 180 (the empty / banned / faded card rules added to the card-look test).
- `tests/e2e/rta-match.e2e.js`: + the owner's three "my turn" pictures (owner's name and guild blacked out): the
  hovered hero is held, not a pick, in all three; the empty enemy card is no longer a hero (theirs 4, was 5 with
  the false one); the whole match of #63 reads as before (pre-bans 4/4, 10/10, both bans).
- `tests/e2e/rta-walkover.e2e.js`: + a played match with 3 + 1 heroes read: no walkover, no half-empty match, draft
  cleared.
- `tests/e2e/rta-draft.e2e.js`: the BAN screen 10/10, also as a 2000-wide window and from the cache (unchanged).
- Browser suite 41/41 clean (the other RTA, face and Guild War tests print the same as at #63).
- **Not tested:** on the owner's PC; why my own first and third cards were missed in the live match (no picture of
  it; possibly the same wrong-place effect on my side, which the strong-read rule also covers).

**Open:** the report's "This match" section should show the watcher's cards instead of the old reader's.

---

## 2026-11-17 · #64 · RTA: "hovered", not "clicked" · this commit (previous: `b68dedb`)

**Asked for:** the owner corrected the request at the end of #63: "you can't actually click any here, it's whatever
hero ... on the right side get picked once you hover over it and press confirm".

**Findings:** the draft tracker already works that way: the hero hovered in the list is shown on my card and kept
as `held` (not a pick) until the card turns solid blue after Confirm (`lockScore`), or until my turn ends (then it was
the pick). Only the wording said "clicked".

**Changed:** comments in `js/draftscreen.js`; the wanted picture in `docs/HANDOFF.md` and `docs/ROADMAP.md` ("a hero
hovered, shown on my card, before Confirm"). No behaviour change.

**Tested:** `npm test` (comments only).

**Open:** a picture of my own turn with a hovered hero, to check the blue-band rule on the owner's window size.

---

## 2026-11-17 · #63 · RTA: the whole draft read on the owner's real match (pre-bans, picks, both bans), the opponent's name from the battle, matches against a guildmate kept "for fun" · this commit (previous: `23b51d1`)

**Asked for** (twelve real pictures of one whole arena match, 2560×1369 window, with the app's own note for each:
lobby, versus, pre-ban window empty and with two heroes, picking, BAN, formation, battle ×3, DEFEAT, pause menu):
- the pictures of a real draft that #61 / #62 asked for
- "use the deepseek api to help"
- "some matches are done for fun and the losses don't mean anything like the one where i banned fern and stark,
  because i actually ended up playing against my guildmate"

**Findings** (the reader run on the owner's pictures as files)
- **Picks were fine**: 7 of 7 while picking, 9 of 10 on the BAN screen (the tenth is darkened there: it is the
  card the owner had clicked to ban), all ten on the formation screen.
- **Pre-bans: never read, for two reasons.**
  1. The box was too big: E7DaT's radius (0.0235 of the width) is a loose box; the face matcher expects the gold
     ring's own box (measured 36 px of 1902 = 0.0187). With the right box Stark scored 0.95 instead of 0.82.
  2. **The official site's round icons are old artwork** for many heroes. Compared one by one with the game's own
     icon files (community asset repository, the same one the wide portraits come from): **195 of 367 differ**
     (similarity under 0.97; Fern, Lisette, Rhianna and Luciella among them). On 51 real icons (the pre-ban row, the
     pre-ban window's grid and its "recently selected" column): official icons 10 sure, the game's icons **36 sure**.
     This also explains the uneven Guild War icon reading.
- **The bans** were never read: the formation screen shows both as darkened cards stamped BANNED; on the BAN
  screen the darkened card is only the one being chosen.
- **The opponent's name is hidden during the draft** ("Unknown Opponent"); the battle's top bar shows both names,
  servers and guilds. On the owner's match both sides showed the same guild: a guildmate.
- The hero pictures were downloaded only when the first draft appeared ("loading hero pictures 0/458" in the
  owner's notes on the pre-ban screen).
- **DeepSeek** (the owner's API key in this cloud session): its vision model was given 20 name strips cut from four
  real fortress maps (only the small picture of one name, nothing else). It read **18 exactly**, including the
  kanji and kana names; it missed a repeated katakana letter (5 モ read as 6) and dropped one コ. About 260 tokens
  per name (≈ $0.00005), 1–2 s each. Not built into the app in this change (see Open).

**Changed**
- **Round icons from the game's own files** (`js/vision/icons.js`, new, `E7Icons`): one loader for every reader
  (RTA pre-bans, Guild War defense, result and Offense Team screens): per hero the game's icon from the community
  repository (`{code}_s.png`, source label `game icon`), the official one only where the repository has none, plus
  the 67 skin icons (Guild War shows the skin a player wears; the pre-ban row never does). Kept between app starts
  (IndexedDB `e7-templates`, key `icons`). `js/roster.js` `GAME_ICON_URL`; `tools/update-wide-list.py` now also lists
  the round icons (`icons`, `iconSkins` in `js/sources/wide-portraits.js`, listing of 2026-11-16).
- **Pre-bans** (`js/layouts.js` `PB`, `js/draftscreen.js` `PREBAN`): radius 0.0187. **My two pre-bans are read
  already in the pre-ban window** ("Selected Heroes (2/2)", `myPrebanPick1/2`): each look replaces the last (the
  choice can change until the time is up); the draft's own row wins once it is read.
- **Both bans** (`E7Draft.cardLook`, `isBannedLook`, tracker `bans`): on the formation screen a card with no bright
  pixels, ≥ 45 % dark ones and a mean under 65 is banned (measured: banned 0.00 bright / 57 % dark / 45–49; normal
  17–60 % bright; faded "cannot be banned" 1–8 % bright but 2–3 % dark). Exactly one per side, its hero known, not
  the third pick, twice in a row. `toBoard` gives them as postbans; the RTA page puts them into the draft
  (`js/auto.js` `applyBoard`), so a match is complete with no click.
- **The battle's top bar** (`js/vision/readers/rta-battle.js`, new; `E7Draft.vsFlame`, `battleLine`, `sameGuild`;
  `js/layouts.js` `rtaBat*`): for 8 minutes after an arena draft, when the flame-coloured "VS" is there, both names
  and guilds are read once per match → `rta:battle`. The opponent's name goes into the draft (`App.setOpponent`).
  Guild War battles have the same bar: without an arena draft just before, nothing is read.
- **Matches for fun** (`js/app.js`): a match against a player of my own guild is marked `fun` by itself ("Played
  for fun (same guild as you: …)" on the Draft tab, with "Count it after all"). A fun match is recorded and listed
  in History (greyed, "for fun · not counted") but left out of every statistic and of what the app learns
  (`derive` filters it like a switched-off source). Any match can be marked or unmarked with its "For fun" / "Count
  it" button in History; a card counts them.
- The hero pictures are fetched 3 s after the desktop app's watcher starts, not when the first draft appears.

**Bugs found and fixed while doing it**
- With the skin icons in the list a skin of another hero came second to Monarch of the Sword Iseria (lead just
  under the bar), and a sure hero became unsure. Icons are now compared without skins first; skins only when that
  gives no sure answer.
- The unit test of `toBoard` expected empty postbans as `{}` (now `{ me: [], opp: [] }`).

**Tested**
- `npm test` **180** (+3: pre-bans from the pre-ban window and bans from darkened cards in the tracker; the
  banned-card look; the battle bar's lines, guild comparison and the "VS" colour).
- New browser test `tests/e2e/rta-match.e2e.js` on the owner's match (owner's name and guild blacked out, the two
  names on the battle bar replaced by made-up ones): versus → opponent first; pre-ban window → my two pre-bans;
  picking → **pre-bans 4/4**, picks 4/4 and 3/3; BAN → 5/5 and 4/5; formation → 5/5 + 5/5 and **both bans right**;
  the RTA page has the complete draft with no click; the battle → opponent's name and "same guild" → for fun; the
  result screen → recorded, not counted; "Count it" / "For fun" in History switch it.
- Guild War icon tests with the game's icons, read line by line against #62: battle-result windows 33 → **44 of
  48** heroes; Offense Team my teams 3/6 → 6/6 (#62's figure before its own fix); enemy page with a battle banner
  5/6 (unchanged); stronghold 6/6, Defense Draw 12/12, defense page 6/6 (unchanged); the BAN screen of #41 still
  10/10 from the cache.
- Browser suite **41/41 clean**; the other RTA and face tests print the same as at #62.
- Desktop (packaged Linux build): watcher, rta-follow, overlay-test clean.
- **Not tested:** on the owner's PC; another window size than 2000×1070 / 1340×754; a draft in Korean or Japanese
  with the new pre-ban box; a match against a guildmate whose guild name is long or in another script; a skin on the
  pre-ban row (the game seems not to show one there).

**Open**
- **DeepSeek in the app:** for Guild War names the app is not sure of, the small name picture could be sent to
  DeepSeek's vision model (18 of 20 exact here). It needs the owner's own API key in the desktop app and sends a
  picture of another player's name to an outside service; only on the owner's say-so (asked in the reply).
- A match for fun is only noticed by the same guild; a friend in another guild: the History button.

---

## 2026-11-16 · #62 · Guild War on the owner's PC: opening a player's page now works, no phantom defenders, the card saves by itself and reads as rows; fewer buttons · this commit (previous: `cf62d17`)

**Asked for** (screenshots from the build of #61: the right-hand fortress with the marks on the game, the same map
plain, and the Guild War page showing "7 defenders, 2 beaten · 3 names not sure"; then the RTA Auto tab's buttons):
- "struggling with these, and even when i open their profile it doesn't seem to work or do anything, remember to
  try to automate everything so less clicking and of course organise everything so that it's easy to read and
  understand"
- "there's too many buttons here, reduce them as much as possible and automate everything"

**Findings** (the map is in the session as a file; everything below was reproduced on it)
- **Opening a profile did nothing**: the two page readers (name, defense) were registered for the screen
  `gw-enemy`, and the owner had taught that screen once, long ago, in a small window ("enemy screen taught (1)" at
  the bottom of the page). With a taught example the readers only run when the detector recognises it, and at the
  maximized window it does not. So the readers never ran. (The risk was written down as "open" in #61.)
- **Two defenders too many, both "beaten"**: (1) the page indicator bottom right. On the right-hand fortress its
  white pill sits at the end of the dark bar and passes for a beaten badge (found at 1800,964 on the file). (2) a
  dark patch of scenery taken for a destroyed badge (the rule of #59), whose scrap of scenery was read as two
  characters, and the official player list "confirmed" it: for short names one edit was allowed, so nearly any
  two-character reading finds some player.
- **Marked although read correctly**: #61 marked every name that is not on a list. A name read cleanly (both cuts
  the same letters, the reader sure) but missing from the official list was marked, and so was the next one.
- **A katakana name ending in two ロ**: the reader gives kanji that look the same (口, 回) for them; the centred
  cut then lost to nothing better.
- The card: boxes in a wrapping line with status texts, buttons and alternatives mixed; a Save button; a paragraph
  of instructions.
- RTA Auto tab: 17 buttons and a selector; in the desktop app the reading needs none of them.

**Changed**
- **A player's page is recognised by itself** (`E7GWResult.pageAt`, `js/layouts.js` `gwPageBar`): the empty part of
  the name panel is one flat slate colour, measured (46–53, 64–70, 85–89) with a spread of 1–3 on five real pages
  and unlike every other screen (15 compared). `guild-name.js` and `guild-defense.js` no longer depend on a taught
  screen (`screen: 'gw-enemy'` removed).
- **Phantoms** (`E7GWMap.findBadges`, `guild-fortress.js`, `desktop/records.js`): the page indicator's corner is not
  searched; a dark "beaten" badge counts only on a known place of that fortress (`onPlace`) and with a name; the
  official list accepts a two-character reading only as the very same name.
- **Unsure** (`E7GWMap.unsureName`, `E7Names.read` returns `conf` and `agree`): a name is marked only when it is
  neither known / official / read on the page / typed nor read clearly (two readings agree or the two cuts are the
  same letters, confidence ≥ 70, three characters or more, no odd signs).
- **Katakana look-alikes** (`cleanCjk`): inside a name that is at least half katakana, 口 回 力 夕 工 二 八 卜 一 千 才
  又 匕 are read as ロ ロ カ タ エ ニ ハ ト ー チ オ ヌ ヒ.
- **The card saves by itself** (`js/guild-watch.js`, `GuildApp.saveFortress`):
  - a map read by the watcher is saved at once, no button; every later change (a name typed, an alternative
    clicked, a name read on a page) saves again
  - a defender is the PLACE it stands on: a better name for the same place renames the record (attacks, defense
    and notes stay on it; the earlier reading is kept as `aka`); a guess never replaces a sure name (`nameSure`)
  - a name read on a player's page finds its defender by itself: the one whose map reading it resembles (edit
    distance over length ≤ 0.5 and clearly closer than the next), else the only marked one, else the one pointed at
    with its ⚠
  - on our own side a name the app is not sure of stays on the fortress list but does not become a member by itself
- **The card reads as rows**: picture of the name · the name · why it is sure ("official spelling", "in the war
  plan", "read on their page", "read clearly", "typed by you") or "⚠ not sure · tap them in the game" · up to two
  alternatives. One line of explanation in the heading.
- **Fewer buttons**: RTA → Auto shows Start / Stop and "Copy report for Claude"; the fifteen calibration and
  reading tools are under "More tools (only when the automatic reading needs help)". Guild War: Pop out and Watch
  game; "Set name box", "Reset game area", "This is the enemy screen" under "More tools".

**Bugs found and fixed while doing it**
- With the defense reader waiting for a player's page, nothing fetched the hero portraits any more until the first
  hero had to be read, and the readers started at 300 of 368: the newest heroes (last in the list) were "not
  recognised" on the Offense Team screen (my teams 3 of 6 in the test; the suite still ended "clean"). The portraits
  are now fetched when the watcher starts, and the readers wait for all of them (25 s at most).
- The two-character rule of the official list broke its own unit test's expectation (updated).

**Tested**
- `npm test` **177** (+2: the page's colour test; katakana look-alikes and known places; the two-character rule
  in the existing list test).
- The owner's real right-hand map: **5 defenders, as in the game** (it was 7 with two phantoms); the other three
  real maps unchanged (7, 5, 9).
- Browser suite **40/40** clean; its printed results showed the portrait bug above, after whose fix the six tests
  that read hero icons (`gw-offense`, `gw-result`, `gw-states`, `gw-defense`, `gw-scripts`, `teach`) and
  `gw-shared` were run again and read line by line: same numbers as before today's change. `tests/e2e/gw-shared.e2e.js` rewritten for the new
  card: a map is saved by itself (7 targets, no button to press); the keep's name, the only one marked, is confirmed
  from that player's page without a click (7 targets before and after: corrected, not added); the same map on a
  fresh reader comes from the plan; a page name unlike any reading goes to the box pointed at; a typed name is
  saved when the box is left. The older Guild War tests press no Save button any more and print the same counts.
- Desktop (packaged Linux build): `watcher`, `overlay-test`, `newwar`, `war-reminder`, `popout`, `update-check`, `rta-follow` pass.
- **Not tested:** the page readers on the owner's PC (the cause is certain from their own status line, the fix is
  tested on their five page pictures as files); the dark-scenery phantom itself (it did not show on the still
  picture; it is excluded by rule); two PCs sharing.

**Open**
- Automatic saving means a wrong reading is saved too, as a guess (`nameSure` false) until a page, the list or the
  user corrects it. A defender nobody opens keeps the guess.
- The RTA draft: still waiting for pictures of a draft while picking (see #61).

---

## 2026-11-16 · #61 · Guild War: names that cannot be read are marked and read from the player's page; scans shared in the guild are not repeated. RTA: results and the draft's status on the owner's PC · this commit (previous: `9f5ddd6`)

**Asked for**
- (the keep's name on the middle map read as nonsense in the app; its page next to it) "if a guild war player cannot
  be read it should be marked and show a symbol to open that player. and read it from another angle."
- "also if our guildmates have already scanned them then everyone should have the same copies shown, so we're not
  scanning twice (if in a guild sharing session)"
- "also the rta mini doesn't work" · (a screenshot of the Auto tab after a whole match: "prebans 0+0, picks 0+0", two
  match-start pictures, every slot empty) "this is all i get from a whole rta match" · a DEFEAT screen · the app's
  diagnostic report.

**Findings**
- **The diagnostic report** (version 0.1.44, the game window watched at 1229×691 and maximized):
  - The game watcher's draft reader DOES follow real drafts: versus → pre-ban → pick (your turn / the opponent's)
    → ban → ready, with first pick read from the match-start screen. In one match it recognised all ten heroes (you
    5, opponent 5), in another your 5 and 1 of theirs, in a third (window 1231×693) none. Pre-bans: never (0 of 4 in
    every match).
  - What the owner looked at says none of this: the status line and the table "What each slot saw" show this
    PAGE's own slot boxes, which stay empty while the watcher's reader fills the draft.
  - **No result was ever recorded from the screen.** Two causes: (a) the result is only read on a screen the
    detector calls `rta-result`, and the owner taught that screen long ago at another window size (2 examples), so
    today's result screens are not recognised; (b) a draft counts as complete only with pre-bans and bans, which
    were never read, so even ten known heroes were "not complete".
  - Match review kept pictures per DRAFT, at most 6: with a draft that never got a hero the same draft went on for
    days and its six pictures were used up on 13 November. That is why only match-start pictures were left.
  - Screens taught: `rta-result` 2, `rta-intro` 1, `rta-draft` 1, `gw-enemy` 1 (all from small windows).
- **The mini window** opens and works in the packaged app (checked: it follows the draft and its buttons act); with
  no hero in the draft it has nothing to show, which is what the owner saw.
- A full result screen has a brown "Battle Results" button next to Confirm; the early-end one does not.
- **Names**: on the map the keep's name (kana + a Latin "x") came out as nonsense in the owner's app and as kana
  without the x here; on that player's own page the same name stands on a plain panel and reads cleanly, except
  that Latin letters at the end of a kana name were thrown away as stray marks and the reader gave the x three
  times ("xXx").
- **Sharing**: a scanned fortress was saved as names only. A guildmate's app, seeing the same map, read every name
  again (and could read some differently). The defenders' places never move, so "this place is already scanned" can
  be known from the saved place.

**Changed**
- **Unsure names** (`js/guild-watch.js`, `js/vision/readers/guild-fortress.js`): a name that is neither one the
  guild has nor confirmed by the official list is marked ⚠ on the card and with "? name not read · tap this player"
  on the game (overlay layer `guild-fort`, removed when the map is left). The marked box takes the next name read
  on a player's page ("✓ from their page"; the earlier reading stays as a button). With one marked name it waits by
  itself; with several the ⚠ button says which one waits. A page of another, sure defender of that map is not
  taken. The watcher's card on the game says "N not sure: tap that player (marked ?)".
- **Kana + Latin** (`E7GWMap.cleanCjk(text, { keepLatin })`, `pickRead(readings, { keepLatin })`, `E7Names.read`
  `clean: true` from the page / window / Offense Team readers): on a plain panel Latin letters at the end of a name
  are kept, a letter given two or three times in a row counts once.
- **Shared scans**: the map reader sends each defender's place (`pos`: from the middle of the picture, in units of
  its height) and the page saves it with the fortress number on the target (`pos`, `fortIndex`; our side: in
  `war.ourForts`). From the guild's records the page writes `e7-gw-fort-cache` (per side and fortress: name, place,
  keep); the reader takes a name from there for a badge on a scanned place and reads nothing (`fromGuild`). When
  everything on a map comes from there the card says "already in the guild's war plan" and offers nothing to save;
  beaten / standing is still taken from the badges.
- **RTA** (`js/auto.js`, `js/app.js`, `js/pip.js`):
  - a result screen is read when its Confirm button is there, whatever the screen detector thinks
  - all ten heroes known but pre-bans / bans not read → a played match: recorded (source `auto`, `bansUnknown:
    true`); fewer → the early end of #60. A stage reported by the watcher's reader counts as "the draft is on screen"
  - the status line says the watcher's board while it is reporting ("from the game watcher: pre-bans 0+0, picks 5+5")
  - Match review: pictures counted per MATCH (from its start screen), every 12 s, up to 12
  - mini window: an error is shown in it instead of a blank window; it shows the picks so far and "waiting for
    their pick"; it redraws every second while open

**Tested**
- `npm test` **175** (+1: kana + Latin on a clean panel / over scenery).
- Browser suite **40/40** clean, no code changed during the run. New `tests/e2e/gw-shared.e2e.js`:
  - a map where one name is not on the player list: that box marked and waiting, one "?" on the game, the
    watcher's line; the player's page shown → the name goes into the box, "✓ from their page", the marks gone
  - Save → every target has its place; the reader's cache holds 7; the same map on a fresh reader: 7 of 7 names
    taken from the plan, card "already in the guild's war plan", no Save button
  - a map with five unsure names: nothing waits until ⚠ is pressed on one; a page name then fills that box
  `tests/e2e/rta-walkover.e2e.js` (+1 case): ten heroes on the board, bans not read, result screen → one match with
  `bansUnknown`, no extra early end.
- The owner's real pictures (not committed): the keep's page reads the kana name with its Latin x.
- Desktop (packaged Linux build): `watcher`, `overlay-test`, `newwar`, `war-reminder`, `popout`, `update-check` pass; the mini window was opened there and followed a draft.
- **Not tested:** two PCs sharing through Firebase (the cache is built from the shared records, the test uses one
  browser); the result of a real match on the owner's PC; DEFEAT (only the word differs).

**Open — the RTA draft itself**
- Heroes are recognised unevenly (10 of 10, 6 of 10, 0 of 10 in three matches) and pre-bans never. There is still
  **no picture of a real draft while picking** to find out why. Asked for again; with this build Match review
  keeps up to 12 pictures of every match, and the Developer menu can collect them in a folder.
- A played match recorded without bans counts a banned hero as played on both sides.
- Old taught screens can still keep the Guild War page readers (`gw-enemy`) from running; not changed here.

---

## 2026-11-16 · #60 · RTA: a match that ends before the draft is finished (the opponent leaves) is noted apart and the draft cleared · this commit (previous: `4d6ca63`)

**Asked for** (three screenshots: "Here comes a new challenger!", the match-start screen, VICTORY with "The opponent's
connection to the server has been lost."): "sometimes players will join a rta match but concede or lose connection,
this is what happens", and "also where are you storing all this".

**Findings**
- The result reader only looked for VICTORY / DEFEAT once the draft was complete (so that the word is not searched
  for on every screen). A match that ends during the draft was therefore never noticed: nothing was recorded, and
  the half-made draft with its suggestions stayed until the next match replaced it.
- The game counts such a match (the screen shows "Placement in progress 1/10"), but there are no two full teams:
  it must not go into the hero statistics, the learned counters or the win rate by first pick.
- Every result screen has a green "Confirm" button bottom right (56,84,59 on this screenshot, 51,81,54 on the older
  16:9 Victory fixture): a result screen can be told by pixels, without reading text. Guild War's Offense Team
  screen has a green Start button in the same corner, so the test is only used while an RTA match is going on.
- The match-start screen shows "First Pick" under the player who picks first, and "Pre-Season" / "Placement in
  progress" instead of a rank. Written down; not used here.
- **Where everything is stored** (the owner's question; the full table is docs/HANDOFF.md §4):
  - on the owner's PC, inside the desktop app's own data folder (Electron's `userData`; the packaged app's name is
    `epic7-engine-desktop`, so on Windows that should be `%APPDATA%\epic7-engine-desktop`, not checked there; the
    new menu item opens it): matches,
    notes, settings, taught faces, Guild War records of this device, the games of top players, the list of official
    player names per server, `config.json`. Developer screenshots, when switched on: `Pictures\Epic 7 Engine`.
  - shared with the guild only when a Firebase project was connected in Guild War → Setup (it is not, so far).
  - sent out: player NUMBERS to the official record site for lookups; downloads of hero portraits, the text reader
    and its language data, the weekly effect list; the update check on GitHub. No screenshots, no names, no matches.
  - in this public repository: the program, the documentation and test pictures with every player and guild name
    replaced. Raw screenshots sent in chat stay in the session's temporary workspace and are never committed.

**Changed**
- `js/auto.js` `maybeReadResult`: with an unfinished draft a result is looked for only while a result screen is up
  (`confirmShown()`: the Confirm button's pixels, `js/layouts.js` `rtaConfirm`) and a match is going on (its start
  screen in the last 5 minutes or its draft in the last 2). VICTORY / DEFEAT read twice → `App.recordWalkover`.
  One result screen gives one result: after any result is recorded, nothing more is read until that screen is gone.
- `js/app.js`: `store.walkovers` (newest 500: date, result, source, first pick, the picks made so far) and
  `recordWalkover(result, source)`: kept apart from `store.matches`, the draft is cleared. History shows a card
  "Ended before the draft was finished: N (W won, L lost) · not counted above, not used for hero statistics".
- `desktop/main.js`: menu **Epic 7 Engine → Open the folder where the app keeps its data**.
- Fixture: `steam-rta-victory-opponent-left-wide.jpg` (the names shining through the dimmed draft blurred away).

**Bugs found and fixed while doing it**
- The new menu item was first put right under "Check for updates…", where the line with the result of the update
  check belongs: `tests/desktop/update-check.js` caught it; the item is below the version line now.
- In the test, loading a screenshot switches the reader's follow mode off, so "a match starts" was never noticed
  and the early result was (rightly) ignored: the test switches it on again after each picture.

**Tested**
- `npm test` **174** (no new unit test: the change is in the page code).
- Browser suite **39/39** clean, no code changed during the run. New `tests/e2e/rta-walkover.e2e.js`:
  - the result picture with no match going on: nothing happens
  - match start → draft under way → the VICTORY screen: one entry in `walkovers` (win, auto), no match added, draft
    cleared; the same screen kept up: still one; History shows the card and "Matches 0"
  - `rta-auto-full`, `rta-real-screens`, `rta-draft`, `rta-basics` print exactly what they printed before this
    change; `match-review` differs only in its times of day
- Desktop (packaged Linux build): `watcher`, `overlay-test`, `newwar`, `war-reminder`, `popout`, `update-check` pass; the menu shows the new item under the version line.
- **Not tested:** a concede (its wording is not known; only the word VICTORY / DEFEAT and the Confirm button are
  used, so it should not matter), a DEFEAT of this kind, the live game, the owner's PC.

**Open**
- Matches imported from the official record site: whether such a game appears there, and with which picks, has
  not been looked at; an imported game with fewer than five picks a side should probably be kept out of the
  statistics the same way.
- The season table (History → Seasons) counts finished matches only; the game's own count includes these.

---

## 2026-11-16 · #59 · Guild War in a running war: every defender found (it missed two kinds of badge), draw results, names cut by their centring, the fixed places · this commit (previous: `9bfb843`)

**Asked for** (five screenshots: a "Defense Draw" window, an enemy's page that was already attacked, the Stinger map
with "Cannot Battle" and "Battle in Progress", an enemy's page with "Battle in progress.", the middle fortress):
- "notes only appear on a per person basis (not important for now)"
- "results with a draw"
- "for the stinger fortress it read 5 names, and the middle fortress read 3 names … but the stinger fortress actually
  has 7 names and the darkwood actually has 5"
- "the positions of the players do not change so you can look at all the fixed places, and sometimes guilds don't
  have players in certain spots"
- "which one is it struggling on … show me a picture of which ones, because one of them is greyed out because their
  defence is destroyed"

**Findings**
- **Two looks of a badge the finder did not know** (reproduced on the owner's two maps: 5 of 6 and 3 of 4 badges):
  - "Battle in Progress": crossed swords, and an orange "1/3" tag lies over part of the ring. Measured: the ring
    85% / 88% dark instead of all dark, spread 39 (the rule wanted ≥ 90% and ≤ 35).
  - a **destroyed** defender on the enemy's side: the whole badge is dark, glyph included (ring all dark, spread
    13, the glyph 84 against 40 on the ring, no colour at all). The finder wanted a light glyph. (Beaten badges on
    our own maps keep a light glyph; that is why this was not seen before.)
- **The places are fixed** (the owner's tip). Collected from the nine maps seen so far (two window shapes), measured
  from the middle of the picture in units of its height: 12 places on the left fortress, 11 on the middle one, 9 on
  the right one (one map only). A guild's defenders stand on some of them. With the right fortress, no map has a
  dark round thing on a known place that the finder misses, so as a safety net it changes nothing on today's maps.
- **Result windows**: "Defense Draw" (and by the same pattern "Attack Draw") when one round goes each way. A
  defense's rounds show shields: red = lost (16% red, 22% white), **green = held** (18% green, 28% white, no blue).
  The reader knew only blue swords and red shields, and no title with "Draw". This window is also the first real
  one of OUR attack: on the enemy's page, the enemy left, our member right.
- **Names on a map are centred under the badge**: over 20 names the middle of the name was within 8 px of the
  middle of a 96 px high crop. That tells where a name ends even when a roof edge stands right next to it.
  - The owner's enemy maps: roof highlights after one katakana name were read as four more characters; a blob after
    a two-kanji name as a fifth character; with the tight cut the kanji 警 (two unjoined halves, neither
    "letter-sized") and the long-vowel dash were lost.
- Enemy pages with a banner over the teams ("You cannot battle a target that has already been attacked.",
  "Battle in progress."): the same 78 px shift as the stronghold banner; round 1 there uses left / right / bottom.
- Season Log rows: a shield or crossed swords in front (defense / attack), then the two rounds; the same colours
  as in the windows (measured on three rows).
- Other things on these screens, written down for later: the top bar shows the attacks left ("2/3"); a note bubble
  on a badge is a megaphone when empty and a sheet when a note exists; notes belong to one defender; a destroyed
  tower still shows on the map (greyed); "Cannot Battle" under a name = already attacked by me; the Ready button
  shows the cost "1/2".

**Changed**
- **`E7GWMap.findBadges`**: two more looks. `busy` ("Battle in Progress": ring ≥ 80% dark, a strong light glyph AND
  a coloured ring) and `dim` (a dark beaten badge: even dark disc, a dim grey glyph, no colour → state `beaten`).
  A `dim` badge counts only when a name stands under it (`js/vision/readers/guild-fortress.js`).
- **Fixed places**: `E7GWMap.FORT_PLACES` and `placesToCheck(rgba, W, H, fortIndex, badges)`: a known place with
  something round and dark on it that is not a found badge is looked at too, and kept only with a name under it.
- **Results**: `E7GWResult.roundResult` knows the green shield; `titleKind` returns `{ type, ok: null, draw: true }`
  for "… Draw"; the reader's note says "Defense draw".
- **Names**: `nameLetters(…, { tight, centred })`: the letter-sized group gives how far the name reaches on its
  longer side; the same reach on the other side belongs to it (letter-sized patches first, then small ones:
  anything between the letters, past the last letter only a small kana or a long-vowel dash); `sym` says it came
  out centred. "Letter-sized" is now relative to the tallest patch (a keep's name is small in its box).
  `pickRead`: a centred tight reading beats a loose one that holds it plus more, or is two or more characters
  longer (three characters at least in the centred one); Latin the same for any number of added characters.
  `E7Names.read(…, { centred: true })` from the map reader only (names elsewhere are not centred).
- Fixtures (names replaced): `steam-gw-map-states-wide.jpg`, `steam-gw-map-middle-beaten-wide.jpg`,
  `steam-gw-result-draw-wide.jpg`, `steam-gw-enemy-attacked-wide.jpg`, `steam-gw-enemy-inbattle-wide.jpg`.
  `tools/dev/name-boxes.js` uses the centred cut, so made-up names are drawn where the real ones are centred.

**Bugs found and fixed while doing it**
- The first version of the centred cut let admitted patches widen the reach, so scenery crept in again: the reach is
  set once by the letter-sized group.
- "Longer loose reading loses" also killed a right loose reading when the centred one had only two characters:
  three are required.

**Tested**
- `npm test` **174** (+2: the centred cut on made-up pixels; the centred readings in `pickRead`).
- The owner's real maps (not committed), before → after: Stinger **5 → 7 of 7 defenders**, middle **3 → 5 of 5**
  (the destroyed one as beaten), own map 9 of 9. Names exact: **17 of 21** (6 of 7, 4 of 5, 8 of 9). The four:
  a katakana name with roof edges touching its last letter (two characters off), a small っ read as づ, a keep's
  name that ends in a Latin x after kana (the x is dropped by the cleaning of stray Latin letters), a speck touching
  a first letter (an extra "A"). All four are within what the player list or a saved name corrects. A picture
  marking each name was sent to the owner.
- The real "Defense Draw" window: both names, defeat / victory, **12 of 12 heroes**.
- Browser suite **38/38**. New `tests/e2e/gw-states.e2e.js` (replaced names): the Stinger map **7 of 7 defenders** (6 names exact, the "Battle in Progress" one flagged), the middle map **5 of 5** (4 names exact, the dark one marked beaten on the War tab); the draw window → my attack, round 1 won, round 2 lost, 12 of 12 heroes, 3 → 2 attacks left; both enemy pages with a banner: the name and 5 of 6 heroes. The older Guild War tests print the same numbers as before this change.
- Desktop (packaged Linux build): `watcher`, `overlay-test`, `newwar`, `war-reminder`, `popout` pass.
- **Not tested:** the fixed places finding a defender the badge finder missed (no map has such a case; the pieces
  are unit-tested); "Attack Draw", a drawn single round; the right fortress during a war; on the owner's PC.

**Open**
- Mixed names (kana + Latin letters): `cleanCjk` drops Latin letters at the ends as stray; a rule that keeps them
  when the reader was sure needs more examples.
- Scenery that touches a letter cannot be cut off by position; the player list / known names correct it.
- Reading the Season Log rows directly, the attacks left ("2/3"), "Cannot Battle" under a name: on the roadmap.

---

## 2026-11-16 · #58 · Guild War: the Offense Team screen, the start of the fight, notes left in the game; falling snow taken out of map names · this commit (previous: `cf75df9`)

**Asked for** (five screenshots: a note bubble on a map badge, the note window "<member>'s Record", the "Offense
Team" screen, two moments of the fight):
- "1. you can also set notes in game like this 2. i also sent the page after selecting a person to battle, where you
  get ready for attacking, their AI defense. 3. i also sent the beginning of the first battle"
- about the stray "A" on one map name (#57): "the snow specks are constantly moving going from the top diagonally so
  it will clear within milliseconds"

**Findings**
- **Offense Team screen** (after choosing a defender, before Start): my two teams left (green), the defender's two
  teams right (red), each on three of four places, as large clear icons of living heroes; the defender's name bottom
  right; the cost "1/3" on the Start button. This is the best place to read a defense: nothing is greyed or crossed.
  - The face matcher is touchy about the box size here: with one size 6 of 12 heroes were sure, with the best of
    three sizes (116 / 128 / 140 px at 1070 height) 12 of 12. Checked against the names the screen itself shows in
    its hero list.
  - Whether the teams are pinned to the left edge or centred on a 16:9 window is not known (one screenshot, wider
    than 16:9): both placements are tried.
- **The fight**: a white "Round 1" pill under the VS at the top, my name left of it and the defender's right, all
  through the round. The flame art of the "VS" touches the start of the right name (two extra characters were read
  before the box was moved 7 px).
- **Notes**: a speech-bubble with a megaphone above a defender's badge on the map means a guildmate left a note;
  the window is titled "<member>'s Record" and holds the text. The window does not say which defender it is about.
- **Snow**: the owner is right, the specks move and the letters do not. Of two looks at the same map a moment
  apart, the darker value of each pixel keeps the white letters and drops a white speck that moved. The map reader
  already waits for the same map twice before it reads names, so the first look can be kept at no extra cost.
- Telling the screens apart with a few pixels (measured on the files): the Start button is dark green (39,71,42)
  with a dark top bar; the round pill is 79% white and neutral (a pale blue sky is 62% white but blue); a note
  window has a nearly black title strip (11,19,28) over a deep blue body (24,58,101), a result window red or green.

**Changed**
- **`js/vision/readers/guild-offense.js`** (new; three readers, each with a cheap pixel check first, reading only a
  picture that changed and then stood still):
  - `guild-offense` → `guild:offense { enemy, rect, mine, theirs }` (and `{ away: true }` when the screen is left)
  - `guild-battle` → `guild:battle { round, left, right }`
  - `guild-note` → `guild:note { author, text }`
- `js/gwresult.js`: `offenseAt`, `battleAt`, `noteAt`, `noteTitle`, `roundOf`, `pickTeam`. `js/layouts.js`:
  `gwOff…`, `gwBat…`, `gwNote…` (helpers `lft`, `rgt` for boxes pinned to an edge).
- **Guild War page** (`js/guild-app.js`, `js/guild-watch.js`, `guild.html`):
  - Offense Team screen → the defender's teams are saved as their defense of this war (new, filled, or updated
    with the earlier line-up kept: "they changed it"); that player becomes the current one, so the card with the
    known counters shows above their name on the game; my two teams are kept as the attack being prepared
    (`e7-gw-pending-attack`)
  - the fight seen → the War tab asks "Your attack on X: how did it go?" with Won / Lost per round; Log writes the
    attack records with my heroes and the line-up attacked (and my speeds, as before). The same battle read later
    from its result window is recognised (same key) and not logged again; if the result window comes first, the
    question goes away
  - a note → the War tab shows it and asks which enemy it is about (the player the game showed in the 20 s before is
    offered first); saved as a line on that player's notes; the same note is not asked twice
- **Snow** (`E7GWMap.darkerOfTwo`, `js/vision/readers/guild-fortress.js`): names are read from the two looks
  combined; when the map was moved between them (more than 12% of the pixels differ strongly) only the last look is
  used, as before.
- Fixtures (names replaced): `steam-gw-offense-wide.jpg`, `steam-gw-battle1-wide.jpg`, `steam-gw-battle2-wide.jpg`,
  `steam-gw-note-record-wide.jpg`.

**Tested**
- `npm test` **172** (+3: the three pixel checks; note title / round label / three-of-four places; the snow filter).
- Browser suite **37/37** clean, with no code changed during the run; the printed results of the Guild War tests
  (`gw-fortress`, `gw-war-names`, `gw-scripts`, `gw-result`, `gw-offense`) were read line by line. New `tests/e2e/gw-offense.e2e.js`:
  - Offense Team: the defender's name (Japanese), **6 of 6** of their heroes and **6 of 6** of mine; saved as
    their defense; current player set; no question before the fight
  - the fight: round 1 and both names; the question appears; Won / Lost → two attack records with heroes and the
    line-up attacked; 3 → 2 attacks left; a later moment of the same fight does not bring the question back
  - the same battle from a result window afterwards: still two records
  - the note: author and text; asked, the right player offered; saved on their notes; not asked again
  - a map, a result window, a tower page, a check-in window: none of the three readers reports anything
- The real, unreplaced screenshots: the defender's Japanese name exact on the Offense Team screen; the note's
  author and text exact; both names exact on the fight (after moving the right name's box).
- Desktop (packaged Linux build): `watcher`, `overlay-test`, `newwar`, `war-reminder`, `popout` pass.
- **Not tested:**
  - the snow filter on real moving snow (there is no pair of real frames; unit-tested on made-up pixels, and a still
    picture is unchanged by it)
  - the Offense Team screen at 16:9 or in a small window; round 2 of a fight; the end of a fight
  - the overlay card on the Offense Team screen inside the desktop app
  - on the owner's PC

**Open**
- The end of a Guild War fight (the Victory / Defeat screen of each round) has not been seen: with it the result
  could be logged without asking.
- The megaphone bubble on a map badge is not detected, so a note read from a map still needs one click to say whom
  it is about. A sharp crop of one badge is not enough to place it safely next to snow.
- Notes are read with the English text data only.

---

## 2026-11-16 · #57 · Guild War: battle-result windows are read and logged by themselves (who beat whom, with which heroes) · this commit (previous: `dbc5bc7`)

**Asked for:** "anything else you need", then five screenshots as files: two "Successful Attack" windows, a member's
tower page, a "Failed Defense" window, our own fortress map; and: "The fourth formation place - there's a limit of 3
heroes max in guild wars."

**Findings**
- **What the windows mean** (this corrects DEVLOG #56, which had it the wrong way round). The window opens from a
  row of the Season Log on a player's page and is written from the point of view of **that player (left)**; the
  opponent is on the right. A ✗ on a hero = it died.
  - On our member's page: "Failed Defense", our member left with ✗ on all six heroes, the enemy attacker right
    without any, "Defeat" twice. The row in the log has a shield in front (a defense) and two red shields.
  - On an enemy's page: "Successful Attack" = **that enemy attacked one of ours and won**: the enemy left, our
    member right with ✗ on all six, "Victory" twice. The three rows "1h ago" on that enemy's log are the three
    attack tokens he spent on three of our members.
  - The same enemy shows the same first team in two of his attacks, so heroes do not seem to be locked after an
    attack.
  - The band between the two sides is dark red on an enemy's page and dark green on a page of one of ours
    (measured: (43,19,26) against (30,47,30)); the title strip is nearly black (10,17,24).
  - The round icon: Victory 29–31% clearly blue pixels and 25% white; Defeat 14–15% red, 22% white, no blue.
- **The fourth place** (the owner's remark): agreed, a team is three heroes. "Fourth place" meant the fourth
  *standing position* of the formation diamond (top, right, left, bottom), of which three are used. On the member's
  tower page round 1 stands on top / left / bottom: all three were read from the file, so the positions set by eye
  in #56 hold.
- A member's tower page: its Victory / Draw / Defeat counters with sword icons are that member's own attacks; an
  enemy's page shows shields (their defenses). "Defense 330/450" after one lost defense (120 gone for two lost
  rounds; whether it is 60 a round is a guess).
- Face matching on the windows: 6, 9 and 9 of 12 heroes sure. Dead heroes are drawn darker and greyer and score
  lower. The ✗ itself is not the reason: it sits where the matcher already ignores the picture (the star row).
- Our own map (real file): 8 of 9 names exact. The ninth has a snow speck touching its first letter, read as an
  extra "A"; both cuts contain it, so only the member list or the player list corrects it.
- Found on the test copy of that map: for the keep's name the tight cut kept only two letters from the middle of
  the name, and that short reading won because the reader was surer of it.
- One attack in the game is both rounds against one defender. The app stores one record per round and counted each
  as an attack: with 3 attacks per war (#56) one real attack would have used two of three.

**Changed**
- **`js/gwresult.js`** (new, pure): `windowAt` (is a result window open, and is the page an enemy's or ours),
  `roundResult` (victory / defeat / draw from the icon's colours), `titleKind`, `plan` (the four cases → an attack
  of ours or a defense of ours, with the result turned round on an enemy's page), `key`.
- **`js/vision/readers/guild-result.js`** (new): a cheap pixel check each pass; the same picture twice; then the
  title (text), both names (`E7Names`, any writing, each side with its own server's language and player list) and
  the 12 hero icons; publishes `guild:result`. Shows the working card ("Reading this battle result…"). A window
  that was read is not read again. Positions `gwRes…` in `js/layouts.js` (centred window, measured at 2000×1070).
- `js/vision/readers/guild-defense.js`: the icon reading is shared (`window.E7GWFaces`: `load`, `ready`, `all`,
  `readIcon`).
- **Logging** (`js/guild-app.js` `resultFromGame`, `js/guild-watch.js`, `guild.html` `#war-result`):
  - an enemy's attack on one of ours → two `defense` records (member, round, held / lost, attacker, the heroes of
    both sides, `fromGame`, `token`)
  - an attack of ours → two `attack` records (by, round, win / loss, our heroes, the defender's line-up of that
    battle, `fromGame`, `token`); the enemy's target is created, filled or, when the line-up changed, updated with
    the earlier one kept
  - names are matched to members and to this war's enemies (also through the offered spellings); a known name
    decides whose page it was, the colour otherwise
  - heroes: only icons the app is sure of; when the sure ones fit a team already saved for that player, that team
    is used whole
  - the same battle is logged once (same players and results, unless round 1's attacking team is a different one);
    a banner says what was logged, with **Undo**; an undone result is not logged again (`e7-gw-result-undone`)
  - the Guild War page does not have to be open: the reader keeps each result in `e7-gw-results` (newest 12, 12
    hours) and the page takes them when it opens, when the guild's records have loaded, and every 5 s while
    something waits (a result without a running war waits for the war)
- **Attack tokens** (`GW.attacksUsed`): records read from the game count by `token` (both rounds = one attack);
  records logged by hand are paired per defender (two rounds = one, a third = a second attack).
- **Names** (`E7GWMap.pickRead`, readings now carry `cut`): a loose reading that is the tight one plus one or two
  characters at an end loses (a speck read as a letter); a tight reading that is only a piece of the loose one loses.
- Fixtures (names replaced; `tools/dev/redact-gw-screens.py` extended): `steam-gw-result-attack-wide.jpg`,
  `steam-gw-result-attack2-wide.jpg`, `steam-gw-result-defense-wide.jpg`, `steam-gw-member-tower-wide.jpg`,
  `steam-gw-map-ours-havoc-wide.jpg`. Behind the windows the page owner's name and the log's names are blurred away.

**Tested**
- `npm test` **169** (+5: `tests/gwresult.test.js` window / icon / title / the four cases and the key; attack
  tokens; the two rules for the cuts).
- Browser suite **36/36** clean. New `tests/e2e/gw-result.e2e.js`:
  - our own map: our side from the green rings, 8 of 9 made-up names exact (the ninth corrected the way a user would)
  - the member's tower page: name, 5 of 6 heroes, round 1 on top / left / bottom
  - "Failed Defense": read as a defense of ours, both names (one Japanese), defeat ×2 → two defense records with
    heroes; the map, overview and defense readers publish nothing while the window is open
  - two "Successful Attack" windows on the enemy's page → defenses of the two other members (6 records in all)
  - the same window again: nothing new; Undo removes its two records; shown once more: still not logged
  - an attack of ours (the reader's event; there is no screenshot of that case): two attack records with the
    defender's line-up, 3 → 2 attacks left, the enemy's saved defense filled
  - a result put in the waiting list while the page was closed: logged after the page opens, list empty, 2 → 1
- The suite's own run of `gw-result` happened while the waiting list was still being written; it ended without
  errors but printed wrong numbers for the last two steps. It and `gw-scripts` were run again with the final code and
  read line by line, and `guild-basics`, `guild-popout-watch`, `gw-autowar`, `gw-standby`, `guild-dots` once more.
  (These tests print what they find; "errors: []" alone only says nothing crashed.)
- The real, unreplaced windows: names exact in all three (Latin and Japanese, left and right).
- Desktop (packaged Linux build): `watcher`, `overlay-test`, `newwar`, `war-reminder`, `popout` pass.
- **Not tested:**
  - a window where one of OURS attacked (title "Successful / Failed Attack" on a member's page, or "… Defense" on
    an enemy's page), a Draw, a mixed result (one round won, one lost): no screenshots; the logic is unit-tested
  - other window sizes than 2000×1070 (the window is assumed centred and scaling with the height)
  - on the owner's PC

**Open**
- Heroes on these windows: about three quarters are recognised; the rest are left out ("heroes not recognised" in
  the banner), mostly dead (greyed) ones. Next step: compare dead icons against greyed portraits.
- A banner cannot be edited: a wrong result can only be undone. Editing a logged attack's heroes is on the roadmap.
- The Season Log rows themselves (who, when, both rounds) could be read without opening each window.

---

## 2026-11-16 · #56 · Guild War: names in any writing (also on the enemy screen), stronghold screens, a "working…" card on the game, defenses that change, three attacks per war · this commit (previous: `8983726`)

**Asked for** (several messages, with screenshots: guild hall, the daily and the guild check-in windows, a maximized
fortress map with names in Japanese, Chinese and Latin letters, an enemy stronghold screen with a Chinese name,
"Successful Attack" / "Failed Defense" windows, a member's tower screen, our own fortress map):
- "login for new day, a couple of others, keep what you need on the github and map with other language names"
- "and also a new day for guild, but not always guild war, a day reset is at 10:00"
- "what other screenshots do you need, here's another one where someone has attacked from my guild" (+ two more, and
  "images of one of our players who got attacked")
- "you should have a live loading screen overlay when the app is reading from an image or doing something where it
  requires more information"
- "you also need to consider that any players can change their defence at any point as well, so the attacking combos
  and defending combos may differ after every war"
- "make sure to document everything so any session can pick it up anytime"

**Findings**
- **Maximized map, names in five kinds of writing** (hiragana with small kana, katakana with a long-vowel dash,
  kanji, Simplified Chinese, Latin with digits). The cut of #55 (letter mask → span around the middle) either lost
  the short last stroke of a kana name or took specks of scenery in. Measured on the real map: a "loose" cut (small
  strokes on the line may join) and a "tight" cut (only letter-sized patches) each get some names right that the
  other does not; reading both and letting the readings compete got 6 of 7 right before any correction, the seventh
  one character off (inside what the server's player list corrects).
- A **Chinese name on the Japanese server** read as nonsense with the Japanese data and exactly with the Simplified
  Chinese data (`chi_sim`). An unknown Chinese character is often read as a kana, so "only Chinese characters were
  read" was too strict a trigger; "a Chinese character was read" is the trigger now.
- A dark-outline test for specks (letters have a dark ring, snow does not) was measured and rejected: letters over
  bright snow have no dark ring either.
- **Enemy screen**: the name reader was English-only (three stray Latin scraps for a Chinese name), and on a **stronghold** screen
  the defense reader found 0 heroes: a banner ("One of the two Defense Towers must be destroyed first to attack the
  Stronghold.") pushes the six icons down by 78 px at 1070 height. The name box does not move.
- A team stands on **three of four places** (a diamond). The built-in positions knew three; on a member's tower
  screen round 1 used the bottom place instead of the right one.
- **Game facts** (from the screenshots, for whoever continues):
  - attack tokens are **3 per member per war** ("3/3" in the top bar; 73 of 87 left on the overview of a 29-member
    guild). The app counted 2 per UTC day.
  - the game day turns over at 10:00 UTC on the Global server; the first visit to the guild hall after it shows
    "Guild Check-In Reward". A new guild day is not a new war.
  - "Havoc" is the game's word for the war score (overview: "Havoc: 1620" under each guild; on a map: the bar at
    the top left). It is not a guild name.
  - a tower's screen shows "Defense 330/450" (hit points of the tower), a stronghold "1280/1280".
  - the windows "Successful Attack" and "Failed Defense" hold both players' names and both sides' two teams of
    three: everything an attack record needs. (Who is who in them was written down wrongly here at first:
    the left player is the one whose page is open and the title is from their point of view, see DEVLOG #57.)
  - a player can change their defense at any moment, so a saved defense is "as last seen".
- Pictures sent in the middle of a running reply reached the session as pictures only, not as files, so they could
  not be used as fixtures (the attack windows, the member's tower screen, our own map).

**Changed**
- **One name reader for every place** (`js/vision/names.js`, new; `E7Names.read(ctx, picture, box, { lang, world,
  offerOnly })`):
  - `E7GWMap.nameLetters` (new, pure): the letters of ONE name from the mask: connected patches, the letter-sized
    ones around the middle make the line, smaller patches on that line join when close (loose) or only inside the
    group (tight); tiny patches outside the name are dropped, a dot inside it is kept
  - both cuts are read in English and the server's language; with a Chinese character in the reading also with
    `chi_sim`; without a server language and a poor English reading, Japanese / Korean / Traditional Chinese
  - `pickRead` now also returns `all` (every usable reading, best first) and prefers a clearly longer sure reading
  - known names and earlier corrections win; then up to four candidates are looked up in the server's player list
    and the closest clear match is used ("✓ official"); the rest are offered
  - used by the fortress map reader and, new, by the **enemy-screen name reader** (`guild-name.js`): any writing;
    whose server that player is on is not known there, so official spellings are only offered (`offerOnly`); the
    same picture is not read twice; the Guild War page also tries the offered spellings against the names it knows
- **Stronghold and formations** (`js/vision/readers/guild-defense.js`, `js/layouts.js`): the fourth place of each
  team (`gwDef7`, `gwDef8`) and the banner shift (`GW_DEF_SHIFTS`); every placement is read and the best one wins;
  with four readings in a team the weakest is dropped.
- **"Working…" card on the game** (`js/vision/hub.js`, `overlay.html`, `js/guild-watch.js`): a reader can say
  `ctx.busy(text)` and `ctx.done(text, { ask })`. The overlay shows a small card at the top middle of the game with a
  spinner ("Reading the names on this map… 3 of 7"), which becomes a result line ("✓ 7 names read", or "! 7 names
  read, 2 to check in the app" in gold when the app needs the user) and leaves after 8 / 15 s. A reader that ends
  without a result takes its card away. The same line shows on the Guild War page; event `vision:busy`.
- **Defenses change** (`js/guildwar.js`, `js/guild-app.js`, `js/guild-watch.js`, `guild.html`):
  - every attack now stores the line-up it was made against (`attack.defense`); the counter book uses it, so a
    win stays a win against that team after the player changed their defense
  - `GW.defenseChange` (new, pure): the game shows three sure heroes that are not the saved three → "Changed since
    it was saved: Round 2 was …", the button becomes "Update …'s defense", the edit window explains it, the new
    line-up goes in (speeds stay for heroes that stayed) and the earlier one is kept on the team (`earlier`, up to 5)
  - a defense from an earlier war shown on the game's overlay card says "From an earlier war: may have changed"
    (the pop-out already said so)
  - nothing else had to change: defenses are stored per war, and counter ideas are looked up by the three heroes of
    a team, not by the player
- **Attacks**: 3 per member per **war** (`DEFAULT_RULES.attacksPerMember`, counting no longer per UTC day; labels
  "this war"). A guild that had changed the rule keeps its own number (Setup → Guild War rules).
- **Fixtures** (names replaced by `tools/dev/redact-gw-screens.py`, which now finds the names on a map with the
  app's own code through `tools/dev/name-boxes.js`, new): `steam-gw-map-mixed-scripts-wide.jpg`,
  `steam-gw-stronghold-cjk-wide.jpg`, `steam-guild-checkin-wide.jpg`, `steam-daily-checkin.jpg`.

**Bugs found and fixed while doing it**
- The loose cut dropped the dot of an "i" in a Latin name: the size rule now only applies outside the name.
- The enemy-screen name reader showed a "working" card on every screen it looked at: it shows none now (its read is
  short, and it does not repeat a read of the same picture).
- A made-up Chinese name was read with kana in it and the Chinese data was never tried: trigger widened (above).
- Housekeeping: real player names that earlier entries (#34, #38, #39), one code comment and two tests still
  carried were replaced by made-up ones or removed (the repository is public; they remain in the git history).

**Tested**
- `npm test` **164** (+3: `nameLetters`; `pickRead().all`; defense change + the attack's own line-up; attacks per
  war in the existing summary test).
- Browser suite **35/35** clean (the runner was cut off by this session's time limit after 31 tests; the last
  four and `gw-defense`, edited afterwards, were run one by one). The suite now takes about 15 minutes: the
  Guild War tests read names in several languages. New `tests/e2e/gw-scripts.e2e.js`:
  - the mixed map: **7 of 7 names** (five kinds of writing), 7 name pictures, 7 progress notes then "✓ 7 names read"
    on the bus, on the overlay page and on the Guild War page; no card left at the end
  - the stronghold screen: the Chinese name, **6 of 6 heroes**; the Guild War page recognises the player saved from
    the map and saves the defense
  - a changed round 2: notice, "Update", edit window, earlier line-up kept; an attack remembers the new line-up;
    3 → 2 attacks left this war
  - the two check-in windows and the guild hall: no Guild War event
- The older map tests after the change of the cut (`gw-fortress`, `gw-war-names`): Japanese small-window map 5 of 5;
  English maps 42 of 49 exact against 45 with the old cut. The three lost ones were compared cut by cut: the
  pictures of the letters are the same, the reader's answer differs on the drawn test font at low confidence
  ("Yankee12", "NovaKoi", "JadeLynx"). Not seen on real game letters.
- The owner's real map (not committed): six of the seven names exact from at least one of the two cuts (two
  hiragana / mixed names, the Latin name with digits, a two-kanji name, a three-hiragana name, the Chinese keep
  name); one katakana name one character off.
- Desktop (packaged Linux build): `watcher`, `overlay-test`, `overlay-status`, `newwar`, `war-reminder` pass. (The
  working card itself is checked on the overlay page in the browser test, not inside the packaged app.)
- **Not tested:**
  - the fourth formation place with a hero on it (seen only in a chat picture; positions by eye)
  - a tower (not stronghold) screen of a member, the "Successful Attack" / "Failed Defense" windows, our own map
    with a damaged tower: no files
  - Korean names; the real Japanese player list (the test uses a stand-in)
  - how long the first read takes on the owner's PC while the Japanese and Chinese data download (a few MB each)
  - on the owner's PC

**Open**
- **Reading the attack windows** (who attacked whom, with which teams, who won each round → attack logged by
  itself, with Undo): needs the windows as files. Asked for.
- Built-in recognition of the check-in windows, the guild hall and the VS screen was not added: a window dims
  whatever is behind it, so its 32×18 signature depends on the background. They are safe as they are (nothing is
  read from them; tested).
- The game day (10:00 UTC on Global) is written down but nothing uses it yet; attacks are per war now.
- Still to read from screens already in the fixtures: my attacks left ("3/3"), the Havoc score, a tower's hit
  points, the season log on a player's screen (who attacked them and how it went).

---

## 2026-11-16 · #55 · Guild War in a running war: no more wars against made-up guilds; names in any script; pick the right spelling by eye · this commit (previous: `361f769`)

**Asked for** (with screenshots of the guild hall "Guild War in progress", the VS screen, the overview of a running
war, and two fortress maps of a Japanese enemy guild next to the app):
- "when clicking on guild war in progress, those are the pages it opens when going into a new war"
- "how to deal with non-english characters"
- "it still gets english names wrong" (moonpie5385 was read as moonpies385)
- "and if it gets a name wrong, how can i correct it if i dont know any other languages"

**Findings** (the owner's screenshots run through the readers as they were)
- (Player and guild names in this entry are replaced by made-up ones of the same kind: the repository is public.)
- The real overview read correctly: both guild names, all three fortress names.
- **The bug behind "New war vs bit®Hole started by itself" and the fortress names "EES" / "NSE":** on a fortress
  MAP the overview reader took the page indicator (bottom right, one third lit) for the overview's side switch (same
  place, one half lit), read scenery as fortress names (stored over the real ones) and as guild names, and when two
  nonsense readings agreed a war was started. Measured on 12 real screens: map = one third ≥ 0.69 lit and the other
  two ≤ 0.03; overview = one half 0.55–0.86 lit, the other ≤ 0.09, middle third 0.36–0.64.
- Names: the white-letter mask also kept white snow and roofs next to a name, and its threshold lost thin strokes in
  a small window. The readings were of the scenery ("KEEEE", "S24—anag", "Navy").
- Japanese names are simply not in the English text data. With the Japanese data the real names read
  (ユキダルマ exact, ミドリカワ exact, one name off by its last character).
- The overview shows each guild's server (Global / Japan / …) next to its name, and "War Ends in 17h".
- The record site's player list per server (already used for "Find me") holds the official spelling of every
  ranked player: a reading that is one or two characters off can be matched to it without sending anything.
- A CJK font was needed to draw made-up names into the test picture: `apt-get install fonts-noto-cjk` (only to
  rebuild the fixtures; the tests use the committed pictures).

**Changed**
- **Map against overview** (`js/gwmap.js` `barKind`): the overview reader needs "one half lit", the map reader refuses
  it; a war is only started when BOTH guild names were read (`js/guild-watch.js`).
- **Names** (`js/gwmap.js`, `js/vision/readers/guild-fortress.js`):
  - `nameMask`: white patches that cannot be letters are dropped (touching the crop's edge, too tall, too big, too
    thick); threshold 170 instead of 190; crops read at 96 px instead of 64
  - languages: `js/vision/hub.js` can load other text data (`ctx.ocr(canvas, { lang, full })`); a name is read in
    English and, by the enemy's (or our) server tag, in Japanese / Korean / Traditional Chinese; without a tag and
    with a poor English reading the three are tried. `pickRead` decides; `cleanCjk` joins the characters
  - **official spelling**: `desktop/records.js` `near(world, text)` (+ IPC op `near`, `E7Desktop.records.near`)
    returns the players of that server whose name is 1–3 edits from the reading; one clearly closest → used and
    marked "✓ official"; several → offered
  - **correcting without knowing the script**: every box in "Seen in game" has the name's **picture from the game**
    above it and the close official spellings as buttons under it (a click swaps, so it can be taken back); a hint
    says that a name left as read still works, because the same reading is recognised again
- **Overview of a running war** (`js/vision/readers/guild-overview.js`, `js/layouts.js` `gwWarEnds`): servers of both
  guilds and "War Ends in 17h" are read; `guild:forts` carries `ourServer`, `enemyServer`, `endsIn`, `endsAt`; kept in
  `e7-gw-forts`; the war gets `endsAt` / `enemyServer` (`GuildApp.warEndsFromGame`) and the War tab shows "War ends in
  about 17 hours".
- New fixtures, names replaced by `tools/dev/redact-gw-screens.py` (new): `steam-gw-overview-war-wide.jpg`,
  `steam-gw-map-vortex-jp-window.png` (small window with title bar; made-up names in katakana, hiragana, kanji and
  Latin letters), `steam-gw-versus-wide.jpg`, `steam-gw-hall-wide.jpg`.

**Tested**
- `npm test` **161** (+4: `barKind`; servers / `cleanCjk` / `pickRead`; `nameMask`; `near` on a local server:
  moonpies385 → moonpie5385, 0Kameko → OKameko, ハナコサク回 → ハナコサクロ, ties, limits).
- Browser suite **34/34** clean. New `tests/e2e/gw-war-names.e2e.js`: hall and VS start nothing; overview → war vs
  the enemy with servers and end time; the small-window map → "Not the overview (a fortress map)", no new war,
  fortress names untouched; **5 of 5 names exact** (ハナコサン, みどりかわ, 山田太郎, moonpie77, KeepJP1), pictures,
  offered spellings, click to use one, save.
- English names on the older real maps (same fixtures as before): **45 of 49 exact, was 36** (Stinger 9/10 from 6,
  Darkwood 9/10 from 8, Domino 9/9, Crown 8/10 from 6, Log 10/10 from 8).
- The owner's real map (not committed): ユキダルマ, ミドリカワ, starry26, OKameko exact; ハナコサク回 for ハナコサクロ
  (the player list would correct it in the desktop app).
- Desktop (packaged Linux build): `newwar`, `war-reminder` pass.
- **Not tested:**
  - Korean and Chinese names (no screenshot; same path with other language data)
  - the official-spelling lookup against the real Japanese list (unit-tested with a local list; the Japan list is
    1.5 MB, Global 17 MB on first use)
  - the maximized map of the owner's last message (it was shown in the chat but not saved as a file here)
  - on the owner's PC

**Open**
- The guild hall ("Guild War in progress") and the VS screen are recognised as "not an overview" only; nothing is
  read from them yet (the VS screen has both guild names and servers large and clear). ROADMAP.
- Also on the overview and not read yet: my attacks left (3/3), both guilds' attack totals, standing defenders per
  fortress (7/7, 4/5, 5/5).
- The war "vs bit®Hole" on the owner's PC was started by the bug: press Undo on its banner, or Mark finished. The
  wrong fortress names are replaced the next time the overview is on screen.
- Latin look-alikes the picture cannot settle (O / 0, l / 1 / I) are only fixed by the player list or by hand.

---

## 2026-11-16 · #54 · RTA overlay only during an RTA draft; overlay cards no longer outlive their page · this commit (previous: `991ea55`)

**Asked for:** (screenshots of the lobby and a Guild War map with "Your preban: …" drawn on them) "prebans shouldn't
appear here until you're in an RTA match".

**Findings**
- The RTA page posted its overlay card whenever it had slot positions and a draft step. A fresh draft's first step is
  "my pre-ban", so the card was up all the time: lobby, Guild War, everywhere.
- Second cause, visible in the owner's last screenshot (app on the Guild War page, card still on the game): the
  overlay kept a layer until someone cleared it. A page that was closed or changed never did.

**Changed**
- `js/vision/readers/rta-draft.js`: publishes `rta:stage { stage, turn }` on every change of stage and every 4 s
  (`idle` included).
- `js/auto.js`: `rtaOnScreen()` = the watcher's stage is not `idle` (word from it in the last 15 s), else the screen
  detector's RTA screens, else the draft board seen in the last 20 s. While watching live, `postOverlay` shows nothing
  unless that is true (a screenshot file loaded by hand keeps its preview). Re-checked on `rta:stage`,
  `screen:changed`; cleared on `vision:stopped`.
- `js/overlay-bus.js` + `overlay.html`: a layer lives only as long as its page: what is shown is repeated every 5 s,
  the overlay drops a layer not heard from for 15 s, and a page that is left clears its layers at once (`pagehide`).

**Tested**
- `npm test` 157.
- New `tests/e2e/overlay-rta-gate.e2e.js`: live with no draft → nothing; match found → card; pre-ban → card; draft
  over → nothing; card up, RTA page left for the Guild War page → nothing.
- `rta-auto-full`, `live-gearscan-overlay`, `overlay-test` still pass (their overlay output unchanged).
- **Not tested:** on the owner's PC. The draft reader has still only seen one real draft screen, so "a draft is on
  screen" rests on its stage texts (match found, pre-ban, pick, ban, ready).

---

## 2026-11-15 · #53 · Handoff: documentation brought up to date, developer check scripts added · this commit (previous: `fd13791`)

**Asked for:** "Make sure to upload everything and document everything so another AI session can pick it up".

**Findings**
- Everything was already pushed (local and remote at `fd13791`), and every Windows build through #52 succeeded.
- `docs/HANDOFF.md` had stale parts: it still called the project a browser app with an optional desktop app, its
  code map lacked the modules of #44–#52 and most readers, the testing section said "74 tests" and "no real
  screenshots exist", the tail listed things as untested that the owner has since used, and there was no single
  place saying what is verified, what is waiting on the owner and what bites.
- `README.md` did not mention the official record site, top players, team plans, seasons or that Guild War reads
  the game.
- The real games used to judge the model (#45, #51, #52) existed only in the session's scratch folder, with one-off
  scripts: a next session could not repeat those checks.

**Changed**
- `docs/HANDOFF.md`:
  - new **§0 "Where things stand"**: who the owner is and how work reaches them, a table of every area with what is
    verified on their PC, what is waiting on them, good next steps, and the traps (prompt in Electron, package file
    list, `data-hero`, portraits, public repository, record-site approval, commit rules)
  - §1 rewritten (desktop app first; all pages incl. the watcher and the Top players tab)
  - §3 code map: `js/records.js`, `js/topmodel.js`, `js/teamplan.js`, `js/topstats.js`, a table of all seven readers
    and their events, the page parts for the record site, the desktop main-process files
  - §5 flows: suggestions with all source groups, the record site / top players chain, the RTA draft reader, Guild
    War from the screen, the updater's timing
  - §6 testing: current counts, how to run one browser test, which tests use real screenshots, the stand-in for the
    record site, the desktop checks and how to build for them, the real-games check
  - §7 keeps the per-feature notes; its stale ending is replaced; §8 commands are current and complete
- `README.md`: sections for official match records / top players and for Guild War reading the game; four more rows
  in the sources table; the development file list; the roadmap ticks; "start here" pointer for whoever continues.
- `docs/ROADMAP.md`: new "Next up" block (what needs the owner, what does not).
- `tools/dev/collect-top-games.js`, `tools/dev/model-report.js` (new): collect public top-player games the way the
  app does and print what the model, statistics and planner make of them. Output goes to `tools/dev/out/`
  (git-ignored: the records hold player numbers and are never committed).

**Tested**
- `node tools/dev/model-report.js` on the 10,615 games of #45: same numbers as recorded there (57% of 1,104 unseen
  games; who moves first 88.7%; third pick banned 0 of 21,230; a 5-slot plan from 43,142 teams in 91 ms).
- `npm test` 157; no app code changed in this commit, so the browser and desktop suites were not run again (last
  full run: #52, all green).
- **Not tested:** `tools/dev/collect-top-games.js` from its new place (same code as the session's one-off script,
  which ran once: 110 players, 1,100 lookups).

---

## 2026-11-14 · #52 · Whole-team plans: what to pick now and what to follow it with (E7DaT's planner) · this commit (previous: `dd20b18`)

**Asked for:** "and do everything else" (last item of the list: plans for the whole team instead of one pick at a
time, with a second plan in case a hero is taken or banned).

**Findings**
- Read E7DaT `plan.py` in full (587 lines). Its core: candidates per remaining slot, every team from them (up to
  120,000), a later-slot hero counted only by the chance the enemy has not taken it by then, early picks paying for
  counters still open, the value of a pick now = mean of the best three teams after it minus leaving it open, rank =
  top players' pick share × e^(weight × scale × value), two plans (best and clearly different).
- E7DaT's own measurements, taken over as they are:
  - valuing a team by the expected 4 v 4 after both bans made plans **worse**; it is switched off there → not ported
  - of the difference the model sees between options, about a third holds up → the number shown is damped (0.035 ×
    the difference of the log ranking scores)
- On the real games of #45: 43,000 teams for five open slots in about 55 ms, 1,000 teams late in the draft in 20 ms.
  Quick enough to run on every redraw of the draft.
- Not ported: similar-team records, heroes that need a specific ally, following a plan the user chose, "deny",
  the correction for heroes I do not own ("had you built it").

**Changed**
- `js/teamplan.js` (new, pure): `E7TeamPlan.search(engine, { own, enemy, taken, meFirst, pool })` → choices for
  the pick(s) now and up to two plans, each with the five heroes by slot, and for every later slot the chance the
  hero is still free plus two stand-ins. With a roster, only heroes I own (when I own enough of them).
- `js/topmodel.js`: `Policy.pair` (two slots picked together, from similar drafts).
- Draft tab (`js/app.js`, insights): card **Team plans** on my pick: "Plan A: now X + Y, then Z (86% still free;
  else A / B) … +2.0 pp" and "Plan B: a different team …". Clicking a hero of "now" picks it.
- `tests/_world.js`: the made-up test world, now shared by the model and the planner tests.

**Tested**
- `npm test` **157** (+7: slots per side and turn, a planted pair completed, no taken hero and no hero twice,
  ranking and shown numbers in the same order, the second plan differs, availability of later picks, only my own
  heroes, speed, joint pick share of two slots).
- Browser suite **32/32** clean; `tests/e2e/topmodel.e2e.js`: two plans on the draft tab, Plan A picks the planted
  partner of my hero now, clicking a planned hero picks it.
- Desktop (packaged Linux build): `topmodel`, `newwar`, `update-check` pass.
- Looked at with the real games (screenshot): two full plans after the most common opener, readable in the side
  column.
- **Not tested:** in a real draft on the owner's PC; whether following the plans wins more (E7DaT measured +0.6 to
  +1.0 points for looking ahead at a lower ranking weight, and "hard to say" at the weight used now).

**Open**
- The plans are not on the in-game overlay yet (only the single-pick suggestions are).
- The suggestion list (all sources added up) and the plans (top-player model alone) can disagree; both are labelled.

---

## 2026-11-14 · #51 · Turn order: who moves first, heroes that need the first turn (E7DaT's turn model) · this commit (previous: `5d7e7fd`)

**Asked for:** "and do everything else" (item: use the stored start readiness to say who moves first and warn when
the enemy can out-speed a hero that needs the first turn).

**Findings**
- Ported from E7DaT `stats.py` (`_turn`, `_turn_model`, the turn terms of `_fit` / `_residual_pass` / `_offsets`,
  step 4 of `_tune`) and `model.py` (`ft_logit`, `p_first`, `turn_z`, `turn_gain`), `recommend.py` (`turn_info`,
  `speed_threats`, threats by turn).
- The first turn = the side with the highest start combat readiness of all ten heroes. The model for it is its own
  logistic fit: a speed effect per hero, the players' own gear speed in the player terms, plus match-ups between
  heroes that often move first.
- **On the real games of #45** (6,734 usable):
  - who moves first is called right from the draft alone in **89%** of 1,104 unseen games
  - the two heroes that are the fastest of all ten in 98% and 94% of their games come out on top, and the match-up
    table says which of the two moves before the other, as E7DaT describes
  - the side that moves first wins 52.6%
  - several heroes win about 60% when their side moves first and about 30% when it does not
  - adding turn order to the win-rate model did **not** improve its predictions on this sample (log-loss 0.6803 with,
    0.6797 without), so the self-check left it out of the win rates. It decides again at every fit; the owner's
    collection is 3.5 times bigger. Shown either way.
- Fit time with the full search: 4.1 s for 6,734 games (was 2.7 s), in the background worker.

**Changed**
- `js/topmodel.js` (stored format 2: fitted once more after the update): `turnOf`, `turnModel`; turn terms in
  `fit`, `residualPass`, `step`, `offsets`, `estimate`; the self-check measures how well the first turn is called
  and whether turn order helps the win rate (`meta.useTurn`, `ftCalib`, `backtest.ftAccuracy`); per hero `sp`,
  `t1`, `t0`, `fast`, `tf`, `wr1`, `wr0`, `n1`, `n0`; `Model.ftLogit / pFirst / turnZ / turnGain` (inside `gain` and
  `logit` when in use); `Engine.turnInfo`, `speedThreats`, threats that take the first turn away; candidate rows
  carry `pf0` / `pf`.
- `js/logic.js` (source `top players`): "Your chance to move first: 37% → 100%", "Needs the first turn (wins 64%
  with it, 29% without); your side would have it in about 20%", "Gets the first turn it needs …", "(moves before
  it)" on open counters, "turn order ±x" inside the model's win-chance reason when it is in use.
- Draft tab: "… you move first in about X%". Data tab: how well the first turn is called and whether it is counted.
- Statistics page: lists "Moves first" and "Needs the first turn", a line in the hero details, the model-check tile.

**Tested**
- `npm test` **150** (+2: `turnOf`, planted fastest heroes found, a planted hero that needs the first turn, chance of
  the first turn, rows, threats, the reasons for my side and for the opponent's).
- Browser suite **32/32** clean; `tests/e2e/topmodel.e2e.js`: the planted opener's reason, the draft line, the turn
  lists, the tile ("who moves first: 87% right").
- Desktop: `tests/desktop/topmodel.js` (worker, stored, reused).
- Real games: see Findings.
- **Not tested:** with the owner's 23,888 games; equal gear is assumed (a much faster or slower account shifts all
  of this; E7DaT corrects for it with one's own match history, not ported).

---

## 2026-11-14 · #50 · Guild War: reminder before the next war; enemies marked beaten from the fortress map · this commit (previous: `cf87fd2`)

**Asked for:** "and do everything else" (Guild War part of the list: a reminder shortly before a war begins, targets
cleared from the "beaten" badges).

**Findings**
- The fortress-map reader already tells for every defender whether the badge ring is red (standing) or grey
  (beaten); it was only shown, never used.
- No enemy map among the owner's screenshots has a beaten defender (the beaten ones are on our own side's maps), so
  the enemy case is tested with the reader's event, not with a picture.
- The time of the next war is known since #46, rough to the hour.

**Changed**
- **Reminder** (desktop app):
  - `desktop/reminder.js` (new): one timer, one notification about 30 minutes before the war, once per war. Readings
    of the same war (up to 3 hours apart) do not repeat it; the earlier estimate wins; kept in `config.json`
    (`warReminder`) so it also fires after a restart. Clicking the notification opens the Guild War page.
  - bridge `E7Desktop.guildStandby({ beginsAt })` / `warReminder()`; called by the standby reader and by the Guild
    War page (so a guildmate's shared reading reminds this PC too). The standby banner says that a reminder is set.
- **Beaten from the map**:
  - `js/guild-app.js` `markBeaten(players)`: when an enemy fortress map is seen, defenders whose name is one of this
    war's targets get `beaten` from their badge, without a button (grey = beaten; red after an earlier grey = back
    to standing). Shared with the guild. Names the war does not have yet are left for "Save as this war's …", which
    now keeps the beaten state too.
  - `js/guildwar.js` `targetStatus`: a beaten target counts as cleared (all teams, also without a logged attack;
    `fromGame`), so summary, filters, "who can take what" and the dots follow.
  - card: "beaten (seen in the game)" and a line with when and who, with **Not beaten** to take it back; that
    correction is not overwritten by later readings in this war.

**Tested**
- `npm test` **148** (+2: reminder timing with a fake clock: 29 h ahead, the same war read again, the next war, an
  earlier reading, restart, already announced, less than 30 minutes left, nonsense; `targetStatus` with `beaten`).
- Browser: `tests/e2e/gw-fortress.e2e.js` (after the real Stinger map was saved: a map event with two known
  defenders beaten and one unknown name → 2 of 10 cleared, card line, "Not beaten", a later reading leaves the hand
  correction alone and puts another one back to standing); `gw-standby`, `gw-autowar`, `web-guild` still clean.
- Desktop (packaged Linux build): `tests/desktop/war-reminder.js`: the bridge schedules the time, keeps it in
  `config.json`, has it again after a restart.
- **Not tested:** the notification itself on Windows; a real enemy map with a beaten defender (colour rule is the
  one measured on our own side's maps in #39).

**Open**
- A wrongly read grey ring would show a target as cleared to the whole guild until someone presses "Not beaten" or
  the next reading shows it standing.
- Still unknown: what the game shows right before a war and right after one (screenshots needed).

---

## 2026-11-14 · #49 · Statistics page: my own numbers next to the top players', weekly trends · this commit (previous: `066d2b5`)

**Asked for:** "and do everything else" (the list of improvements offered after #48; this is the statistics part:
my numbers next to theirs, meta changes over time). Owner's PC: the 400-player update finished (33,953 games stored,
23,888 in use; the model named the winner in 58% of 6,006 games it had not seen).

**Changed**
- `js/topstats.js`: `trends(rows)` (each hero's pick rate in the newest 7 days against the 7 days before; needs 150
  games in each week), `sameBuild(mine, top)`.
- Top players tab (`js/topstats-ui.js`):
  - new column **Trend** (points of pick rate, week against week) and two lists "Picked more / less this week"
  - new column **Me**: my matches with the hero and my win rate (from History; the season choice there applies)
  - hero details, block **You**: my record with the hero against the top players' win rate; my build from gear.txt
    next to the builds top players use most ("same sets as 33% of top players" / "different from …")
  - the tab is wider than the others (up to 1420 px) so the twelve columns fit
- Not built: a list of all heroes I build differently (the owner's gear.txt import does not work with the Steam
  client, so there is nothing to compare yet; the per-hero line is there for when gear is known).

**Tested**
- `npm test` **146** (+2: trends with windows, ignored games and too-few-games; build comparison).
- Browser suite **32/32** clean; `tests/e2e/topmodel.e2e.js`: sort by my own matches, the "You" block ("6 of 6 … you
  do better than they do"), the trend lists and column.
- Looked at with the real games of #45: e.g. one hero went from 21% to 28% pick rate in a week.
- **Not tested:** the build comparison on the page with a real gear.txt (unit-tested only).

---

## 2026-11-14 · #48 · Seasons: my matches and the statistics per season; update checks at start (app and top-player games) · this commit (previous: `fa83e36`)

**Asked for:** "and is the rta stuff separated by seasons, also make the check for update happen on startup".

**Findings**
- Before this change:
  - top players' model: yes, by season (newest season; games of the season before are mixed in with falling weight
    until the new one has 10,000 games; a pre-season counts to its season). Nothing on screen said so.
  - my own matches, what the app learns from them, the History page: **not** separated.
  - the statistics page: no way to look at one season alone.
- The app's own update check already ran 10 s after start, but silently: nothing showed that it had happened, and a
  failed check (no internet yet) was not tried again.
- Top players' games were only fetched when "Update now" was pressed.
- The record site's season list has code, name, start and end; games carry their season code (`…f` = pre-season).
  The real fixture page is from July 2026 with code `pvp_rta_ss20f`, i.e. the pre-season after season 20.

**Changed**
- Seasons
  - `js/records.js`: `seasonTable`, `seasonForDate` (the season that started last before a date), `seasonOfMatch`
    (the site's code when the match has one, else by date); imported matches now keep `season`.
  - `js/records-app.js`: the season list is fetched once a day and kept in `localStorage['e7-records-seasons']`;
    `seasons()`, `seasonName()`, `storedSeasons()`, `modelFor(season)` (a model of one season alone, kept in
    IndexedDB `kv` under `model:<code>`).
  - `js/app.js` + History tab: new card **Seasons** with my record per season and the choice "count my matches from:
    all seasons / the current season only (switches by itself) / one season". The choice (`settings.seasonScope`,
    default: all) sets what History shows **and** what the app learns from my matches.
  - `js/topmodel.js`: `opts.onlySeason`; `meta.season` now says how many games of the season before are mixed in.
  - Statistics page and Data tab: a line saying which season the numbers are from and how much of the season before
    is mixed in; the statistics page can show one stored season alone (needs 400 usable games of it).
- Update checks at start
  - `desktop/updater.js`: the app update check runs 3 s after start, again after 5 minutes when it failed (up to 3
    times) and every 6 hours while the app is open. The menu shows "Last check 14:02: up to date (version)" /
    "version X is available" / "could not reach the update server" under "Check for updates…". A version answered
    with "Not now" is not offered again by itself.
  - `js/records-app.js`: top players' games are fetched by themselves 20 s after start (and every 30 minutes the
    age is looked at again) when the last update is older than 6 hours. Only after a first update by hand; switch
    "update when the app starts" on the card. It reads only what is new (usually one page per player).

**Tested**
- `npm test` **144** (+2: season table / season of a date / of a match; model per season and blending).
- Browser suite **32/32** clean:
  - new `tests/e2e/seasons.e2e.js` (stand-in site, clock set to 14 Nov 2026): season list kept; imported matches get
    `pvp_rta_ss20` from the site's `ss20f`; Seasons card (Fall 2 matches, Summer 13); "Summer only" → 13 matches
    shown and learned from; "current season" → 2; kept after a restart; update at start: not without a first update
    by hand, runs when 7 hours old, not when fresh, not when switched off
  - `tests/e2e/topmodel.e2e.js`: season line ("1,500 games of the season before mixed in at 55% weight"), "Summer
    2026 only" → 1,500 games, back to the newest
- Desktop (packaged Linux build): new `tests/desktop/update-check.js`: the menu line goes from "checking at start…"
  to "Last check <time>: …" without anyone asking; `topmodel`, `newwar` still pass.
- **Not tested:** the update dialogs on Windows with a real newer release; the season list's real names and time zone
  (dates are compared as written; a match within hours of a season's start could land in the neighbouring season
  unless the site gave its code); a real season change.

**Open**
- Default stays "all seasons" for my own matches, so nothing disappears by surprise; "current season only" is one
  choice away. Say if the default should be the current season.
- The stored models are fitted once more after this update (their signature changed).

---

## 2026-11-14 · #47 · "Top players" statistics page: hero table, hero details, pre-bans, openers, pairs, counters, builds · this commit (previous: `e567b35`)

**Asked for:** "can you make a statistics page that shows useful information regarding the stats from top players'
games".

**Findings**
- Everything needed is already in the stored model of #45 (per hero: pick rate, win rate, skill-adjusted strength,
  pre-bans by role, opening picks, bans, pick order, start readiness; pair and counter tables). Builds (artifact +
  gear sets) are in the stored games.
- With the real games collected for #45 (6,734 usable): the plain win rate and the skill-adjusted strength often
  disagree (a hero with 59% win rate has −1.5 points of strength: its users are simply better players), so both are
  shown side by side.
- The app opens its hero card for anything marked `data-hero`; the page's own rows must not use that attribute.

**Changed**
- New tab **RTA → Top players** (`rta.html` `#tab-top`):
  - four headline numbers: games in use, players seen, first-pick win rate, the model's self-check
  - hero table, sortable by every column, with search and a minimum-games filter: picked, win rate, strength,
    pre-banned by first-pick / second-pick players, opening pick, banned when picked, moves first, games
  - click a hero: best / worse with, good / struggles against, in which pick it is taken, how top players build it
    (artifact + sets, share, win rate), and a button to the app's hero card
  - lists: pre-bans with the first pick, pre-bans when picking second, opening picks, strongest pairs, biggest counters
  - an explanation when nothing is collected yet or the model is not ready
- `js/topstats.js` (new, pure): `overview`, `heroes`, `sortRows`, `partners`, `matchups`, `topPairs`, `topCounters`,
  `prebans`, `openers`, `builds`.
- `js/topstats-ui.js` (new): draws the tab; redraws when the model changes (`E7RecordsApp.onTop`).
- `js/records-app.js`: `onTop(fn)`, `names { artifact, hero, set }`. `js/app.js`: the tab's render hook.
- `css/styles.css`: `.ts-*`. One blue for "how much" bars; blue / red around a middle line for better / worse than
  average (the pair passes the colour-blind separation and contrast checks on the app's dark panel); every bar has
  its number next to it.

**Tested**
- `npm test` **142** (new `tests/topstats.test.js` ×5: rows, sorting with missing values, partners / match-ups from
  the hero's own side, lists, builds).
- Browser suite **31/31** clean; `tests/e2e/topmodel.e2e.js` now also opens the tab: headline numbers, sort by
  strength (planted strong hero first) and by second-pick pre-bans (planted hero first), search keeps the focus, hero
  details (planted partner under "Best with", pick order, builds), the app's own hero card does not open, the lists.
- Looked at with the 10,615 real games of #45 loaded (not committed): layout fits the page at 1500 px, real names and
  portraits, plausible content (e.g. one hero pre-banned by 91% of second-pick players).
- **Not tested:** in the desktop app on Windows with the owner's collection; windows narrower than about 1250 px (the
  table then scrolls sideways).

**Open**
- Not shown yet: change over time (pick rate this week against last), the pick policy for a given draft position,
  my own numbers next to the top players'.

---

## 2026-11-14 · #46 · Guild War standby page: "no war running, next war in 29 h" is recognised · this commit (previous: `e5cefd6`)

**Asked for:** (two screenshots of the standby page: maximized, and in a small window next to the app) "that is the
guild war standby page if no guild wars are around, so detect that since there is no guild war for today, war begins
in 29 hours". The same message showed the record features working on the owner's PC.

**Findings**
- The standby page has, in the middle from top to bottom: "2026-3 Season", "Guild War Standby", a sentence on a dark
  band, "War Begins" / "in 29h", then three buttons (Team Formation is green, Battle Log and War Ranking dark).
  Everything is centred and scales with the picture height, the same in the 2000×1070 screenshot and the small window.
- The existing overview reader does **not** take this page for an overview ("no shield / swords switch"), so it did
  not start a war from it. The "started by itself" banner in the owner's screenshot came from an overview read
  earlier. Nothing closed that war again once the game showed standby: fixed here.
- A Guild War page opened later used a stored overview reading up to 12 hours old, even when the game had shown the
  standby page since.
- Owner's PC (Windows, from the screenshot), first real use of #44: "Find me" found the account on Global, the import
  read 97 games, the top-player update was at player 33 of 200 with 3,262 games.

**Changed**
- `js/gwmap.js`: `STANDBY` places, `standbyRect`, `isStandbyTitle`, `standbyMinutes` ("in 29h", "in 1d 5h", "in 45m";
  mends OCR slips), `greenShare`.
- `js/vision/readers/guild-standby.js` (new reader; `vision.html`, `live.html`):
  - every pass, cheap: is the green button where the standby page has it?
  - then the title must read "Guild War Standby", then the countdown and the season are read
  - published after two passes agree: `guild:standby { minutes, beginsAt, season, text }`; kept in
    `localStorage['e7-gw-standby']`; while the page stays open it is read again once a minute
- `js/guild-app.js` / `guild.html` / `js/guild-watch.js`:
  - War tab banner `#war-standby`: "No Guild War right now … next war begins in about 29 hours (around <day, time>)",
    counted down from the reading; gone when a war is started after it or when the time has passed
  - a war still open is **marked finished** (shared with the guild), with **Undo**; after Undo it is left alone for
    12 hours
  - the next war's time is shared in the guild's settings record (`nextWar`), so guildmates see the banner too
  - a page opened later uses whichever the game showed last: the standby page or an overview

**Tested**
- `npm test` **137** (+1: title, countdown formats and OCR slips, places at two window sizes, green share).
- Browser suite **31/31** clean; new `tests/e2e/gw-standby.e2e.js` on the owner's two real screens (new fixtures
  `steam-gw-standby-wide.jpg` 2000×1070 and `steam-gw-standby-window.jpg`, the small window cut from the desktop
  screenshot, title bar included):
  - both read "no war running · next war in 29 h", season 2026-3 (the window one after the title bar is cut from the
    pixels: 1162×654)
  - not taken for standby: our overview, a fortress map, the enemy defense screen, the RTA ban screen, the lobby
  - Guild War page: banner; open war finished + Undo; after Undo another reading leaves it alone; an overview read
    afterwards starts that war and hides the banner; pages opened later follow the last thing the game showed
- **Not tested:** live on the owner's PC; other countdown forms ("in 45m", "in 1d 5h" are guesses, only "in 29h" was
  seen); the game in another language (the title is matched in English).

**Open**
- The game shows whole hours, so "begins around" can be up to an hour early.
- What the game shows between "standby" and the war (matching / preparation) is not known yet: a screenshot helps.
- The banner in the owner's screenshot belongs to a war started from an earlier overview reading; which guild name
  was read there is not visible. If it was wrong, Undo removes it; the standby page now finishes it either way.

---

## 2026-11-14 · #45 · Win-rate model, pick policy, ban and pre-ban advice from top players' games (E7DaT's statistical core) · this commit (previous: `baaa1c2`)

**Asked for:** the rest of "add the record site, all of it": use the collected top-player games the way E7DaT does,
not only as plain win rates.

**Findings**
- Ported from E7DaT (MIT; `stats.py`, `model.py`, `policy.py`, `recommend.py`), read in full first:
  - which games count: both players Legend / Emperor (1.0 / 0.6, multiplied), last 60 days, previous season blended
    out as the new one fills
  - the fit: logistic regression with hero effects, **player skill** (players with ≥ 12 games, else their grade),
    first-pick bias, a popularity trend; then pair / counter / first-or-second-side effects from what the fit gets
    wrong, pulled towards 0 when games are few; two rounds
  - a self-check: a model built without the newest ~1,000 games predicts them; this picks the pull strengths and a
    scale against overconfidence
  - pick policy: share of top-player drafts with a hero in this slot, backed off from all drafts to drafts sharing
    my picks and the enemy picks visible at that moment
  - candidates: gain, risk from counters still open, discount for heroes that get banned a lot; pre-bans by role;
    final ban by expected win rate after both bans
- **Checked on real games** (collected for this check the same way the app does: 110 ranked players, 1,100 lookups,
  10,615 games, kept outside the repository):
  - 6,734 games usable; fit with the full search 2.7 s; stored model 418 kB
  - held-out 1,104 newest games: winner named in **57%**, log-loss 0.680 against 0.693 for a coin; predicted and real
    win rates agree per band (e.g. predicted 58% → real 60%, predicted 67% → real 67%)
  - a draft decides only part of a match, so 55–60% is what such a model can reach (E7DaT reports the same range)
  - the model's first choice for the second side's third pick was the real pick in 21%, in its top five in 60%
- Seen in the real games, and used:
  - **the third pick of a side is never banned** (0 of 21,230 picks; last pick banned in 50%, fourth in 29%)
  - top players pre-ban very differently by role (one hero is pre-banned by 90% of second-pick players and rarely by
    first-pick players), so pre-ban advice uses the role
  - first pick wins 52%
- Changed on purpose from E7DaT: it is updated daily and weighs the newest day 1.0, older days 0.2; this app is updated
  when the owner presses a button, so the last 14 days weigh 1.0 and older games 0.5.

**Changed**
- `js/topmodel.js` (new, pure): `build(rows)` → stored statistics; `Model` (position → win rate, `gain` with its
  parts); `Policy.slot`; `Engine` (`rows`, `prebans`, `firstPicks`, `bans`, `winrate`).
- `js/topmodel-worker.js` (new): the fit runs in a background worker, the app stays usable.
- `js/records-app.js`: after an update (and at start) the model is fitted, kept in IndexedDB `e7-records` (now
  version 2, store `kv`, key `model`) and reused while the stored games are the same. Data tab: what it is built on
  and its self-check result. Draft tab `#top-model-line`: win chance for the board as it stands; with 5 v 5 the best
  ban and which of my heroes they will likely ban.
- `js/logic.js`, source **`top players`** (same switch as before):
  - pick reasons: "Top-player model: +2.3 pp win chance (hero +1.1, with A +0.8, vs B +0.4)", "Top players pick it
    at this spot in X% of similar drafts", "Still open against it: A, B (−X pp risk)", "Banned in X% of top players'
    games when picked"; these replace #44's plain win rates when a model exists (≥ 400 usable games)
  - final ban: "banning it is worth +X pp"; **game rule: the third pick cannot be banned** (never suggested now, also
    without the model)
  - pre-bans: "Top players pre-ban it in X% of their drafts as first / second pick"; lowered for heroes I play a lot
- `js/app.js`: `ctx.topModel`, `ctx.nameOf`, `ctx.myUse`.

**Bugs found and fixed while building**
- With the model present, the final-ban list still added #44's plain win rates for the same games → only one of them.
- The third-pick rule first applied only with all five picks; it holds from the third pick on (post-ban risk).

**Tested**
- `npm test` **136** (new `tests/topmodel.test.js` ×8: a made-up world with planted effects: strong hero found, good
  players' favourite NOT mistaken for a strong hero, pair, counter, first-pick bias, self-check beats a coin, policy
  back-off, risk, ban-guard slot, pre-bans by role, final ban, JSON round trip).
- Browser suite **30/30** clean; new `tests/e2e/topmodel.e2e.js` (6,000 made-up games between real heroes put into the
  records database): fitted in a worker, Data tab line, pick reasons naming the ally / enemy, win-chance line,
  pre-ban idea, final ban with the third pick refused and "they will likely ban", after a restart the stored model
  (no second fit), source switched off → no model reasons.
- Desktop (packaged Linux build): `tests/desktop/topmodel.js` → fitted **in the worker** under the app's own page
  protocol, stored, reused after a reload; `records-live`, `newwar` still pass.
- Real games: see Findings.
- **Not tested:** on Windows; with the owner's own collection (first run 200 players ≈ 15–20 minutes); how the
  advice reads during a real draft.

**Open**
- Not ported yet (ROADMAP): turn-order model (who moves first), ban forecast, similar-team records, heroes that need a
  specific ally, the team planner (whole-team plans), reasons from the opening rule.
- The weights that turn model numbers into suggestion points (`W.topModel` 0.8 per pp, capped; `topPolicy`,
  `topBanned`, `topPreban`) are first guesses; "Tune from my matches" can scale the whole `top players` group.
- The model assumes equal skill and gear on both sides.

---

## 2026-11-14 · #44 · Official record site: own match history, opponent scouting, Guild War player lookup, top-player statistics · this commit (previous: `6149af3`)

**Asked for:** "yes add the record site, all of it and what details did you need i can send them now" (the owner's OK
for the lookups that waited since #41).

**Findings** (checked against the live site on 2026-11-14, public data only)
- The site (epic7.onstove.com/gg) reads its data with `POST https://e7api.onstove.com/gameApi/<name>?…&lang=en`; the
  server wants the site's `Origin` / `Referer` headers. Undocumented. Used: `getSeasonList`,
  `getWorldUserRankingDetail` (10 rows per page, top 100), `getBattleList` (10 games per page, a player's last 100).
- A player is addressed by a **number** (`nick_no`) plus server. Name → number comes from one public file per server
  (`static-pubcomm.onstove.com/gameRecord/epic7/epic7_user_<world>.json`; Global 17 MB, Asia 12 MB, Korea 4.8 MB,
  Europe 4 MB, Japan 1.5 MB). So a name never has to be sent anywhere: the file is downloaded and searched on the PC.
- One game holds: both sides' 5 picks in pick order, the banned hero, pre-bans, first pick, result, both grades,
  every hero's artifact and gear sets, and the combat readiness each hero started with (speed order).
- The Fall 2026 season ended today: the current (pre-season) ranking is empty, so the top players come from the
  season before.
- A new main-process file must be in `desktop/package.json`
  `build.files` or the installed app does not start. Missed at first, caught by the packaged-app test; now a unit test.

**Changed**
- `desktop/records.js` (new, main process): the only place that talks to the record site. Fixed list of allowed
  lookups and parameters, one request at a time 0.35 s apart, retries with growing waits, the server's player list
  cached for 3 days in the app's data folder. Bridge: `ipcMain` `e7:records` (only for the app's own pages) →
  `E7Desktop.records { game, find, status }` in `desktop/preload.js`.
- `js/records.js` (new, pure): `parseBattle`, `toMatch` (a game as one of the app's matches), `summary` (a player's
  habits), `crawl` (ranking → players → their games, opponents at Legend / Emperor join the queue, only pages newer
  than what is stored), `toStatsMatches` (one entry per game, both players Legend / Emperor, last 60 days).
- `js/records-app.js` (new):
  - **RTA → Data → Official match records**: server + in-game name → "Find me" → "Import my matches now" (last 100
    games). Stored as match source **`official record`** (switchable like every source). A game the app already
    recorded itself (within 3 hours, same heroes) is not added twice. Options: import after each match (4 and 12
    minutes after a draft ends, and at start), look up my opponent during a draft.
  - **Draft tab**: the opponent's name (read from the screen or typed) is looked up on my server first, then the
    others → panel `#records-opp`: grade, win rate, most picked, pre-bans, first picks, usually fastest; for every hero
    they have on the board: artifact + sets they use and the combat readiness it starts with.
  - **Top players**: "Update now" follows 100–400 players (default 200) and builds statistics from games where both
    players are Legend / Emperor. Kept in IndexedDB `e7-records`.
- `js/logic.js`: two new, separately labelled sources in `scoreCandidate`:
  - **`top players`** (`ctx.topStats`, from 30 games on): hero win rate, win rate against an enemy pick, with an ally,
    pick rate. Switch: Suggestion sources → "Top players' games".
  - **`official record`** (`ctx.recordProfile`): "Name picked it in X% of their last N arena games" when predicting the
    opponent's pick. Switch: "Opponent's official record".
- `js/guild-app.js`: enemy cards get **Arena record** (desktop only): the player's arena habits, and how the heroes of
  their defense are built in the arena. Labelled as arena data (a Guild War build can differ).
- `desktop/package.json`: `records.js` added to the packaged files.

**Bugs found and fixed while building**
- Packaged app did not start (`Cannot find module './records'`): file list, see above; guarded by
  `tests/desktop.test.js`.
- Top-player statistics counted every game twice and the pick rate was halved → one entry per game.
- Opponent panel did not appear when the name was typed (typing does not redraw the draft) → listens to the field too.

**Tested**
- `npm test` **128** (new: `tests/records.test.js` ×6: parsing one real page of games, match conversion, summary,
  seasons, crawl against a fake site, transport against a local server incl. retries and the refused lookup,
  suggestion reasons; `tests/desktop.test.js` +1 package list).
- Browser suite **29/29** clean; new `tests/e2e/records.e2e.js` against a stand-in site serving one real page of games
  (names replaced): import 10 → again 0 new; opponent found on Korea after Global / Europe / Asia; reason "Rival01
  picked it in 80% of their last 10 arena games (+4)"; build line "A Symbol of Unity + Might / Speed (4 of 8 games) ·
  starts at ~96% CR"; top-player update; Guild War card.
- **Live, inside the packaged app** (`tests/desktop/records-live.js`, Linux build, 11 real lookups): seasons, ranking
  10 rows, a ranked player's page 10 of 10 games parsed (24 heroes, 22 with builds), Japan's player list downloaded
  and searched in 1.6 s (second search 0 ms), a lookup outside the list refused, a 2-player collection run stored 40
  games → 20 Legend / Emperor games, 53 heroes; no page errors.
- Desktop: `newwar`, `overlay-status` still pass.
- **Not tested:**
  - on Windows (the owner's PC)
  - "Find me" with a real account name (no name was typed here on purpose); the 17 MB Global list
  - a full 200-player run (about 2,000 lookups, 12–15 minutes)
  - import right after a real match (how quickly the site lists a finished game: 4 / 12 minutes is a guess)
  - the app's own recording and the site's copy of the same real match being recognised as twins

**Open**
- The lookups are undocumented and can change or be blocked without notice; the feature then reports the error and
  everything else keeps working.
- Top-player statistics reuse the app's own counting (`RTALearn.buildStats`): descriptive win rates. E7DaT's fitted
  win-rate model, pick policy and team planner are **not** ported yet (ROADMAP).
- Fixture `tests/fixtures/records/battle-list.json`: one real page of public games with names and player numbers
  replaced.

---

## 2026-11-14 · #43 · Guild War defense 6/6 on the real screen; hero pictures cached between starts · this commit (previous: `8bce55e`)

**Asked for:** still "anything that works in the meantime".

**Findings**
- The three Guild War defense icons the reader was "unsure" of since #34 (blamed on skins) were **new heroes missing
  from the roster**: Rhianna and Luciella, Lisette, Renoa. With #41's roster they get the right best match.
- Two right matches then missed the certainty rule by a hair (Kawerik 0.90 with lead 0.09, Lisette 0.87 / 0.08): a
  similar-looking new hero now scores close behind.
- Evidence for a second rule, from the owner's real screens with the full roster (40 faces of the pre-ban grid, checked
  on a contact sheet, plus the 6 Guild War icons):
  - every match scoring ≥ 0.86 is right
  - no wrong match scores above 0.76
  - The grid's top rows, which the app couldn't name at all before, are now matched correctly too (Tidal Rift Elvira,
    Ivana, Salome, Ruiza, Aki, Shepherd of the Dark Diene, …).
- Adding the 67 round skin icons from the asset repository changed nothing on these screens, so they are not added.
- Every session downloaded about 850 small pictures (458 wide portraits, 391 round icons) before its first draft.

**Changed**
- `js/faces.js` `isConfident`: also sure when score ≥ 0.86 and lead ≥ 0.07 (only for the default call; callers that pass
  their own thresholds are unchanged).
- `js/vision/readers/rta-draft.js`: computed templates are kept in IndexedDB `e7-templates` (wide portraits and round
  icons; valid for the same picture list and calendar month) and reused on the next start.
- Tests: `gw-defense` and `teach` now correct a recognised icon (there is no unsure one left on that screen);
  `rta-draft` checks a second start.

**Tested**
- `npm test` **121**.
- `gw-defense.e2e.js` on the real enemy screen: **6/6 recognised** (was 3/6 in #34, 4/6 after #41): Rhianna and
  Luciella, Lionheart Cermia, Kawerik · Frieren, Lisette, Renoa; the editor is prefilled with all six; a correction is
  still learned.
- `gw-fortress.e2e.js` (the 2000×1070 enemy screen): 6/6.
- `faces-real.e2e.js`: no unconfirmed face named confidently; known faces 14/15 plain, 15/15 with the badge filter (as
  before).
- `rta-draft.e2e.js`: second start → wide and round templates from the cache, **0 picture downloads**, BAN screen
  10/10.
- Browser suite **28/28** clean.
- **Not tested:** the cache inside the desktop app on Windows (same browser engine).

**Open:** the names of the six defenders were judged by eye against the screenshot (no in-game confirmation).

---

## 2026-11-14 · #42 · Hero mechanics as a suggestion source: RTA reasons, hero card, Guild War warnings (E7DaT knowledge) · this commit (previous: `edc1629`)

**Asked for:** "Anything work in the meantime, work on that" (while the owner decides about the official record site).
Chosen: the part of E7DaT that needs no outside lookups, its bundled hero knowledge.

**Findings**
- E7DaT's `assets/knowledge.json` (MIT, frozen 2026-11-14) holds:
  - mechanic tags for 272 heroes (38 tags, e.g. "blocks Souls", "revive", "front-line guard", "turn catch")
  - 23 rules "tag A blocks tag B" with an English sentence for each side
  - per hero and rule, how much more top players pick the blocker in that spot and how the victim's win rate changes
    (from 40,300 Legend/Emperor games)
  - the builds top players use (artifact + sets, share, start CR) for 56 heroes; the 12 usual openers
- Its build strings are Korean; the file's own tables translate every artifact and set (nothing left untranslated).
- E7DaT's filters matter:
  - a caution is dropped when the victim still does well against that mechanic, or when top players don't avoid that
    opponent
  - artifact-based rules only count for hero pairs the records single out
  - Without those the notes would be noisy (81 heroes have "extra turns").
- The game text in it is derived tags and short paraphrases; the few lines that closely paraphrase in-game effect text
  (artifact effects, exclusive equipment, `needs.why`) are not shown as text in the app. Artifact names are shown.

**Changed**
- `tools/make-e7dat-knowledge.py` → `js/sources/e7dat-knowledge.js` (English only, 36 kB).
- `js/knowledge.js` (new, pure): `mechanics`, `versus`, `notesFor`, `threats`, `builds`, `opener`.
- RTA:
  - `scoreCandidate` takes `ctx.knowledge`: reasons (my pick shuts down theirs; "top players pick it N× more here" when
    the records say so) and cautions (theirs shut mine down, with the pp when it is large), capped at +2 / −2.4
  - source label **E7DaT knowledge** on each; its own switch in Data → Suggestion sources (`useKnowledge`, on by
    default) and its own weight group
- Hero card (all pages): "Mechanics and top-player builds" block with the source and its date.
- Guild War:
  - every open defense team shows "Watch for: front-line guard (Boss Arunka) · blocks Souls (Belian) …"
  - the attack window lists what the defense does to the heroes typed in and what they do to it
- Docs: SOURCES (row 8 extended), HANDOFF, ROADMAP, E7DAT_NOTES.

**Tested**
- `npm test` **121**. New `tests/knowledge.test.js`:
  - each filter on a small made-up set (proven reason, proven caution, victim does well, not avoided, strict pair only,
    contradicted reason, non-warning rule)
  - the suggestion engine adds labelled notes; weight 0 switches them off
  - the real file: Boss Arunka's front line vs Kawerik's single-target skill, and no Korean left in builds
- New `knowledge.e2e.js`:
  - RTA with Boss Arunka picked by the opponent: suggestion rows carry "E7DaT knowledge" reasons (e.g. Desert Jewel
    Basar "Turns barriers into damage (vs Boss Arunka) · top players pick it 6× more here"); switched off → none
  - hero cards of Boss Arunka (front-line guard; Proof of Valor / Crown of Glory + Immunity + Protection, 32% each) and
    Zio (opener)
  - Guild War defense card "Watch for: …"; attack window: "⚠ Kawerik: Boss Arunka: single-target key skill can't
    reach past the front line", "✓ Ruele of Light: … (vs Zio) · top players pick it 1.5× more here"
- Browser suite **28/28** clean.
- **Not tested:** whether the weights (+0.6 / +1.0 per reason, −0.8 / −1.2 per caution) sit well next to the owner's
  notes in real drafts; they can be scaled with the source's weight.

**Open:** the knowledge is a snapshot of November 2026 (new heroes after that have no tags); E7DaT's "needs an ally"
table and per-pair counter lists aren't used yet.

---

## 2026-11-14 · #41 · RTA draft read with no calibration (from E7DaT); newest heroes added to the roster · this commit (previous: `dcf7313`)

**Asked for:** the owner supplied `E7DaT-main.zip`: "Use this to help you create the perfect application. Especially for rta
and guild war".

**Research (the archive was unpacked into its own folder and only read; none of its code was run)**
- E7DaT 1.0.0 (ohrgon-game, MIT) is a Python World Arena draft assistant for the same Steam client: it reads the draft from
  the screen and recommends from top players' match records. Nothing in it is about Guild War.
- Its measured draft layout fits the owner's real BAN screenshot exactly (10 card boxes, the stage text box, the pre-ban
  row). **My by-eye pre-ban row was ~5% of the height too high**: that alone explains "pre-bans aren't even detected".
- Pick cards show the hero's **wide portrait** (`{code}_l.png`, skins `_sNN_l`; community repository
  CeciliaBot/E7Assets-Temp: 400 heroes, 66 skins), mirrored on my side.
  - E7DaT matches SIFT features. My own SIFT run (written from its description) on the 1340×754 JPEG-sourced fixture
    read only 4 of 10 cards, but it showed that the portrait is always drawn at the same place and scale.
  - So a direct masked correlation at that fixed geometry works, with no OpenCV needed: all 10 cards right.
  - Pinning the alignment to 1 pixel raised scores to 0.85–0.98 (a greyed-out card 0.66, lead 0.11).
  - On five screens without cards nothing passes the confidence rule.
- **The official hero list lags:** 6 of the 10 heroes on that screen (Estelle, Haru, Rhianna and Luciella, Tidal Rift
  Elvira, Shepherd of the Dark Diene, Eye of the Abyss Fumyr) aren't in it at all.
  - The Fribbels dataset (RexQian) has 24 such heroes with element and class.
  - The official site has no icons for them (HTTP 403); the asset repository does.
- Stage texts ("Your Turn" blue, "Opponent's Turn" red, "BAN", "Ready", "First Pick", "Select Pre-Ban Hero") are plain;
  E7DaT's crops exist for English, Korean and Japanese.
- A confirmed card of mine has a solid blue band (E7DaT: ≥ 0.43 of the band; the real screen here: 0.44–0.76); a hero
  only clicked doesn't.
- E7DaT's data comes from the official record site's own lookups (`e7api.onstove.com/gameApi`, undocumented, called
  imitating the site). One `getSeasonList` call answered; a further probe was **blocked by this session's safety
  check** and not retried. Own-history import, opponent scouting and the statistics model therefore wait for the
  owner's decision (docs/E7DAT_NOTES.md has the full study, written with a sub-agent's read-through of the other
  5,000 lines).

**Changed**
- `js/wide.js` (new, pure): card boxes, patch geometry, portrait templates (enemy orientation + mirror), coarse-then-fine
  masked correlation at 1-pixel steps, confidence rule.
- `js/draftscreen.js` (new, pure): template matching for the stage texts, text colour, confirmed-card check, and a
  `Tracker`:
  - stages: idle / versus / pre-ban / pick / ban / ready; whose turn, turn number, first pick
  - a hero counts on the second identical read; hovered heroes are `held`; picks are never dropped
  - the draft is handed over 10 s after the texts disappear
- `js/vision/readers/rta-draft.js` (new, in the game watcher):
  - language found by itself (en / ko / ja); FIRST PICK marker on the versus screen
  - cards against wide portraits (loaded once per session, 12 at a time); pre-ban icons with the face matcher
  - any window shape: unverified anchors are tried and the working one kept
  - publishes `rta:draft` / `rta:draft-end`
- `js/auto.js`: takes the watcher's board (`onWatcherDraft`); its own slot reading doesn't touch the draft for 20 s after.
- `js/logic.js`: pre-bans nobody saw become placeholders (`UNSEEN`), so picks aren't held back; `draftView` skips them.
- `js/layouts.js`: pre-ban boxes from E7DaT's centres and radius.
- Roster:
  - `js/gear.js` keeps element / class / rarity from the Fribbels data; snapshot refreshed (393 heroes)
  - `RTARoster.extraHeroes` / `allHeroes`, `js/sources/all-heroes.js` (`RTASources.allHeroes`, each hero keeps its source)
  - used by the RTA app, hero info, Guild War, Gear, Teach heroes and the readers
  - `PORTRAIT_URL` uses the asset repository for heroes the official site has no icon for
- `js/sources/draft-labels.js` (`tools/make-draft-labels.py`), `js/sources/wide-portraits.js`
  (`tools/update-wide-list.py`).
- **Bug found by the suite:** displayed portraits used `crossorigin` on some pages and not on others, at the same
  address in one cache (the #34 problem again, from the display side). All displayed portraits are plain now; tests that
  build fake screens load them through `PORTRAIT_URL_CORS`.
- Docs: `docs/E7DAT_NOTES.md` (study + porting plan), SOURCES rows 8–9, HANDOFF, ROADMAP.

**Tested**
- `npm test` **118**. New `tests/draft.test.js`:
  - synthetic cards matched on both sides, shifted ±4 px and greyed out; empty / unknown cards rejected
  - text template found inside its search area, red vs blue
  - confirmed-card band
  - a whole tracked draft: versus → pre-ban → hover → confirm → turn change → bad reads → ban → end → the app's board
    and draft
- New `rta-draft.e2e.js` on real screens:
  - BAN screen: stage "final ban", **10/10 cards**, my five look confirmed (0.44–0.76)
  - the RTA page's draft shows both teams with no calibration
  - the same picture as a 2000×1070 window: 10/10
  - arena menu, match found, Guild War, Victory: idle, nothing read
  - both pre-ban pickers: stage "pre-bans", nothing read
  - versus screen: opponent picks first (the older OCR test agrees)
- Browser suite **27/27** clean.
- **Not tested:**
  - a real picking-phase screen (pre-ban icons at the new positions, hover vs confirm, turn counting)
  - Korean / Japanese screens
  - the desktop app on Windows

**Open / assumptions**
- One positive real frame so far; thresholds come from it and four negative frames.
- About 460 small picture downloads on the first draft of a session (cached by the app's HTTP cache for revalidation).
- The official record site lookups: the owner decides (see ROADMAP).

---

## 2026-11-13 · #40 · New war works in the desktop app + wars start by themselves from the game; bug sweep · this commit (previous: `21afb7b`)

**Asked for:**
- "I CANT ADD A NEW WAR, it should automatiacally be able to tell by looking at the guild name etc"
- "check for any other bugs"

**Findings**
- **New war did nothing in the desktop app:** it asked for the guild name with `window.prompt()`, which Electron doesn't
  support (no dialog, nothing happens).
  - Six more questions used it: RTA preset name, meta / match-source names, the drafting-help count, the invite-link
    fallback.
  - The browser tests didn't catch it because Chromium does support `prompt()`.
- **Guild names on the overview:** both sit in the left panel (ours by the green bar, the enemy's by the red one),
  pinned left, at the same place on both sides' overviews, wide and 16:9.
  - OCR on the owner's three overviews: "<our guild> … Global" and "<their guild> … Global" every time; only the server tag
    and a symbol need dropping.
- **Bug sweep:** an independent review of the code changed since #35 found 6 issues; all confirmed by reading the code
  or reproducing them, all fixed:
  1. A stale enemy guild name (from an earlier reading) could pick or start the wrong war, or put fortress names on the
     wrong war.
  2. A war you finished or undid was started again whenever the Guild War page was reopened (within 12 h).
  3. Every overview reading reached the Guild War page twice (bus + storage event). Two wars vs the same guild could be
     started at once. This happened in the browser test: fortress names on one war, the page showing the other.
  4. One unchecked reading (a 1–2 letter fragment, or a misread) could start a war and finish all others for the whole
     guild.
  5. Title bar NOT cut when the game's picture starts with its black band (RTA screens) and the window isn't 16:9 (the
     owner's 2560×1392). Readers were ~30 px off there, and the overlay jumped every 3 s. Reproduced with a synthetic
     picture.
  6. With the window tracker failing (the overlay covers the display), the overlay still used window fractions, so
     drawings were off by up to ~48 px at the owner's size.
  - Also: the guild page gave up waiting for Firebase after ~3 s; names missing from a reading were filled from the
    PREVIOUS war's names.
  - The old Linux test build still had `prompt()`: rebuilt. The owner gets the fix with the next release.

**Changed**
- `js/ask.js` (new): `E7Ask` dialogs (text, multi-field form, show-to-copy). All seven `prompt()` calls replaced
  (`js/app.js`, `js/auto.js`, `js/guild-app.js`). Loaded on every page.
  - `tests/no-prompt.test.js` fails if any page script calls `prompt()` again.
- **New war** is a form (enemy guild + season). It notes that watching the game does it by itself.
- `js/layouts.js`: `gwOurGuild`, `gwEnemyGuild` (left).
- `js/gwmap.js` `cleanGuild`.
- `js/vision/readers/guild-overview.js`:
  - reads both guild names two ways, keeping only a name both agree on (≥ 3 characters)
  - stores only this reading's enemy guild
  - takes missing fortress names from the last reading only if it's the same enemy
  - reads a single fortress label on its own when the band passes miss it
- `js/guild-app.js`:
  - `startWar` (finishes other active wars)
  - `warFromGame`, one at a time: selects the active war vs that guild, otherwise starts it with an **Undo** banner
  - never restarts a war vs that guild started in the last 5 days (any status) or one you undid
    (`e7-gw-dismissed`); waits up to 30 s for the guild's records
  - `saveFortNames` only writes onto the war those names belong to
- `js/guild-watch.js`: the stored reading is used once on load (no storage listener).
- `js/frame.js`: the game's black band right under a title bar counts as game, so the title bar is cut. Older 16:9
  window captures are now cut exactly too.
- `js/game-area.js` keeps the last title-bar cut for the same window size (no jumping).
- `overlay.html`: uses the game frame only while the tracker follows the window, otherwise the whole display; redraws
  when that changes.
- Tests: `tests/e2e/_ask.js` answers the in-page questions (six tests switched from `page.on('dialog')`). The overview
  fixtures got made-up guild names ("TestHome", "TestEnemies") where the blurred ones were.

**Tested**
- `npm test` **113**:
  - new: title bar above a black band
  - new: no `prompt()` anywhere
  - `cleanGuild` on the real OCR outputs (checked separately)
- New `gw-autowar.e2e.js`:
  - no war → the enemy overview → war "vs TestEnemies" started by itself, with its three fortress names and an Undo
    banner
  - read again → still 1
  - Undo → none
  - New war through the form → "Hand Made Guild", season kept
  - the undone guild read again → not restarted
  - a page opened later → keeps "Hand Made Guild", 1 war
- `gw-fortress.e2e.js`: the whole two-sided flow. No duplicate war any more; names land on the right war.
- Browser suite **26/26** clean.
- Desktop tests on a rebuilt Linux package: all 9 pass (overlay test card, watcher, RTA follow, pop-outs, zoom, dev screenshots, cancel, window picker, overlay status) + new `tests/desktop/newwar.js`: in the real app `prompt()` throws "prompt() is and will not be supported.", New war through the form creates "vs Foes Guild".
- **Not tested:** on the owner's Windows PC (needs the new release); Firebase with two guildmates reading at once (the
  lock is per page).

**Open:** two guildmates' apps could still both start the same war at the same moment (each page has its own lock); the
second one would be visible as a duplicate and can be removed with Undo.

---

## 2026-11-13 · #39 · Guild War on both sides: fortress names from the overview, our side, beaten defenders · this commit (previous: `5000a1e`)

**Asked for:**
- The owner sent our side's overview and its three fortress maps: "from left to right is domino (middle tower is iggy),
  crown (middle tower is lucky) and log fortress".
- "these positions can change anytime depending in the guild leader".
- "the last one is a enemy player fullscreen from guild war" (2000×1070).

**Findings (the owner's screens, checked on this machine before writing code)**
- **Fortress names are per side (and war):** ours Domino / Crown / Log, the enemy's Stinger / Darkwood / Vortex. #38's
  built-in names were wrong for our side, so names are now read from the overview.
  - Which side the overview shows: the shield/swords switch at the bottom right, where the map's pager is. Left half
    lit = our side.
  - Names: the label band read four ways (grey 2×/3×, white letters at two thresholds). Each pass missed a different
    name; together they read all six, wide and 16:9. The name's position gives left / middle / right.
- **Badge ring = health:**
  - red = enemy, green = ours, all grey = beaten. Domino "2/9": exactly 2 green badges.
  - A nearly beaten defender keeps a short arc (one defender: 21% red), so ≥ 4% colour = standing.
  - The #38 rule (needs ≥ 15% red) missed every beaten and every own badge.
  - New rule: dark disc + a bright symbol in the middle (≥ 40% light; all 27 badges 0.44–0.88, snow ≤ 0.33) + an even
    ring (spread ≤ 35: badges ≤ 24, name labels that also looked like a disc 49–64).
  - Result: every badge on all six maps (Domino 8, Crown 9, Log 9, Stinger 9 twice, Darkwood 9; keep apart), no false
    hit on maps, side right on all six. Other screens give 0–2 hits but have no pager pill (maps ≥ 163, others ≤ 64).
- Positions can change (owner): nothing relies on fixed places; badges are found wherever they are.
- **Enemy defense panel at 2000×1070:** pinned to the LEFT edge (patch match offset 0 px; 48 px if centred). The season
  log is pinned right. Read on the real screen: 3/6 heroes sure (Lionheart Cermia, Kawerik, Frieren), the same as at 16:9.

**Changed**
- `js/gwmap.js`:
  - `findBadges` (symbol + even ring; `state` enemy / ours / beaten) and `sideOf`
  - `toggleSide`, `fortNamesFromWords`
  - `DEFAULT_FORTS` ("Left/Middle/Right fortress") until the overview is read
- `js/vision/readers/guild-overview.js` (new):
  - overview → `guild:forts {side, names}` and `localStorage['e7-gw-forts']`
  - read again only when a name is missing, the side changed, or after a minute
- `js/vision/hub.js` `ocrWords(canvas)` (words with positions).
- `js/vision/readers/guild-fortress.js`:
  - side from ring colours (else the last overview), the fortress name for that side, each player's `state`
  - `guild:fortress` carries `side`
- `js/layouts.js`: `gwName` / `gwDef1..6` anchored left only (verified); new `gwFortNames` (the label band).
- Guild War page:
  - fortress names read on the overview are kept on the war (`war.forts`, shared)
  - the fortress filter and the target editor's suggestions use them
  - a map of our side → **Save as our <fortress>**: `war.ourForts[<fortress>] = [{name, keep, state}]`, new names added
    as members
  - War tab "Our side" card (✗ = beaten when read)
  - beaten defenders shown dimmed with ✗ in the panel
  - known names for matching include members
- Fixtures (all player names replaced by made-up ones, including the owner's own in-game name; guild names, the notice
  and the season log blurred):
  - `steam-gw-map-ours-domino-wide.jpg`, `steam-gw-map-ours-crown-wide.jpg`, `steam-gw-map-ours-log-wide.jpg`
  - `steam-gw-overview-ours-wide-blurred.jpg`
  - `steam-gw-enemy-wide.jpg` (player name, rank and season log blurred; heroes kept)

**Tested**
- `npm test` **111**:
  - synthetic red / green / grey badges → enemy / ours / beaten, and a dark blob without a symbol is rejected
  - `sideOf`, the switch, fortress names from the real OCR words of both overviews (wide and 16:9)
  - left-only anchor
- `gw-fortress.e2e.js`:
  - enemy overview → "Stinger · Darkwood · Vortex" kept on the war
  - Stinger map → "Stinger Fortress", 0 beaten, 6/10 names exact; saved under Stinger, and the filter offers the read
    names
  - our overview → "Domino · Crown · Log"
  - Domino → side ours, 6 beaten, 8/9 names exact; saved as ours (9 members added, "Our side" card)
  - Crown: ours, 3 beaten, 6/10 exact. Log: ours, 3 beaten, 8/10 exact
  - Darkwood 16:9: "Darkwood Fortress", 8/10 exact
  - the overview is not taken for a map
  - title bar 18 rows
  - real wide enemy screen: 3/6
- Browser suite **25/25** clean.
- **Not tested:** the desktop app on the owner's PC.

**Open / assumptions**
- The keep's health / beaten state isn't read (its badge is different).
- "Beaten" is only shown; marking targets cleared from it is on the roadmap.
- In-battle badges (crossed swords, "Battle in Progress") count as standing.

---

## 2026-11-13 · #38 · Any window size; Guild War fortresses (which fortress, its defenders) · this commit (previous: `eddf0cc`)

**Asked for:** the owner confirmed the overlay now works (badge visible, Overlay status "following the game window at 0,0
(2560×1392)"), then: "make it work at any window size, since i have to sometimes take a screenshot using the windows
snippet and that might not be accurate, also for the guild wars dont forget that there are 3 different defence areas on
each side of the war … each place has its own set of player" (+ the overview and the three fortress maps from a
maximized window, 2000×1070).

**Findings**
- The owner's maximized window is **not 16:9** (2560×1392 with title bar).
  - The old title-bar rule only worked for 16:9 windows, so the title bar stayed in the picture.
  - `layoutFor` returned nothing for other shapes, so **no built-in position was used at all** on the owner's PC.
- **How the game adapts to a wider window** (pixel-checked: the owner's 16:9 and 2000×1070 shots of the same screens,
  patch matching): everything scales with the window **height** and is pinned to the **left edge, the middle or the
  right edge**.
  - Left: title, Havoc bar, guild emblems, bottom-left buttons (offset 0 px as 'l').
  - Right: menu, shield/swords, fortress pager (0 px as 'r').
  - Middle: fortress map, player icons, the three fortresses (0 px as 'c').
- **Title bar from the pixels:**
  - Title-bar rows are ≥ 0.96 one colour and take the window's colour, never black, ending abruptly.
  - The game's own top band can be PURE BLACK (RTA screens) and must be kept.
  - On all 33 screenshots the owner has sent, only the two with a title bar were cut (18 rows); every game-only
    picture was left whole.
- **Fortresses:**
  - All three use the same castle picture; which one is open is the white pill in the bottom-right pager (left /
    middle / right).
  - 10 defenders each (9 + the keep, whose locked badge is at the same spot in all three).
  - Each defender has a dark round badge (house/tower symbol, red ring for the enemy) with the name below it at a fixed
    offset.
  - The owner's earlier 16:9 "map2" is Darkwood.
- **Badge finder:** measured rule, on a copy scaled to 1070 px high:
  - dark at 0.8 r and 0.9 r, mean brightness at 0.9 r ≤ 65
  - ≥ 15% red on the rim, not dark just outside
  - Result: all 9 on the wide Stinger map, on the 16:9 copy of it and on 16:9 Darkwood. The reader also needs a clear
    pager pill (contrast ≥ 100; maps 174), because other screens give a few hits.
- **Names:**
  - OCR of the whole map is useless (3 of 10, garbled).
  - Per badge: crop the name box, keep white letters only, cut to the letters around the middle, read one line.
  - Real Stinger map: 6/10 exact, 2 close (one letter off; a stray ending), 2 wrong. (Player names removed from
    this entry in DEVLOG #56: the repository is public.)
  - So the names are shown editable, matched to names you already have (small edit distance), and corrections are
    remembered.
- Screen signatures: the wide map scores 0.978 against the 16:9 one when taken from the middle 16:9 part (0.924 when
  squeezed).

**Changed**
- `js/frame.js` (new, pure): finds the game inside a window / screenshot.
  - `js/game-area.js` `windowFrame`: window capture at any size. Detection runs on a ≤1000 px copy, when the size
    changes and every 3 s; the old 16:9 rule is the fallback.
  - The result goes to `localStorage['e7-window-frame']` so `overlay.html` lines up.
- `js/layouts.js`:
  - every region has an anchor; `place`, `layoutFor` (any shape 1.2–2.6) and `alternatives` (unverified anchors)
  - Guild War defense panel `l` with `c` as alternative; RTA anchors guessed from position (pre-bans `c` with `l` as
    alternative, my picks `l`, opponent picks `r`)
  - new `gwFortPager` (right) and `gwKeepName` (middle)
- `js/screens.js` `refCrop`: screen signatures from the middle 16:9 part (`js/screen-watch.js`, `js/vision/hub.js`).
- `js/vision/readers/guild-defense.js`: reads every placement offered and keeps the one recognising the most heroes.
- `js/gwmap.js` (new, pure): badges, name boxes, letter mask/span, `cleanName`, `matchName`, `pagerIndex`, `FORTS`.
- `js/vision/readers/guild-fortress.js` (new):
  - fortress map → `guild:fortress {index, fort, players:[{name, raw, known, x, y}], keep}`
  - same map seen twice before the names are read; enemy (red) badges only
  - `js/vision/hub.js` `ocr(canvas, {line})` gives the one-line text mode
- Guild War page:
  - "Seen in game: <fortress>" with editable names (✓ = already known) and **Save as this war's <fortress>**
    (`GuildApp.saveFortress`): creates/updates this war's targets with `tower` = fortress and `keep`
  - corrections → `e7-gw-name-fixes`; known names → `e7-gw-known-names`
  - War tab: fortress filter, cards sorted Stinger → Darkwood → Vortex, "Defense not scouted yet" for players without
    teams
  - the target editor's Tower field is now "Fortress" with the three names suggested
- Fixtures (player names replaced: real names blurred out, made-up names drawn in the game's style, same spots):
  - `steam-gw-map-stinger-wide.jpg` (2000×1070) and `steam-gw-map-darkwood.jpg` (1228×691)
  - `steam-gw-overview-wide-blurred.jpg` (guild names blurred)
  - `steam-window-titlebar-lobby.jpg`: the owner's lobby with its title bar; the owner's in-game name and a coupon code
    blurred
  - Made with Pillow + DejaVu Sans on this machine (no outside source).

**Tested**
- `npm test` **110**. New `tests/frame-gwmap.test.js`: title bar cut / black band kept / plain area kept; badges found on
  a wide and a 16:9 map and not on a plain dark blob; pager thirds; real OCR outputs cleaned and matched; letter span.
  `layouts.test.js` replaced the "16:9 only" test with anchored placement at 2000×1070 and 1600×1200.
- New `gw-fortress.e2e.js`:
  - Stinger (wide): "Stinger Fortress", 9 defenders + keep, 6/10 exact made-up names; one corrected in the panel → Save
    → 10 targets in Stinger, keep marked, fortress filter Stinger 10 / Darkwood 0, fix remembered
  - Darkwood (16:9): "Darkwood Fortress", 8/10 exact
  - wide overview: not read as a map
  - title bar in the lobby screenshot: exactly 18 rows
  - enemy defense on a 2000×1070 picture with the panel pinned left or centred: 3/6 both, the same as at 16:9
- Browser suite **25/25** clean.
- Before writing the code, checked on the owner's real (unredacted) screenshots on this machine only: badges 9/9 on
  three maps, pager on Stinger/Darkwood, names as above, frame detection on all 33 screenshots.
- **Not tested:** the desktop app on the owner's PC at 2560×1392; RTA screens at a wider window (no screenshots); our own
  side's fortress maps.

**Open / assumptions**
- Narrower-than-16:9 windows are assumed to scale with the width, centred vertically (not seen yet).
- A loose Snipping Tool box (extra desktop around the game) isn't detected; positions then shift by that margin. Snip
  close to the game, or use the app's own capture.
- Korean / other-script names can't be read by the English OCR; type them once and the fix is remembered.

---

## 2026-11-13 · #37 · Desktop-only: web keeps only Guild War for guildmates; Steam / Discord overlay safety · this commit (previous: `89473e9`)

**Asked for:** "lets move away from a browser version and use a proper desktop one with a proper overlay, also beware of
steam own overlay and maybe even discords". Owner's choices: keep a web Guild War page for guildmates; drop the phone
version (website + My devices sync) for now.

**Findings**
- Steam's and Discord's overlays are **injected into the game** and draw inside its window. That's why they work in
  exclusive fullscreen, and also why our window capture **sees them**.
  - The Steam overlay (Shift+Tab) covers the whole game.
  - Notifications and Discord's voice widget sit in a corner and can cover a hero icon for a few seconds.
- Our overlay is a separate topmost, click-through window. That is the safe way: injecting like Steam/Discord would mean
  touching the game process (against the project rule, and an anti-cheat risk). It also means exclusive fullscreen can't
  be used: play borderless.
- Shortcuts: ours (Ctrl+Shift+O/E/S) don't clash with Steam's defaults (Shift+Tab, F12).
- Our overlay has content protection, so it doesn't appear in Discord screen sharing / OBS.
- Old browser data: RTA notes etc. saved in a browser on the web address would become unreachable once that page is gone,
  so the old addresses now offer **Save my RTA data** (the same file as RTA → Data → Export).

**Changed**
- Web (GitHub Pages, `.github/workflows/pages.yml`) publishes **only** `guild.html`, plus:
  - `css/`, `js/`, `icon.svg`, `firestore.rules`, `docs/GUILD_SETUP.md`
  - the retired `sw.js`
  - `tools/web/moved.html` as `index/rta/gear/live.html`: "Epic 7 Engine is a desktop app now", Save my RTA data when
    old data is there, otherwise on to Guild War
- `guild.html` in a normal browser (no `E7Desktop`):
  - `html.web-guild` hides `.desktop-only`: the RTA/Gear/Live links, Watch game, Set name box, Reset game area and
    "This is the enemy screen"
  - shows **Get the desktop app** (latest release)
- Offline web app removed:
  - `manifest.webmanifest` and the manifest links / service-worker registration on every page
  - `sw.js` is now a kill-switch: it deletes its caches, unregisters, and reloads open pages
- **My devices sync removed:** `js/mysync.js`, `js/mysync-app.js`, its tests, the home card, the RTA reload hook, the
  report section, the `personal/` Firestore rule and the SOURCES row (6b). Data already synced stays in your Firebase
  project until you delete the `personal` collection there; redeploy `firestore.rules` to close access.
- Guild War defense reader: publishes only when **two reads in a row agree** (Steam/Discord notifications sliding over
  an icon), and reads every 1.5 s instead of 2.5 s to keep it quick.
- Home page text for the desktop app. Docs: README (desktop app, guildmates' web page), `desktop/README.md` (Steam/Discord
  section), CLAUDE.md, HANDOFF, ROADMAP (covered-screen detection needs screenshots; one-window app; phone companion later).

**Tested**
- `npm test` **104** (mysync's 7 tests removed with the module).
- New `web-guild.e2e.js`:
  - builds the site with the workflow's own commands → files: css docs firestore.rules gear guild icon index js live rta sw
  - an old offline-app install is cleared (0 registrations, 0 caches)
  - the web Guild War bar shows "Epic 7 Engine · Guild War · Get the desktop app", with no game-reading buttons
  - `rta.html` without old data → Guild War; with old data → Save → the file imports into the app's RTA page (note
    "old browser note" back)
- Browser suite **24/24** clean, including `gw-defense` and `teach` with the two-reads rule.
- Two tests were updated for the new behaviour: `home-modules` now checks the guildmate view of `guild.html` in a plain browser
  (no home/RTA links, "Get the desktop app" shown); `teach`'s helper clears the reader's note so it reads twice.
- **Not tested:** real Steam/Discord overlays (no Windows/Steam here); the live Pages deploy (runs on push).

**Open:** screenshots from the owner of the Steam overlay open and of a Discord widget/notification over the game →
"covered" screen detection, and hide our overlay while the Steam overlay is open.

---

## 2026-11-13 · #36 · Remove test screenshots committed by mistake · this commit (previous: `6a02842`)

**What:** #35 accidentally committed `undefined/` (three screenshots of the app's own test windows, written by
`tests/desktop/popout.js` and `winpick.js` when no output folder was passed). Removed. Those tests now default to
`tests/desktop/out/`, which is git-ignored.
**Tested:** `node --check` on both tests. Nothing else changed.

---

## 2026-11-13 · #35 · Overlay: never stuck hidden + "is it working?" status; Teach heroes (your own face examples) · this commit (previous: `314a183`)

**Asked for:** "also the overlay still does not work"; "where are you saving the images, and make a system where the user
can train a model too manually if it helps"; whether to play in fullscreen windowed instead (answered in chat: any 16:9
size works because every position is a fraction of the game picture; bigger = sharper icons; use borderless/windowed
fullscreen, not exclusive fullscreen; no second model needed).

**Findings (overlay)**
- In window mode on Windows the overlay was **hidden until the PowerShell window tracker reported the game window's
  position**. If that tracker never answered, the overlay stayed hidden for good, and the test card was drawn into a
  hidden window. Nothing recorded why: PowerShell's error output was thrown away.
  - Likely causes on a real PC: antivirus / AMSI blocking an *encoded* PowerShell command that compiles Windows API
    calls (a pattern malware uses), or PowerShell restricted by policy.
- The "game is in front" check only accepted the exact captured window handle. If the game's active window is another
  window of the same process, the overlay hid itself as if another program were in front.
- The start-up "✓ overlay" badge was shown when the page loaded, often while the window was still hidden, so it was
  never seen.

**Changed**
- `desktop/wintrack.js`:
  - the script is written to `<userData>/e7-wintrack.ps1` and run with `-File` (the encoded command is only a
    fallback)
  - stderr and the exit code are kept; a failure is reported once as `{ failed: text }`
  - any window of the game's process counts as "the game is in front"
- `desktop/main.js`:
  - if the tracker fails, or sends nothing within 5 s, the overlay is **shown over the game's display** (lines up exactly
    in borderless fullscreen) and the reason is kept; the tracker is retried at most once a minute
  - the overlay is created hidden and shown once its position is known; the "✓ Epic 7 Engine overlay" badge is sent the
    first time it really appears
  - new menu item **Overlay → Overlay status (is it working?)…** explains in plain words why it is or isn't visible
  - new IPC `e7:overlay-status` (`E7Desktop.overlayStatus()`)
  - test switch `E7_TEST_WIN=1` (behave as on Windows; tests only)
- The **Live page** shows "Overlay now: visible / not visible · why", refreshed every 2 s. The **Copy report** text has
  an `overlay:` line (on, visible, mode, tracking, fallback, bounds, game window, tracker error).
- **Teach heroes** (Live page; `js/teach.js` store + `js/teach-ui.js`):
  - open a picture file, a saved game picture, or paste one with Ctrl+V
  - drag a square around a round hero icon; the tool shows what the app currently thinks it is (official portraits plus
    every example you have, with source)
  - type the name → **Add**: the face is aligned to that hero's portrait (best of the small shifts, so a sloppy box
    still works) and stored with a 48 px thumbnail
  - library per hero with × to forget; a switch "Use the faces I taught"; Export / Import (.json) for backup or for
    sending them to Claude to build in
  - the other example stores are listed separately: RTA corrections (managed on RTA → Auto) and Guild War icon names
    (with Forget)
  - storage: `localStorage['e7-face-examples']` = `{ on, examples: [{id, code, q, thumb, from, at}] }`, at most 12 per hero
    and 500 in total, source label **'taught by you'**, kept apart from the other stores
  - it's **example-based learning, not neural-network training**: each example is one more face for the matcher to
    compare against, so it works from the first example
- Readers use taught faces: RTA (`activeFaceTemplates` in `js/auto.js`: pre-bans, CR bar, face-matched slots) and
  Guild War defense (`js/vision/readers/guild-defense.js`).
  - `RTAFaces.classify`'s `preferSource` now also takes a list: your corrections and taught faces both get the small
    tie-break bonus.
  - Pick banners still use their own matcher and are taught via RTA → "Name the heroes on this picture".
- `js/mysync.js`: new section `face-examples` (merged by id). `rta.html`, `live.html` and `vision.html` load
  `js/teach.js`; `sw.js` v26. `.ok-text` style.

**Tested**
- `npm test` **111**. New:
  - `tests/teach.test.js` (store, per-hero cap, switch, export/import with bad thumbnails refused, listeners)
  - tracker tests with a fake PowerShell: `-File` used, positions parsed, failure text including stderr reported once,
    nothing after `stop()`, spawn failure
- New `tests/desktop/overlay-status.js`, run on the Electron app from source:
  - screen mode: overlay visible, badge shown, Live page "visible · covering the whole display"
  - window mode as on Windows (`E7_TEST_WIN=1`), where PowerShell can't run here (like a blocked PowerShell): before,
    the overlay stayed hidden; now visible over the display
    - Overlay status, Live page and report all say "PowerShell could not start: spawn powershell.exe ENOENT"
    - Live → "Show a test card" draws on it
- The 8 older desktop tests pass on a rebuilt Linux package (overlay test card, watcher, RTA follow, pop-outs, zoom, dev
  screenshots, cancel, window picker).
- Browser suite **24/24** clean. New `teach.e2e.js` on the real Guild War enemy screen:
  - the defense reader is unsure of icon #1 (guess "Closer Charles" 0.63)
  - a real mouse drag of a deliberately sloppy square (4 px off, 6% too big) → guess shown → typed a name → Add
  - the tool now says "recognises this as … taught by you"; the reader goes from 3/6 to **4/6** with that icon sure
  - switch off → back to the old guess; × → forgotten
- **Not tested:** the real Windows tracker (no Windows here). The owner's report (Overlay → Overlay status, or the
  `overlay:` line in Copy report) will say whether it was failing and why.

**Open / assumptions**
- The fallback covers the whole display. If the game runs in a normal window (not borderless fullscreen), overlay items
  won't line up with the game while the tracker is failing.
- An antivirus that blocks the `-File` script too would need an allow-rule. The status text shows the error to look for.

---

## 2026-11-13 · #34 · Guild War from real screens (name, defense teams, learning) + portrait cache bug fixed · this commit (previous: `6d95d23`)

**Asked for:** the owner moved to testing Guild War and attached five real Guild War screens as files (overview, two
fortress maps, an enemy's defense with season log, a defense battle result). Questions about fullscreen / resolution are
answered in chat.

**Findings (real files, 1228×691)**
- **Enemy name** with a built-in box (no "Set name box"): OCR read the real name (88%), exactly right.
- **Defense teams:** six round icons. The top-right badge here is the **level ("60", coloured), not the element**, so only
  the class symbol may narrow candidates.
  - Kawerik (0.89), Frieren (0.88) and Lionheart Cermia right; the other three unsure (skins / other art), never wrong.
  - With the class filter the reader reports **3/6** sure. After one name typed for an unsure icon: **4/6** and that icon
    sure next time.
- Screen signatures: Guild War screens are well separated from each other and from the RTA ones (highest cross-screen
  similarity is still RTA menu ↔ match found, 0.81).
  - Two different fortress maps only match each other at 0.76, so another fortress (and the enemy screen in front of it)
    may not be recognised. The Guild War readers therefore **don't require** recognition: they skip only screens that
    are certainly something else, and the defense reader needs ≥ 2 sure heroes.
- **Bug (would have hit the real app): portraits for face matching could be refused.** The portrait server
  (CloudFront) only adds `Access-Control-Allow-Origin` when asked with an Origin and doesn't send `Vary: Origin`. So a
  copy cached from a normal `<img>` (the RTA / Guild War pages show portraits) can't be read for pixels later ("blocked
  by CORS"). In the desktop app all windows share one cache, so readers could end up with **no portraits at all**. That
  alone would make pre-bans unrecognisable (the owner's RTA report).
  - Fix: `RTARoster.PORTRAIT_URL_CORS` (`?cors=1`, a separate cache entry that always carries the header), used by
    every pixel-reading load (RTA reader, Guild War defense reader, tests).
  - Found by `live-gearscan-overlay.e2e.js` failing once the Live page loaded portraits after the Gear page had shown
    them.

**Changed**
- Fixtures:
  - `steam-gw-enemy.png` (enemy name and season-log names blacked out; icons sharp).
  - `steam-gw-overview / map1 / map2 / battle-blurred.png`: blurred so no name is readable; the 32×18 signatures are
    unaffected.
- `js/screens.js`: new screens `gw-overview`, `gw-map`, `gw-battle`. `tools/make-screen-refs.js` → built-in signatures
  for them and `gw-enemy`.
- `js/layouts.js`: built-in `gwName` and `gwDef1..6` (pixel-measured on the 1228×691 file).
- `js/vision/readers/guild-name.js`: your box, else the built-in one; skips screens that are certainly not the enemy
  screen.
- `js/vision/readers/guild-defense.js` (new):
  - loads the portraits in the watcher, reads the 6 icons (face matcher, wide alignment search, class-only filter, plus
    your Guild War corrections)
  - publishes `guild:defense` when ≥ 2 are sure and again when what's seen changes, with each icon's compact face
- Guild War page (`js/guild-watch.js`, `js/guild-app.js`):
  - "Seen in game: Round 1 … · Round 2 …" with **Save as …'s defense**, which opens the editor for that player (existing
    or new) with the sure heroes filled in
  - on save, every icon the app wasn't sure of (or got wrong) plus the hero you typed is stored in
    `localStorage['e7-gw-face-corrections']`, so it's recognised next time
  - Watch game no longer forces "Set name box"
- `vision.html` / `live.html` load roster, faces, layouts, class templates and the new reader. `sw.js` v25.

**Tested**
- `npm test` 104.
- Browser suite **23/23** clean. New `gw-defense.e2e.js` on the real enemy screen:
  - reader "Defense: 3/6"
  - the Guild War page shows the seen teams
  - the editor is prefilled with Lionheart Cermia, Kawerik, Frieren
  - typing one name → learned 1 → read again: 4/6, that icon sure
- **Not tested:** the name reader inside the full app on a real screen (the fixture's name is blacked out; checked
  separately on the original: read exactly), other fortresses, the desktop app on Windows.

**Open:** read the fortress maps (enemy names under the avatars) to list a fortress's defenders; read battle results to
log attacks.

---

## 2026-11-13 · #33 · Match review: what the app saw, per match · this commit (previous: `1ad2d44`)

**Asked for:** "its seems even when starting the match the prebans arent even detected and nothing goes forward, is there a
way to check per match all the correct things the app sees".

**Findings**
- The pre-ban row on the draft screen is the one built-in position never checked against a real **file** (the BAN
  screen file doesn't show it; the picking-phase screens only came as chat images). So the pre-ban boxes may be off.
- "Nothing goes forward" for picks is also expected until their banners are named once (DEVLOG #31/#32).
- What's needed: per match, see **where** the app looked and **what** it saw, and get the pictures out as files.

**Changed**
- `js/matchtrace.js` (new, `E7Trace`, tested): per-match record in `localStorage['e7-match-trace']` (newest 15 matches,
  200 events each): timeline events (repeats collapsed) and the latest snapshot of every slot.
- `js/auto.js`:
  - `note()` writes to both the diagnostic log and the match timeline: match found / start, first pick, draft screen
    found, status changes (e.g. "0 of 4 recognised"), slot confirmations with scores, picker pre-bans, board picture,
    result, CR teams, names given.
  - Every 5 s while live: a snapshot of each slot (guess, score, sure, confirmed, source, badges).
  - While the draft is open: a picture every 20 s (up to 6) tied to the match. Match-start and board pictures are tied
    too (`draftId`).
- RTA → Auto, new card **Match review: what the app saw**:
  - choose a match (time · result vs opponent)
  - its pictures with **Show with boxes** (the alignment view on that picture), **Name heroes**, **Download** (a .jpg
    file to send to Claude)
  - a slot table and the timeline
  - **Copy this match for Claude** (the diagnostic report with this match's slots + timeline)
- `js/pictures.js`: pictures can carry `draftId`; keeps the newest 60.
- Diagnostic report: a "This match" section and the **desktop app version** (`E7Desktop.version()`).
- `sw.js` v24.

**Bugs found and fixed while building:** a blind replace turned the log call inside `note()` into a call to `note()`
itself (endless loop). Caught by reading the result before running; fixed.

**Tested**
- `npm test` 104 (matchtrace: 2 new).
- Browser suite **22/22** clean. New `match-review.e2e.js`:
  - timeline with the repeat count, slot table, the real BAN picture
  - Show with boxes → alignment view at 1340 px
  - Download → `epic7-draft-screen-1-….jpg`
  - Copy → text with slots + timeline
- Desktop `rta-follow.js` still passes ("waiting for the RTA draft screen (… 0 of 4 recognised)").
- **Not tested:** a real match (the owner's next match fills it).

**Open:** with one downloaded picking-phase picture, the pre-ban positions can be made exact.

---

## 2026-11-13 · #32 · Name the heroes after the match, teams from the CR bar, "is the overlay working?" · this commit (previous: `cec6763`)

**Asked for:** "yes do both" ("label this draft after the match" + reading the CR bar to confirm teams), "and how to get the
overlay and is there a way to know when its working".

**Changed**
- **Name the heroes on a saved picture** (`rta.html` dialog `#label-dlg`, `js/auto.js` `openLabel` / `saveLabels`):
  - Saved-picture chooser → "Name the heroes on this picture" shows every pre-ban and pick slot of that picture (crop +
    name box). Guesses the app is sure of are prefilled; unsure ones show as "maybe X".
  - Saving adds each name as a "my corrections" example (and a face example for round slots). That hero's banner is
    recognised by itself from then on. Optionally the names become the current draft.
- **A picture of the draft board is saved once per match** when the BAN screen shows (built-in `rta-draft` signature), so
  there's always one to name after the match.
- **Teams from the CR bar** (`scanCRTeams`, button "Read teams from the CR bar"):
  - Slides along the calibrated CR bar (step 1/6 of the icon size), quick check then the face matcher with the wide
    alignment search; keeps confident faces.
  - Side from the ring colour (red = opponent).
  - Saved on the draft as `crTeams` (kept when the draft updates). `matchFromDraft` uses them for picks the draft is
    missing (`teamsFrom: 'cr bar'`).
- **Is the overlay working?**
  - `overlay.html` shows a "✓ Epic 7 Engine overlay" badge for 6 s when it starts (desktop).
  - Desktop menu **Overlay → Show a test card** and Live → **Show a test card on the overlay** put a card on it for 5 s.

**Bugs found and fixed:** the first CR scan moved 1/3 of an icon per step, so icons sitting between two windows (8 px
off) were missed. Now 1/6 of an icon plus the wide alignment search.

**Tested**
- `npm test` 102. Browser suite **21/21** clean. New:
  - `rta-label.e2e.js` on the **real BAN screen**: 14 slots offered; two named (my pick 1, opponent pick 2) → 2
    corrections; reading the screen again → exactly those two confirmed "(my corrections)", the other 8 picks still
    unconfirmed. On a CR bar made from real portraits (white / red rings): you Stark + Aram, opponent Frieren + Robin.
    Correct.
  - `overlay-test.e2e.js`: Live → test card appears on the overlay with the badge, gone after 5 s.
- Packaged desktop app, new `tests/desktop/overlay-test.js`: badge at start, test card on the real overlay window,
  window visible.
- **Not tested:** the CR bar on a real battle screen (no battle file yet; the ring colour rule comes from the owner's
  chat screenshot).

---

## 2026-11-13 · #31 · Real RTA screens as files: built-in recognition of 6 screens, First Pick read, banners can't match portraits · this commit (previous: `b1f179a`)

**Asked for:** "how do i send the screenshots as files", then the owner attached five real Steam screens as files
(menu, "Here comes a new challenger!", match start, pre-ban picker with 2 selected, BAN screen).

**Changed**
- `tests/fixtures/screens/`: `steam-rta-menu`, `steam-rta-match-found`, `steam-rta-match-start`,
  `steam-rta-preban-select2`, `steam-rta-ban` (1340×754, the game picture; the owner's name and guild name blacked out).
- `js/screens.js`: new screen `rta-found` (match found).
- `tools/make-screen-refs.js` → `js/sources/screen-refs.js`: built-in signatures for **rta-lobby, rta-found,
  rta-intro, rta-preban-pick (×2), rta-draft (BAN screen)**.
  - Pairwise similarity: everything ≤ 0.42 except the two pickers (0.95: the same screen at another moment) and
    menu ↔ match found (0.81: the found banner over a darkened menu, below the 0.82 threshold + margin).
- `js/auto.js`:
  - **Match found** starts a new match (the earliest signal). Match start within 20 s is the same match: it saves the
    profile art and reads First Pick.
  - The built-in draft-board signature keeps the draft gate open.
  - Test hooks `_readFirstPick`, `_pickerPrebans`.
- New `tests/e2e/rta-real-screens.e2e.js`.

**Findings (real files, nothing taught)**
- Screens recognised: **7/7** (menu, found, match start, both pickers, BAN screen; Victory → none, as it should be).
- **First Pick** (OCR word position on the match-start screen): read **opponent**. Correct.
- Pre-ban picker, selected heroes: 1/2 confident (**Lady of the Scales**); the other stays unsure.
- The by-eye built-in pick boxes sit on the heroes on the real BAN screen, and the selected-pre-ban boxes on the real
  picker.
- **Pick banners cannot be matched to the official portraits.** The banner is a different crop of the art. Old matcher:
  all 10 slots unsure at 0.45–0.69, so nothing wrong is confirmed. Face matcher with a size/position search: 0.65–0.78
  with tiny leads and wrong-looking names (Kawerik ×3).
  - Way forward: **learn banners from corrections**. Each hero's banner never changes, so one correction per hero
    (click the slot → type the name) is remembered for good; the element + class badges on the banners can narrow
    candidates once their positions are added.
  - Alternatively: the battle CR bar and the result screen use **round** icons, which the face matcher reads well.

**Tested:** `npm test` 102; RTA browser tests clean; `rta-real-screens.e2e.js` as above.

**Open:** banner badge positions; a "label this draft after the match" flow on a saved BAN/Ready picture, so the
corrections can be made without time pressure.

---

## 2026-11-13 · #30 · Match start (versus / profile art), First Pick, RTA menu, pre-ban picker recognised without teaching · this commit (previous: `ed306d7`)

**Asked for:** "maybe you should also log the profile art that plays at the very start and this can be a way to know
when a match is starting". Screenshots of the RTA menu, the match-start screen, the pre-ban picker with 2 selected and
the BAN screen followed, all pasted in chat (not files).

**Findings (from the screenshots)**
- **Match-start screen:** both profile arts, a big "VS.", rank tiers, and **"First Pick"** under the side that picks
  first. That's a clean "new match" signal and tells who picks first.
- **RTA menu (World Arena, Find Opponent):** this is where the wrong heroes of DEVLOG #29 came from. Seeing it means the
  draft is over.
- **Pre-ban picker with selections:** "Selected Heroes (2/2)" shows your two pre-bans with element + class badges at the
  bottom middle. That's also the screen where pick positions would land on the face grid.
- **BAN screen:** each pick banner has element + class badges at its top end (positions differ per slot). Kept for
  later.

**Changed**
- `js/screens.js`: new screens `rta-lobby` (RTA menu), `rta-intro` (match start), `rta-preban-pick` (pre-ban picker).
- **Built-in screen signatures:** `tools/make-screen-refs.js` (new) → `js/sources/screen-refs.js` (generated) from the
  real picker file. `js/screen-watch.js` detects with built-in + taught signatures (built-in ones are not used for
  gating). The picker is recognised **without teaching**.
- `js/auto.js`:
  - **Match start** (taught `rta-intro`):
    - a new match begins (a complete previous draft is kept as pending); old slots are forgotten
    - the draft gate opens for 5 minutes, so it no longer depends only on recognising pre-bans
    - the profile art is saved as a picture ("match start (profile art) · draft …"), and it's logged
    - **First Pick** is read by OCR (bottom strip, word positions: left = me, right = opponent) and sets the draft's
      first pick
  - **RTA menu** (taught `rta-lobby`): closes the draft gate at once.
  - **Pre-ban picker:** draft slots are never read there; your 2 selected pre-bans are read (face matcher + badges,
    built-in boxes `myPrebanPick1/2` measured by eye) and logged / shown.
  - A newly loaded screenshot clears the slot results.
  - New `ocrWords` (words with x positions).
- **Teach a screen from a saved picture** (saved-picture chooser → "this picture shows…"), for screens too quick to
  teach live (match start). RTA → Auto → Screens has the new screens too.
- `js/layouts.js`: `myPrebanPick1/2`. `sw.js` v22. ROADMAP: banner badges.

**Tested**
- `npm test` 102.
- Browser suite 18/18 clean:
  - `rta-layout.e2e.js`: the **real pre-ban picker file is recognised as `rta-preban-pick` with 0 taught screens** and 0
    confirmed slots; the real Victory file is not taken for the picker
  - `rta-pictures.e2e.js`: teaching `rta-intro` from a saved picture works (1 example); match start replaces a
    14-action draft with a fresh one (new id)
- **Not tested:** First Pick OCR (no match-start file), the selected-pre-ban positions (by eye), the menu and
  match-start screens (must be taught once from a saved picture: Developer → Collect screenshots, or Ctrl+Shift+S, then
  "this picture shows…").

**Open:** with files of the match-start and menu screens, their signatures can be built in like the picker's (no
teaching). Pick-banner badge positions need a draft file.

---

## 2026-11-13 · #29 · Fix "everything wrong" (draft gate), element colour + class symbol, diagnostic report · this commit (previous: `87a6dd4`)

**Asked for** (several messages):
- "for the heros your can learn it by coloour since the icons are always their for them"
- "currently its taking everything wrong" (screenshot of the RTA "What I see" slots)
- "for the icons you can use the colour and the symbol on the other side for rangers and thiefs and more etc"
- "make a system so that i can paste a log file to u so you have all the neccesary infiormations"

**Findings**
- **Why everything was wrong:** the owner's slot pictures showed lobby text ("Rank: 35…", "Win Rate: 45…", "7h 36m"),
  not heroes. Since DEVLOG #25 the built-in positions count as calibrated, so the reader read those positions on
  **every screen**. Before that nothing ran until boxes were drawn. Also, the old matcher's "big lead at a low score"
  rule let 34–60% guesses through for pick slots.
- **Element colour** (top-right badge: flame / drop / tree / star / moon): read correctly on 15/15 known faces of the
  real grid and plausibly on all 40.
- **Class symbol** (top-left badge: hood / bow / sword / hat / shield / swirl): learned from the 15 known faces.
  Leave-one-out in Python 14/15. In the app (browser code, cautious thresholds): 8 right, 0 wrong, 7 unsure (no filter).
- With element + class narrowing, the face matcher names **15/15** known faces confidently and correctly (was 14;
  Genesis Ras now clear), still with **0** wrong confident answers and no newly confident unknown faces.
- The small pre-ban faces on the draft screen don't seem to show badges, and the pick banners show them elsewhere
  (position unknown without a real draft file). So the badges help where present and are skipped where not.

**Changed**
- `js/auto.js`, **draft gate**:
  - While watching live (and the draft screen isn't taught), the pick/help/name/postban readers only run when ≥ 2 of
    the 4 pre-ban faces are recognised confidently, and for 90 s after; otherwise "waiting for the RTA draft screen".
  - Pick slots now need score ≥ threshold (0.72) **and** a 0.04 lead.
  - Screenshots loaded by hand aren't gated.
  - Bug found while testing: `draftSeenAt` started at 0, and `performance.now()` is near 0 right after the page opens,
    so the first 90 s counted as "draft just seen". Now `-Infinity`.
- `js/faces.js`:
  - `elementFromRGBA` / `elementAt` (badge hue bins), `elementAllow`
  - `classVector` / `classVectorsAt` / `classFromVectors` (16×16 grey symbol vs learned examples, score ≥ 0.75 and
    lead ≥ 0.10)
  - `badgesAt`, `badgeAllow` (element ∧ class, falls back to element only)
- The round slots in `js/auto.js` use the badge filter when badges are found.
- `tools/make-class-templates.js` (new) → `js/sources/class-templates.js` (generated): 15 class-symbol examples cut
  from the real screenshot with the app's own browser code.
- **Diagnostic report:** `js/diag.js` (new, `E7Diag`).
  - "Copy report for Claude" on RTA → Auto, Live, Gear, Guild War, and desktop menu Developer → Copy report for Claude.
  - Contents: app/device, capture, game area, frame keys, watcher status, taught screens, RTA settings and part status,
    matches (count + last 3), current draft, gear counts, sync/guild state, **every RTA slot** (badges, confirmed,
    best/2nd guess with score and source, box in px), the last 25 watcher events and a 300-line log.
  - The log records RTA status changes, the draft screen being found, slot confirmations with scores, results read,
    the watcher starting, and page errors.
  - **Never included:** sync key, Firebase settings, guild code.
  - Falls back to a text box when the clipboard isn't allowed.
- `sw.js` v21; all pages load `js/diag.js`.

**Tested**
- `npm test` 102 passing (element colours, class symbol rule, `badgeAllow`).
- Browser suite 18/18 clean:
  - `faces-real.e2e.js`: 40/40 element badges, class leave-one-out 8/0/7, **15/15** with element + class, 0 wrong
  - new `diag.e2e.js`: report of about 2.2 k characters with all sections and slot lines, the button says "Copied ✓",
    and **no planted secret** (sync key, API key, project id, guild code) appears
- Packaged desktop app, `rta-follow.js`, on a non-draft fake game screen: "Watching · waiting for the RTA draft screen
  (… 0 of 4 recognised)", nothing read.
- **Not tested on a real draft:** whether the built-in pre-ban positions + face matcher open the gate on the owner's
  screen. If it never opens, the diagnostic report will show why (pre-ban guesses and scores), or teach the draft screen
  (RTA → Auto → Screens) and the gate uses that instead.

**Open:** badge positions on pick banners (need a draft file). More class examples will make the class reader surer.

---

## 2026-11-13 · #28 · Step 1b part 1: the RTA reader follows the game watcher · this commit (previous: `7007abf`)

**Asked for:** "do 2 then 1b". 2 = DEVLOG #27. 1b = move the RTA reader into the game watcher.

**Findings / decision**
- `js/auto.js` (1150 lines) is tied to the RTA page:
  - its data: drafts (`App.replaceDraft`), results, scouting, game help, opponent
  - its UI: slot list, corrections, calibration, status table
  - the overlay suggestions, which need the RTA logic
- A full move into the watcher window means rewriting that, and there is still **no real draft screenshot as a file** to
  test it on (only made-up screens). Risky for the one reader that works.
- What the owner notices from 1b is not having to start the RTA reader separately. So it's split:
  - **Part 1 (this commit):** in the desktop app the RTA reader starts and stops with the game watcher: same game window,
    same title-bar cut, no picker, no extra click.
  - **Part 2 (later, with real draft screenshots):** move the slot / postban / help / result / CR / name readers into
    `js/vision/readers/`, publishing events that the RTA page applies.

**Changed**
- `js/auto.js`:
  - `followWatcher` (via `VisionClient` status): starts the capture when the watcher is watching (desktop only;
    browsers need a click), stops it when the watcher stops.
  - Pressing Stop keeps it stopped until Start.
  - `startCapture` can't run twice at once.
- `rta.html`: loads the vision bus/client; the button is now "Start reading the game".

**Tested**
- New `tests/desktop/rta-follow.js` (packaged app, fake game window):
  - opening RTA → reading with no click, no picker
  - watcher stopped → RTA stopped ("The game watcher stopped…")
  - watcher started again → reading again
  - Stop on the RTA page → stays stopped
- `npm test` 100; browser suite 17/17; desktop watcher/popout/cancel pass.
- **Not tested:** Windows, real drafts.

**Open:** part 2 of 1b, once real draft screenshots exist (Developer → Collect screenshots).

---

## 2026-11-13 · #27 · Sync my devices (PC ↔ phone) · this commit (previous: `40e05db`)

**Asked for:** "Then why do we have it as a phone browser if it cant do the same thing" → option 2 "do 2 then 1b": make the
phone version worthwhile by syncing the owner's own data between PC and phone (step 1b follows).

**Design**
- The owner's own Firebase project (the Guild War one can be reused), Firestore `personal/{key}`, anonymous sign-in.
  The 36-hex random key is the secret and travels in a link; the part after `#` never reaches a server.
- Data goes in **sections** that stay separate:
  - RTA: notes, custom heroes/owned/typed speeds, Fribbels import, presets, matches (+ match sources), scouting, game
    help, meta imports, settings
  - Gear: gear.txt items, screen-read items, rules/weights
- **Not synced (per device):** current draft, pending, sim, calibration and corrections, game area, pictures, taught
  screens.
- Per section: changed here only → upload; there only → download; both → lists with ids (matches, presets, scouting,
  game help) are merged **three-way** (adds and deletes from both sides kept); anything else → newer change wins. A
  device joining for the first time takes the cloud copy (lists are merged).
- Firestore documents max out at 1 MiB, so big sections (gear.txt) are split into 700 kB chunks. Each chunk carries the
  section hash, so a half-written upload is skipped, not applied.

**Changed**
- `js/mysync.js` (new, pure + tested): `readLocal`, `applyLocal`, `mergeList` (three-way), `decide`, `syncOnce`,
  `memoryRemote`, `firestoreRemote`, `link` / `parseLink`, `newKey`.
- `js/mysync-app.js` (new): background pass 1.5 s after opening, every 30 s and when the app comes back to the
  foreground. One tab at a time (Web Locks). After data comes in, the page reloads it (`e7-synced` event; other tabs via
  the storage event).
  - **Home card "Sync my devices (PC ↔ phone)":** turn on (Guild War project or pasted config), last sync with
    ↓ ⇄ ↑ per section, Sync now, copy the link for the other device, turn off.
  - Opening `index.html#sync=…&c=…` asks, then connects that device and removes the key from the address bar.
- `index.html`, `rta.html`, `gear.html` load it. `js/app.js` and `js/gear-app.js` reload on `e7-synced`.
- `firestore.rules`: private `personal/{key}/{sections|chunks}/{doc}` (signed in, key ≥ 32 chars, doc < 1 MB).
  **The owner must publish the rules again.**
- `docs/GUILD_SETUP.md`, `docs/SOURCES.md` (6b), Home intro text, `sw.js` v19.

**Tested**
- `npm test`: 7 new tests:
  - PC → empty phone (draft and calibration stay per device)
  - matches added on both plus a delete merged, and the delete stays deleted
  - notes edited on both: newer wins
  - 6000-item gear split into chunks and rebuilt
  - half-written upload skipped
  - links
  - Firestore remote with a fake SDK: only `personal/{key}/…` paths, gear in ≥ 2 chunks, anonymous sign-in
- New `tests/e2e/mysync.e2e.js`: a PC and an iPhone-sized phone (separate storage) sharing one fake cloud.
  - The PC's gear.txt shows on the phone's Gear page (248 items).
  - The PC's match and notes appear on the phone's RTA page; a match added on the phone reaches the PC.
  - The Home card works at phone width.
  - A sync link connects a new device and the key leaves the address bar.
- **Not tested:** a real Firebase project (none exists yet), a real phone.

**Open:** the "newer change wins" rule uses when a change was first *noticed* (passes run every 30 s), so two edits of
the same notes on two devices within the same half minute can go either way. Lists with ids don't have this problem.

---

## 2026-11-13 · #26 · Phone: publish the web app from the work branch · this commit (previous: `6aaf3e0`)

**Asked for:** "How to run this on mobile".

**Findings**
- The repo only has the work branch `ccr-2c9db930-kqvr1r`, which is also its **default branch**. There is no `main`.
- `pages.yml` only deployed on pushes to `main`, so the web version had never been published.
- GitHub Pages also needs the one-time setting Settings → Pages → Source = GitHub Actions. That's the owner's to switch;
  there's no tool for it here.

**Changed**
- `.github/workflows/pages.yml`: also deploys on pushes to the work branch. The default `github-pages` environment allows
  the default branch.
- `README.md`: phone instructions:
  - the address (`https://meztking.github.io/Epic-seven-live-RTA-Helper/`)
  - Add to Home Screen on Android and iPhone
  - what works on a phone (Gear, Guild War, RTA by tapping, hero info) and what doesn't (screen reading and overlay)
  - data is per device; only Guild War syncs, via Firebase

**Tested:** workflow YAML checked; tests run in CI before deploy. **Not tested:** the deploy itself (it fails until the
owner switches the Pages source; then re-run it from the Actions tab or push).

**Open:** phone layout was checked at 390 px wide in the browser tests (no sideways scrolling on live, gear, home), not on
a real phone.

---

## 2026-11-12 · #25 · Built-in screen positions (no drawing for Steam 16:9) and a clear "what's set" table · this commit (previous: `d573fda`)

**Asked for:** "why does it say not calibrated yet, and its hard to tell what is calibrated and what is not, and this
should be a one time thing that users shouldn't have to go through" + "do the other recommended" (step 2 of the plan:
built-in layouts; step 1b is next).

**Findings**
- "Not calibrated yet" meant: all 8 draft boxes are required (4 pre-bans + first/last pick on each side). Setting other
  parts (CR bar, result, single boxes) never made it "calibrated", and nothing on screen said what was missing.
- In window mode the capture includes the **Windows title bar** (owner's screenshots: 1348×794 window, 1342×755 game at
  (3, 36)). Fixed positions need the same picture every time, so the title bar is now cut off automatically.
- On the real Victory screenshot, the built-in result box OCRs as **"VICEFORY"** (the sword crosses the T). The old exact
  `/VICTORY/` test would have missed the win.

**Changed**
- `js/game-area.js`: `window16x9(W, H)`. A captured game window that's taller than 16:9 is cropped to its 16:9 game
  picture (bottom, full width minus the border), recomputed if the window is resized; frame key `window-16x9`.
  `overlay.html` uses the same rule, so the overlay still lines up. Checked on the owner's sizes: 1348×794 → (3, 36,
  1342×755), exactly the hand crop.
- `js/layouts.js` (new, `E7Layouts`, pure + tested): built-in **Steam 16:9** positions.
  - Draft: 4 pre-ban icons and the first/last pick slot per side, **measured by eye** from the owner's chat screenshots,
    so possibly a few px off.
  - Result banner: **pixel exact**, from the Victory file.
  - Not built in yet: CR bars, opponent name, drafting help (they need screenshot files).
  - `effective` (built-in + yours, yours win), `status` per part (yours / built-in / mixed / not set), `ownOnly` (save
    only boxes that differ from built-in).
- `js/auto.js`:
  - Every reader uses `regions()` = built-in + yours. So a 16:9 Steam picture is ready with nothing drawn, and the
    "not calibrated" message only shows for other shapes (it now says why and what to do).
  - Calibration starts from the boxes in use and saves only your changes.
  - The pre-ban face search is wider (±21%, `RTAFaces.WIDE_VARIANTS`) when a box is built-in, to absorb by-eye errors.
- RTA Auto tab, new card **"What the reader knows about the screen"**:
  - A headline says whether the built-in positions are in use for this game picture.
  - A table lists each part (draft, opponent name, CR bar, expanded CR bar, Victory/Defeat, drafting help) as
    **Built-in / Yours / Built-in + yours / Not set (optional)**.
  - Buttons per part: **Check** (shows the boxes on the live picture, or the newest saved picture), **Set/Redo**, and
    **Use built-in** (forgets your boxes for that part).
- `js/vision.js`: `resultWord(text)`, a tolerant VICTORY/DEFEAT reader (within 2 edits, spaced letters, ignores "Victory
  Points"), used by the result reader.
- `sw.js` v18. Docs: HANDOFF, ROADMAP, CLAUDE.md.

**Bugs found and fixed:** the exact VICTORY match (see findings). Two older tests assumed calibration pops open on any
uncalibrated picture. Their made-up screens now open it themselves, since 16:9 pictures use the built-in layout.

**Tested**
- `npm test` 93 passing (layouts: 4 new, `resultWord`: 1 new).
- Browser suite 16/16 clean. New `rta-layout.e2e.js`:
  - with no boxes, the real Victory screenshot gives "built-in positions in use", nothing pops open, and draft/result
    both show "Built-in"
  - the built-in result box OCRs "VICEFORY", which `resultWord` reads as a win
  - Check shows the alignment view
  - your own result box shows as "Yours"; Use built-in returns to "Built-in"
- **Not tested on real draft pictures:** the by-eye draft positions. The first real draft screenshot (dev tool or Ctrl+Shift+S)
  should be checked with **Check**, then the numbers fixed in `js/layouts.js`. Emulators with side toolbars still need
  boxes drawn once.

---

## 2026-11-12 · #24 · Saved picture: choose which part to calibrate first · this commit (previous: `135d1bd`)

**Asked for:** "when pressing calibrate on a saved picture its supposed to let you choose which part it is first, not
start calibration from step 1".

**Changed**
- `rta.html` / `js/auto.js`: picking a saved picture now opens **"What's on this picture?"**: the picture next to a
  list of parts. Each part shows ✓ when it's already set:
  - draft screen: all slots
  - redo **one** draft box (dropdown with the 9 boxes: prebans, pick slots, opponent name)
  - CR bar
  - expanded CR bar
  - Victory / Defeat
  - the game's drafting help (asks how many heroes it shows, as before)
- Only that part's boxes are then drawn. Single parts save straight into the existing boxes (the others are kept).
  "← Other picture" goes back to the list.
- `calibrateHelp` accepts a saved picture. `css/styles.css`: layout for the chooser (stacks on phones).

**Tested:** `rta-pictures.e2e.js` extended:
- choosing a picture shows the 5 parts and 9 single boxes, with calibration not opened yet
- the CR part → "Step 1/1 … CR bar"; one box (opponent pick #1) → "Step 1/1 … OPPONENT's pick slot #1"
- the whole draft → "Step 1/9"; Back / Cancel still close

`npm test` 88 passing; rta-auto-full, rta-basics and drafthelp-gearsorter clean.

---

## 2026-11-12 · #23 · Stronger face matcher, calibrate after the match, gear art, gear per hero, dev screenshot tool · this commit (previous: `db2565a`)

**Asked for** (several messages):
- "do the stronger face matcher"
- "pressing back on calibration should close it currently does nothing"
- "there should be a live version to calibrate automatically since while im in a game i dont have time to adjust"
- "for the gear images use fable to draw a better one that is closer to the game"
- "gears should also be shown per hero too"
- "since the icons dont change it not a big problem, except for hero maybe whos got a different skin"
- "you should set up a dev tool to take screenshots automatically for your own learning"

**Research: face matcher** (real pre-ban grid, `tests/fixtures/screens/steam-rta-preban-select.png`)
- The official portrait `{code}_s.png` (112×112, round, transparent corners) is the **same artwork** as the in-game round
  icon. In game it sits inside a gold ring, with the class icon top-left, the element icon top-right and stars at the
  bottom.
- Mapping found by search on 6 sure faces: the portrait window centred at (+2, +4) px with half-size 56 equals the in-game
  ring box. Masked normalised cross-correlation at 32×32 scored 0.94 on average for those 6.
- The owner confirmed that four of the old matcher's guesses were **wrong** ("these are all wrong"). Many remaining
  faces are probably **skins** (different art, per the owner). A correction teaches a skin once, since icons never change.
- In the browser, a one-step canvas shrink (84 → 32 px) lowered the scores; shrinking in two steps (→ 64 → 32) and a
  3×3 shift search fixed that.

**Changed**
- `js/faces.js` (new, `RTAFaces`; pure parts tested):
  - face mask (circle minus icon corners and the star band); 32×32 colour vector, zero-mean and normalised
  - `classify` (best of all alignment variants), and `isConfident`: score ≥ 0.80 **and** ≥ 0.10 ahead of the next hero
  - corrections stored as int8 base64
  - browser helpers `fromPortrait` / `fromRect` (36 alignment variants)
- `js/auto.js`:
  - The **pre-ban slots (round icons) use the face matcher** (source shown as "official (face match)"). Pick banners keep
    the old matcher until real draft screenshots exist.
  - A correction on a round slot also saves the face (`auto.faceCorrections`), so skins are learned once.
  - "Delete my corrections" clears those too.
- Calibration:
  - **Back on step 1 now closes it**; new **Cancel** button (both close without saving).
  - **No calibration during a match:** when the RTA reader is watching but not calibrated, it no longer pops the
    calibration open. It saves a game picture every 15 s instead.
  - **Calibrate on a saved picture** opens the boxes on any saved picture after the match. Boxes are fractions of the
    game picture, so they work in every later game.
  - **Save a game picture** button. Desktop: **Ctrl+Shift+S anywhere** (and Game window menu) asks the game watcher to save
    one (`save-picture` command).
  - `js/pictures.js` (new): IndexedDB `e7-pictures`, newest 24.
- Gear art: `js/gear-icons.js` (new, drawn by a Fable sub-agent): original SVGs, six slots in a dark-steel/gold/red
  style and 24 round set emblems; **not game art**. Used on gear tiles and the details card (emoji/letters remain as
  fallback).
- **Gear per hero:** Gear page "View: by hero". One row per hero with their six slots in order, full sets, the gear score
  total and speed from gear; clicking a slot opens the details card. The hero box filters it.
- **Developer tool** (desktop): menu **Developer → Collect screenshots automatically** (off by default) and "Open the
  screenshot folder".
  - The game watcher saves a full-size PNG of the game when the scene changes and holds still for 2 passes (at most
    every 2 s), plus once a minute.
  - Next to each PNG is a `.json` with the time, why it was saved, the detected screen, each reader's note and the frame
    key.
  - Saved to `Pictures/Epic 7 Engine/<date>/` on the owner's PC; nothing is uploaded. The owner drags pictures into the
    chat to share them.
- `sw.js` v17 (new files). Docs: HANDOFF, ROADMAP, CLAUDE.md.

**Tested**
- `npm test`: 88 passing (5 new for faces).
- Browser suite 15/15 clean:
  - `faces-real.e2e.js` (new): on the **real** grid with all 367 official portraits, **14/15** confirmed faces named
    confidently and correctly, and **0** confident answers on any unconfirmed face (Genesis Ras: right name, but its lead
    is too small, so it stays "unsure"). About 43 ms per face.
  - `rta-pictures.e2e.js` (new): saved pictures listed (including one saved by the watcher command); calibration opens
    on a saved picture; Back on step 1 closes; Back after a box goes to step 1; Cancel closes without saving.
  - `gear-cards.e2e.js`: + the by-hero view (8 heroes, 6 slots each; details card from a hero row).
- Packaged desktop app: new `tests/desktop/devshots.js` (3 PNG + JSON pairs for a first picture and two scene changes,
  nothing in between); watcher, popout, cancel, zoom, winpick still pass.
- **Not tested:** the face matcher on live drafts (no draft screenshots as files yet), skins, Windows.

**Open:** labels for the faces the matcher is unsure about (some are skins). Real draft / CR / Defeat screenshots, which
the dev tool can now collect.

---

## 2026-11-12 · #22 · First real game screenshots: what the readers get right and wrong · this commit (previous: `12f5d8d`)

**Asked for:** the owner sent two Steam screenshots as files: the RTA **pre-ban picker** ("Select Pre-Ban Hero" grid) and a
**Victory** screen. (The earlier draft / battle / Defeat screenshots were pasted into the chat and aren't available as
files.)

**Changed**
- `tests/fixtures/screens/` (new), the start of the real-screenshot test set:
  - `steam-rta-victory.png` and `steam-rta-preban-select.png`, cropped to the game picture (without the Windows title
    bar; both exactly 16:9, about 1343×757).
  - The player name, the opponent's name and both guild names are blacked out, because the repo is public.
- `tests/real/ocr-victory.js` and `tests/real/match-portraits.js` (new): re-runnable checks of the current text reader and
  face matcher on those pictures. They're not part of `run-all.sh` yet, because there are no confirmed right answers
  (labels) for the faces.

**Findings (real data, first time)**
- **Text (tesseract.js 5.1.1, `eng`)**:
  - "VICTORY" correct (confidence 42, stylised font); Victory Points "1,344" (96); "The opponent has left the battle."
    (95); the player name correct (92, on the unredacted original).
  - **The point change "▲ 23" reads as "- 23"**: the arrow becomes a minus. Win or loss and +/− must come from the
    arrow's colour (green up / blue down) or the result word, never from the sign in the text.
  - **Korean opponent names**: `eng` gives garbage (confidence 2). `kor` reads "여우는…구미호" (94, with one repeated
    syllable from a line split). The opponent-name reader needs Korean (and likely Japanese/Chinese) data and must join
    lines. The result screen also says when the opponent **left**, which is worth recording.
- **Hero faces (current matcher: 16×16 colour feature vs the official portraits, 3 template crops, 15 crop variants)**,
  40 round faces in the pre-ban grid, checked by eye on a contact sheet (crop vs best match):
  - **20/40 confident**; about 18 of those look right, and 1–2 confident matches look wrong (e.g. a silver-haired face
    → "Shepherd Jena").
  - Most "unsure" ones are wrong.
  - So the current matcher isn't good enough for real games. A stronger face matcher (the embedding / ONNX model both
    reviewers suggested, or at least larger features with a circular mask) moves up in priority. Corrections ("my
    corrections" source) and the "owned heroes only" filter for my picks help in the meantime.
- The pre-ban is chosen in its own picker (grid + "Recently Selected"), and the opponent is "Unknown Opponent" until
  the draft ends. Useful for the screen layouts in step 2.

**Tested:** both scripts run on the redacted fixtures and give the same results as on the originals (names excepted).

**Open:** the owner could label the 40 faces (or send screenshots with known picks) so the face test gets right answers.
More screenshots as files (draft picks/postban, CR bar, Defeat) are needed for step 2.

---

## 2026-11-12 · #21 · Step 1a: one game watcher for the whole app (vision service + event bus) · this commit (previous: `396fded`)

**Asked for:** "yes start step 1": the first step of the plan in `docs/DESIGN_REVIEW.md`. One always-on watcher captures
the game, works out the screen and runs the readers; modules only receive events. While this was being built the owner
also sent Steam screenshots of the RTA draft (preban, picking, postban "BAN", "Ready" with BANNED stamps), battle (CR bar,
expanded CR with exact percentages) and a Defeat screen. They're input for step 2; chat images aren't files here.

**Findings**
- The Gear and Guild War readers are small and only need a few saved boxes, so they move cleanly.
- The RTA reader (`js/auto.js`, 940 lines) uses about 50 RTA page elements and the RTA app state directly. Moving it is
  step **1b**. Until then it keeps its own capture; in the desktop app both capture the same game window, which is fine.
- Video frames can't be shared between windows cheaply, so the readers run next to the capture (in the watcher) and only
  facts travel. Drawing boxes uses a JPEG **snapshot** requested from the watcher.
- Electron allows `getDisplayMedia` from a hidden window (checked), so the desktop watcher can start by itself.

**Changed**
- New `js/vision/`:
  - `core.js` (pure, tested): event bus with cross-window delivery, a fact log in `localStorage['e7-vision-log']` (last
    200), request/reply commands, and `repeatGate` (a value must be seen twice in a row).
  - `bus.js`.
  - `hub.js`: the watcher. One capture; game area or game window; screen detection every 0.5 s; readers run only on
    their own screen; one shared tesseract worker; commands start / stop / status / snapshot / teach. A second start
    while starting reuses the first.
  - `client.js`, `panel.js`.
  - `readers/gear-item.js`, `readers/guild-name.js`.
  - `consumers/gear.js`.
- `js/gearstore.js` (new): the gear store shared by the Gear page and the gear consumer. Screen items are saved even when
  the Gear page is closed; sources are still kept apart.
- `vision.html` (new): the watcher's page. In the desktop app it's a hidden window created at start. It starts by itself
  once a game window was chosen, restarts when the choice changes, and closing it only hides it. Menu **Game window → Show
  the game watcher**. `E7Desktop.showSelf` lets it show itself while asking "Where is the game?".
- `live.html`: hosts the watcher in a browser (keep the tab open); new **Game watcher** card with status, readers and
  recent events. In the desktop app it shows the background watcher.
- `js/gear-scan.js` and `js/guild-watch.js` rewritten as watcher clients: start the watcher (desktop) or open Live
  (browser); draw boxes on a snapshot; teach screens through the watcher; show results from events. The Guild War page
  matches `guild:name-read` to known players itself (it has the guild data) and posts the overlay.
- `js/gear-app.js` uses `GearStore`, reloads on `gear:added` / storage changes. `js/game-area.js`: `isStale` (no alert),
  `markCalibrated` takes a frame key.
- Desktop: `main.js` creates the hidden watcher window; preload `showSelf`; `capture().chosen`; `vision.html` packaged.
- `sw.js` v15 (new files). Docs: HANDOFF (code map, flows, storage key), ROADMAP (architecture plan steps 1b–4),
  CLAUDE.md (where readers go).

**Bugs found and fixed while building**
- I overwrote the existing `tests/vision.test.js` (portrait tests) with the new bus tests. Restored from git; the new
  tests are `tests/vision-core.test.js`.
- `gear-app.js` called `load()` before it was defined (crash on load); fixed.
- Desktop tests picked the hidden watcher window as "main"; they now look for `index.html`.

**Tested**
- `npm test` 83 passing (5 new). Browser suite 13/13 clean. The moved tests now run the watcher on the Live page with fake
  game frames:
  - Gear: two items added from the Live page show up on the Gear page with verdicts, and in the overlay. The reader
    pauses on another screen. The "Set boxes" snapshot arrives (1280×720).
  - Guild War: the name read by the watcher selects "Quiet" in the pop-out.
  - Game-area crop through the watcher.
- Packaged desktop app (Xvfb + Openbox), new `tests/desktop/watcher.js`:
  - First launch: hidden watcher; Gear "Start the game watcher" → picker → watching only the fake game window; the Gear
    page shows the status; the watcher stays hidden.
  - Second launch: it starts by itself with no picker.
  - `cancel.js`: cancelling the picker shows "Capture was cancelled", not watching.
  - `popout.js`, `zoom.js`, `winpick.js` still pass.
- **Not tested:** real game screens, Windows.

**Open:** step 1b (RTA reader into the watcher). The screenshots need to be files for step 2.

---

## 2026-11-12 · #20 · Design review: Fable and DeepSeek on "build it from scratch" · this commit (previous: `ff136b2`)

**Asked for:** "ask fable and deepseek what is the best way to design this app from scratch again".

**Done**
- Wrote one neutral brief: goals, how the owner plays, the read-only rule, source separation, the solo maintainer
  setup. It contains no personal details, no description of the current code and none of our opinions, so the answers
  aren't anchored on ours.
- Fable answered as an independent sub-agent, told not to read the repo.
- DeepSeek answered via its chat API. The owner entered their API key in the secure credential form; it is stored as a
  network secret on their cloud environment, and the session never saw it. We requested `deepseek-reasoner`; the API
  reported `deepseek-flash`.
- `docs/DESIGN_REVIEW.md` (new): the brief, both answers, and a comparison with the current app. `docs/SOURCES.md`:
  new section 2b "Outside advice".

**Findings**
- Both reviewers agree on the core:
  - capture the game window, normalised to one 16:9 frame
  - ship screen layouts as versioned data instead of user-drawn boxes
  - a central vision pipeline that emits events to the modules
  - a real-screenshot test corpus
  - local, source-separated storage
  - explainable scoring with Bayesian smoothing
  - read-only
- They disagree on the platform:
  - Fable: web tech + Electron, which is what we have.
  - DeepSeek: C# .NET + WPF + SQLite + Velopack, with Supabase and a separate PWA.
- Recommendation: evolve the current app, don't rewrite. Order: vision service → layout packs from real screenshots →
  IndexedDB → glyph reader for stats.

**Tested:** n/a (docs only). **Open:** waiting for the owner's go-ahead and real screenshots for the layout packs.

---

## 2026-11-12 · #19 · Gear card view (like the game's inventory) · this commit (previous: `e446116`)

**Asked for:** (two Steam screenshots: an item's details panel, and the inventory grid) "also display the gears like this
or the second one". Also asked why the app is "portable" and to "make a full version".

**Findings**
- The screenshots show the Steam client's inventory: tiles with level, set icon, main stat + 4 subs with stat icons,
  and the score under the icon; a details panel on the right.
- The game's own "Equipment Score" (33 for Defense 60 / HP 7% / Def 7% / Spd 4 / Res 6%) is **not** the
  Fribbels WSS (28 for the same item), and its formula isn't public. We show our WSS, labelled "Gear score", and don't
  imitate the game's number.
- The **full (installed) version already exists** since v0.1.3: `Epic-7-Engine-Setup-<v>.exe` on Releases. The
  portable .exe is the extra.

**Changed**
- `gear.html` / `js/gear-app.js`:
  - New **View: cards / table** switch, default cards, remembered in `localStorage['e7-gear-view']`.
  - Cards: a tile per item with a rank-coloured icon (Epic red, Heroic purple, Rare blue…), level, +enhance, lock,
    equipped hero's face and set badge. The gear score sits under the icon; main stat and substats have stat symbols
    (roll counts as small numbers). The bottom edge is coloured by verdict.
  - Clicking a tile opens a details card styled like the game's (rank + slot, main stat bar, substats with full names,
    gear score, after reforge, expected at +15, set, verdict + reason, equipped on, best heroes). It's a sticky side
    panel on wide screens and sits below on narrow ones.
  - All symbols, colours and shapes are our own (no game art); slot symbols are standard emoji.
- `css/styles.css`: gear card styles; two tiles per row on phones.
- `sw.js` cache v14. README: says plainly that the Setup .exe is the full version.

**Tested:** new `tests/e2e/gear-cards.e2e.js` (248-item fixture):
- 150 tiles render; clicking opens the details card.
- No sideways scrolling at 1400 px or 390 px.
- The table view still works and the choice is remembered.
- Full browser suite 13/13 clean; `npm test` 78 passing.

**Open:** real game icons for sets and slots can't be used (game art). If wanted, we can draw our own SVG set icons.

---

## 2026-11-12 · #18 · Fixes from an independent review (Fable) · this commit (previous: `5943083`)

**Asked for:** "use fable to check if anything else is wrong and then push". A separate Fable review read
`b92a2a9..5943083` without being told my conclusions. Every finding below was checked against the code before fixing.

**Bugs found and fixed**
1. **Portable update never swapped** (high). The .cmd waited with `timeout /t 1`, which exits at once when stdin
   isn't a keyboard (we spawn with `stdio: 'ignore'`). The 60 retries took about 1 s, before the portable launcher
   freed the .exe, and the next start deleted the download. Now it waits with `ping -n 2 127.0.0.1`.
2. **Non-ASCII or space-containing paths in the swap script** (medium). The paths were written into the .cmd file
   (UTF-8, but cmd reads the OEM code page). They're now passed as arguments (`%~1` / `%~2`), on a verbatim
   `cmd /d /s /c ""script" "a" "b""` command line.
3. **Main and overlay zoom weren't independent** (medium). Chromium zoom is per origin; both windows are `e7://app`.
   Confirmed in the packaged app: with zoom 1.5 the overlay window also reported 1.5. The overlay no longer uses
   `setZoomFactor`; `overlay.html` scales each card or label by `overlayZoom / zoom` (CSS transform, origin on the side
   facing its box, so positions stay exact). Values come over IPC (`E7Desktop.zoom()` / `onZoom`).
4. **Update download had no write-error handling** (medium-low). A read-only folder or full disk could crash the main
   process or hang with `busy` stuck on. It now uses `stream.pipeline`, removes the partial file, and gives a clear
   message.
5. **Overlay in the wrong place in window mode with no tracker** (medium): game not open yet, game closed,
   PowerShell blocked. On Windows the overlay now hides until the game window is found again, and the app looks for it
   every 4 s, not only when a reader starts.
6. **Every child window forced to 380×620 and always on top** (low). Only the mini windows (`rta-mini`,
   `e7-guild-mini`) get that now; e.g. Live → Open overlay preview opens normally at 1100×640.
7. **Readers and the game-area dialog** (low). The capture-ended listener is now attached before the dialog. Cancelling
   "Where is the game?" stops the reader (`GameArea.wrap` returns null) instead of silently reading the whole screen.
   Applies to `js/auto.js`, `js/guild-watch.js` and `js/gear-scan.js`.

**Also fixed (the review's "speculative" list)**
- **Old calibration boxes**: boxes drawn on the whole screen are in the wrong place once only the game is read.
  `GameArea.markCalibrated(module, src)` records which picture each module's boxes were drawn on, in
  `localStorage['e7-frame-of']` (`window` / `area:x,y,w,h` / `full`). `warnIfStale` alerts once when a reader starts
  with boxes from another picture.
- Display-media handler: when cancelled, `callback()` is called with no arguments, guarded.
- Window title match is exact (a browser tab named "Epic Seven …" can no longer be picked by accident; you're asked
  instead).
- The PowerShell tracker stops when the app's process is gone (no orphan after a crash).
- Pop-out windows get the zoom at creation (`about:blank` may never fire `did-finish-load`).
- Only the picker window may send `e7:choose`.
- **Kept on purpose:** every build of the dev branch becomes the "latest" release. That's how the owner gets updates,
  since this branch is where all work happens.

**Tested**
- `npm test` 78 passing; browser suite 12/12 clean. `game-area.e2e.js` now also checks the old-boxes warning (warns
  once; no warning after redrawing).
- Packaged Linux app (Xvfb + Openbox), scripts in `tests/desktop/`:
  - `zoom.js`: overlay card scale 1/1.5 with zoom 1.5 / overlayZoom 1.0.
  - `popout.js`: both pop-outs open, with content, on top.
  - `winpick.js`: window capture as before.
  - `cancel.js`: cancelling the picker leaves Gear "not reading", no errors; the overlay preview is 1100×640 and not on
    top.
- **Not tested (needs Windows):** the swap script, PowerShell tracker, NSIS install and update.

---

## 2026-11-12 · #17 · Pop out fixed, in-app updater, read just the game window · this commit (previous: `f22ea9d`)

**Asked for:** (screenshot of Guild War in the desktop app) "POP OUT DOESNT DO ANYTHING"; then "make an inapp updater";
then "can the window not lock on per window instead of the whole screen".

**Findings**
- Pop out: in Electron 33, `documentPictureInPicture` exists but `requestWindow()` **never resolves** (checked in the
  packaged app: the promise hangs, no error). So the click did nothing. A try/catch alone wouldn't help.
- electron-updater can update an NSIS-installed app from GitHub Releases, but **not a portable .exe**. The repo is public,
  so Releases download without signing in. Every build needs a higher version, so CI sets `0.1.<run number>`.
- Electron's capture sources include single windows (`window:<HWND>:0` on Windows). Capturing a window gives just the
  game, even when other windows cover it. The overlay then has to know where that window is: read with
  `DwmGetWindowAttribute` (physical pixels), converted with `screen.screenToDipRect`.

**Changed**
- `js/pip.js`, `js/guild-pip.js`: in the desktop app, open a normal window (the app keeps it always on top); in a browser,
  Picture-in-Picture with a fallback to a normal pop-up if it fails.
- In-app updater, `desktop/updater.js` (new):
  - Checks about 10 s after start, quietly, and from the menu **Epic 7 Engine → Check for updates…**.
  - Installed app: electron-updater. It asks first, shows progress on the taskbar icon, then "Restart now / Later".
    Later = installs on close.
  - Portable .exe: GitHub API `releases/latest`, downloads `*-portable.exe` next to the old one as `.update`. After the
    app exits, a small `.cmd` retries `move` until the old file is free, then starts the new one if "Restart now" was
    chosen. Same file name and place, so shortcuts keep working.
  - The menu also shows the version and links to the Releases page.
- `desktop/package.json`: targets `nsis` + `portable`. NSIS is one-click, per-user (no admin), with a desktop shortcut;
  output `Epic-7-Engine-Setup-<v>.exe`. Adds a `publish` block (github, so `latest.yml` / `app-update.yml` are written)
  and the dependency `electron-updater` 6.3.9. Lock file regenerated.
- `.github/workflows/desktop-build.yml`: version `0.1.<run number>`. Every app change publishes Release `v0.1.<n>`
  (marked latest) with the installer, its blockmap, `latest.yml` and the portable .exe. The `v*`-tag trigger was removed
  (versions are automatic). `concurrency` keeps builds in order.
- Read just the game window:
  - `desktop/picker.html` (new): "Which window is the game?" with live previews. Emulators and Steam "Epic Seven" are
    marked "looks like the game"; whole screens are a fallback.
  - `desktop/preload.js` (new): `window.E7Desktop` `{capture, pickWindow, onCapture}`.
  - `desktop/main.js`: `config.capture` (`{mode:'window'|'screen', id, name}`). `getDisplayMedia` gets that window;
    the picker opens the first time, or when the window can't be found (matched by id, then by title).
  - Menu **Game window**: shows the current choice; **Pick the game window…**.
  - `desktop/wintrack.js` (new): one PowerShell loop reads the game window's position, minimized state and whether it
    (or this app) is active. The overlay window follows it, and hides when the game is minimized or another program
    is in front.
  - `js/game-area.js`: in window mode no box is asked (the capture is already the game). **Reset game area** opens the
    window picker in the desktop app.
  - `overlay.html`: identity mapping in window mode. `js/live.js`: the status line shows the game window.
- `sw.js` cache v13 (changed pages and scripts).
- `tests/desktop.test.js` (new, 4 tests): tracker line parsing, HWND from source id, version compare.
- `tests/desktop/` (new): Playwright-driven checks of the packaged app (pop-outs, window picker).

**Tested**
- `npm test`: 78 passing. Browser suite: 12/12 clean.
- Packaged Linux build (`electron-builder --linux dir`), driven by Playwright under Xvfb + Openbox:
  - Pop out on Guild War and on RTA opens a window with its content, always on top. The old code hung in
    `requestWindow`.
  - Window picker: a fake "Epic Seven" window (separate Chromium) was listed and marked; the app's own windows were not.
    Picking it made `getDisplayMedia` capture only that window: the centre pixel was the game's gold colour, the
    track label was the window title, and no box dialog appeared. The choice was saved in `config.json` and the next
    capture skipped the picker. The overlay page and Live see window mode.
- `app.asar` contains `updater.js`, `electron-updater`; `app-update.yml` is in resources. An AppImage build writes
  `latest-linux.yml`, so the Windows build will write `latest.yml`.
- **Not tested (needs Windows):** the PowerShell window tracker and the overlay following the window; the NSIS
  installer and the actual update download and swap (first possible once two Releases exist); DPI scaling other than
  100%.

**Open:** updates are unsigned (SmartScreen may ask after an update). The first installed or portable version that has
the updater is the one from this build. Older .exe files must be replaced by hand once.

---

## 2026-11-12 · #16 · Box the game window (game area) + bigger text · this commit (previous: `b92a2a9`)

**Asked for:** (with two screenshots of the desktop app on Windows) "make the ui and text size bigger" and "watch
emulator window shows up like that". The calibration picture showed the **whole desktop** (other windows, the app
itself) with the game small in the middle, because the desktop app captures the entire display.

**Findings:** Electron's display-capture approval hands over the whole display, so every calibration box and every
reader worked on a full-screen picture where the game is small. Cropping once, centrally, fixes all three readers and
makes calibration show the game large. The overlay must then map positions back from the game to the screen.

**Changed**
- `js/game-area.js` (new): `GameArea.wrap(video)` asks once for a box around the game ("Where is the game?" dialog;
  "Use the whole picture" also possible), saves it in `localStorage['e7-game-area']`, and returns a canvas with just the
  game, refreshed every 100 ms. Asked again if the capture size changes. Any `[data-reset-game-area]` button clears it.
- `js/auto.js`, `js/guild-watch.js`, `js/gear-scan.js`: read from the wrapped source and stop its timer on stop.
  `auto.js` gained a `live` flag so screenshot mode and live mode no longer depend on `source === video`.
- `rta.html`, `guild.html`, `gear.html`, `live.html` (+ `js/live.js` status line): "Reset game area" buttons; load
  `game-area.js`.
- `overlay.html`: in desktop mode, item positions are mapped through the game area; re-draws when it changes.
- Bigger text: `css/styles.css` base font 14px → 15px (line height 1.5), hints 12.5px → 13.5px. Desktop app opens
  pages at **125% zoom**; View menu Ctrl+= / Ctrl+- / Ctrl+0 (0.6–2.5, saved); Overlay menu bigger/smaller overlay text.
- `sw.js` cache v12 (adds game-area.js). Docs: HANDOFF (storage key, flow, zoom), README, desktop/README.

**Tested**
- `npm test`: 74 passing. `node --check desktop/main.js` ok.
- New `tests/e2e/game-area.e2e.js`: a generated 1920×1080 "screen" with distracting text outside and a 960×540 game
  window holding an item panel. The wrapped source is 960×540, the gear reader read the item correctly (Boots, Speed
  Set, Speed 45, 4 substats) and ignored the text outside; the desktop overlay put a label at the expected screen
  position ([1182, 470]).
- Full browser suite: all 12 tests clean.
- **Not tested:** the Electron zoom menu and overlay mapping in the real Windows app (no Windows/display here). The
  owner's next exe run is the first real check.

**Open:** if the game window moves, the box must be redrawn (Reset game area). Auto-finding the game window by its
picture could come later.

---

## 2026-11-12 · #15 · Automatic Windows .exe build (GitHub Actions) · this commit (previous: `d6afbfa`)

**Asked for:** set up the automatic exe build (after explaining how to install on Windows), so the app can be
downloaded without installing Node.js or using a command line.

**Changed**
- `.github/workflows/desktop-build.yml` (new):
  - Runs `npm test` on Ubuntu, then on `windows-latest` runs `npm ci` + `npm run dist` in `desktop/`.
  - Uploads `desktop/dist/*.exe` as the artifact **Epic-7-Engine-windows** (30 days).
  - On `v*` tags, also attaches it to a GitHub Release (`softprops/action-gh-release@v2`, the only reason for
    `contents: write`).
  - Triggers: pushes to `main` / the dev branch that touch app files, tags, and manual "Run workflow".
- `desktop/package.json`:
  - `dist` = `electron-builder --win portable --publish never` (never tries to publish by itself).
  - Output name `Epic-7-Engine-${version}-portable.exe`; `author` set (electron-builder warns without it).
- `desktop/package-lock.json` (new): made with `npm install --package-lock-only --ignore-scripts`. It pins Electron
  33.2.1 / electron-builder 25.1.8 and their dependencies, so CI uses `npm ci`.
- Docs: README "Install on Windows", desktop/README, HANDOFF (CI section), SOURCES (actions used).

**Tested**
- Workflow YAML parses; `npm test` 74 passing.
- **First real build on GitHub: run #1 (id 43301060267), success.** Tests passed on Ubuntu; `windows-latest` ran
  `npm ci` (24 s) and `npm run dist` (78 s). The artifact **Epic-7-Engine-windows** (74.3 MB zip, expires 2026-12-12)
  was uploaded; the Release step was skipped as intended (no tag).
- **The .exe itself has not been started yet** (no Windows/display here). The first launch is the owner's.

**Open:** the .exe is unsigned (Windows SmartScreen asks once). Code signing needs a certificate (paid).
Downloading Actions artifacts requires being signed in to GitHub; tagged Releases don't.

---

## 2026-11-12 · #14 · Steam version: typed hero speeds; docs updated · this commit (previous: `4d671e3`)

**Asked / told:** can the Steam version be used instead of an emulator? (Yes: the app only reads the screen, so any PC
window works; calibrate per client; windowed/borderless for the overlay; capture "Entire screen" if a window capture is
black.) The owner reports **Fribbels' gear importer doesn't work with the Steam version**.

**Consequence:** Steam players have no `gear.txt`, so no hero speeds (RTA speed checks, scouting comparisons, Guild War
green dots need them). The screen gear reader gives inventory items, but they aren't linked to heroes.

**Changed**
- `js/app.js`:
  - New store field `mySpeeds` {code: speed} (source `my speeds`), set in the hero editor's new "My speed" field.
  - In `derive()`, typed speeds win over gear.txt builds; `cache.typedSpeeds` records which ones were typed.
  - Heroes tab shows "typed" (plus the gear.txt value if both exist); the hero card shows both.
- `js/guild-app.js`: your speeds for the Guild War gear check include typed speeds; Setup's hint mentions it.
- `rta.html`: "My speed" field in the hero editor.
- Docs: HANDOFF (storage field, source label, status: Steam + Fribbels limitation), SOURCES (Fribbels importer
  limitation, typed speeds as user data), ROADMAP (hero gear screen reader now top priority), README "Steam version".
- `tests/e2e/typed-speed.e2e.js` (new).

**Tested**
- `npm test`: 74 passing.
- New browser test: typed 282 for Arbiter Vildred → Heroes row "282 spd typed", `cache.mySpeeds` = 282.
  On the Guild War page a proven counter (2-0, slowest winning AV 270) turned into a **green** dot from the typed speed.
  No errors.

**Open**
- Steam screenshots (all screens, especially a hero's gear screen) to build the hero-gear reader and Steam default boxes.

---

## 2026-11-12 · #13 · Full handoff docs + sources list; CeciliaBot skills and automatic tags; e2e tests in the repo · this commit (previous: `3372d58`)

**Asked for:** document everything so any future task can continue; list all sources and where they're used; "you can
use Cecilia bot website maybe".

**Research: CeciliaBot**
- Site `https://ceciliabot.github.io` (Vue app). Its code calls `https://cecilia-bot-api.vercel.app/api/v1`
  (`getList?list=hero|buff|debuff|common`, `getItem?list=hero&id=<slug>`). CORS `*`, so other sites can call it.
- `getList?list=hero`: 389 heroes with `id` = official code (e.g. `c1144`), `_id` slug, `buff` / `debuff` / `common`
  effect ids.
- `getItem`: full skills (`description` with `**bold**`, `++buff++`, `--debuff--`, `{{variable}}` placeholders and
  per-placeholder `values` [base, +enh…], an `awakened` version, cooldown, passive).
- `data/HeroDatabase.json` on the site has only basic info; its `tags` field is availability (1 = limited), not roles.
- No explicit licence found. Used at runtime only (nothing copied into the repo), credited with a link, only hero ids
  sent, can be switched off. Logged in `docs/SOURCES.md`.

**Changed**
- `js/ceciliabot.js` (new): list (weekly cache) + per-hero skills (weekly cache, only when a card opens).
  - `EFFECT_TAGS` maps game effect ids to our tags; 2+ different debuffs → `debuffer`.
  - `renderText` escapes everything and allows bold/buff/debuff markup and filled `{{variable}}` values at max
    enhancement (e.g. "revives to **10%** Health").
- `js/heroinfo.js`: third tag source `ceciliabot`; CeciliaBot skill section (normal + awakened, cooldown, passive)
  with a use switch; pages re-render when the effect list first arrives (`HeroInfo.onTagsReady`).
- `js/logic.js`: `compositionWarnings(my, enemy, notes, extra)` accepts automatic tags as their own labelled source.
  RTA passes CeciliaBot tags, so "No cleanse or immunity against 2 debuffers" works with no manual tagging.
- Calibration usability (found by the tests): the calibration image is capped at 62% of the window height and
  scrolled into view when calibration starts. A drag ending off-screen used to draw the wrong box. The Guild War and
  Gear calibration canvases use the same cap.
- Docs:
  - `docs/HANDOFF.md` (new): what it is, rules, code map, every storage key, source labels, flows, testing, status, commands.
  - `docs/SOURCES.md` (new): every runtime data source, library and research reference, with file usage, label, what
    is sent and when checked; rejected sources and why; privacy summary.
  - `CLAUDE.md` "Start here" + rules to keep SOURCES/HANDOFF current; README Development section.
- `tests/e2e/` (new): the 10 Playwright scripts used during development, made portable (`BASE`/`OUT`/`FX`), with fixtures
  and `run-all.sh`. `tests/e2e/out/` is git-ignored. `sw.js` cache v11.

**Bugs found and fixed**
- CeciliaBot skill text showed raw `{{variable}}`: placeholders are now filled from `values`.
- The drafting-help e2e test failed after the Auto tab grew (Screens card): the calibration image ran below the window,
  so two drags missed and the pick columns were spread sideways. Fixed in the product (cap + scroll into view), not by
  just enlarging the test window.
- A converted test script declared `BASE` twice (test-only).

**Tested**
- `npm test`: 74 passing (new: effect → tag mapping incl. Arbiter Vildred's real effects, all mapped tags exist,
  text escaping/markup, placeholder values, team check with an automatic-tag source).
- `bash tests/e2e/run-all.sh`: **all 10 browser tests pass**.
  - CeciliaBot live: 389 heroes cached; tags AV = aoe, attack buff, cr push, revive; Belian = aoe, control, cr reduce,
    debuffer, dispel, heal, provoke; card shows S1–S3 with awakened text and "10%"; switch-off removes tags.

**Open / unverified**
- CeciliaBot terms aren't stated. If its maintainers object, switch the source off by default (one line in `js/ceciliabot.js`).
- Judgement roles (nuker, tank, support, bruiser, healer, speed control) still come only from you and your guild.
- Everything in HANDOFF "Never tested on the real game" still applies.

---

## 2026-11-12 · #12 · Expanded CR bar, hero info card (skills + role tags) · this commit (previous: `6eed5e3`)

**Asked for**
1. The CR bar has an expanded screen: read it too.
2. Show any hero's skill descriptions in Guild War or RTA, in case someone forgets.
3. A tag system per hero by role, for a quick overview.
(Also answered, no code change: the owner said Fribbels only reads data sent to the player. I re-checked the RexQian
fork at `1d7fef5`: `scanner.py` captures the game traffic locally, then `scanner.js` POSTs it to
`krivpfvxi0.execute-api…/dev/getItems` to decode; the only alternative is a developer-only `127.0.0.1:5000` decoder
that isn't in the repo. Conclusion from #10 unchanged.)

**Research: skill text sources**
- EpicSevenDB API (`api.epicsevendb.com`, used in old Fribbels code): unreachable; the website's certificate has expired.
- Official static server (`static.smilegatemegaport.com/gameRecord/epic7/`): `epic7_artifact.json` exists, but no
  skill file (`epic7_skill`, `epic7_hero_skill`, `epic7_hero_detail` → 403).
- Fribbels herodata: skills have multipliers only, no text.
- Community GitHub repos with old EpicSevenDB copies: not used (unclear licences, likely outdated after reworks).
- **epic7x.com** hero pages are reachable, at `/character/<name>/`: lowercase, "&" → "and", apostrophes dropped,
  other characters → "-". 12 sampled heroes all resolve.
- Decision: link to epic7x for full text; skill **notes** come from `my notes` and `guild`, kept separate.

**Changed**
- `js/logic.js`: `TAG_GROUPS` (Role / Offense / Utility / Control, 31 tags); `TAGS` derived from it (team checks keep working).
- `js/roster.js`: `epic7xUrl(name)`, `tagSources({source: tags})`.
- `js/heroinfo.js` (new, shared): hero card dialog.
  - Header, combined tags with ✓ when sources agree, epic7x link, page extras.
  - `my notes` and `guild` blocks, each with tags and skill notes (S1, S2, S3, Passive/EE), editable per source.
  - `tagChips()` for quick-overview chips. Any element with `data-hero` opens the card (capture phase, so an ⓘ
    never also triggers a pick).
- RTA (`js/app.js`):
  - The card reads and saves through the in-memory store; extras show your build, learned win rate and scouted speeds.
  - ⓘ + tag chips on suggestions, ⓘ in the Heroes tab, filled draft slots and scouting rows open the card.
  - **New:** the RTA page reloads its data when another tab changes it (Guild War / Gear pages write the same
    storage), so it no longer overwrites their changes.
- Guild War:
  - New shared record type `hero` (`hero-<code>`), also allowed in `firestore.rules`.
  - Hero chips on cards are tappable and show tag chips.
  - Guild notes are cached in localStorage `e7-guild-heroes` for the other pages (read-only there).
  - The page now loads `js/logic.js` for the tag groups.
- Gear: "best for" heroes open the card; loads `js/logic.js` + `js/heroinfo.js`.
- Expanded CR bar:
  - Screen type `rta-cr-expanded` and a "Calibrate expanded CR bar" box (`crBarExpanded`).
  - The CR reader uses the expanded box when that screen is showing, else the normal bar, else whichever exists.
  - Automatic reading also runs on the expanded screen; the result says which bar was used.
- CSS for the card and chips; `sw.js` cache v10.

**Bugs found and fixed:** epic7x link for names with apostrophes ("Archdemon's Shadow") pointed to `archdemon-s-shadow`
(404); apostrophes are now dropped (`archdemons-shadow`, 200).

**Tested**
- `npm test`: 69 passing (new: epic7x addresses incl. "&" and apostrophes, tag sources).
- Browser:
  - RTA card opened from the Heroes tab; my tags and S3 note saved; chips show in suggestions; ⓘ opened the card
    without picking.
  - Guild War guild notes saved as a `hero` record "by Ann", shown with ✓ where sources agree, chips on the war card.
  - The Gear page shows both sources (guild read-only); the RTA tab kept my notes after the other page wrote.
  - Expanded CR: after teaching `rta-cr-expanded`, "8 heroes read from the expanded CR bar".
  - All earlier browser tests pass; no console errors.

**Open / unverified**
- What the real expanded CR view looks like (it might show % numbers that could be read directly). Needs a screenshot.
- No automatic tags from skill text (no permitted skill-text source); tags come from you and your guild.

---

## 2026-11-12 · #11 · Live layer system, desktop overlay app, gear read from the screen · this commit (previous: `a6f5494`)

**Asked for:** "Make everything automatic, maybe use a layer system so a window over it can read everything on the
game's screen." During the work: plan (not build) a PvE/events module (events, Advent, Dimensional Exploration, Hunts,
Otherworldly Breach, Trial of Constellation, Strategic Archive), recorded in `docs/ROADMAP.md`.

**Design: four layers**
1. Capture.
2. **Screen detector** (`js/screens.js`): whole frame → 32×18 fingerprint (zero-mean, unit length). Each screen is
   taught by example (up to 5 per screen), matched against those examples, and must be the same twice in a row.
   Untaught screens don't block anything, so nothing breaks before teaching.
3. Readers gated by screen.
4. **Overlay**: modules post items `{x,y,w,h as fractions of the game frame, kind, level, title, lines}` on the
   BroadcastChannel `e7-overlay` (`js/overlay-bus.js`); `overlay.html` draws them.
   - In the desktop app that page is a transparent, click-through, always-on-top window over the game display.
   - In a browser it's a preview.

**Changed**
- `js/screens.js`, `js/screen-watch.js` (new): detector + shared helper (`E7Screens.update/teach/forget/allowed`);
  fingerprints in localStorage `e7-screens`, shared by all modules on the device.
- RTA (`js/auto.js`, `rta.html`):
  - Draft-screen readers (slots, postbans, drafting help, name) run only on `rta-draft`, the result reader only on
    `rta-result`, the CR reader only on `rta-battle`, each only once that screen has been taught.
  - Teach / Forget controls and status in Auto.
  - Overlay layer `rta`: top 3 suggestions next to the slot being picked, scouted enemy speeds next to their heroes.
- Guild War (`js/guild-watch.js`, `guild.html`): name reading only on `gw-enemy` (once taught); "This is the enemy
  screen" button; overlay layer `guild`: a card next to the enemy's name with their dot, each team's verdict and your counter.
- Gear without Fribbels:
  - `js/statparse.js` (new, pure): OCR text → stat lines (loose names, OCR slips like "Crit1cal", % vs flat,
    plausible ranges), set, slot, enhance, level, rank → a Fribbels-shaped item, plus a list of problems.
  - `js/gear-scan.js` (new): capture; box the panel once (main, 2–4 substats, optional set/slot/enhance/level);
    OCR every 1.5 s on the `gear-item` screen; the same item twice in a row is added once.
  - `js/gear-app.js`: `gs.scanned` kept separate from gear.txt items, with an on/off switch and a "screen" badge.
  - Overlay layer `gear`: the verdict next to the panel.
- `live.html` + `js/live.js` (new module "Live"): the four layers explained, taught screens (Forget), overlay preview,
  a monitor of what modules send, desktop app instructions. App-bar link on every page, home card, manifest shortcut.
- `overlay.html` (new): draws cards, labels and dots; flips a card to the other side of its box and clamps it to stay on screen.
- `desktop/` (new, Electron 33.2.1, electron-builder 25.1.8 for a portable .exe):
  - Serves the app under `e7://app` (one origin, so storage and channels are shared).
  - Auto-approves screen capture for the chosen display.
  - Overlay window: transparent, click-through, always-on-top, `setContentProtection(true)` so it's excluded from
    capture and the readers never read the overlay.
  - Pop-outs stay on top; menu to pick the game's display; Ctrl+Shift+O / Ctrl+Shift+E.
- `sw.js` cache v9, Pages workflow publishes `live.html`/`overlay.html`, `.gitignore` for desktop builds,
  README sections, CLAUDE.md (readers only read; never sniff game traffic), `docs/ROADMAP.md`.

**Bugs found and fixed**
- "Crit1cal Hit Chance 12 %" parsed as value 1 (a digit inside a word). The value is now the last number standing
  on its own.
- "Health 2,700": thousands separators broke the line split; parsing now uses the cleaned text.
- Overlay card next to an item panel near the right edge was squeezed off screen; it now flips side and is clamped.
- Gear overlay said "Best for Lilias (+2.2)" next to "not an upgrade"; it now only names a hero above the upgrade margin.

**Tested**
- `npm test`: 67 passing (new: detector through noise/brightness, unknown screens rejected, stabilizer, gating;
  stat lines incl. OCR slips/percent/flat/ranges; set/slot/enhance/level/rank; whole item + problems; item key).
- Browser (http):
  - Generated item-details frames: Boots (Speed Set +15, Speed 45, 4 substats) read correctly → KEEP (best for Ravi);
    Ring → EXTRACT. On another screen reading paused.
  - The overlay page drew the gear card. The Live page lists taught screens; the home card reads "1 of 5 screens taught".
  - Full RTA test still passes and its overlay shows enemy speeds; Guild War pop-out and live-sync tests pass.
  - No console errors; Live and Gear pages don't scroll sideways on phones.
- Desktop app: `node --check` only. **Not run** (no desktop/display here). Electron and electron-builder versions
  checked to exist on npm.

**Open / unverified**
- Everything screen-based still needs **real game screens**: teaching, box positions, OCR on the game's font.
- Screen-read gear isn't linked to heroes (roadmap: hero gear screens).
- The desktop overlay needs the emulator in windowed or borderless mode (not exclusive full-screen).
- Data inside the desktop app is separate from the browser's (export/import to move it).

---

## 2026-11-12 · #10 · Guild War pop-out + "Watch game"; research on getting gear.txt without Fribbels · this commit (previous: `2b7a2c1`)

**Asked for**
1. Build the Guild War pop-out window (the "option 1" overlay discussed: see the dots and details while in game).
2. "Make the system to get the gear.txt just like Fribbels does", so people don't need Fribbels.

**Research: how Fribbels (RexQian fork) gets gear**
- `data/py/scanner.py` (scapy, needs Python + Npcap/Wireshark) **sniffs the game's network traffic** (TCP ports 3333
  and 5222) and prints the raw payloads as hex.
- `app/js/lib/scanner.js` then **POSTs those raw payloads to Fribbels' private server**
  (`https://krivpfvxi0.execute-api.us-west-2.amazonaws.com/dev/getItems`), which decodes them into items and heroes.
  The decoding is not in the repo. Licence: GPL-2.0.
- **Decision: not built.** Copying it would mean either using Fribbels' private server without permission, which also
  sends the user's raw game traffic (possibly account and session data) to a third party, or reverse-engineering the
  game's network protocol ourselves, which is likely against the game's terms and risky for accounts. Both conflict
  with this project's privacy rule.
  Safe alternative proposed to the owner: a **screen-based gear reader** (the same approach as the draft reader:
  calibrate the item-details panel once, read each item with OCR as you browse the inventory). It needs a screenshot
  of the in-game item details screen. Waiting for the owner's decision.

**Changed**
- `js/guild-pip.js` (new): the Guild War pop-out (Document Picture-in-Picture, falls back to a pop-up).
  - The current enemy player with their dot (only teams still standing count).
  - Each team: verdict, reasons, speeds, builds, "also owned by".
  - One-tap Won / Lost: logs the suggested counter as your team, with your speeds; Won asks to confirm.
  - Prev/Next through uncleared targets, best chance first (green → ring → yellow → grey → red); a name search;
    "Full history"; your attacks left today.
- `js/guild-watch.js` (new): **Watch game**.
  - Captures the emulator window and, once you box where the enemy's name appears (saved on this device, per browser),
    reads it every 2 s with tesseract.js.
  - The name must be the same twice in a row before switching, which avoids flicker. Only reads the screen.
- `js/guildwar.js`: `matchPlayer()` (OCR-tolerant name matching: about 1 mistake per 4 letters, or a
  substring with extra text like "Lv.60 Name") and `editDistance()`.
- `js/guild-app.js`: ⧉ button on each card; `window.GuildApp` API (current player, verdicts, quick log, history);
  listeners refresh the pop-out on every change.
- `guild.html`: Pop out / Watch game / Set name box buttons, name-box calibration dialog. `sw.js` cache v8.

**Tested**
- `npm test`: 62 passing (new: matchPlayer with typos, extra text, Korean, strangers rejected).
- Browser, using the seeded two-season guild from #9:
  - The pop-out opened from ⧉ shows RivalOne with a green team 1 ("280 vs their fastest ~250") and a red team 2.
  - Next moves to the next target; a typed name works.
  - One-tap Won logged Ruele + Lilias + Arbiter Vildred with speed 280: attacks left 2 → 1, team shown cleared.
  - Watch game read "Quiet" from a generated game frame and switched the pop-out.
  - No console errors.

**Not tested / open**
- Real emulator screens (the name position and font) and real Document PiP on a desktop (headless used the pop-up fallback).
- Getting gear without Fribbels: waiting on the owner's choice (screen-based reader needs an item-details screenshot).

---

## 2026-11-12 · #9 · Guild War verdict dots, gear check, player history across seasons · this commit (previous: `26839d1`)

**Asked for**
- A marker next to each Guild War player: grey (no info), yellow (not enough info), green (win if you use the right
  heroes and gear), plus the suggested red. It should consider **your own gear**, with a different look for people who
  haven't imported gear.
- Use enemies' stats from previous fights, and record players across seasons (their heroes and gear before).
- Hover or press to load a player's previous information from any time anyone met them.
- (Also asked: what the app is right now; a mobile version in the future; training RTA from the official match history.
  Answers are under Open.)

**Design**
- Each enemy team gets a verdict for the viewing member (their heroes + their gear). The player's dot is their weakest
  team **still standing** (cleared teams are ignored).
  - grey: no information.
  - red: lost to it 2+ times and never won (or 3+ losses to similar teams with no wins).
  - yellow: some information or a catch.
  - green ring: proven counter you own, gear not checked.
  - green: proven counter you own and gear checks out.
- "Proven" = beaten this exact team 2+ times with 0 losses, or 3+ wins at 80%+. Wording says "reliable", not
  "guaranteed" (crits and turn meter can always flip a fight).
- Gear check:
  - Your speeds come from your gear.txt on this device (computed with `RTAGear`; nothing is uploaded).
  - Each counter hero must be no more than 2 slower than the slowest speed that hero has won with.
  - Your fastest hero must beat the enemy's fastest recorded speed by at least 3%. That speed is the latest per hero
    from any earlier time anyone recorded this player, and this war's entry overrides it.
  - Too close to call or slower → yellow, with the numbers in the reason.
- Red and green are deliberately separate colours, plus a ring for "proven, gear not checked", so a colour-blind
  reader can still tell filled from hollow.

**Changed**
- `js/guildwar.js`:
  - `counterBook` keeps the slowest winning speed per hero (`winSpeeds`).
  - New: `recordVs`, `enemySpeeds`, `teamVerdict`, `gearCheck`, `targetVerdict`, `playerProfile` (appearances
    newest first, latest and highest speed per hero, builds noted, seasons, record), `LEVELS`, `PROVEN`.
  - Verdict text uses hero names (a name function is passed in).
- Records: `war.season` (asked when starting a war, pre-filled with the last one); `attack.speeds` (attacker's own
  speeds, attached only when you log your own attack and "Attach my hero speeds" is on in Setup, which is the default).
- `js/guild-app.js` / `guild.html`:
  - Dots on every player and team, a one-line reason under each team, a legend and a filter by dot.
  - Tap a dot or name to open the player history window: verdict per team with reasons, heroes over time, builds,
    every meeting in every war and season with attacks and speeds, and your own RTA record vs that name (this device
    only, labelled `my RTA`, not shared).
  - The Enemies list shows dots too.
  - Setup shows whether your gear was found and has the share-speeds toggle.
  - The page now also loads `js/gear.js` + `js/sources/fribbels-data.js` to compute your speeds.
- CSS: `.gwdot` styles (filled / ring / glow), legend, wide dialog.

**Tested**
- `npm test`: 61 passing (new: grey, red, yellow ×3 cases, proven without gear, green with gear, yellow when slower,
  weakest-team player dot, profile across 2 seasons).
- Browser, with a guild history seeded from "other members" over Season 11 and 12 and gear for this device:
  - The expected dots everywhere: green "280 vs their fastest ~250", using Seaside Bellona's speed from last season;
    red for a team lost to twice (also caught on another player with the same team); yellow for similar-only; grey for unknown.
  - Filtering red works; tapping a dot opens history spanning both seasons; without gear the green becomes a ring.
  - No errors; no sideways scrolling on phones. The earlier Guild War test still passes.

**Open / unverified**
- The thresholds (2 wins, 3%, 2 speed) are first guesses; easy to tune once the guild has real data.
- Gear check uses **speed only**. Other stats (effectiveness, crit, HP) aren't compared yet.
- Other members' gear isn't checked for "Also owned by" (only their roster). Their speeds appear once they log attacks.
- **Official RTA match history (owner's idea):** good source for training RTA. It can't be reached from the dev
  environment and needs the owner's login, which we must not handle. Plan: an "export my matches" bookmarklet the
  owner runs on the official site while logged in, which saves a file the RTA module imports as its own source
  (`official records`). Needs a screenshot or saved copy of the match-history page to build.
- **Mobile:** today every page works in a phone browser and can be installed, but automatic screen reading needs
  an Android app (screen capture permission + floating bubble). iPhone is very limited. Planned for after the PC
  version has been tested on the real game.

---

## 2026-11-12 · #8 · Epic 7 Engine home page and module switcher · this commit (previous: `0b59d1c`)

**Asked for:** "Epic 7 Engine" is the overall application; under it you select Guild War, Gear, RTA "and the rest".

**Changed**
- `index.html` is now the **home page** (module picker). The RTA helper moved to **`rta.html`** (`git mv`, history kept).
  - Cards for RTA, Gear and Guild War, plus a "More coming" placeholder for future modules.
  - Each card shows a one-line status from this device's storage (`js/home.js`, new): matches logged and win %,
    gear items imported, and guild name with shared or local.
  - A short getting-started list.
- Every page has the same **app bar**: "Epic 7 Engine" (links home) plus a module switcher
  (RTA · Gear · Guild War, current one highlighted). A module's own tabs sit underneath in a second row.
  The old "Gear ↗ / RTA ↗ / Guild War ↗" links in each page's tabs were removed.
- `manifest.webmanifest`: installed-app shortcuts for RTA, Gear and Guild War (`start_url` stays the home page).
- `sw.js` cache `epic7-engine-v7` (adds `rta.html`, `js/home.js`); Pages workflow publishes `rta.html`.
- README and CLAUDE.md describe the home page + modules layout and how to add a module
  (a page, a home card, an app-bar link).

**Bugs found and fixed**
- Turn beep: the browser warned "AudioContext was not allowed to start" because the beep could fire before any
  click. It now only plays after the user has interacted with the page (`navigator.userActivation.hasBeenActive`).
- (Test only) The full RTA browser test stopped reading the opponent's name. The taller two-row header pushed the
  bottom of the calibration image below the test window, so the name box drag missed and the box was never saved.
  Checked that OCR itself still works (read "RivalOne"); made the test window taller. In real use you scroll.

**Tested**
- `npm test`: 56 passing.
- Browser:
  - Home page statuses are correct.
  - Each module link opens the right page with the right module highlighted and its own tabs; the brand returns home.
  - RTA tab switching still works; no sideways scrolling on phones for all 4 pages.
- All earlier browser tests re-run against `rta.html`:
  - Draft, postbans, OCR name, CR speeds, auto-recorded result.
  - Drafting help, gear sorter (same 248-item result), Guild War live sync. No console errors.

**Open / notes**
- Old bookmarks to `index.html` now open the home page (one click to RTA). RTA data is unchanged
  (same storage key `rta-helper-v2`).
- "More coming" is a placeholder; tell me which modules you want next.

---

## 2026-11-12 · #7 · Epic 7 Engine + Guild War (shared with the guild) · this commit (previous: `2c9d951`)

**Asked for:** turn the app into a bigger toolkit, named **"Epic 7 Engine"** (the owner corrected an earlier
"RTA engine": it helps with the whole game, not just RTA). Add a Guild War feature that tracks everything for every
player and is shared between guildmates.

**Decisions (asked and answered)**
- "Guild Wars" = **Epic Seven's Guild War mode**, not the separate game Guild Wars 2.
- Sharing: **free Firebase** (Firestore + anonymous sign-in), chosen over sharing files in Discord or a GitHub repo.
- Rename now.

**Research:** Firebase JS SDK 10.12.2 "compat" builds load from `www.gstatic.com` (checked: HTTP 200), so no build step is needed.

**Changed**
- Rename: page titles and headers ("Epic 7 Engine · RTA / Gear / Guild War"), shared nav links between the 3 pages,
  manifest (`Epic 7 Engine` / `E7 Engine`), `package.json` name `epic7-engine`, README intro, footer, CLAUDE.md.
  Service worker cache `epic7-engine-v6` now includes the guild files. Pages workflow publishes `guild.html`,
  `docs/` and `firestore.rules`. The repository name is unchanged.
- `js/guildwar.js` (new, pure): all guild data is a flat list of records (`member`, `war`, `target`, `attack`,
  `defense`, `settings`), and the newest copy of each record wins. Functions:
  - `warSummary` (cleared, attacks left per member per day)
  - `targetStatus`
  - `counterBook` (enemy defense → our attack teams with record)
  - `suggestCounters` (exact first, then 2-of-3 similar, plus which members own the team)
  - `assignmentIdeas`, `enemyHistory` (case-insensitive across wars), `memberStats`, `threatHeroes`
  - Rules (attacks per member per day = 2, teams per defense = 2) are shared settings, not hard-coded, because
    the current in-game numbers are unconfirmed.
- `js/sync.js` (new): one interface, two backends.
  - `local`: localStorage, with BroadcastChannel so other tabs update live.
  - `firebase`: Firestore `guilds/{code}/records/{id}`, live updates, anonymous sign-in, soft deletes.
  - Also: pasted-config parser (accepts the `const firebaseConfig = {...}` snippet) and invite links
    (`guild.html#g=<code>&c=<config>`). The hash never reaches a server and is cleared from the address bar after use.
- `guild.html` + `js/guild-app.js` (new): War, Counters, Members (my defense, defense log, share roster),
  Enemies and Setup (name, create/join guild, invite link, Firebase connect, rules, export/import that merges by
  newest record).
- Guild War data is its own source (`guild`) and is not mixed into RTA data. Sharing a roster sends only the codes
  of heroes you own (from the RTA helper's Fribbels import + owned ticks), never gear.
- `firestore.rules` (new): sign-in required, guild code at least 12 characters, known record types only, size limits,
  everything else denied. `docs/GUILD_SETUP.md` (new): 10-minute setup for the guild leader.

**Bugs found and fixed**
- A test expected only Bob for an assignment, but Ann also had attacks left (the test was wrong; fixed).
- Guild portraits were blank in screenshots: they loaded lazily and without `crossorigin`. Now loaded immediately (6/6 loaded).

**Tested**
- `npm test`: 56 passing. New tests: state merge/delete, war summary per day, counter book, exact vs similar
  counters with owners, assignments, enemy history, member stats, threats, local sync, **Firebase sync against a
  fake SDK** (anonymous sign-in, guild path, live updates, soft delete), config parsing, invite links.
- Browser (over http, local mode):
  - Guild created; war, defense and attacks logged; a second page updated live.
  - In war 2 a similar enemy defense showed "Beaten before by …" and suggested the member who owns that team;
    the attack form filled it in.
  - Counters, enemy history across wars, my defense and defense log work; the invite link opened in a fresh profile
    (lands on Setup, code saved, hash cleared).
  - No console errors; no sideways scrolling on phones; RTA and Gear pages still load with the new titles.

**Not tested / open**
- **Real Firebase not tested** (no project exists yet). Only the fake-SDK test covers that code. The first real
  connection should be checked by the owner following `docs/GUILD_SETUP.md`.
- Guild War rules defaults are assumptions and can be edited in Setup.
- Enemy defenses are entered by hand; reading them from the screen needs screenshots.
- Anyone with the guild code can edit everything (no per-member permissions yet).

---

## 2026-11-12 · #6 · Devlog started

**Asked for:** document everything in a devlog, with every modification and change.

**Changed**
- Added `DEVLOG.md` (this file), with entries #1–#5 written retroactively from the commit history and session notes.
- `CLAUDE.md`: new standing rule. Every change adds a devlog entry in the same commit.

**Tested:** documentation only; no code changed. `npm test`: 48 passing.

---

## 2026-11-12 · #5 · RexQian fork, game's drafting help, Gear Sorter · commit `11dccd0`

**Asked for**
1. Use the RexQian fork of the Fribbels optimizer, since the original is no longer updated.
2. Use RTA's built-in **drafting help** (the game's own pick and ban recommendations) to build our own database.
3. A gear sorter: what to keep, enhance, reforge, extract, sell or buy, and which hero each item suits.

**Research**
- RexQian fork (`github.com/RexQian/Fribbels-Epic-7-Optimizer`), last updated for patch 2026-08-28:
  - Its `heroData.js` still loads `herodata.json` and `artifactdata.json` from the same S3 bucket we already used
    (`e7-optimizer-game-data.s3-accelerate.amazonaws.com`).
  - The fork's newest data branch (`e7-data-291fab…`, 2026-10-29) has exactly the same 393 heroes as S3.
    The copy on its `main` branch is an older fallback (388 heroes).
  - `scanner.js` is identical to the original. The export is still `{"items": [...], "heroes": [...]}`, and items
    carry `gear, rank, set, level, enhance, main, substats[{type, value, rolls}], ingameEquippedId`.
  - Gear score (WSS, `backend/.../ItemDb.java`): substats only. %stats ×1, Speed ×2, Crit Damage ×8/7,
    Crit Chance ×8/5, flat Attack ×3.46/39, flat Defense ×4.99/31, flat HP ×3.09/174.
  - Reforge (level 85 → 90, `app/js/lib/reforge.js`), added per substat by roll count:
    %stats [1,3,4,5,7,8], Crit Chance +rolls, Crit Damage [1,2,3,4,6,7], Speed [0,1,2,3,4,4],
    Attack +11/roll, Defense +9/roll, HP +56/roll. Gaveleet's items can't be reforged.
    Maximum rolls at +15: Epic 9, Heroic 8, Rare 7.

**Changed**
- `js/gear.js`, `tools/update-fribbels-data.js`, Data tab text: data comes from the RexQian fork, with the S3
  bucket first and the fork's GitHub copy as fallback (both allow browser access). The built-in copy
  `js/sources/fribbels-data.js` was regenerated and now records `fork: RexQian/...`.
- Game's drafting help (new source `game help`):
  - `js/vision.js`: `GAME_HELP_STEPS` and `helpSlots()`. You box the first and last recommended icon, and
    N icons are spaced evenly between them.
  - `js/auto.js`: help icons are recognized each check. The same list twice in a row is saved once per
    draft step, via `App.addGameHelp`. Calibrated with **Calibrate game's drafting help**.
  - `js/learn.js`: `gameHelpStats()` builds `against` (enemy → recommended heroes), `with` (ally →
    recommended heroes), `picks`, `bans`, and follow-through (win rate when 2+ of your picks were recommended).
  - `js/logic.js`: new signal group `game help`. Live recommendation +3 for #1, 15% less per rank;
    the learned database adds +0.4 against / +0.25 with per time (max 5) and a ban signal for prebans.
    It also adds to postban suggestions.
  - `js/app.js` / `index.html`: `store.gameHelp`, a Data card (count, CSV export, delete), an on/off switch,
    a weight slider, a Teams card to browse the database, and a History card on follow-through.
- Gear Sorter (new page `gear.html` + `js/gear-app.js`, logic in `js/gearsort.js`):
  - WSS score, score after reforge, expected and best-case score at +15 (about 6 / 8 WSS per remaining roll).
  - Hero profiles: stat weights = 50% the substats the hero's current gear rolled into + 50% a class default
    (Speed is always ≥1), or your own per-hero override. Preferred main stats and sets come from current gear.
  - The item's fit for each hero is compared with what that hero wears in the slot, which gives "upgrade +N".
  - Verdicts (adjustable rules of thumb): Keep, Enhance, Reforge, Extract (level 85+), Sell.
  - Shop check form ("worth buying?").
  - Shares `gear.txt`: importing in either app updates both. The full inventory is stored in localStorage
    under `rta-gear-v1`; the main app's `fribbels` roster is updated too.
- Service worker cache `v5` and the Pages workflow now include `gear.html`. Links styled for the dark theme.

**Tested**
- `npm test`: 48 passing (new: reforge table, WSS, rolls left, inventory linking, verdicts, profile override,
  help strip layout, game-help database, game-help signals).
- Browser: a fake draft screen with a 3-hero help strip. All 3 recognized (90–92%), saved with the board,
  shown live in suggestions, and visible in the database card. A generated 248-item inventory gave
  Keep 115 / Enhance 31 / Reforge 6 / Extract 76 / Sell 20. Hero filter, profile sliders and shop check work.
  Importing on the gear page updated the main app (8 builds). No console errors; no sideways scrolling on phones.

**Open / unverified**
- The real drafting-help layout hasn't been seen (it may show win-% numbers or a grid). Needs a screenshot.
- Keep/Sell thresholds are rules of thumb. What extracting gives in the current game is unconfirmed; the UI says to check in game.
- No real `gear.txt` has been tested yet.

---

## 2026-11-12 · #4 · Gear builds, scouting, smarter drafting, more automation · commit `746f665`

**Asked for:** "all of" the 14 ideas proposed in #3's follow-up, plus storing what gear opponents may have
during a match. Question: will the app consider my gear, sets and artifacts, and opponents'?

**Research**
- Fribbels `scanner.js`: items link to heroes through `ingameEquippedId` = the hero's in-game `id`.
  Set ids are `SpeedSet` etc.; stat ids are `Speed`, `CriticalHitChancePercent`, etc.
- Hero base stats: `herodata.json` (S3), `calculatedStatus.lv60SixStarFullyAwakened.spd`, keyed by name,
  including `code`. Browsers can load it. 31 heroes have exclusive equipment with a speed option.
  Imprints never give speed.
- The official World Arena infographics (Stove) are drawn by scripts as images, with no table data.
- The official battle-record site (`epic7.gg.onstove.com`) returns 503 from the dev environment; not usable from here.

**Changed**
- `js/gear.js` (new): links equipped items to heroes and calculates speed exactly:
  `floor(base × (1 + 25% Speed set + 12% Revenge set) + flat speed)`; also sets and artifact.
  Built-in copy of the stats and artifact list: `js/sources/fribbels-data.js` (source `fribbels-data`).
- Scouting (new source `scouting`): a Draft panel per enemy hero (speed / sets / artifact), saved per player and
  per hero, and linked to the match when recorded. `Learn.scoutSummary()` gives median and low–high speed
  plus common sets and artifacts.
- Speed edge signal (`speed`): your gear speed vs the speed seen for that opponent, else for all players
  (±0.6 per enemy, 3% buffer). Draft speed check: your fastest vs their fastest.
- Auto (`js/auto.js`):
  - Postban detection (experimental): a pick slot that changes most from how it looked when confirmed,
    3 checks in a row.
  - Victory/Defeat OCR, recorded as source `auto`.
  - CR-bar reader: each fighter's portrait is matched along the bar, then `L.speedsFromCR()` uses your known
    speeds as reference (speed = CR / t).
  - Calibration supports step subsets (CR bar, result banner) and a setting for which end is 100%.
- Draft (`js/logic.js`): source weights (`ctx.sourceWeights`, with a per-source `bySource` breakdown),
  best pairs on 2-pick turns, first-pick safety, postban risk (with the opponent's ban habits), deny,
  role tags + `compositionWarnings()`, and meta datasets (`meta: <name>`, CSV import).
- `js/tune.js` (new): "Tune from my matches", a logistic regression on per-source team score differences.
  Learned stats are rebuilt without the match being scored. Needs 15+ matches.
- Session: today's record, streak, a warning after 3+ losses, rank points (optional field, SVG chart), and
  whether following suggestions wins more (`suggestLog` per draft).
- `js/pip.js` (new): always-on-top mini window (Document Picture-in-Picture, falls back to a pop-up).
- Shortcuts (1/2/3, U, N, W/L, P, R, ?) and a beep when your turn starts.
- Installable app: `manifest.webmanifest`, `icon.svg`, `sw.js` (offline); `.github/workflows/pages.yml`.

**Bugs found and fixed while testing**
- Results read from the screen were saved as `manual`: `matchFromDraft` hard-coded the source. Fixed.
- "all: 230–230" when there was only one reading; now shows "~230".
- Heroes table header indentation didn't match the edit script (no change applied; fixed and re-run).

**Tested**
- `npm test`: 40 passing.
- Browser on generated screens:
  - Gear speed of 242 for Arbiter Vildred (116×1.25+97), matching the hand calculation.
  - Full draft and both postbans detected; opponent name by OCR.
  - CR read gave 230/205/101/189 against true 230/205/100/190.
  - Victory OCR auto-recorded the match.
  - Pairs, deny, hotkeys and the mini-window fallback all work.
- Over http: service worker registered; offline reload works.

**Open / unverified**
- Opponents' sets and artifacts are typed by hand; the screen gives only speed.
- Battle records not possible from here; meta stats must be imported as CSV.
- Exclusive-equipment speed isn't in gear.txt (affected heroes are marked *).

---

## 2026-11-12 · #3 · Auto-detect the draft from the emulator window · commit `0ae6903`

**Asked for:** make it fully automatic. The owner plays on PC with an emulator.

**Design**
- Browser screen capture (`getDisplayMedia`) of the emulator window; a screenshot file also works.
- One-time calibration: drag boxes over the slots. For pick columns, only the first and last box are drawn;
  the middle ones are spaced evenly. Saved as fractions of the frame so it survives resizing.
- Recognition (`js/vision.js`): every slot and portrait is shrunk to 16×16 RGB and compared by correlation,
  so overall brightness doesn't matter. Templates are official portraits at 3 crop sizes,
  plus `my corrections` (preferred) and optional `auto-learned`.
- The board becomes the draft through `L.boardToDraft()`, replayed in official order; it stops at the first
  gap or duplicate. Who picked first is worked out while only one side has picks. A new match starts when
  new prebans appear. **The draft never shrinks automatically.**
- OCR of the opponent's name with tesseract.js 5.1.1, loaded only when needed.

**Bugs found and fixed while testing**
- First version locked in a look-alike (Arbiter Vildred vs Vildred, 91% vs 89%) because detection ran
  before all portraits had loaded. Detection now waits for them.
- Correct heroes below the 72% bar stalled the draft (one unsure preban blocks the replay). Fixes: 7
  slightly shifted crops per slot, and a second rule that accepts a score down to 15 points lower when it
  leads the runner-up by 0.12 or more.
  Result: 90–97% on all slots.
- A corrected slot showed "103%"; display capped at 100%.
- `applyBoard` logic simplified to two rules (new match → replace; otherwise apply only if not smaller).

**Tested:** `npm test` 25 passing. A generated 1600×900 draft screen (zoomed, tinted, framed, JPEG) gave the
full draft with no clicks, OCR read "RivalOne", and a correction was preferred afterwards.

**Open:** needs real emulator screenshots to tune for the real art and layout.

---

## 2026-11-12 · #2 · Official hero list, separate sources, learning, players, presets · commit `3684cc7`

**Asked for:** fully automatic; option A (an online database) or B (learn from my picks and bans); roster from
Fribbels `gear.txt`; player profiles; team presets and combos; "a powerful application". Also:
**keep data separated by source in case one is wrong**, and **never leak my email**.

**Research**
- Official hero list: `static.smilegatemegaport.com/gameRecord/epic7/epic7_hero.json`. Browsers can load it,
  it's in 10 languages, and it has 370 entries (368 playable after dropping NPC codes `c0xxx`).
  Earth is `wind` and Thief/Soul Weaver are `assassin`/`manauser`.
  This showed the first version's hand-typed list had mistakes (for example, the game classes Arbiter Vildred
  as an assassin).
- Portraits: `.../guide/images/hero/{code}_s.png`, which browsers can load.
- No public RTA stats feed exists; official pick/ban/win rates are only in image infographics.
  → Core = option B (learn from logged matches), with every source kept separate.

**Changed**
- `js/roster.js`: official list parsing, name matching, Fribbels import, CSV match import.
- `js/learn.js`: hero, matchup (a>b) and pair stats; smoothing (4 imaginary games at 50%); postbanned heroes
  left out of fighting stats; player profiles; best combos; preset records.
- Suggestions: every reason labeled with its source (`my notes`, `learned`, `game rule`, `presets`, `player`).
- New tabs: Teams (presets, best pairs/trios), Players, Data (source switches, imports, backup).
- Storage v2 with an upgrade from v1. `CLAUDE.md` added with the privacy rule and the separate-sources rule.

**Tested:** `npm test` 18 passing. Browser: v1 upgrade, Fribbels import (unknown names listed), CSV import as
`import:<name>`, profile-based predictions, presets. Commits use the no-reply identity; no personal details in the repo.

---

## 2026-11-12 · #1 · First version · commit `bda85e5`

**Asked for:** "my own RTA live helper for Epic 7".

**Changed:** static browser app, no build step (opens from `index.html`, works on phones).
- Draft tracker in RTA order: 2+2 prebans, picks 1-2-2-2-2-1, then 1 postban each.
- Suggestions from tiers, counters and synergies you enter, plus element advantage.
- Speed tools: enemy speed from the CR bar (range for 0–5% random start CR), the speed needed to outspeed,
  and a turn order simulator with CR push.
- Hero database (60-hero starter list), match history with win rates, JSON export/import.

**Bugs fixed:** typing "Ravi" + Enter picked "Apocalypse Ravi"; Enter now prefers an exact match, then names
that start with the text.

**Tested:** `node --test` 9 passing; full-draft browser test; no sideways scrolling on phones.

---

## Entry template

```
## YYYY-MM-DD · #N · Short title · commit `<hash>` (add after committing, or say "this commit")

**Asked for:** what the owner requested (paraphrased).
**Research:** sources checked, facts found (with URLs/paths), anything that changed the plan.
**Changed:** files and behaviour, grouped by feature. Note new data sources and how they're kept separate.
**Bugs found and fixed:** symptom → cause → fix.
**Tested:** unit test count, browser checks, what was NOT tested.
**Open / unverified:** assumptions, guesses, things that need real data or the owner's input.
```
