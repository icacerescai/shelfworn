# Privacy

This describes Shelfworn 0.5.4 and shelfworn.dev as they are on [NEED: the day it goes out].

Shelfworn plays and opens the music, comic and book files on your PC. It does not change or upload them, and there is no account. It sends anonymous [telemetry](#telemetry) unless you turn it off, and in some places it starts off. The website counts visits and a short list of things done on it, [described below](#what-the-site-counts). Once a day at most, Shelfworn asks GitHub whether there is a newer version, and [that can be turned off](#new-versions).

On a PC, what it knows of your collection is kept in one folder, called *Shelfworn's folder* from here on. For the installed Shelfworn it is `%LOCALAPPDATA%\Shelfworn`. For the portable, `Shelfworn-Portable.exe`, it is `Shelfworn-data`, beside that file: if it is on a USB stick, it goes with the stick. The two share nothing.

What you play and read is counted on your device, and the count is sent nowhere. The [telemetry](#telemetry) is kept apart from it. For each of the 500 discs, comics and books you used last, it keeps when you last used it, how many seconds you listened and how many pages you read. Each one is written down under a code, not its name. The count is kept in the app's own storage (on a PC, inside Shelfworn's folder). It is used to draw the wear of the shelf and to sort it, and Shelfworn keeps counting when the wear is turned off.

So that you can go on with what you used last, Shelfworn also keeps which disc, comic or book it was and when, under codes, not names. Of a disc it keeps the song and the second too; the page of a comic or a book is kept with those of all the others you began. It is one record, kept in the app's own storage (on a PC, inside Shelfworn's folder), and sent nowhere. The × in the bar that offers to go on deletes it, and so does a disc that plays to its end.

To delete the count, open *Settings*, then *General*, and press *Delete listening and reading history*. It asks once. The wear goes at once, and sorting by use starts again from zero. The record of what you used last goes too. Your files, your collection and the pages where you left off in your books and comics stay. The moment you deleted it is kept until a later start of Shelfworn finds nothing older, so that an old count cannot come back. What you play and read from then on is counted again.

The finished pictures of up to 24 discs, the ones you see as the app opens, are kept in the app's own storage (on a PC, inside Shelfworn's folder), so that they are there at once the next day. They are made again from your covers each time, and those of discs that are no longer seen first are deleted. On a phone, a small picture of each disc is kept there too, up to 2,000 of them.

Other small pictures are kept there too, on a PC and on a phone: of some of the covers of your music, comics and books, to show them while the shelf opens, and of the covers and pages of your comics and books.

All these pictures are deleted after what they show leaves your collection, at the latest the next time Shelfworn opens. That is so too for those of discs when you take out all your music and keep comics or books. Music that cannot be reached for now, on a drive that is not connected for example, has not left your collection, and the pictures of its discs stay. Some stay longer. Those of discs stay if you have taken out all your music but a folder of music still on your list cannot be reached, until it can. Those of comics and books stay while one of their folders cannot be reached. Those shown while the shelf opens stay if nothing that is left has a cover.

Some comics are packed in a way that no page can be read without the ones before it. When you read a large one, its pages are unpacked once into `%TEMP%\shelfworn-volume-cache`, up to 512 MiB in all, or more for a moment while you change from one to another. The portable does this too, on the PC where you read and not beside itself. They are deleted when Shelfworn closes. If it could not close as it should, because the PC was turned off for example, they are deleted the next time Shelfworn, installed or portable, opens on that PC. Uninstalling deletes them too, without asking. Up to version 0.5.1 they stayed after closing: installing a later version deletes those.

The program shows its pages from your own PC (`127.0.0.1`, which only your PC can reach) and, apart from what follows, makes no connection to anywhere.

## Telemetry

From version 0.5.4, Shelfworn sends a few facts about how it is used. They tell us how many people use it, which parts they use and what fails.

It is on from the start, also when you update, except in the places named below. To turn it off or on, open *Settings*, then *About*, and press *Telemetry*. *See what is sent*, there, shows the last facts as they were sent. Turning it off deletes what Shelfworn kept on your device to count, and only your choice stays.

