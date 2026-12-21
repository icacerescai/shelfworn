# Shelfworn guide

## Get it

You need Windows 10 or 11, 64 bits. Nothing else: no account, no administrator.

1. [Download the installer](https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Setup.exe) and open it.
2. **The installer is not signed**, because that costs money every year. So Windows says *“Windows protected your PC”*. Choose **More info**, and then **Run anyway**.
3. It installs by itself, leaves an icon on the desktop and in the Start menu, and opens.
4. It shows the folders where it found music. Tick yours, or choose another one. An external disk or a network folder works too.

**The code is written with AI.** All of it is here, if you prefer to read it first.

To take it away: Windows Settings, Apps, Shelfworn, Uninstall. It asks whether to delete what it knows of your discs as well. Your music stays as it is either way.

## Your files stay yours

- It never changes, moves or renames your music.
- It reports nothing to anybody.
- What it knows of your discs is kept in `%LOCALAPPDATA%\Shelfworn`. The next time it opens at once, and reads only what changed.

**What it looks for on the internet, if you want.** It is off until you turn it on in *Music folders*. Then, if a disc has no track names, year or front cover, it asks [MusicBrainz](https://musicbrainz.org) and the [Cover Art Archive](https://coverartarchive.org). It asks about one disc at a time, and only says the artist, the title and how many tracks there are. It uses the answer only when it is sure which disc it is. The same switch also looks for lyrics, with [LRCLIB](https://lrclib.net), but only for a track that has none in its file or in an .lrc beside it, and only when you play it: it says the artist, the title, the album and the length of that track. Synced lyrics work like an .lrc. It never replaces what you have, and does not write it in your files. You can switch it off again there. [Privacy](privacy.md).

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

<details>
<summary><b>How it knows which disc is which</b></summary>

<br>

The tags of each file say it. Where they are missing, the folders do: `Artist/Album`, `Artist/1999 - Album`, `Artist - Album`, and `CD1` and `CD2` as one disc.

The cover is the picture called `cover`, `folder`, `front` or `album`; or else the one inside the music; or else another picture in the folder.

</details>

## If something goes wrong

- **A disk is not connected.** Its discs stay on the shelf and say why they do not play.
- **The music is only in the cloud.** Those files are never opened, because that would download them.
- **The laptop has no graphics card of its own.** It gets a simpler plastic, so that it moves well.
- **Anything else:** choose *Report a problem* in the menu. Your browser opens a page on GitHub with the version, your Windows, your graphics card and how many discs you have already written, for you to read and change. If a track failed, it also says its format and the reason. Nothing is sent until you send it.
