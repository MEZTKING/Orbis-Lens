# Hero selector reader (work in progress, branch wip-fable-selector-reader)

- `js/selectorpic.js` (`E7SelectorPic`): `find(imageData)` finds the grid of ringed round icons (ring colour → Hough
  circles → one size, lined up → grid; cut rows above / below; yellow frame = selected). `merge(lists)`, `playable()`.
  Browser: `read(source)` names the icons (RTAFaces + E7Icons).
- Fixture `tests/fixtures/screens/selector-covenant-phone.jpg` (2354×1080): 9 whole icons (r 67, pitch 176 × 180),
  3 cut ones in row 4, first one selected. Same result on resized copies (900 / 1280 / 1600 wide, ×1.5), a 16:9 crop
  and a crop to the grid (top row cut at the top). About 0.3 s in Node for the full picture.

## Naming (measured on the fixture, browser test tests/e2e/selector-pic.e2e.js)
- `E7SelectorPic.read(source)`: `RTAFaces.fromRect(canvas, icon box)` + `classify` against `E7Icons.base()` (story
  copies mapped to the playable hero). All 9 whole icons sure: Baal & Sezan c1015 0.94, Bomb Model Kanna c1097 0.96,
  Hwayoung c1128 0.97, Flan c1110 0.96, Melissa c1096 0.89, Fenne c1170 0.95, Nahkwol c1151 0.96, Setsuka c1176 0.95,
  Taeyou c1127 0.94 (leads 0.12-0.28). The class of each (official list) agrees with the class symbol seen by eye.
- `E7FaceFine` on the same boxes: the same 9, all sure (0.945-0.966), but ~100 ms per icon and 852 fine templates to
  load; no gain here, so `read` uses the game readers' matcher.
- The class-symbol reader (`RTAFaces.badgesAt`) does not read these icons (scores 0.4-0.5: the symbol sits elsewhere /
  is larger than on the pre-ban icons), so it filters nothing; there is no element badge on these icons.
- Same heroes at 1280 wide and as a 16:9 crop; at 900 wide (icons 50 px) the same heroes, one only "unsure".
- Timings: find ≈ 0.3 s (2354×1080), naming 9 icons ≈ 0.1 s once the icon templates are loaded (first load ≈ 8 s from
  the internet, afterwards from the template cache).
- Not tested: a real Steam PC screenshot, other selectors (4★, other star counts), dimmed / owned marks on icons.
