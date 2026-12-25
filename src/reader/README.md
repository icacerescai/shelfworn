# The open book

Comics and manga, with pages that follow the finger. Nothing in the app calls it yet: it has a trial page of its own.

## Try it

```
node src/reader/trial/build.mjs     # dist/reader
node src/reader/trial/serve.mjs     # says the address for this PC and for a phone on the same network
```

`dist/reader/reader-in-one-file.html` has everything inside (48 MB). Send it to the phone and open it with Chrome. The first time, Windows may ask whether other devices can reach Node.

| | |
| --- | --- |
| Across, from anywhere | A page, held by its edge. Not only from the edge, because there Android goes back |
| Up or down on either side | The fore-edge: pages past the thumb. Down is forward |
| A tap on a side | A page at once |
| A tap in the middle | The bar: page, direction, music, light and sound, close |
| Two taps in the middle, or two fingers | Closer. One finger then moves the page and turns nothing |
| Keys | Arrows, space, Page Up and Down, Home, End, `+` `-` `0`, `z`, Enter for the bar, Escape |
| Controller | D-pad or stick, L1 and R1 turn; L2 and R2 are the thumb on the edge; cross, the bar; square, closer; triangle, music; circle, back |

## How it is made

- `book.js`: what is seen together, and what is printed on each side of a sheet.
- `sheet.js`: how paper bends. It never stretches.
- `stack.js`: the sheets as they move. `hand.js`: what fingers mean. `closer.js`: going closer.
- `paint.js`: draws it. `pages.js` and `decode.js`: the few pages in memory, opened in two workers.
- `paper.js`: the sound, made out of noise.
- `keep.js`: where each volume was left. In IndexedDB, as Chrome holds back what localStorage is told.
- `reader.js`: puts them together. `openReader` is the only door.

Everything that has a side asks one value, `way`: the spine, the taps, the drags, the order of two pages, the arrows and the slider.

## Why WebGL, and not the others

The same page was bent in three ways, on a processor four times slower. The time is the page's own work for each picture, half of them under it, in three rounds.

| | Work | What was seen |
| --- | --- | --- |
| Canvas 2D, in 48 strips | 2.0 to 2.4 ms | Gaps between the strips where the paper stands up. It cannot fold towards a corner |
| CSS 3D, in 48 strips | 1.4 to 1.8 ms | Bands instead of shading, and 48 layers to put together. It cannot fold towards a corner either |
| WebGL, one mesh | 0.5 to 0.7 ms | A smooth bend that leans with the hand |

three.js was not needed: there is one mesh and one shader.

## Checked

```
node --test "test/reader-*.test.mjs"
node src/reader/trial/check.mjs [left|right|phone|desk|kept|own]   # real touch events, in a hidden Chrome
node src/reader/trial/measure.mjs [manga|comic]
node src/reader/trial/strips.mjs [phone|desk|video] [manga|comic]  # dist/reader-strips
```

## For whoever joins the parts

- `picture(id, n)` gives `{ blob, width, height }`. The size is read again from the picture, so it may be 0.
- `left(at)` is called at each turn, with the page to be kept as `at`. The last page means finished, and it then opens at the first.
- `turned(rtl)` is the person's word on the direction. Keep it for the series and give it back as `rtl`.
- `unsure: true` asks for the direction over the first page. A volume with `rtl: false` may be a comic or a file that does not say: the two need to be told apart where the file is read.
- `music` is `{ playing, title, toggle }`.
