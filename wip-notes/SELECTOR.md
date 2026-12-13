# Hero selector reader (work in progress, branch wip-fable-selector-reader)

- `js/selectorpic.js` (`E7SelectorPic`): `find(imageData)` finds the grid of ringed round icons (ring colour → Hough
  circles → one size, lined up → grid; cut rows above / below; yellow frame = selected). `merge(lists)`, `playable()`.
  Browser: `read(source)` names the icons (RTAFaces + E7Icons).
- Fixture `tests/fixtures/screens/selector-covenant-phone.jpg` (2354×1080): 9 whole icons (r 67, pitch 176 × 180),
  3 cut ones in row 4, first one selected. Same result on resized copies (900 / 1280 / 1600 wide, ×1.5), a 16:9 crop
  and a crop to the grid (top row cut at the top). About 0.3 s in Node for the full picture.
