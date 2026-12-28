# Read a comic

A comic comes to the hand, opens, turns its pages, and is found later at the page where it was left.

## Sub-features

- `read-open`: take it out and open it.
- `read-way`: say which way it is read, when the file does not say.
- `read-turn`: turn the pages.
- `read-place`: open again at the same page.

## How to get to it (user POV)

- Comics, at the bottom of the window. Then Enter, and Enter again, or the button Read.
- Left and Right, the wheel, or a click on the side of a page.
- Escape closes it, and again puts it back.

## Driving it with verify

Preconditions: 23 comics in `state`.

- **All of it.** `verify journey read`. Five lines that say `ok`.
- **Proof.** `page` is the same before Escape and after opening again, and `read-a-page-turns.png` has drawn pages, not empty paper.

## Gotchas

- Manga goes to the left. At its first page only Left turns; the journey tries both.
- A comic that does not say which way it is read asks, and `holds` is `asking` until somebody answers. It asks once.
- One of the 24 files is made not to open, so there are 23.
- Books (EPUB) and PDF are not in the made-up collection. Their tools are `node tools/reader/book-security.mjs` and `node tools/page-checks.mjs reading`.
