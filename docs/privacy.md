# Privacy

Shelfworn plays the music files on your PC. It never changes them and never uploads them. Nothing is sent to the people who make Shelfworn: no account, no counters, no crash reports, no updates check.

The program shows its pages from your own PC (`127.0.0.1`, which only your PC can reach) and, apart from what follows, makes no connection to anywhere.

## Online lookups: MusicBrainz, the Cover Art Archive and LRCLIB

**They are off for a new installation until you turn them on.** When upgrading a 0.1.0 library, Shelfworn asks before making any online lookup, even if it was enabled before. Closing without answering leaves lookups off and asks again next time. If you enable them, Shelfworn asks two free services about a disc when it is missing track names, track order, artist, year or front cover — and, when you use the *Classic* skin, for disc artwork ("Medium" images) of the discs you look at (complete discs are not looked up while you use the default *Translucent* skin):

- [MusicBrainz](https://musicbrainz.org) (`musicbrainz.org`): [privacy policy](https://metabrainz.org/privacy).
- The [Cover Art Archive](https://coverartarchive.org) (`coverartarchive.org`, whose pictures are served by `archive.org`): run by the Internet Archive, [privacy policy](https://archive.org/about/terms.php).

What leaves your PC, for one disc at a time (at most one question a second): the tagged artist, the tagged album title and the number of tracks, as the search words, together with the address of your PC and the name of the program that any web request carries (`Shelfworn/<version> ( https://shelfworn.dev )`). If your files carry a MusicBrainz release ID tag (`MUSICBRAINZ_ALBUMID` or `MUSICBRAINZ_RELEASEID`), that ID is looked up on MusicBrainz (to verify it is a CD edition and find its release group) before asking the Cover Art Archive for disc artwork when the *Classic* skin requests it. When the matched edition has no CD disc artwork (or is not a CD edition), Shelfworn asks MusicBrainz for the other editions in that album's release group and checks up to 6 CD editions at the Cover Art Archive, downloading images only for your own collection. Names that come only from folder or file names are never sent: those fields are skipped, and a disc with no tagged album title is not looked up. No file name, folder, file, track list from your disk or anything about you goes. Shelfworn uses an answer only when it is sure which disc it is, never replaces what your files already say, and does not write anything in them. What it learns is kept on your PC, in `found.json`, `covers` and `media` inside `%LOCALAPPDATA%\Shelfworn`, so each disc is asked about once.

Lyrics work the same way, under the same switch, with a third free service:

- [LRCLIB](https://lrclib.net) (`lrclib.net`): a free, open lyrics database, with no account or key. It publishes [its API rules](https://lrclib.net/docs) but no privacy policy, so assume it sees your address and what is asked like any website does.

Shelfworn asks LRCLIB only for a track that has no lyrics in its own file and no `.lrc` beside it, at the moment you play it, and one track at a time (at most 85 questions a minute, and slower when LRCLIB says it is busy). What leaves your PC: the tagged artist, the tagged title, the tagged album (when present in your tags, or filled from a MusicBrainz match) and the length in seconds of that track, together with your address and the same program name as above. Names that come only from file or folder names are never sent, so a track without a tagged title or tagged artist is skipped. No file name, folder or file goes. Lyrics in your files or beside them always win, and are never looked up again. What LRCLIB answers is kept in `lyrics` inside `%LOCALAPPDATA%\Shelfworn`, so a track is asked about once (and, if LRCLIB has nothing, again after a month). Nothing is written in your music folders. Lyrics are other people's work and this is a lookup for your own listening; Shelfworn does not publish or share them.

The three services receive these requests as any website would, and what they do with them is in their policies above.

### Turn them on, or off again

Open *Music folders* (the first time you use Shelfworn it opens by itself, and later it is in the menu) and tick *Add missing names, covers and lyrics from the internet, if you want*. It is a normal checkbox: the keyboard, the mouse and the gamepad can all reach it. It is saved in `%LOCALAPPDATA%\Shelfworn\settings.json` as `"online": true`; untick it and it is `false`, and nothing is asked after that. What was kept stays on your PC until you delete it. When you uninstall Shelfworn interactively, it asks whether to delete its saved library data, including cached covers, disc artwork and lyrics. The default is to keep it; upgrades and silent uninstalls also keep it. Other files and linked folders are left in place.

With it off, the covers and the lyrics that are in your files or next to them keep working as always, and no lyrics are looked for on the internet.

The installer does not ask about this setting. Version 0.1.0 had lookups on by default; after upgrading, the app asks you to choose. Previously saved names, years and covers remain visible even if you choose No.

## The Android app

There is no published version for Android yet; this is what the one in this repository does. What is above holds for it too, with these differences:

- It reads only the folders you choose with Android's own picker, and can only read them. It asks for no permission over the rest of your files. When you take a folder out of the list, it gives its permission back.
- What it knows of your discs is kept in the app's own storage, which other apps cannot read and which is left out of Android's backups. Uninstalling the app deletes it.
- The same three services are asked, only if you turn lookups on, with the same words and the same name of the program. The app itself refuses any other address.
- It opens a link in your browser only when you tap it. *Report a problem* says the version of Android where the PC's says the version of Windows.

## Report a problem

The menu has *Report a problem*. It opens, in your browser, a new GitHub issue with a text already written for you to read, change and send, or not. Nothing leaves until you press the button on GitHub's page, and then GitHub gets what you see there under [its privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement). What is in the text: the version of Shelfworn, the version of Windows, the name of your graphics card, whether it draws light or full, how many discs there are and, if a track did not play, its format and why. No folder, file name, disc or anything that says whose PC it is.

## This site and downloads

[shelfworn.dev](https://shelfworn.dev) uses no cookies and loads nothing from other sites. Downloads are served by GitHub under [its privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

[Code signing policy](code-signing-policy.md)
