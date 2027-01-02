# How Shelfworn looks

The shelf is what is looked at. What is over it is little, quiet and always the same, on Windows, on Android and on the web. This page is the whole rule, and `node tools/look.mjs` goes round every screen and fails where one breaks it.

## Two palettes

| | Dark | Light |
|---|---|---|
| Page, round the shelf and round a book | `#3b3435` | `#e6d6ab` |
| Panels | `#4a4242` | `#f2e8cb` |
| What is read, and what is chosen | `#f5ebdd` | `#1c1722` |
| What matters less | `#cfc6bc` | `#4d4146` |
| Line round what floats | `#7e7272` | `#c9b683` |
| The block | `#e0568f` | `#e0568f` |

There is no other colour: not for a warning, not for a wait. What went wrong is said with words and more weight. The colours have their names at the top of `public/style.css`, and everywhere else only the names are written. The paper of a book, the covers and the 3D are not the page's, and this does not speak of them.

By night a cover as dark as the page would be lost on it: its edge takes the colour of the line round what floats, and more the more alike they are (`src/volume/materials.js`). By day it is left as it is.

## Three shapes

**What is pressed looks like it, and how it looks says what it does:**

| | How it is | Which |
|---|---|---|
| A symbol that takes you out or opens something | a circle of glass | back, the reading options, the menu; what shuts a panel or a notice |
| A symbol that acts on what you are playing or reading | loose, on the solid panel | before, play and after, the sound, the volumes beside it, the music while reading |
| A word | a pill with a line, and nothing in it; full, with no line, for as long as it is pressed and while it is on, and never otherwise | Lyrics, Read, and every other word in the bar, the menu, Settings, a notice and the guide |

**Glass is only for symbols: inside a panel there is no glass on a pill.** With all of it in glass the bar is crowded, and it tires the eye. **Nor is a pill grey:** that says that it cannot be pressed. Lyrics is as the others when the song has none, and pressed it says so in a short notice. **The ground of a full pill and what is on it are one thing:** they are said together, in one rule of `public/style.css`, and no state says one of them alone, as a word of the colour of its pill is no word. What a pointer does to a control is only for who has one (`@media (hover: hover)`): a telephone takes a finger that has gone for a pointer that stays. All that is pressed is read at 4.5 to 1 in every state, off and on, under the pointer, with the keyboard and pressed (`tools/pill-states.mjs`, asked of every screen by `tools/look.mjs`). Nothing else is loose. What is only read has no ground and no line, so that nobody presses it: the kind of a file is a fainter word. **On the site too, what is pressed has the shape of a button**: a word in a page, in the menu of one's own shelf or on a card is in a pill, never loose in a line of text. Privacy, the licences and the sources are the exception: at the foot of a page they are text, underlined, as everywhere. Where one of them stands in a row with pills, as Privacy on the first page of one's own shelf, it is a pill like them, and a row that does not fit goes two and two, with none left alone.

- **Pill**: everything that is pressed or chosen, whatever its size. One that only has a drawing is as wide as it is high, and that is the circle. A row of a list is the one exception: it is as wide as its card, and has its card's corners. One of a few to choose from is in a pill with the others, and has its own once it is chosen.
- **Sheet**, 28 px: a panel, a notice, a question, the bar.
- **Card**, 20 px: what goes together inside a panel, a shade darker than it. No lines between.

The bar of what is on its way is a thin pill. It fills as what is read is counted, and before that it stays still: a bar that moves without end takes from a slow telephone what it reads with. The words beside it say what is happening.

A key and a tick have a small corner of 0.35 of their letters.

## Glass and solid

Glass is only for what floats over the shelf and over what is in the hand: the media, the views, the die, the menu, what is new, what leaves or opens in the bar, and the word that says how loud it is. The glass is drawn in the picture, which can come after the control: until it is there, the control has the solid colour of the panels. The bar itself is solid, and back and the menu are set in it as the glass buttons they are over the shelf, clearer, so that what is behind the bar is seen through them. A pill in it has only its line, `--outline`. What is open or chosen is full, of the colour of what is read, as the lyrics or the reading options. Read is as the other pills: a volume in the hand is not one being read yet. Over a page that is read there is no picture to draw the glass in, and its circles have the colour of the page and the line round what floats. So have those of a panel. Everything that is read or asked is solid, with nothing seen through it: after so much detail, a menu is where the eye rests. A word over the glass has 4.5 to 1 with the worst cover behind it (`node tools/legible.mjs`).

