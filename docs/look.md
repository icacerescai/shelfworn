# How Shelfworn looks

The shelf is what is looked at. What is over it is little, quiet and always the same, on Windows, on Android and on the web. This page is the whole rule, and `node tools/look.mjs` goes round every screen and fails where one breaks it.

## Two palettes

| | Dark | Light |
|---|---|---|
| Page, round the shelf and round a book | `#15111a` | `#e6d6ab` |
| Panels | `#211c28` | `#f2e8cb` |
| What is read, and what is chosen | `#f5ebdd` | `#1c1722` |
| What matters less | `#cbc1b7` | `#4d4146` |
| Line round what floats | the cream, at 14 % | `#c9b683` |
| The block | `#e0568f` | `#e0568f` |

There is no other colour: not for a warning, not for a wait. What went wrong is said with words and more weight. The colours have their names at the top of `public/style.css`, and everywhere else only the names are written. The paper of a book, the covers and the 3D are not the page's, and this does not speak of them.

## Three shapes

- **Pill**: everything that is pressed or chosen, whatever its size. A row of a list is the one exception: it is as wide as its card, and has its card's corners.
- **Sheet**, 28 px: a panel, a notice, a question, the bar of a reader.
- **Card**, 20 px: what goes together inside a panel, a shade darker or lighter than it. No lines between.

The bar of what is on its way is a thin pill. It fills as what is read is counted, and before that it stays still: a bar that moves without end takes from a slow telephone what it reads with. The words beside it say what is happening.

A key and a tick have a small corner of 0.35 of their letters.

## Glass and solid

Glass is only for the bars and round buttons over the shelf: the media, the views, the menu, help, surprise, what is new, and the buttons under what is in the hand. The glass is drawn in the picture, which can come after the control: until it is there, the control has the solid colour of the panels. Everything that is read or asked is solid, with nothing seen through it: after so much detail, a menu is where the eye rests. A word over the glass has 4.5 to 1 with the worst cover behind it (`node tools/legible.mjs`).

## The block and the pill

**The block says where you are. The pill says what is chosen.**

The block is the pink book of the logo. It is the mark there is least of, because it tires the eye; a pill does not, so the pill does the everyday marking.

The block goes on, and only on:

- the medium and the view, over the shelf;
- the medium, in the menu;
- the section, in the list of Settings;
- the chapter, in the list of a book;
- the language, the first time.

The views in the menu, how the shelf is sorted, the theme and every other choice carry the pill: a full one, of the colour of what is read.

How it is drawn:

- 1.02 of the letters wide and 0.3 high, which is 3.4 to 1, turned 7° up to the right, as in the logo.
- It rests over the upper left of the first letter: it begins where the letter begins, and its middle is 0.8 of the letters over the middle of the line.
- Always the pink of the palette, whole, with nothing behind it.

How it is not used:

- Not with a grey or a pill behind it, nor under or beside the word.
- Not as a button, a line, a dot, an icon or the colour of letters.
- Not for what is chosen, what is new or what went wrong.
- Not more than two over the shelf, nor more than one in a panel. If a new screen seems to ask for more, it asks for pills.

## Spaces and letters

- **Spaces** go up one scale: 4, 8, 12, 16, 24, 32, 48. They are written as much of the letters beside them, ¼, ½, ¾, 1, 1½, 2 and 3, as the page grows with the window and with the letters of the telephone. What is pressed has a height of the scale of 4.
- **What starts at the left starts at the same place.** The title of a panel, the title of a card and the words of its rows are on one line. Smaller letters are measured in those of their card for it: `calc(1em / 0.875)`.
- **Letters** have five sizes, 0.75, 0.875, 1, 1.25 and 1.5 of the panel's, and three weights: 400 to read, 540 for the name of what is pressed, 640 for a title and what is chosen.
- **Icons** are those of `src/parts.js`: a line of 1.75 in a square of 24, with round ends. Only play, read, before and after are full.
- **A label says what is not seen already.** A row that says it with its own words has no title over it.

`node --test test/theme.test.mjs` fails where a style leaves the scale, the sizes or the weights. The words of a song and what is drawn over the picture are measured with the picture, and have their own.

## Everything else

- With a finger, 44 px at least.
- What the buttons of a controller do is read from a sofa: 13 px at least, and over no other button. The number of a page, at its foot, can be smaller: it is not to be looked at.
- The ring of the keyboard is 2 px of the colour of what is read, whole. Round a full pill it goes outside.
- With the largest letters of the telephone nothing is cut: a bar slides, and buttons go to another line.
- A panel is never higher than the screen: what does not fit rolls.
- Paths go one on each line. One that does not fit is cut in the middle, and its last folder is read. In the list of folders they are read whole: they have the width of the row, with what there is under them, and break at the slashes.

## The opening

- One signature, the app's, in the app and on the site: the same drawing, time and sound. A press ends it. With less movement asked for there is none.
- On the site the things fall, the word slides out, and that is all. It never goes on to the cases and the rattle, whether the shelf is ready or not. If it is not, the finished logo stays still until it is, and goes as in the app. Nothing loops.
- A wait longer than ten seconds is said under the logo, in the words the app has for it, with its button to try again.
