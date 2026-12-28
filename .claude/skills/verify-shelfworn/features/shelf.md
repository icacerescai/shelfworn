# Go along the shelf

The discs, comics and books stand on an endless shelf. A person goes along it, looks at it in six ways, and brings it closer.

## Sub-features

- `shelf-move`: one place at a time, or many.
- `shelf-view`: Cascade, Wave, Shelf, Arc, Crate and Floor.
- `shelf-size`: closer, farther, normal.

## How to get to it (user POV)

- Left and Right, Home and End, PgUp and PgDn.
- The wheel, or a drag with the mouse or a finger.
- `1` to `6`, or the names at the bottom of the window.
- `+`, `-` and `0`, or Ctrl and the wheel.

## Driving it with verify

Preconditions: the shelf is seen, with nothing in the hand.

- **All of it.** `verify journey shelf`. Eleven lines that say `ok`.
- **By its names.** `verify click '#views button' Floor`. `state` says `"view": "floor"`.
- **The ends.** `verify keys Home` and `verify keys End`. `at` is 0, and then -1.
- **Proof.** The six pictures `shelf-view-*.png` are different, and all have discs.

## Gotchas

- The shelf goes round: End is `-1`, not 11.
- The names hide when nobody moves the mouse. `verify click` moves it first.
- `1` is Cascade on the screen and `skewed` in `state`.