## One bar

With something in the hand, open or being read, there is one bar at the foot, always the same piece, with **two groups, one at each end: back and the volumes beside it at the left; what is done and what opens at the right, with the menu last**. From one to the next, in both, there is the same small space, `--apart`. From one screen to another it keeps its place and its size.

| | At the left | Between them | At the right |
|---|---|---|---|
| A disc | back | before, play and after, how far it is, which can be moved, and on a PC the volume | Lyrics, always, the menu |
| A comic, a PDF or a book in the hand | back, the volumes there are beside it | how much is read | the music if there is any, Read, the menu |
| Being read | back, the volumes there are beside it | the page, which can be moved | the music if there is any, the reading options, the menu |

Over them are its name and, at the other end, its file and its time, or how much is read.

- Its measures are five names at the top of `public/style.css`: `--bar-low`, `--bar-wide` and `--tall`, and of what is pressed in it `--ring`, how large, and `--apart`, how far from each other. `node tools/bar-groups.mjs` goes through every state of it, down to 320 px. The reader (`src/reader/reader.css`) takes them from there.
- Held upright, a telephone has no room for it in two lines: how far it is has a line of its own, over what is pressed, and what is pressed is in one line under it. The three of the player are in the middle of what the two groups leave, and nothing else is there by itself. On its side it is one line.
- A song before or after has the sign of a player. A volume has its own, a book with the side it is at, the two of them together: beside the music's button the sign of a song would say that it changes the song. Of the first of a series there is only the next, of the last only the one before, and of one with no series neither: no room is kept for what is not there. The music is the first at the right, so that it is not alone in the middle, and it is a note with a small play or pause at its foot: a play alone, beside what is read, would be that of a voice that reads it. With a disc in the hand play is play.
- **The reading options are beside the menu, always.** Their sign is that of the settings in a comic, a PDF and a book; in a book the letters, their size and the margins are inside.
- **The chapters are the first row of the menu**, the same row as Settings, with its outline, its sign, its word and the arrow, in a book and in a PDF that lists them, and open over the bar. In the bar their sign would be taken for that of the menu, and all that is read has the same bar.
- Held upright, a page of a comic or of a PDF is as large as all of it is seen over them while they are open; the letters of a book stay as large as they are, as they are what is being chosen. The only arrow of a bar is back, so the side that is read to is said in words, in the reading options.
- **Nothing is moved on the disc but the disc.** How far the song is and how loud it is are read and moved where everybody looks for them: in the bar and in the menu. The disc turns, and a hand that holds it plays it.
- The volume is in the bar with a mouse and 800 px or more. A telephone has buttons of its own for it, and a narrow window has it in the menu. When it changes and none of that is in sight, a short word of glass says how much is left (`src/loudness.js`), solid over what is read.
- The wheel moves the volume over its control, and nowhere else.
- The bar of what is read comes with a mouse that moves, and goes once it is still; a shake of the table is not a movement, and a page that is turned does not take it away (`src/stir.js`). With a finger the screen is three thirds: the sides turn the page and the middle one brings the bar or takes it away.
- Of the words of a song with times, the line that is sung is whole and the others are fainter, at 4.5 to 1 or more, with no glow. Without times no line is told from another.
- A name that does not fit is cut, and never pushes out the file or the time.
- Over the shelf there is no bar and no player: what sounds is governed from the menu. There, the media are at the top left, the menu at the top right, and the views and the die at the foot, the two of them in the middle as one.
- What is at the foot is as far from the edge as what is at the top.

### Where it hides and where it stays

| | Once nothing is touched |
|---|---|
| The shelf | it hides |
| A disc, a comic or a book in the hand, shut | it hides |
| A disc open, whether it plays or not | **it stays** |
| A comic, a book or a booklet being read | it hides |
| The words of a song | it hides: there are only the case, which still turns, and the words |

