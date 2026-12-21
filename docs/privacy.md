# Privacy

Shelfworn plays the music files on your PC. It never changes them and never uploads them. Nothing is sent to the people who make Shelfworn: no account, no counters, no crash reports, no updates check.

The program shows its pages from your own PC (`127.0.0.1`, which only your PC can reach) and, apart from what follows, makes no connection to anywhere.

## Online lookups: MusicBrainz, the Cover Art Archive and LRCLIB

**They are off until you turn them on.** If you do, and a disc has no track names, year or front cover, Shelfworn asks two free services about it:

- [MusicBrainz](https://musicbrainz.org) (`musicbrainz.org`): [privacy policy](https://metabrainz.org/privacy).
- The [Cover Art Archive](https://coverartarchive.org) (`coverartarchive.org`, whose pictures are served by `archive.org`): run by the Internet Archive, [privacy policy](https://archive.org/about/terms.php).

What leaves your PC, for one disc at a time (at most one question a second): the artist, the album title and the number of tracks, as the search words, together with the address of your PC and the name of the program that any web request carries (`Shelfworn/<version> ( https://shelfworn.dev )`). No file name, folder, file, track list from your disk or anything about you goes. Shelfworn uses an answer only when it is sure which disc it is, never replaces what your files already say, and does not write anything in them. What it learns is kept on your PC, in `found.json` and `covers` inside `%LOCALAPPDATA%\Shelfworn`, so each disc is asked about once.

Lyrics work the same way, under the same switch, with a third free service:

- [LRCLIB](https://lrclib.net) (`lrclib.net`): a free, open lyrics database, with no account or key. It publishes [its API rules](https://lrclib.net/docs) but no privacy policy, so assume it sees your address and what is asked like any website does.

Shelfworn asks LRCLIB only for a track that has no lyrics in its own file and no `.lrc` beside it, at the moment you play it, and one track at a time (at most 85 questions a minute, and slower when LRCLIB says it is busy). What leaves your PC: the artist, the title, the album and the length in seconds of that track, together with your address and the same program name as above. No file name, folder or file goes. Lyrics in your files or beside them always win, and are never looked up again. What LRCLIB answers is kept in `lyrics` inside `%LOCALAPPDATA%\Shelfworn`, so a track is asked about once (and, if LRCLIB has nothing, again after a month). Nothing is written in your music folders. Lyrics are other people's work and this is a lookup for your own listening; Shelfworn does not publish or share them.

The three services receive these requests as any website would, and what they do with them is in their policies above.

### Turn them on, or off again

Open *Music folders* (the first time you use Shelfworn it opens by itself, and later it is in the menu) and tick *Add missing names, covers and lyrics from the internet, if you want*. It is a normal checkbox: the keyboard, the mouse and the gamepad can all reach it. It is saved in `%LOCALAPPDATA%\Shelfworn\settings.json` as `"online": true`; untick it and it is `false`, and nothing is asked after that. What was kept stays on your PC until you delete it; uninstalling does not delete it either, remove that folder to forget it.

With it off, the covers and the lyrics that are in your files or next to them keep working as always, and no lyrics are looked for on the internet.

The installer asks nothing about this, because nothing is sent unless you turn it on. (Before this was changed, version 0.1.0 had it on by default; if you installed that one, look at the checkbox.)

## Report a problem

The menu has *Report a problem*. It opens, in your browser, a new GitHub issue with a text already written for you to read, change and send, or not. Nothing leaves until you press the button on GitHub's page, and then GitHub gets what you see there under [its privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement). What is in the text: the version of Shelfworn, the version of Windows, the name of your graphics card, whether it draws light or full, how many discs there are and, if a track did not play, its format and why. No folder, file name, disc or anything that says whose PC it is.

## This site and downloads

[shelfworn.dev](https://shelfworn.dev) uses no cookies and loads nothing from other sites. Downloads are served by GitHub under [its privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

[Code signing policy](code-signing-policy.md)
