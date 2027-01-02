# Shelfworn guide

## Get it

For Android, see [below](#on-android). On a PC you need Windows 10 or 11, 64 bits. You don't need to be an administrator.

1. [Download the installer](https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Setup.exe) and open it.
2. **The installer is not signed**, so Windows may say *“Windows protected your PC”*. Choose **More info**, and then **Run anyway** if you trust the download.
3. It installs by itself, leaves an icon on the desktop and in the Start menu, and opens.
4. It asks where your collection is. Press *Choose a folder…*: one is enough. Shelfworn finds the music, comics and books in it, and says how much there is of each. Then press *See the collection*, or add another folder. With a gamepad, the button shows a list of drives and folders. *Choose one by one* gives a folder to music, to comics or to books alone, and there you can also write a place such as `\\nas\music`. An external disk or a network folder works too. On a new installation, looking things up on the internet is off unless you tick it there. When upgrading from 0.1.0, Shelfworn asks before making any online lookup.

**Without installing it:** [Shelfworn-Portable.exe](https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Portable.exe) is the same Shelfworn in one file. Put it in a folder of its own, or on a USB stick, and open it. The first time takes some seconds more, and from a slow USB stick a few minutes. What it knows stays in `Shelfworn-data`, beside it.

All of the code is here, if you prefer to read it first.

To take it away: Windows Settings, Apps, Shelfworn, Uninstall. It asks whether to delete what it knows of your discs, comics and books as well. Your files stay as they are either way.

### On Android

You need Android 8 or newer. So far it has been tried on few real phones.

1. On the phone, [download Shelfworn-Android.apk](https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Android.apk) and open it.
2. If Android asks, allow your browser to install apps, and go back.
3. Open Shelfworn and choose a folder. One for your music, comics and books is enough. From Android 11 on, Android does not allow *Download* itself, but a folder inside it, or another one, does work. It reads only the folders you choose. Looking things up on the internet is off unless you turn it on. When it is on, it also uses mobile data.

Tap a case or volume to take it out, and again to open or read it. Tap the bottom edge of the screen to bring the buttons. Drag with one finger to go along the shelf. Two fingers bring closer a closed case or volume that is in your hand, and move it: the buttons it then reaches go away, and a tap on the bottom edge brings it back to its size with all of them. Drag the lyrics to read on: four seconds later, or with two taps, they go back to the line being sung. All the gestures are in *Settings*, in *Controls*. From 0.5.2 on, Shelfworn offers you each new version itself, and Android asks you to confirm. From an older one, open the new file once. Either way your folders and your settings stay. What it cannot do yet is in [its own page](android.md#what-it-does-not-do-yet).

**On a TV with Android**, the remote is enough. The arrows go along the shelf, OK takes an item out, opens it and plays or reads, and Back goes one step back. Hold OK, or press the menu key, for the menu. Many TVs have no way to choose a folder, and there Shelfworn cannot reach your collection yet.

The rest of this guide is about the PC.

## The menu

Press `O`, or Options on a gamepad (or press the menu button on the screen: at the top of the shelf, at the right of the bar with something in your hand and while you read). The menu has what you touch while you look at the shelf: Music, Comics, Books or All, the playback controls, the lyrics, shuffle, the volume, a random pick, moving a volume between Comics and Books, the view, the order, and dark or light mode. Sort music by artist, album, year, last played or most played, and comics and books by series, author, title, last read or most read. *Quit Shelfworn* appears in the desktop app.

Shelfworn opens in the last view you chose. On the first visit it opens in Cascade.

**The Shelf** stands everything on its feet, spine to you and close enough to read, one touching the next, and each as thick as it really is. Left and right go along the row. It has one row; *Rows on the shelf*, in *Settings*, in *Appearance*, makes them two, seen from farther, and then up and down go from one to the other.

<picture><source media="(prefers-color-scheme: dark)" srcset="readme/rows-dark.webp"><img src="readme/rows-light.webp" width="100%" alt="The Shelf: spines of CDs, manga and comics, all invented, standing side by side. The one in front has come up a little, and its name is under it."></picture>

### Settings

*Settings*, in the menu, has the rest. On the PC it is a window over the shelf, and `Esc` goes one step back, like the arrow at the top. On a phone it takes the whole screen, and Back goes one step back. Go along its sections with the arrows, or with L1/R1 (LB/RB) on a gamepad. *Controls*, in the menu, opens it at the keys. It opens over a page you are reading too: what you change shows on that page, and closing it leaves you there.

| Section | What is in it |
| --- | --- |
| **General** | The language: English, Español or 日本語 (Japanese). *Where is your collection?*, with your folders and the online lookups. *Refresh* there reads the folders again. When some files could not be opened, a row says how many, and shows which and why. |
| **Appearance** | *Theme*: *Follow the system*, *Light* or *Dark*. A new installation begins in *Light*, and its first screen has the three too. *Case style*: *Translucent* or *Classic*. *Signs of use*, and how much. *Rows on the shelf*: 1 or 2. *Full screen*: on a phone it takes Android's bars away, also the next time you open it, and a swipe from an edge shows them for a moment. On Android the screen stays on by itself while you read, until nobody touches anything for ten minutes; *Keep the screen on while a disc plays*, off at first, does it for the disc in your hand too, for as long as it sounds. *Letters, years*. *Video quality*, and *Fine-tune video*, below. |
| **Sound** | *Sound effects*, all of them, on or off. *Sound of the opening*, that one alone. And their volume, from 0 (silence) to 100% (as loud as these sounds go). |
| **Reading** | *Reading side*, for what you have not begun yet. The warm light and the sound of the paper. For books, the size, the font, the margins and the paper. It appears when you have comics or books. |
| **Controls** | *Interactive guide*, and the list of keys. On a phone, the gestures. |
| **Updates** | *Look for a new version*, and *Look for new versions once a day*, on or off. |
| **Support** | A link to support Shelfworn. |
| **About** | The version (a test installer also says *test build* and its code). The credit to [yi.xiang](https://x.com/yixiang6688/status/2127591909258584370). *Telemetry*, on or off, and *See what is sent*. GitHub, *Privacy* and *Report a problem*. |

**The guide** has four steps: browse, open a case, play a track, open the menu. It comes by itself the first time you see your discs, and moves on as you do each thing. *Skip* or `Esc` closes it. *Interactive guide*, in *Settings*, in *Controls*, starts it again.

**A random pick.** The die on the screen, `R`, or the random pick in the menu takes a disc, comic or book off the shelf without looking. A disc starts playing; a comic or book comes to your hand and stays closed. Whatever was out goes back first, and nothing says which one it is until it comes out. The die on the screen is beside the views, and is there while the shelf is: with something out, `R` takes another. `Esc` stops it while the shelf is still going by.

**Shuffle.** In the menu, under the playback controls, or with `X`: *Off*, *This disc* or *All music*. No song comes again until every one has played, what you already heard included, and it stops when they have. Back goes through what really sounded. When the next song is from another disc, the case you took out changes with it. Shelfworn remembers the choice. With the sound going out to AIMP there is no shuffle here: use AIMP's.

**When something fails**, a message says what happened. It stays until you close it, with its ✕ or `Esc`, or until the problem is gone.

### Video

Choose *Automatic*, *Low*, *Medium*, *High* or *Ultra*, or change any of the seven settings in *Fine-tune video* and the preset says *Custom*. *Automatic* measures your PC the first time and says what it chose. A line under each setting says what it does.

| Setting | Values |
| --- | --- |
| Resolution | 50% to 150% |
| Smooth edges | off, 2×, 4×, 8× |
| Glass and reflections | simple, full |
| Disc shine | off, soft, full |
| Shadows and haze | off, on |
| Cases in full detail | 3, 6, 12, all |
| Frame limit | 30, 60, 120, screen |

## The cases

**Two case styles**, in *Settings*, in *Appearance*. *Translucent* is the clear case, with the cover printed on the disc. *Classic* is a jewel case: the cover is the booklet at the front, and its tracks are printed inside; the disc has its own official CD art when the Cover Art Archive has it — checking other CD editions of the same album when the matched edition has none, never vinyl, cassettes or DVDs — and is plain silver otherwise (including on a double album whenever which disc an image belongs to is not certain). [More about skins](skins.md).

**Albums of two discs** (a `CD1` and a `CD2`) are one case. Open it and CD 1 is in front, on a tray that turns like a page. Click its plastic, or its edge in the middle, and it turns onto the lid: CD 2 is there, and its list on the back of the tray. Click it again and it comes back. With the keyboard it is `1` and `2`, and on a gamepad L1 and R1. The music goes on as it was, and the bar says which CD sounds; click a track or a disc to hear it. When CD 1 ends, CD 2 follows and the tray turns by itself. The corners of the case close it, as on any other.

**The bar.** With a disc in your hand, the bar at the bottom has the song, its kind of file, previous, play, next, the place in the song, which you can drag, *Lyrics* and, on a PC, the volume. In a narrow window the volume is only in the menu, and on a phone it is also on the phone's own buttons. With a comic or a book it has how much you have read, *Read*, play or pause while there is music on, and the volumes before and after it, and it stays in the same place while you read. There, moving the mouse brings the bar, and it goes when the mouse is still. On a phone, a tap on the left or right third of the screen turns the page, and one in the middle brings the bar or takes it away.

**Lyrics.** Press `L` while a disc plays, or *Lyrics* in the bar, and the words appear beside its closed case, with the line being sung lit. With the lid open, they wait until you close it. They come first from your own files: written inside the song, or in an `.lrc` file of the same name beside it.

## Controls

Everything can be done with the keyboard, the mouse or a gamepad. The same list is in *Settings*, in *Controls*, and `?` shows it.
When the list is taller than the window, scroll it with the mouse wheel, Page Up and Page Down, or the gamepad's D-pad.

### Keyboard

| Key | What it does |
| --- | --- |
| `←` `→` | Go along the discs; with the lid open, 5 seconds back or forward |
| `Home` `End` | First or last disc |
| `PgUp` `PgDn` | Another letter, or other years |
| `Enter` | Take the disc out, then open it, then play the track the keyboard is on |
| `Tab` | With the lid open, choose a track |
| `Esc` | Close a message, or go back |
| `Space` | Play or pause |
| `,` `.` | Previous or next track |
| `R` | A disc, comic or book at random |
| `X` | Shuffle: off, this disc, all music |
| `↑` `↓` | Volume, said in the bar or for a moment over the picture; in Floor, another row; in a long list, another track |
| `M` | Mute |
| `L` | Show or hide the lyrics |
| `G` | Pick a lyric line: `↑` `↓` move, `Enter` jumps there, `Esc` lets go |
| `N` | Find the disc that is playing |
| `Shift` + arrows | Turn the case, while it is closed |
| `1` to `5` | Change the view; with a case of two discs open, `1` and `2` are its CDs |
| `S` | Next order |
| `H` | Show letters and years |
| `+` `−` `0` | Closer, farther, normal size: a closed case or volume in your hand |
| `Ctrl` + arrows | Move the picture, with it brought closer |
| `F` | Full screen |
| `O` | Open the menu |
| `?` | Show these keys |

### Mouse

Click a case to take it out, click it again to open it, and click its lid to close it. Click a track, or the disc, to play it. Drag a closed case to look at it from all sides. Open, it comes to its front and stays there: only the disc that plays goes round with your hand. To go to another moment of the song, drag its line in the bar. Hold the disc that plays and turn it to scratch it like a DJ; let go and the music goes on from there (not with AIMP). The wheel goes along the shelf, and along a list of tracks that is longer than the lid. With something in your hand it does nothing else: it changes the volume only with the pointer on the volume of the bar or of the menu. In Floor you can go both ways: drag in any direction, turn the wheel to go up or down, and hold `Shift` as you turn it to go sideways. Two fingers on a touchpad go both ways too. `Ctrl` and the wheel (or two fingers on a touchpad) zoom a closed case or volume that is in your hand.

With the words of a song beside its case, the wheel or a drag over them goes along them, and a click on a line plays from there. After a few seconds they go back to the line that is sung; a double click takes them there at once. Drag the case and it turns, while the words stay where they are.

### Size

Each view frames itself to your window, and there is nothing to set. What you want to look at closely you take in your hand: a closed case or volume can be brought closer there, and a page you are reading can be zoomed. With a case brought closer, hold `Ctrl` and drag to move the picture.

### Gamepad

The buttons are named as on your pad: Sony (✕ ○ □ △, L1 R1 L2 R2) or Xbox (A B X Y, LB RB LT RT).

| Button | What it does |
| --- | --- |
| D-pad or left stick | Move: along the discs (in Floor both ways), the tracks of an open case, the lyric lines beside a case, and the menu |
| ✕ / A | Choose |
| ○ / B | Cancel or go back |
| □ / X | Play or pause |
| Options / ≡ | Open the menu; in the reader, its bar, and again for the menu |
| L1 R1 / LB RB | Change the view; in *Settings*, the section; while reading, the page; with a case of two discs open, its CD |
| L2 R2 / LT RT | Change between All, Music, Comics and Books; while reading, hurry through the pages |
| Right stick, up and down | Volume, with nothing taken out, and in the menu and the readers |
| Right stick, with a closed case or volume in your hand | Look around it: up, down and sideways |

The rest is in the menu: previous and next track, the lyrics, shuffle and the rest. In a reader *Zoom* is a button of its bar. With something closed in your hand the right stick goes both ways at once, faster the further you push, and pushing up looks from above. On the shelf, a push that began sideways does nothing. On an open case it does nothing. If you take something out or put it back with the stick still pushed, it waits until the stick is back in the middle. △ / Y, Create / View and the stick buttons do nothing.

## Your files and your connection

- It reads your music without changing, moving or renaming it.
- What it knows of your discs is kept in `%LOCALAPPDATA%\Shelfworn`. With the portable, `Shelfworn-Portable.exe`, it is in `Shelfworn-data`, beside that file, and goes away if you delete that folder. The next time it opens at once, and reads only what changed.

**What it looks for on the internet, if you want.** On a new installation it is off until you turn it on in *Settings*, in *General*, under *Where is your collection?*; when upgrading from 0.1.0, Shelfworn asks before making any online lookup. Then it goes through the whole collection by itself, and through each disc you add later: what you are looking at or playing first, then names and covers, then the art of the discs, then lyrics. It asks [MusicBrainz](https://musicbrainz.org) and the [Cover Art Archive](https://coverartarchive.org) for the track names, year and front cover a disc does not have, and for the art printed on each CD, which the *Classic* skin shows (checking other CD editions in the same MusicBrainz release group when the matched edition has none). It goes at the pace those services ask for, so a collection of 45 albums takes some 10 to 25 minutes. With no connection it waits, and goes on when there is one; closing Shelfworn half way loses nothing. *Music folders* says what is left. The privacy policy describes what each request can contain. It uses the answer only when it is sure which disc it is. The same switch also looks for lyrics, with [LRCLIB](https://lrclib.net), but only for a track that has none in its file or in an .lrc beside it: it says the artist, the title, the album and the length of that track. Synced lyrics work like an .lrc. It never replaces what you have, and does not write it in your files. You can switch it off again there. [Privacy](privacy.md). Once a day at most, Shelfworn asks GitHub whether there is a newer version, unless you turn that off in *Settings*, in *Updates*.

**Telemetry.** Shelfworn sends which parts you use and what fails, without titles, files or folders, unless you turn it off in *Settings*, in *About*. In [some places](privacy.md#telemetry) it starts off.

## What it plays

| Your files | On the shelf | Sound |
| --- | :-: | --- |
| FLAC (up to 24 bits and 192 kHz), WAV, AIFF | ✓ | ✓ no gap between tracks |
| MP3, M4A/AAC, Ogg Vorbis, Opus | ✓ | ✓ no gap, if the file says how much its encoder added |
| Apple Lossless (ALAC, in .m4a) | ✓ | ✓ without loss |
| A whole disc in one file, with its CUE | ✓ with its tracks | ✓ if the format is played |
| DSD (DSF, DFF), APE, WavPack, TAK, TTA, WMA, Musepack | ✓ | not yet |
| A damaged, empty or protected file | ✓ by its name | no |

A track that cannot play is crossed out, and the open case says why.

**Comics, manga and books.** Opens CBZ, CBR, CB7, CBT, ZIP, folders of images, PDF and EPUB. A phone's own photos are not comics: its camera, its screenshots, and the pictures that WhatsApp, Instagram and Telegram save are left out, unless you choose one of those folders itself. An EPUB without a cover gets one made for it. Text EPUBs open in a reader with letter size, margins and night paper; fixed-layout image EPUBs, PDFs and comics open page by page with zoom, warm light and paper sound. With a volume in your hand, the menu lets you say whether its series has soft or hard covers. Protected files (DRM or password) and Kindle files (MOBI, AZW, AZW3, KFX) do not open.

**Which side you read from.** *Reading side*, in *Settings*, in *Reading*, says it for what you have not begun: *Automatic* (what the file or its folder says, and when neither does, Shelfworn asks), *Left to right* or *Right to left*. To change the one you are reading, use *Reading side* in the reading options, the sun of a comic's bar or the **Aa** of a text book's. Shelfworn remembers it for the whole series. Taps, arrows, swipes, the gamepad and the page turn go with it.

<details>
<summary><b>How it knows which disc is which</b></summary>

<br>

The tags of each file say it. Where they are missing, the folders do: `Artist/Album`, `Artist/1999 - Album`, `Artist - Album`, and `CD1` and `CD2` as one disc.

A phone's ringtones, notifications, alarms, voice notes and recordings are left out, and so is what an app on Android hides with a `.nomedia` file. To see one of those folders, choose that folder itself, and not a larger one that has it inside.

The cover is the picture called `cover`, `folder`, `front` or `album`; or else the one inside the music; or else another picture in the folder.

</details>

## If something goes wrong

- **A disk is not connected.** Its discs stay on the shelf and say why they do not play.
- **The music is only in the cloud.** Those files are never opened, because that would download them.
- **The laptop has no graphics card of its own.** It gets a simpler plastic, so that it moves well.
- **Anything else:** choose *Report a problem* in *Settings*, in *About*. Your browser opens a page on GitHub with the version, your Windows, your graphics card and how many discs you have already written, for you to read and change. If a track failed, it also says its format and the reason. Nothing is sent until you send it.