- With the case open it is what a player is for, and the case leaves its room at the foot: without it there would be a hole.
- It is the same on a telephone, a PC and the page of Shelfworn. All of it goes together, and any touch, the mouse, a key or a controller brings all of it back. The touch does what it does besides: the shelf goes by, the case turns. No line has to say how. Over the words of a song too, where it comes with Lyrics lit, which is the way out of them.
- It stays while a menu or a panel is open, while the mouse is on it, and while the keys have chosen one of its buttons.
- It goes out of sight and keeps its room, so nothing that is looked at moves: neither the case, nor the page, nor the words. While it can still be seen, as it fades, a finger on it is for it: it does what it says, and all of it comes back. Out of sight it takes neither a finger nor the keys.
- The table is `LEAVES`, in `src/hud.js`, and `node tools/bar-hides.mjs` goes through the five.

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
- **What does the same is as far apart.** In the reading options every row is as high as the next, 4 px between them, and there are 16 from the rows to the title and to the name of what is read.
- **What starts at the left starts at the same place.** The title of a panel, the title of a card and the words of its rows are on one line. Smaller letters are measured in those of their card for it: `calc(1em / 0.875)`.
- **Letters** have five sizes, 0.75, 0.875, 1, 1.25 and 1.5 of the panel's, and three weights: 400 to read, 540 for the name of what is pressed, 640 for a title and what is chosen.
- **Icons** are those of `src/parts.js`: a line of 1.75 in a square of 24, with round ends. Only play, read, before and after are full.
- **A label says what is not seen already.** A row that says it with its own words has no title over it.

`node --test test/theme.test.mjs` fails where a style leaves the scale, the sizes or the weights. The words of a song and what is drawn over the picture are measured with the picture, and have their own.

## The shelf in its window

One rule frames every view, from the shape and size of the window and the buttons in it, never from the name of a device (`src/layouts.js`). The site and the app have the same.

- What is free is what is left between the top row and the bottom one, with the margin the buttons have at the sides.
- On a window held upright the chosen disc takes its view's own part of the width: 0.57 in Cascade, 0.46 in Wave, 0.75 on the Floor and 0.97 in the Crate. From a square window on, each view is seen as its numbers say.
- The chosen thing is whole in it, and never under a button. What runs off an edge is the rest of the row, and it does so on purpose.
- A view that shows one thing at a time, the crate, may go nearer the sides than the margin, as near as its 0.97. What has been flipped past keeps the foot of the window.
- An open case is in the middle of what is left over its bar, which stays. Where a bar hides, nothing moves when it goes or comes.
- The view called Shelf has one row or two in what is free, with its name under them: see below.

## What zooms

- **The shelf does not, unless it is asked for.** No wheel, pinch, key or button of a controller brings a view closer or farther, until *Zoom in every view* is turned on in Settings, Appearance. It is off for everybody to begin with.
- With it on, a view is brought closer or farther from its framing with two fingers, `Ctrl` and the wheel, + and −, or the right stick to the sides. Nothing of it is kept: an empty spot pressed twice, Back, another view, or something taken out and put back gives the view its framing again. The Shelf only comes closer: its rows end where the window does.
- What is looked at closely is taken in the hand: a closed disc case, comic or book is brought closer there, and turned. An open disc case stays as it is.
- The page of a comic, a manga, a book or a PDF is zoomed as it is read: on a telephone small letters cannot be read without it.

`node tools/framing.mjs` and `node tools/zoom.mjs` fail where one of these two breaks.

## The Shelf

- It has one row, and two for whoever asks for them in Settings, on any device. Never more: from so far the spines are not read.
- It is seen as near as its rows let it. One row is as near as the other views, and two take all the height that the controls leave free.
- A row goes from one edge of the window to the other, and comes out of the page only inside the margin that the controls keep.
- The bar that offers to go on with what was left covers neither a spine nor the name. While there is something to offer the rows end higher, and without it they are where they always are.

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