In Europe, Canada, South Korea and China it is off until you turn it on. There, Shelfworn asks you once, with a box on the first screen, or in the menu if you already had it. The box is not ticked, and if you leave it so, telemetry stays off. To know whether you are there, Shelfworn looks at the time zone and the region set on your device. It does not send them. If it cannot tell, telemetry is off and it asks you too. What you choose counts more than where you are.

- **Each week:** that it was used, and on roughly how many days; whether you opened music, comics or books; which views and features you used; whether you finished a disc, a comic or a book; whether you used a mouse, a keyboard, touch or a controller; whether you changed the theme, the language or the online lookups; roughly how long the shelf took to appear, and the picture quality.
- **Once:** whether the first thing you opened was a song, a comic or a book, and roughly how long it took.
- **When something fails:** a code from a fixed list and, when it is known, the kind of file.

With each one go the version of Shelfworn, whether it is installed, portable or on Android, the version of Windows or Android, and roughly how long ago you began. They do not include titles, artists, file or folder names, searches, lyrics or what is in your collection.

What we keep is anonymous. It has no number for you or your device and no address, and each fact is stored on its own. The only date it has is the week. We cannot tell which ones are yours, so we cannot find or delete them one by one.

They travel to our own server through Cloudflare. Both see your internet address, as with any connection. Our server uses it for a moment to stop abuse and does not store it. Cloudflare follows [its privacy policy](https://www.cloudflare.com/privacypolicy/). They are deleted after 13 months, and backups can hold them a few weeks more.

They leave about a minute after the shelf appears. With no connection they wait for another day, four weeks at most.

Isaias Cáceres is responsible for this. Contact: [hello@shelfworn.dev](mailto:hello@shelfworn.dev)

## New versions

**It is on until you turn it off.** The first time you open Shelfworn each day, it asks GitHub for one small file that says which version is the latest. It is the same file for everybody. If there is no newer version, no connection or no answer, it says nothing. Opened again the same day, it does not ask.

What GitHub sees is what any website sees: the address of your PC, the time, the name `Shelfworn` and, on Windows, the language of the program. Your version, Windows, collection and folders are not in the request, and neither is a number or a cookie that could tell you apart from others. This request does not go to the people who make Shelfworn. GitHub handles the request under [its privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

If there is a newer version, Shelfworn asks you once whether to update. Only if you say yes does it download it, from the GitHub release. That adds one to the number of downloads GitHub shows to everybody, as a download from the website does, and which version you download is seen by GitHub. If you say *Not now*, it does not ask again about that version.

To turn it off, open the menu, then *Settings*, then *Updates*, and press *Look for new versions once a day*. After that nothing is asked unless you press *Look for a new version* there. The day it last asked, the version you did not want, the list of the latest version it has seen and whether it is off are kept on your PC, in `window\update.json` inside Shelfworn's folder.

## Online lookups: MusicBrainz, the Cover Art Archive and LRCLIB

**They are off for a new installation until you turn them on.** When upgrading a 0.1.0 library, Shelfworn asks before making any online lookup, even if it was enabled before. Closing without answering leaves lookups off and asks again next time. If you enable them, Shelfworn goes through your whole collection by itself, whichever skin you use, and through each disc you add later. It asks two free services about every disc: for its track names, track order, artist, year and front cover when any is missing, and for the artwork printed on the disc itself ("Medium" images), each disc of a double included:

- [MusicBrainz](https://musicbrainz.org) (`musicbrainz.org`): [privacy policy](https://metabrainz.org/privacy).
- The [Cover Art Archive](https://coverartarchive.org) (`coverartarchive.org`, whose pictures are served by `archive.org`): run by the Internet Archive, [privacy policy](https://archive.org/about/terms.php).

What leaves your PC, for one disc at a time (at most one question a second to each service): the tagged artist, the tagged album title and the number of tracks, as the search words, together with the address of your PC and the name of the program that any web request carries (`Shelfworn/<version> ( https://shelfworn.dev )`). If your files carry a MusicBrainz release ID tag (`MUSICBRAINZ_ALBUMID` or `MUSICBRAINZ_RELEASEID`), that ID is looked up on MusicBrainz (to verify it is a CD edition and find its release group) before asking the Cover Art Archive for disc artwork. When the matched edition has no CD disc artwork (or is not a CD edition), Shelfworn asks MusicBrainz for the other editions in that album's release group and checks up to 6 CD editions at the Cover Art Archive, downloading images only for your own collection. Names that come only from folder or file names are never sent: those fields are skipped, and a disc with no tagged album title is not looked up. No file name, folder, file, track list from your disk or anything about you goes. Shelfworn uses an answer only when it is sure which disc it is, never replaces what your files already say, and does not write anything in them. What it learns is kept in `found.json`, `covers` and `media` inside Shelfworn's folder, so what was found is never asked again. What was not found is asked again after a month. A request that fails is tried again later, after a wait that grows from half a minute to half an hour, and with no connection it goes on when there is one.

Lyrics work the same way, under the same switch, with a third free service:

- [LRCLIB](https://lrclib.net) (`lrclib.net`): a free, open lyrics database, with no account or key. It publishes [its API rules](https://lrclib.net/docs) but no privacy policy, so assume it sees your address and what is asked like any website does.

Shelfworn asks LRCLIB about every track of your collection that has no lyrics in its own file and no `.lrc` beside it, without waiting for you to play it: the one you play goes first. It asks one track at a time (at most 85 questions a minute, and slower when LRCLIB says it is busy). What leaves your PC: the tagged artist, the tagged title, the tagged album (when present in your tags, or filled from a MusicBrainz match) and the length in seconds of that track, together with your address and the same program name as above. When the lyrics it has for that album come without times, it is asked once more, by the artist and the title alone, whether another copy of the same recording has them. Names that come only from file or folder names are never sent, so a track without a tagged title or tagged artist is skipped. No file name, folder or file goes. Lyrics in your files or beside them always win, and are never looked up again. What LRCLIB answers is kept in `lyrics` inside Shelfworn's folder, so a track is asked about once (and, if LRCLIB has nothing, again after a month). Nothing is written in your music folders. Lyrics are other people's work and this is a lookup for your own listening; Shelfworn does not publish or share them.

These three services receive these requests as any website would, and what they do with them is in their policies above.

### Turn them on, or off again

Open *Where is your collection?* (the first time you use Shelfworn it opens by itself, and later it is in *Settings*, in *General*) and tick *Look up what is missing on the internet*. The first time it is there once you have chosen a folder. It is a normal checkbox: the keyboard, the mouse and the gamepad can all reach it. It is saved in `settings.json` inside Shelfworn's folder as `"online": true`; untick it and it is `false`, and nothing is asked after that. While the panel is open it says what is left to look up, whether it is waiting for a connection, and when all is done. What was kept stays there until you delete it. When you uninstall Shelfworn interactively, it asks whether to delete its saved library data, including cached covers, disc artwork and lyrics. The default is to keep it; upgrades and silent uninstalls also keep it. Other files and linked folders are left in place. The portable has nothing to uninstall: close it and delete `Shelfworn-data`, and what it knew is gone.

With it off, the covers and the lyrics that are in your files or next to them keep working as always, and no lyrics are looked for on the internet.

The installer does not ask about this setting. Version 0.1.0 had lookups on by default; after upgrading, the app asks you to choose. Previously saved names, years and covers remain visible even if you choose No.

## The Android app

What is above holds for the app for Android too, with these differences:

- It reads only the folders you choose with Android's own picker, and can only read them. It asks for no permission over the rest of your files. When you take a folder out of the list, it gives its permission back once neither your music nor your comics and books use it.
- What it knows of your discs is kept in the app's own storage, which other apps cannot read and which is left out of Android's backups. Uninstalling the app deletes it.
- The unpacked pages of large comics are kept in the app's own storage too, up to 512 MiB in all. Android closes an app when it wants, so they stay for the next time you read, until those of other comics take their place. Uninstalling the app, or clearing its storage in Android's settings, deletes them.
- The same three services are asked, only if you turn lookups on, with the same words and the same name of the program. For those lookups the app refuses any other address.
- Telemetry works in the same way, with the same switch. It goes to one address, and the app adds neither the model of the phone nor anything else to it.
- New versions are looked for in the same way, with the same switch. Android asks you to confirm each update, and once whether Shelfworn may install it.
- It asks Android to say when there is a connection (the permission `ACCESS_NETWORK_STATE`, which Android grants without a question), only to go on with the lookups. Which network it is goes nowhere.
- On Android 10 and later, choosing Do Not Disturb asks for Android's notification policy access. Shelfworn uses it only for its own temporary rule while you listen or read; the choice stays on the device and no notification content is read or sent. It also receives Android's boot and app-update broadcasts to clear a rule left on after an interruption.
- They use mobile data too, when that is the connection there is.
- It opens a link in your browser only when you tap it. *Report a problem* says the version of Android where the PC's says the version of Windows.

## Report a problem

*Settings* has *Report a problem*, in *About*. It opens, in your browser, a new GitHub issue with a text already written for you to read, change and send, or not. Nothing leaves until you press the button on GitHub's page, and then GitHub gets what you see there under [its privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement). What is in the text: the version of Shelfworn, the version of Windows, the name of your graphics card, whether it draws light or full, how many discs there are and, if a track did not play, its format and why. No folder, file name, disc or anything that says whose PC it is.

## Your own shelf on the site

At `shelfworn.dev/mine/` you can open a folder of your own in the browser. The page reads the files there, on your device. It does not write in the folder, and it does not send the files, their names or their titles to shelfworn.dev or to any other site. The online lookups above are not made there. The site sees what any website sees when a page is opened: your address, the time, and which of the site's own files were asked for. It also [counts a few things](#what-the-site-counts), none of them a file, a name or a title.

What the page knows of your shelf is kept in that browser: the names of the folders, and in Chrome and Edge the means to ask for them again; the names, places and tags of your files; covers and the finished pictures of discs; where you left each volume, with small pictures of its pages; where you left the music: the disc, the song and the second; when you last used each disc and volume, and how much; your settings; and the unpacked pages of large comics, up to 512 MiB in all. *Delete listening and reading history*, in *Settings*, in *General*, deletes only when and how much you used each one, and where you left the music. *Forget this shelf*, in *Settings*, in *About*, deletes all of it but the language and your choice about counting. Clearing the site's data in the browser deletes it too. None of these touches your files.

## This site and downloads

[shelfworn.dev](https://shelfworn.dev) uses no cookies and loads nothing from other sites. The shelf you can try there keeps your choices in your browser, and which of its samples you used, when and how much, where you left each one, and small pictures of their covers and pages. None of that record is sent. Clearing the site's data in the browser deletes it. Downloads are served by GitHub under [its privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

## What the site counts

In Europe, Canada, South Korea and China, and where the browser gives no time zone or only UTC, nothing is counted unless you turn it on. Elsewhere it is on until you turn it off, unless your browser asks not to be followed. The switch is on [shelfworn.dev/privacy](https://shelfworn.dev/privacy/), and what you choose there wins over where you are. The site tells where you are by your browser's time zone and the region of its language, without asking anybody or looking at your address. While counting is off, the counting script is not loaded and nothing is sent. Your choice is kept in that browser.

To know what works and what does not, shelfworn.dev counts:

- that the front page was seen, the pink button pressed or the opening skipped, how long the shelf took (in ranges), and whether the 3D shelf could not start and why;
- which kind of thing is opened first and after (disc, comic, book or PDF), that a song started, and that a page was turned (once for each book);
- the view chosen, light or dark, and the language;
- that *Use my folder* was pressed, and whether a folder was chosen, cancelled or failed, or had nothing the shelf can open; which kinds it has and how many of each, in ranges (1 to 10, 11 to 100, 101 to 1000, more);
- downloads, by system; that Support was seen and its button to give was pressed; links to GitHub and Discord;
- how long the shelf was used, in ranges; the version of the site; and, when you come from a link with a mark in it (`utm`), that mark. The mark is then taken out of the address.

It never counts the name of a file, disc, book or folder, a title, or anything you type.

The counter is [Umami](https://umami.is), installed on our own server. It uses no cookies and keeps no identifier on your device. To tell one visit from another it works out a code from your address and your browser. The code changes every month, and your address is not stored. It stores your country, and your browser, system, type of device, screen size, language and the page you came from. It is deleted after 13 months; backup copies may hold it for one month more. The site goes through Cloudflare, which does see your address.

If your browser sends *Do Not Track* or *Global Privacy Control*, counting starts off, wherever you are. What you choose with the switch wins over that too, on or off. If the counter does not answer, the site works the same.

[Code signing policy](code-signing-policy.md)
