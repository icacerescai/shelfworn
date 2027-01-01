# Folders

The collection is the folders a person chooses. They are only read. One that goes away leaves its discs on the shelf, and they play again when it is back.

## Sub-features

- `folders-choose`: the first window.
- `folders-away`: a folder or a drive that is taken away while the program is open.
- `folders-damaged`: files that cannot be opened.

## How to get to it (user POV)

- The first window, the first time.
- Later, `Music folders` and `Add comics or books`, from the menu.

## Driving it with verify

Preconditions: for `folders-choose` and `folders-damaged`, `verify stop` and `verify launch --first`.

- **Away and back.** `verify journey folders`. It renames the folder of music while the program is open. Two lines that say `ok`, and the note names the folder.
- **Damaged.** At the first window, `verify click '#path'`, write the path of `Damaged` with `verify type <path>`, `verify keys Enter`, and `verify click '#done'`. The path is `collection/Damaged` in the folder of the run. The shelf comes with one disc, and its good song plays.
- **Proof.** `folders-taken-away-*.png` has the note and the discs.

## Gotchas

- It looks at its folders every 3 seconds: give it up to 15.
- A new file in a folder that was read already is found the next time it opens, not at once.
- If a run is cut while the folder is away, `verify stop` deletes the run, with it.
