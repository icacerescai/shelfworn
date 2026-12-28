# How to drive the main functions of Shelfworn

`docs/features.md` says what the app does. The files here say how to drive the main ones with the helper, and what proves that they work.

## Before each one

- `verify launch` said `ready:` and `verify doctor` ends with 0.
- The collection is the made-up one: 12 discs, `Record 3` with two CDs, and 23 comics.
- Each journey goes back to the shelf by itself before it starts, so they can run in any order.

## Rules of a proof

- Use the path of a person: a key, a click, a drag. Where there are several ways in, one of them does not prove the others.
- Keep the line of `results.txt` and its picture.
- Say which way in was not tried, and why.

## Files

- [Go along the shelf](./shelf.md): keys, wheel, drag, the six views, the size.
- [Play a disc](./play.md): take it out, open it, play, next, pause, put it back.
- [Read a comic](./read.md): take it out, open it, turn, come back to the page.
- [Menu and languages](./menu.md): the menu, the list of keys, Spanish and English.
- [Folders](./folders.md): choosing them, a folder that goes away, damaged files.

Each file has the same four parts: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify`, `Gotchas`.
