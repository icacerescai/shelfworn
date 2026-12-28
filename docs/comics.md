# Comics and manga on the shelf

The person chooses the folders in the menu, or uses the same folder as their music. They are only read. Comics and manga open from CBZ, CBR, CB7, CBT, ZIP, PDF and folders of pictures; books open from EPUB and PDF. In a folder with songs, a ZIP, a PDF or a folder of pictures is taken for the disc's own unless it is named as a volume (`Lamp v01.zip`); a ZIP or a PDF also counts when it is right in the folder chosen or beside a file that can only be a comic, such as a CBZ. Each is a volume on the shelf, with its own cover (or a generated one when a book has none). Taken out, it stays in the hand, shut, to be turned and looked at from every side, as a case is. Read, or a tap on it, opens it in the [reader](reader.md) (or the text reader, for reflowable EPUB books) at the page where it was left. Closed, it comes back to the hand, and from there to the shelf. A disc goes on sounding all the while.

With discs, comics or books, the menu and the switch over the shelf show Music, Comics, Books, or All. A volume that landed on the wrong side can be moved between Comics and Books from the menu. Without comics or books nothing of this is there, and the shelf is drawn as before.

A shelf with volumes on it shows each one once, and has two ends, until there are so many (72) that going round shows none twice. Discs by themselves go round always.

## Which way it is read

The first of these that says so:

1. What the person said, for the whole series, in the question or in the reader's bar.
2. The file, in its ComicInfo.xml. One that says it is not manga says left to right; one that says nothing does not.
3. A folder above it called Manga, or Comics or Cómics. One name with both, such as "Comic Manga", decides nothing.
4. The person, asked once for the series when one of its volumes is taken out.

The direction decides the side of the spine, so in Shelf a manga stands turned round, with its spine to the front.

## What is read, and what is kept

- Of each file, the list at its end and its ComicInfo.xml; then its first page, once, for the cover. Pages are read one by one as they are needed. No file is ever read whole, on either system.
- `comics.json` has the folders and `comics-index.json` what each file said, in the app's data folder. Small covers, the marks of use, the page of each volume and the directions are in the page's IndexedDB. Each is kept as it is made, and the index every second and a half, so an app closed half way goes on from there.
- The covers in sight come first. The rest are made one at a time while the shelf is still, and only kept: nothing goes to the graphics card until a volume is near.
- One page is open at a time in each worker (`src/reader/opener.js`), and a JPEG of over 12 million pixels is opened smaller. The worker is changed for another every 24 MB of files: a browser keeps each file that a worker was given for as long as the worker lives, and on Android that is the memory of the app itself.
- A cover that is damaged has its volume's name in its place. One on which the app was closed three times is not opened again until its file changes.
- What is skipped is said under its folder, in a line: unsupported formats (such as Kindle files), protected files (DRM or password), solid archives too large for the device, damaged files, and those that are only in the cloud.

## Where it is

- `server/library/comics/shelf.mjs`: the folders and the volumes. `volume.mjs`, `pages.mjs`: one file ([comics-files.md](comics-files.md)).
- `src/comics.js`: the volumes in the row, and taking out and putting back. `src/comics-folders.js`: the panel. `src/volume/`: how one is made in 3D. `src/reader/`: the open book.

## A sketch: soft covers and paper

Nothing of this is seen without `?paper=soft` or `?paper=cream` in the address. A cover of card bends as it opens, and so does the volume as it is taken and turned (`src/volume/soft.js`); one of boards stays stiff. A file does not say how it is bound: an album, squatter than 1.45 and of 40 pages or more, is taken for boards, and manga and novels never are. Comics have white paper, manga and novels cream, which is only seen on what moves: a page that lies flat is as it is today. With `cream` it stays on the flat page of a manga or a novel too. With less movement asked for nothing bends.

## Checked

```
node tools/comics/made.mjs                              # a made-up collection, in dist/comics
node tools/comics/walk.mjs [phone|pc] [hand|sound|manga|comic|ask|rest]  # from the shelf to the page and back, in a hidden Chrome
node tools/comics/only.mjs [phone|pc]                      # comics and no music, from the first panel
node tools/comics/both.mjs [phone|pc]                      # music and comics in the first panel: what is ticked is kept by either button
node tools/comics/few.mjs [menu|few|phone]                # one, two or three volumes, what the menu says, and the first hints
node tools/comics/rest.mjs [pc|phone]                     # covers that come after the person has gone on to the music, or to a disc: the shelf rests all the same
node tools/comics/apart.mjs [pc|phone]                    # what would hold back the picture: volumes drawn by the page and not away from it, and programs made as one is taken out
node tools/comics/looks.mjs <name> <folder> [phone|pc] [shelf|hand|open]  # pictures from the same places, in dist/paper
node tools/comics/held.mjs [--seed 1] [--runs 40] [--lying] [--page folder] [--serial id]  # read and brought back to the hand, over and over: the volume is always seen
node tools/comics/soft.mjs <stills|film|cost|same> [today|soft|cream]  # the sketch of soft covers beside today, on a clock of its own
node tools/comics/big.mjs                               # 43 volumes of 500 MB: how much of them is read
node tools/comics/weight.mjs                            # 25 of 630 MB with real pages, and some that go wrong: what comes first, going on after being closed, and the memory. 1.4 GB of the disk while it runs
node tools/comics/kept.mjs [pc|phone]                   # 90 volumes gone over and one read: how many stay on the card, with a ceiling, and whether any is seen without its cover
node tools/limited.mjs phone --comics <folder>            # the whole app as on a small machine: memory, card and processor in each thing a person does
node tools/android-memory.mjs                           # the memory of the app on a real phone, with the comics it has
```

## The trial app for Android

`gradle :app:assembleTrial`, in `android/`, makes `app/build/outputs/apk/trial/app-trial-unsigned.apk`. It is as the released one, but it is called Shelfworn trial, is installed beside it, and its page can be looked at from `chrome://inspect`. It has to be signed before it is installed.

## Not yet

Protected books (DRM or password), Kindle files (MOBI, AZW, AZW3, KFX), files over 4 GB, series in a slipcase, and covers taken away from IndexedDB when their volume is gone.
