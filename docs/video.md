# Video settings and how fast it is

**Menu, Look & Video** has a preset (Automatic, Low, Medium, High, Ultra), and *Fine-tune video* opens its seven settings. They are kept in the browser's storage, under `video`, and are the same in the program and in the web demo's menu.

| Setting | What it changes |
| --- | --- |
| Resolution | Pixels drawn for each of the screen's, 50% to 150%. The page stretches them. |
| Antialiasing | Samples for each pixel of the plastic's thin edges: off, 2×, 4×, 8×. |
| Glass and reflections | Full: the rings in the corners of each case have their lines and the glass over the controls bends what is behind. Simple: neither does, and the picture is drawn light: lighter buffers and smaller cover prints. All of it switches live, the same as after restarting. |
| Disc shine | The colours the track sends back: off, one lamp's, or both. |
| Shadows and haze | The soft shade and mist at the edges of the picture. |
| Cases in full detail | The nearest cases drawn at their best; the others without the rings in their corners, which have half of a case's triangles. |
| Frame cap | 30, 60, 120, or as many as the screen has. |

High is how the page has always drawn. Whatever the preset, the page still steps down when the card cannot keep up and goes back when it can (`src/quality.js`).

**Automatic** is what the first run measures: it draws the first picture as High does, waits until the card is done with each of a dozen, and takes the finest preset whose pictures would still come in time (`pick` in `src/video.js`). A card that is the processor's own is not asked: it gets Low. The answer is kept for that card; another card measures again, and so does choosing Automatic again.

## Measuring

```
npm run bench:weak                     # a weak laptop: the processor's own graphics, 1366x768 and 1080p at 125%; fails under 30 pictures a second
node tools/weak.mjs --software         # drawn by the processor with no graphics at all: it only has to be alive
node tools/weak.mjs --slow 4           # and with the processor's own work four times slower
npm run bench:video -- --knobs         # what each setting costs, in milliseconds of a whole picture, in each view
SHELFWORN_CARD=integrated npm run bench:video -- --presets ultra,high,medium
node tools/perf.mjs --preset low       # the long check of tools/perf.mjs, in a preset
npm run settings                       # the menu's page with a mouse, and what is kept
```

`SHELFWORN_CARD=integrated` leaves the fast card alone. Do not run any of these while somebody is gaming: they use the card.
