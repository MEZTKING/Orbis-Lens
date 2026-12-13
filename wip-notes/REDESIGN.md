# Redesign notes (branch wip-fable-redesign)

Owner's request: "Change the app design and ui to be more unique to epic seven looking design use procedural image generation".

## What is there
- `js/theme.js` (window.E7Theme): draws every decoration when a page opens, no picture files.
  Sets custom properties on `<html>` (`--e7-sky`, `--e7-nebula`, `--e7-corner-*`, `--e7-divider`, `--e7-ico-*`,
  `--e7-glyph-*`) and the class `e7t`. Loaded in `<head>` of the 8 module pages; NOT in overlay.html / vision.html.
- `css/styles.css`: new palette on `:root`, shared components restyled in place, and a block at the end
  (`html.e7t ...`) that uses the generated pictures.
- `css/fonts/cinzel-latin-wght-normal.woff2`: bundled display font (see Fonts).
- `tests/theme.test.js`: unit tests of the pure part.
- `wip-notes/shots.js`: makes the screenshots in `wip-notes/shots/`.

## Fonts (for docs/SOURCES.md)
- Cinzel (variable, latin subset), SIL Open Font License 1.1, Copyright 2020 The Cinzel Project Authors
  (https://github.com/NDISCOVER/Cinzel). File taken from the npm package `@fontsource-variable/cinzel` 5.3.1
  (`files/cinzel-latin-wght-normal.woff2`, 26 KB). Licence text: `css/fonts/Cinzel-OFL.txt`.
  Used by: `css/styles.css` (`--display`, headings only). Nothing is sent anywhere; never downloaded at runtime.
  Fallback when missing: Palatino Linotype / Book Antiqua / Georgia.

## Design
- Palette (`:root` in css/styles.css): night `--bg #090c1c`, panels `--panel #111735` / `--panel-2 #1a2248`,
  inset fields `--inset #0b1028`, lines `--line #2e3865`, text `#eceaf4`, muted `#a4a9c6`, gold `--accent #d9b25c`
  (`--accent-hi #f8e2a4`, `--accent-lo #8f6a2a`), trims `--trim` / `--trim-soft`, glow `--glow`. Element colours unchanged.
- Cards / dialogs / the suggestion box: gold hairline + a second inner hairline (thin double border, inset shadows) and
  generated corner pieces. Buttons: indigo, the primary one gold. Active tab / module: gold text, gold edge, soft glow.
- Display font (Cinzel) only on: brand, home title, section titles, module card titles, `.card > h3`, dialog titles,
  the two draft sides. Body text, tables, hints and inputs stay in the system font.

## Procedural pictures (js/theme.js)
- Nebula: layered value noise bent by a second noise, coloured indigo / violet / teal / a little gold, vignette,
  +-1 grain; 160 x 100 pixels on a canvas -> PNG data URL (about 37 KB), stretched by CSS. Kept in sessionStorage per page.
- Sky: one SVG (about 12 KB): 300 stars as 3 paths (by brightness) + four-point sparkles, 6 made-up constellations
  (chains with a branch), three tilted orbit rings with "planets", two dials with ticks. `preserveAspectRatio slice`,
  so resizing the window never regenerates anything.
- Each page has its own sky (the seed is the page name).
- Corners (with curls, and a small plain one for cards), a divider, 10 emblems (rta, arena, guild, pve, gear, summon,
  live, brand, pvp, both), each as a medallion and as a plain sign. All from stars / rings / blades / shield / crystal paths.
- Used through CSS only (`background-image: var(--e7-...)`, attribute selectors on the links): no element is added,
  removed or renamed; the emoji stay in index.html as the fallback when the script does not run.
- No animation at all (only hover transitions, off with `prefers-reduced-motion`). The sky is a fixed layer behind the
  page (`body::before`), so scrolling does not repaint it.

## Not themed on purpose
- overlay.html and vision.html do not load js/theme.js, so they get no sky and no decoration; they only pick up the
  new colours of shared classes. overlay.html's own `background: transparent !important` is untouched
  (screenshot `shots/overlay-over-grey.jpg`, opened as `overlay.html?desktop=1` over a striped grey page).
- Pop-out mini windows (`body.pip`) get no sky either.

## Numbers (node wip-notes/perf.js, headless Chromium on this machine)
- First visit of a page: median 19 ms, worst 43 ms. Later visits in the session: median 3 ms.
- All generated pictures together: 84 KB of text in custom properties.

## Checked
- `npm test`: 332 pass (7 new in tests/theme.test.js).
- Browser tests against :8799, output compared with the same test run on the commit before (7877cc1), after
  tools/normalize-log.js: identical, `errors: []` in each: home-modules, summon-selector, pve, arena, gear-tierpic,
  and also rta-basics, rta-layout, rta-draft, gear-cards, gear-grid, guild-basics, overlay-test, gw-plan-overlay, summon.
- Note: the `pve.e2e.js` section in tests/e2e/expected.log is shorter (25 lines) than what the test prints (47 lines),
  already so before this change.

## Open / to look at on Windows
- Text is drawn by DirectWrite there: Cinzel may look a little lighter than in these (Linux) screenshots.
- Display scaling 125 % / 150 %: the hairlines (1px, .8 stroke in the SVG) and the 16px card corners may look softer.
- If the font file fails to load, headings fall back to Palatino Linotype (wider small text, mixed case).
- `<meta name="theme-color" content="#12131a">` in the pages still has the old colour (unused in the desktop app).
- CLAUDE.md test list not touched: js/theme.js is pure except for `apply()` (the part that hands the pictures to the page).
