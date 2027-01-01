# Menu and languages

The menu holds what a person changes while looking at the shelf. The list of keys is apart, and has the language in it.

## Sub-features

- `menu-open`: open and close it.
- `menu-keys`: the list of keys.
- `menu-language`: Spanish and English.

## How to get to it (user POV)

- `O`, or the button with three lines at the top.
- `?` for the list of keys. English and Español are at its end.
- Escape closes each of them.

## Driving it with verify

Preconditions: the shelf is seen.

- **All of it.** `verify journey menu`. Six lines that say `ok`.
- **What it says.** `verify keys o`, then `verify text '#menu'`. No word is in the other language.
- **Proof.** `menu-speaks-es.png` and `menu-speaks-en.png`.

## Gotchas

- What the menu holds changes between versions. Look at `verify text '#menu'` before you trust an older recipe.
- `Quit` in the menu closes the program for real. After it, `verify stop` only cleans.
