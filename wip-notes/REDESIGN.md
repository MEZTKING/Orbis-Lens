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
