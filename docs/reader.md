# The open book

Comics and manga, with pages that follow the finger. A volume taken out of the shelf opens in it: [comics.md](comics.md) says how. It also has a trial page of its own.

## Try it alone

```
node tools/reader/build.mjs     # dist/reader
node tools/reader/serve.mjs     # says the address for this PC and for a phone on the same network
```

`dist/reader/reader-in-one-file.html` has everything inside (48 MB). Send it to the phone and open it with Chrome. The first time, Windows may ask whether other devices can reach Node.

| | |
| --- | --- |
| Across, from anywhere | A page, held by its edge. Not only from the edge, because there Android goes back |
| Up or down on either side | The fore-edge: pages past the thumb. Down is forward |
| A tap on a side | A page at once |
| A tap in the middle | The bar: page, direction, music, light and sound, close |
| Two taps in the middle, or two fingers | Closer. One finger then moves the page. From the end of the page a second swipe turns it, and it stays as close |
| Keys | Arrows, space, Page Up and Down, Home, End, `+` `-` `0`, `z`, Enter for the bar, Escape |
| Controller | D-pad or stick, L1 and R1 turn; L2 and R2 are the thumb on the edge; Options, the bar, where cross chooses and *Zoom* goes closer; square, music; circle, back |

## How it is made

- `book.js`: what is seen together, and what is printed on each side of a sheet.
- `sheet.js`: how paper bends. It never stretches.
- `stack.js`: the sheets as they move. `hand.js`: what fingers mean. `closer.js`: going closer.
- `paint.js`: draws it. `pages.js` and `decode.js`: the few pages in memory, opened in two workers.
- `paper.js`: the sound, out of recordings of real books. `takes.js` says where each take is in `public/paper/soft.mp3` and `crisp.mp3`.
- `pace.js`: what is given up when a page cannot keep up: first the effects, then some of the pixels while it moves.
- `keep.js`: where each volume was left. In IndexedDB, as Chrome holds back what localStorage is told.
- `reader.js`: puts them together. `openReader` is the only door.

Everything that has a side asks one value, `way`: the spine, the taps, the drags, the order of two pages, the arrows, the slider and the controller.

In a text EPUB, `+` and `-` change the letter size and keep it with the other type settings for the next book.
The controller also turns text pages, works the bar, zooms and moves around the page, controls music and goes back. Its triggers move through the pages while held.

## The paper

A page looks like one while it lies still too. It goes down into the spine and is in shadow there; it has fibre and a margin of its own; the pages that are left lie under it on one side and the read ones on the other, thicker or thinner as the book goes on. While it is in the air a little of its back shows through. The light of the lamp falls over it from one side, and with the light off no paper is whiter or yellower than its own picture. None of it goes over the drawing where it would be harder to read.

A device that cannot keep up does without the fibre and the show-through first, and then without a third of its pixels. Both only while something moves: the still page is always whole.

The table around the book is drawn last, so that the card leaves out what the book is over. Drawn first, over the whole canvas, it took 14 of the 24 ms of a picture on an Intel UHD at 1440x810: filling a smoothed canvas is what costs there, whatever it is filled with.

## The sound

```
node tools/reader/sounds.mjs    # needs ffmpeg
```

It cuts two sets out of CC0 recordings: `soft` for a volume of 400 pages or more, and `crisp` for a smaller one (`soundOf` in `book.js`). Each goes to its file in `public/paper/`. The shelf prepares both sets before a volume is taken, so the first large volume need not wait for its sound. `dist/sounds/` gets the takes of each as files, and `all.mp3` with a whole reading, to hear them. [licences.md](licences.md) has whose the recordings are.

Each kind of `crisp` take is made as loud to the ear (the weighting of ITU-R BS.1770) as that kind of `soft`.

What made the old sound a newspaper was its height: its middle was at 5400 Hz, with 44% of it over 5000. The pages of real books are between 1400 and 3100. `soft` has about 1% over 5000, and `crisp` about 3%.

The shelf also uses these recordings: four cover and shelf takes for each size, joined just before their loudest moment. They are measured with the same 400 ms ITU-R BS.1770 weighting and the gesture's fade, and matched to the corresponding disc movement and view gestures. The cuts have 0.1?1.3% of their spectral energy above 5 kHz, below the newspaper sound described above. `dist/sounds/browse/all.mp3` lets the owner hear four movements and four view changes for each size. The object in focus chooses the sound, including in Everything.

A tap or a flick is a quick take. A page let go of slowly is a slow one, joined where that page is loudest; one that is almost down only lies down. The page in the hand is a loop that follows its speed. No take comes twice in a row.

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
node tools/reader/check.mjs [left|right|phone|desk|kept|own]   # real touch events, in a hidden Chrome
node tools/reader/measure.mjs [manga|comic]
node tools/reader/strips.mjs [phone|desk|video] [manga|comic]  # dist/reader-strips
```

## What it is given

- `picture(id, n)` gives `{ blob, width, height }`. The size is read again from the picture, so it may be 0.
- `left(at)` is called at each turn, with the page to be kept as `at`. The last page means finished, and it then opens at the first.
- `turned(rtl)` is the person's word on the direction, for the whole series.
- `closed(last)` has the last picture and where each page was, so that the volume can take its place.
- `music` is `{ playing, title, toggle }`.
- `paper` is the sound of whoever has the volume in the hand, who also opens and shuts it. Without one the reader makes its own.
