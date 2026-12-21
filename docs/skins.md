# Skins, and the case of two discs

## The skin of a case

| Skin | What it is |
| --- | --- |
| `translucent` | The default, and how the cases have always looked: a clear case, with the album's cover printed on the disc. |
| `classic` | The cover in the front of the case, as a normal CD booklet. Inside, the disc with its own art: the Cover Art Archive "Medium" image that the server keeps and serves at `/api/disc-art/:id`. A disc without one is plain silver with its title printed on it, never the cover again. |

The choice is kept in the browser's storage under `skin`, and holds for every view: cascade, wave, shelf, arc, crate and floor. Changing it redraws each case one after another: a case keeps its old look until its new one is ready.

## The interface for the menu

`src/skin.js` is all the menu needs. It has no interface of its own and no words.

```js
import { SKINS, getSkin, setSkin, onSkinChange } from './skin.js'

SKINS                          // ['translucent', 'classic'], in the order to list them
getSkin()                      // the skin now
setSkin('classic')             // true if it changed; false for a name that is no skin, or the one already there
const stop = onSkinChange((skin) => { /* ... */ }) // told after every change, from anywhere; stop() to leave
```

`setSkin` keeps the choice and tells whoever listens, which includes the page: nothing else has to be called. For the tools, `?skin=classic` in the address says it whatever was kept, and `cds.skin.get()` / `cds.skin.set()` are there in the page.

## A case of two discs

An album with a CD 1 and a CD 2 is one case. The server reports `discs` and `discTracks` for it in `/api/albums` (`{ discs: 2, discTracks: [12, 9] }`), and each track says its `disc` in `/api/tracks/:id`.

The case is a second model, `public/models/double.glb`, deeper than the other, which only a collection with such an album loads. Its first tray, with CD 1, hangs from the spine and swings out as the lid opens, so both discs are seen at once. Clicking a disc plays it (and pauses it when it already sounds); clicking a line of the list plays that track, on whichever disc it is. The list has a column, under its own name, for each disc.

An album of three or more discs is still one case with one disc, and a list with a column for each CD.

`npm run model` rebuilds both models from `blender/case.py`.

## Measuring

```
npm run bench:weak -- --skin classic --doubles 5
```

`--doubles 5`: one album of each five is a case of two discs, and its lid is opened in the scene `open-double`. With `--skin` some albums have disc art and some do not.
