# Notes for Claude sessions

**Start here:** `docs/HANDOFF.md` (how everything works, storage, flows, testing, status), then `DEVLOG.md`
(history, newest first), `docs/SOURCES.md` (every outside source and where it's used) and `docs/ROADMAP.md`.

## Privacy (owner's standing instruction)
- Never put the owner's email address, real name or other personal details in commits, code,
  comments, issues, PRs, artifacts or any request to an outside service.
- Commits must use the session's default no-reply identity; do not change `git config user.email`.

## Project
- **Orbis Lens** (owner's chosen name since DEVLOG #81; before: "Epic 7 Engine"; not "RTA Engine"): unofficial, fan-made Epic
  Seven toolkit. The desktop build keeps `productName` "Epic 7 Engine", `appId` and the package name on purpose: they
  decide the data folder, the install folder and the update channel (changing them would lose saved data / updates). **Desktop app** (Electron, `desktop/`)
  showing the pages in this repo, no build step for the pages. Since DEVLOG #37 the browser/phone version is dropped: the
  web (GitHub Pages) only hosts `guild.html` for guildmates (desktop-only controls hidden there via `.desktop-only`).
  `index.html` is the **home page** (module picker + Homework checklist). Modules: `rta.html` (RTA helper), `arena.html` (Arena), `gear.html` (Gear Sorter & Gear Lab), `library.html` (Hero Library, Artifact Library & Tier List), `pve.html` (PvE: own setups and runs), `summon.html` (Summon simulator), `cards.html` (Cards: E7gear's profile card gallery and card program),
  `guild.html` (Guild War, shared via Firebase; see `docs/GUILD_SETUP.md`). Every page has the same app bar
  (brand → home, module switcher); a module's own tabs sit underneath. New modules get a page, a home card and an app-bar link.
  `live.html` (Live) holds the screen detector / overlay overview; `overlay.html` is the overlay layer; `desktop/` is the
  Electron app that puts the overlay on top of the game. Readers only READ the screen; Orbis Lens' own code never sends
  input to the game and never sniffs or decodes game network traffic.
- **The one exception (owner's decision, 2026-12-15, DEVLOG #144): the Secret Shop refresher** (Summon page). It refreshes
  the shop and buys bookmarks by starting a SEPARATE program, the engine of "E7 Secret Shop Refresh" (GPL-3.0; downloaded
  from its own release, pinned by SHA-256 in `js/shopbot.js`; none of its code is in this repo), only while a run the owner
  started is going. No newer engine version without checking its arguments and pinning its fingerprint.
- **The second exception (owner's request, 2026-12-19, DEVLOG #152): the Idle Forge helper** (PvE page, "Artena's Idle
  Forge"). Here Orbis Lens' own code clicks: `desktop/forgebot.js` (an administrator PowerShell clicker that moves the
  pointer the way the Secret Shop engine does), one step at a time decided by `js/forgebot.js` from what
  `js/vision/readers/forge.js` reads, only in the picked game window, only while a run the owner started is going, and
  it stops when the owner moves the mouse or presses the stop key. Keep it to that: no other input-sending feature and no
  clicking outside these two helpers, unless the owner asks.
- **E7gear's card program** (owner's request "integrate this into our app", 2026-12-20, DEVLOG #154; Cards page): a
  SEPARATE program ("All rights reserved": none of its code, shapes or pictures may be in this repo) that places a card's
  shapes in the game by itself. The desktop app downloads the one ZIP pinned by SHA-256 in `js/profilecard.js`, unpacks it
  unchanged and starts it only when the owner presses the button; Orbis Lens' own code sends nothing. No newer release
  without pinning its fingerprint (the program updates itself after that, in its own folder).
- **Gear comes from a file another program writes** (owner's choice, DEVLOG #146, #155): **Aria Importer** (E7 RTA Bot's
  exporter), **Epic7Coach Tool** (`Epic7Coach.json`, automatic Windows receiver fallback + Gear Storage), or the Fribbels
  optimizer's gear.txt / autosave. Both Aria Importer and Epic7Coach Tool are SEPARATE, closed programs that read what the
  game sends at login; the desktop app downloads the pinned release verified by SHA-256 (`js/ariafile.js` / `js/coachfile.js`)
  and starts it only when the owner presses the button, and otherwise only reads its file. Orbis Lens' own code still never
  sniffs or decodes game traffic; no newer exporter version without pinning its fingerprint.
- **Pinned external click-automation programs** (owner's request, DEVLOG #156): **Epic7 Assist Bot (EAB v1.9.2, GPL-3.0, PvE page)** and **E7 Gear Planner (v3.10, MIT, Gear page)**. Both are SEPARATE Windows programs (none of their code is in this repo); the desktop app downloads their SHA-256-pinned official ZIPs (`js/exttools.js`, `desktop/profilecard.js`, `e7:eab` / `e7:planner`) and starts them ONLY after the owner ticks the explicit click-automation risk notice and presses the button. No newer version without pinning its SHA-256 fingerprint.
- Later plans live in `docs/ROADMAP.md` (e.g. the PvE & events module). Add owner's "later" ideas there.
- **Rust hot-path accelerators** (DEVLOG #157, zero external crates): `rust/gearopt/` compiles to `js/wasm/gearopt.wasm` (committed, 32 KB; accelerates `js/gearauto.js` ~10–17× with automatic JS fallback) and `rust/wintrack/` compiles on Windows CI into `desktop/bin/wintrack.exe` (replaces the PowerShell tracker in `desktop/wintrack.js` with automatic PowerShell fallback). Verified by `tests/rust-accel.test.js` and `cargo test`.
- `npm test` runs the unit tests for the pure modules (`js/logic.js`, `js/roster.js`, `js/learn.js`, `js/vision.js`, `js/gear.js`, `js/tune.js`, `js/gearsort.js`, `js/guildwar.js`, `js/sync.js`, `js/screens.js`, `js/statparse.js`, `js/ceciliabot.js`, `js/vision/core.js`, `js/faces.js`, `js/layouts.js`, `js/teach.js`, `js/matchtrace.js`, `js/frame.js`, `js/gwmap.js`, `js/wide.js`, `js/draftscreen.js`, `js/knowledge.js`, `js/records.js`, `js/topmodel.js`, `js/topstats.js`, `js/teamplan.js`, `js/gwresult.js`, `js/artprint.js`, `js/arena.js`, `js/geargrid.js`, `js/gearsim.js`, `js/gearbuild.js`, `js/geararts.js`, `js/gearmatch.js`, `js/gearauto.js`, `js/gearplan.js`, `js/gearclean.js`, `js/gearcoach.js`, `js/geareval.js`, `js/dmgcalc.js`, `js/gwtools.js`, `js/exttools.js`, `js/morale.js`, `js/gwsuggest.js`, `js/gwbattles.js`, `js/gwplan.js`, `js/gwreport.js`, `js/rtareview.js`, `js/rtasummary.js`, `js/gwmembers.js`, `js/backup.js`, `js/checklist.js`, `js/homework.js`, `js/library.js`, `js/practice.js`, `js/pve.js`, `js/weekly.js`, `js/banforecast.js`, `js/gwlookup.js`, `js/pvescreen.js`, `js/pveprogress.js`, `js/settiers.js`, `js/summon.js`, `js/tierpic.js`, `js/facefine.js`, `js/selector.js`, `js/selectorpic.js`, `js/theme.js`, `js/shopbot.js`, `js/ariafile.js`, `js/coachfile.js`, `js/forgebot.js`, `js/profilecard.js`; the app icon's files and `tools/make-icon.js` in `tests/icon.test.js`; Rust/WASM parity & native `wintrack.exe` fallback in `tests/rust-accel.test.js`; `desktop/ariatool.js` in `tests/ariatool-desktop.test.js` and `tests/coachfile.test.js`; `desktop/profilecard.js` in `tests/profilecard-desktop.test.js` and `tests/exttools-morale.test.js`; `desktop/forgebot.js` with a stand-in clicker in `tests/forgebot-desktop.test.js`; `desktop/shopbot.js` with a stand-in engine in `tests/shopbot-desktop.test.js`, whose PowerShell part runs only where a PowerShell is found: `E7_PWSH=<path to pwsh>`).
- **Game watcher** (`js/vision/`, DEVLOG #21): one watcher captures the game and runs readers; modules only listen to events.
  New readers go in `js/vision/readers/`, never as a per-page capture.
- **Keep data separated by source.** Official roster, Fribbels import, the owner's notes, learned
  stats and each imported dataset are stored apart and can be toggled off individually. Never merge
  one source into another; label every suggestion reason with its source.
- Fribbels data and formats: use the maintained RexQian fork (github.com/RexQian/Fribbels-Epic-7-Optimizer),
  not the original fribbels repo.

## Devlog (owner's standing instruction)
- Every change (code, data, docs, config) gets an entry in `DEVLOG.md`, in the **same commit**, newest first,
  using the template at the bottom of that file: what was asked, research findings, what changed, bugs found
  and fixed, how it was tested (and what wasn't), and open questions or assumptions.
- Number entries in order (#1, #2, …) and reference the previous commit hash where relevant.

## Sources and handoff (owner's standing instruction)
- Every new outside source (data, API, library, website, research reference) goes into `docs/SOURCES.md` in the same
  commit: address, what it provides, which files use it, its source label, what is sent to it, and the date it was checked.
- Keep `docs/HANDOFF.md` current when architecture, storage keys, flows or status change, so any future session can continue.
- Browser tests: `bash tests/e2e/run-all.sh` (fixtures in `tests/fixtures/`); unit tests: `npm test`.

## Workflow (DEVLOG #112)
- **Before every push** (each push ships a Windows update to the owner): `bash tests/check-all.sh` in the background.
  It runs unit, browser (in parallel) and desktop checks, and shows what changed in the browser output against
  `tests/e2e/expected.log`. Read the differences; when they are right, run it with `--accept` and commit
  `tests/e2e/expected.log` with the change. `--quick` skips the desktop build while working; `--only gw-` runs one area.
- Each commit: code + test + DEVLOG entry + HANDOFF/SOURCES where needed, the trailer lines, pushed to the session's
  branch. The script warns when DEVLOG.md is unchanged or an e-mail address is in the diff.
- The owner tests on Windows only through updates and screenshots: say plainly in the reply what could not be tested
  here (Windows, the real game) and what to check.
