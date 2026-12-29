# What Shelfworn does

Everything a person can do with Shelfworn, or notice in it, and where. Each row is one of those, in the words of who uses it, and not a part of the program. It is here so that no version loses one without anybody noticing, and so that whoever tries a version has the whole list. It was read from the code of the 0.5.2 candidate (7a06147e) and not from trying each thing. **New** is what 0.5.1 did not have.

A few rows are things that no version does: they are here because people look for them.

How to read it:

- **Windows** is the installed program, **Portable** is `Shelfworn-Portable.exe`, **Android** is the app on a phone, a tablet or a TV, and **Website** is the demo in the browser.
- *yes*: it is there and works the same way. *different*: it is there in another way, and the cell says how.
- *no, on purpose*: the reason is written in the code or in the docs, or it could not make sense there. *no, missing*: nobody wrote a reason.
- *not settled*: the code alone does not say.
- **Check**: `menu` is `test/menu.test.mjs`. `floor.mjs` is in `tools/`, or where its path says. Those with *(by hand)* are not run by GitHub: a person starts them. *by hand* alone: there is no check. A check of the page also covers the page that Android and the website use, but not those two themselves.

**This list protects what there is.** Whoever adds a function adds its row, and whoever takes one away on purpose takes its row away, in the same pull request. `test/features.test.mjs` keeps it so, and fails both ways: when the code has one of these with no row, and when a row has one that is no longer in the code.

- The keys, of the shelf and of the readers.
- The buttons of the gamepad, of the shelf and of the readers.
- The views, and what the menu and Settings have, by their English names. They go in *italics*.
- The gestures.
- The formats of music, comics and books: those that open, and those that are only shown or named.

It sees that a key or a name is there, and not that it works, nor on which platform. If a key does something else from now on, it does not notice. The rows with none of these are listed at the end: only a person can confirm them. The page comes first, and the test only guards the part of it that can be read with certainty.

## Collect

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Choose the folders of music | The first panel, and later *Music folders* in Settings, General. As *Add music…* when there is none | yes | yes | different: with Android's own window to choose a folder. A device without one, as many TVs, says so and has no other way | no, on purpose: it has only its samples | `library-ui`, `android-device.mjs` |
| Choose the folders of comics and books | *Comics and books folders* in Settings, General. As *Add comics or books…* when there is none | yes | yes | different: with Android's own window | no, on purpose: only its samples | `comics-shelf`, `media.mjs` |
| See which folders have music, and how many discs each has | The first panel shows them; tick yours | yes | yes | no, on purpose: it may only read what is chosen | no, on purpose: only its samples | `library` |
| Look through the drives and folders to find yours | *Browse…*, with the mouse, the keys or a gamepad | yes | yes | no, on purpose: Android's window does it | no, on purpose: only its samples | `browse`, `controller-first.mjs` |
| Write where a folder is, also on another PC of the network | The line under the list | yes | yes | no, on purpose: Android gives no paths | no, on purpose: only its samples | `audit-server` |
| Have several folders, and take one away | The same panels | yes | yes | yes | no, on purpose: only its samples | `library-ui`, `android-qa.mjs` |
| Use one folder for music, comics and books | Choose it once: each thing goes to its shelf. **New** for folders that are added later | yes | yes | yes | no, on purpose: only its samples | `library-ui`, `media.mjs` |
| See the songs and volumes that you added to your folders | Open Shelfworn again, or confirm the folders in their panel. Nothing notices them by itself while it is open | yes | yes | yes | no, on purpose: only its samples | `library`, `comics-shelf` |
| Keep on the shelf the discs of a disk that is not connected | By itself; they play when it is back | yes | yes | yes | no, on purpose: only its samples | `library`, `disk.mjs` (by hand), `android-qa.mjs` |
| Choose again a folder that Android no longer lets be read. **New** | *Choose it again*, in the panel or in the message. Covers, places and use stay | no, on purpose: only Android takes a permission back | no, on purpose: only Android does | yes | no, on purpose: only Android does | `android`, `PermissionTest`, `android-qa.mjs` |
| Keep the folder chosen while Android had closed the app. **New** | By itself | no, on purpose: only Android does that | no, on purpose: only Android does that | yes | no, on purpose: only Android does that | `phone-picker`, `android-device.mjs` |
| Keep what is only in the cloud from being downloaded | By itself; they are named as such | yes | yes | no, on purpose: Android does not say which they are, so reading may bring them down ([android.md](android.md)) | no, on purpose: only its samples | `library` |
| See which files could not be opened, and why. **New**: their names | *Files could not be opened*, with how many, in Settings, General; and the comics panel | yes | yes | yes | no, on purpose: only its samples | `comics-shelf`, `library`, `settings.mjs` |
| Start from the folders of B-Side | By itself, the first time | yes | no, on purpose: a portable takes nothing from the PC | no, on purpose: B-Side is for Windows | no, on purpose: only its samples | `library` |
| Start with an empty shelf | The first panel says what to do, with a mouse, keys, a gamepad or a remote | yes | yes | yes | no, on purpose: never empty | `controller-first.mjs`, `first-matrix.mjs` (by hand) |
| Trust that your files are never changed | Always | yes | yes | yes | no, on purpose: it sees none | `lyrics-online`, `comics-archives` |

## Look

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| See the signature when it opens | By itself, each time | yes | yes | yes | different: its own entrance, with a door to press | `signature.mjs`, `web/tools/smoke.mjs` |
| Skip the signature at once. **New** | A click, a touch, a key or a button of the gamepad | yes | yes | yes | different: a press ends its own entrance | `signature-skip.mjs` |
| See the shelf in six views: Cascade, Wave, Shelf, Arc, Crate and Floor | `1 – 6`, the buttons below, *Views* in the menu, L1/R1 | yes | yes | yes | different: buttons for Crate, Shelf and Floor; the others with keys or the menu | `menu-controller.mjs`, `views-beside.mjs` (by hand) |
| Open in the view that was used last | It always opens in Cascade | no, missing: nothing says so | no, missing: nothing says so | no, missing: nothing says so | no, missing: always Crate | by hand |
| Show music, comics, books or all | The words above the shelf, or the menu | yes | yes | yes | different: only in the menu | `media`, `media.mjs` |
| Go along the shelf | `←` `→`, drag, wheel, D-pad or left stick, the remote | yes | yes | yes | yes | `keyboard-flow.mjs`, `swipe.mjs`, `android-remote.mjs` |
| Throw the shelf with the mouse and let it run. **New** | Drag and let go | yes | yes | not settled: nothing tries a mouse there | yes | `closer.mjs` |
| Throw the shelf with a finger | Swipe; *Drag* in the list of gestures | yes | yes | yes | yes | `touch-gestures`, `fling.mjs` |
| Go both ways over the floor. **New** | Drag any way, wheel, `Shift` + wheel sideways, `↑` `↓`, D-pad | yes | yes | yes | yes | `floor.mjs` |
| Go to the first or the last on the shelf | `Home` `End`, or *First disc* and *Last disc* in the menu | yes | yes | yes | yes | `menu` |
| Take a case or volume out | Click, `Enter`, ✕; *Tap a case or volume*; OK on the remote | yes | yes | yes | yes | `keyboard-flow.mjs`, `android-device.mjs` |
| See the case come out of its place and go back to it. **New** | By itself | yes | yes | yes | yes | by hand |
| Open the case to see its disc and its tracks, and close it | Click the case, click the lid, `Enter`, `Esc` | yes | yes | yes | yes | `try.mjs`, `android.mjs` |
| Turn what is out | Drag, `Shift ← → ↑ ↓`, the arrows alone for a volume, right stick; *Drag close up* | yes | yes | yes | yes | `clearance.mjs`, `comics/walk.mjs` |
| Go back one step | `Esc`, ○, a click outside; *Back* on Android | yes | yes | yes | yes | `keyboard-flow.mjs`, `DeviceTest` |
| Come closer or go farther | `+` `−` `0`, `=`, `Ctrl` + wheel, L3/R3, *Two fingers*, *Size* in Settings | yes | yes | yes | yes | `zoom`, `zoom.mjs`, `closer.mjs` |
| Move the picture when closer | `Ctrl ← → ↑ ↓`, `Ctrl` + drag, middle button, right stick, two fingers | yes | yes | yes | yes | `zoom.mjs`, `keyboard-flow.mjs` |
| Go back to normal size, and then to the disc that plays | Double click or *Tap there twice*, where there is nothing | yes | yes | yes | yes | `touch-gestures` |
| Find the shelf and the case at the size you left them | By itself; closer than normal is not kept | yes | yes | yes | yes | `zoom.mjs` |
| See an album of two discs as one case with both inside | `CD1` and `CD2` are one case with two trays. L2/R2 change disc | yes | yes | yes | no, missing: no sample has two discs | `double`, `double-motion.mjs` |
| Open a box of three discs or more | One disc in the case, and the whole list in columns | yes | yes | yes | no, missing: no sample has them | `discs` |
| See which tracks cannot play, crossed out | Open the case: what cannot play says why | yes | yes | yes | yes | `library`, `trouble.mjs` |
| See only the shelf: the controls leave when nobody uses them | They come back with the mouse or a key; *Tap the bottom edge*, *Tap outside the discs* | yes | yes | yes | yes | `hud`, `controls.mjs` (by hand) |
| Use the full screen | `F`, or *Full screen* in Settings, Appearance | yes | yes | not settled: the app already takes the whole screen, and the code does not say if the row shows | different: where the browser lets it | by hand |
| Go on after the graphics card fails | By itself | yes | yes | yes | yes | `screens.mjs` |
| Be told that opening is slow or failed, and try again | A panel with *Retry* | yes | yes | yes | different: a page without 3D | `start`, `trouble.mjs`, `web/tools/smoke.mjs` |

## Play

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Play a track or a disc | Click it, `Enter`, ✕, OK; *Tap a track or the disc* | yes | yes | yes | yes | `try.mjs`, `android-device.mjs` |
| Choose a track without a mouse | `Tab`, `Shift` + `Tab`, D-pad; *Remote: up and down* | yes | yes | yes | yes | `keyboard-flow.mjs`, `android-remote.mjs` |
| Play and pause | `Space`, □, a tap on the disc, *Play* in the menu | yes | yes | yes | yes | `player-pause`, `menu-controller.mjs` |
| See what is playing, and how far it is | The disc turns with a ring round it, and the menu says the song | yes | yes | yes | yes | `menu`, `double-motion.mjs` |
| Go to the previous or the next track | `,` `.`, L2/R2, *Previous* and *Next* in the menu | yes | yes | yes | yes | `shuffle`, `menu` |
| Go to another moment | The ring of the disc, the line in the menu, `←` `→` with the lid open (5 seconds); *Drag the ring of the open disc* | yes | yes | yes | yes | `scratch.mjs`, `touch-gestures` |
| Turn the disc by hand and hear it | Hold the disc that plays and turn it | yes | yes | different: its own sound engine, with a tick in the hand | no, on purpose: the page says its sound cannot be turned by hand | `scratch.mjs`, `DiscTest` |
| Hear a disc with no silence between its tracks | By itself | yes | yes | yes | no, missing: each track is loaded apart, and no reason is written | `sounds`, `DiscTest` |
| Shuffle this disc or all the music. **New**: all of it starts at once | `X`, or *Shuffle* in the menu | yes | yes | yes | no, missing: its player has no shuffle, and no reason is written | `shuffle`, `shuffle.mjs`, `android-qa.mjs` |
| See the lyrics follow the song | `L`, △, *Lyrics* in the menu | yes | yes | yes | no, missing: its samples bring none, and no reason is written | `lyrics`, `verses`, `lyrics-finger.mjs` |
| Read the lyrics freely | `PgUp` `PgDn`, wheel, D-pad; *Drag the lyrics* | yes | yes | yes | no, missing: it has no lyrics | `lyrics-finger.mjs` |
| Go to a line of the lyrics | `G`, then `↑` `↓` and `Enter`; View on the gamepad; click or tap a line | yes | yes | yes | no, missing: it has no lyrics | `keyboard-flow.mjs`, `verses` |
| Change the volume, or mute it | `↑` `↓`, `M`, wheel with the lid open, the slider and *Mute* in the menu | yes | yes | different: it moves the phone's own volume | yes | `try.mjs`, `android-device.mjs` |
| Keep listening while you do something else | Go to another window, or turn the screen off | yes | yes | different: a service of Android, with its notification | yes | `hidden-page`, `DeviceTest` |
| Play from the lock screen, the headset or the notification | The buttons of the system | no, on purpose: the PC's keys stay with whoever has them | no, on purpose: the same | yes | yes | `DeviceTest`, `android-device.mjs` |
| Use the media keys of the keyboard | `Play/Pause`, `Next track` and `Previous track`, while the window is in front | yes | yes | different: also with the app behind | not settled: it depends on the browser | `android-remote.mjs` |
| Start the music from the notification after closing the app | It has to be opened first | no, on purpose: it has no notification | no, on purpose: it has no notification | no, on purpose: not done yet, as [android.md](android.md) says | no, on purpose: it has no notification | by hand |
| Have the music pause when the headset is unplugged or somebody calls | By itself | no, missing: nothing in the code does it | no, missing: nothing in the code does it | yes | not settled: it depends on the browser | `DeviceTest` |
| Be told that a song failed, and hear the next one | By itself | yes | yes | yes | yes | `trouble.mjs`, `DeviceTest` |
| Play a disc at random, or take a volume | The die on the screen, `R`, or *Anything at random* in the menu, with a gamepad or a remote | yes | yes | yes | different: only `R` or a gamepad; the die is not there, and no reason is written | `shuffle.mjs` |
| Play through AIMP | Only from the source, with `config.json`. No shuffle, ring or turning by hand | no, on purpose: only from the source | no, on purpose: only from the source | no, on purpose: AIMP is for Windows here | no, on purpose: only from the source | `server`, `try.mjs` |
| Listen on a phone to the music of the PC | Only from the source ([telephone.md](telephone.md)) | no, on purpose: telephone.md says so | no, on purpose: the same | no, on purpose: it plays what is on the phone | no, on purpose: only from the source | `server`, `phone.mjs` |
| Find the hidden snake that the sound draws | Press two view keys in turn, four times, with music on | yes | yes | no, on purpose: the page cannot hear Android's sound | yes | `serpent`, `serpent.mjs` (by hand) |

## Read

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Read a comic, a manga or a PDF | Take it out and open it | yes | yes | yes | different: samples of six pages, with *Download* at the end | `comics/walk.mjs`, `reader/check.mjs` |
| Read an EPUB of text | The same: the letters fit the screen | yes | yes | yes | no, missing: its book is made of pictures | `comics-epub`, `android-qa.mjs`, `comics/late.mjs` |
| Turn pages as paper, with its sound | Drag, *Reading: swipe or tap*, wheel, `←` `→`, `↑` `↓` in a comic, `Space` and `Shift` + `Space`, `PgUp` `PgDn` | yes | yes | yes | yes | `reader-hand`, `reader/check.mjs` |
| Turn pages with a gamepad: comics, manga and PDF | D-pad, stick, L1/R1; L2/R2 go fast. **New**: the triggers go at a better pace | yes | yes | not settled: the same page, but nothing tries a gamepad there | yes | `reader/check.mjs` |
| Turn pages with a gamepad: EPUB of text | Nothing answers: no page, no bar and no way to close it | no, missing: the reader of text has no code for it | no, missing: the same | no, missing: the same; a TV remote does work | no, missing: it has no text book | by hand |
| Go quickly through many pages | The slider of the bar, or up and down on the edge of the page | yes | yes | yes | yes | `reader-hand` |
| Bring the bar of what you read | `Enter`, ✕, Options, or a tap in the middle of the page | yes | yes | yes | yes | `reader-hand`, `reader/check.mjs` |
| Go to the first or last page, or chapter | `Home` `End` | yes | yes | yes | yes | `comics/walk.mjs` |
| Close what is read | `Esc`, ○, or *Close* in the bar; *Back* on Android | yes | yes | yes | yes | `comics/walk.mjs`, `android-qa.mjs` |
| Go to a chapter, a link or a note of a book, and come back | *Chapters* in the bar; a link has a way back | yes | yes | yes | no, missing: it has no text book | `comics-epub`, `reader/book-security.mjs` |
| See one or two pages at a time | By itself, by the width of the window | yes | yes | yes | yes | `reader-book` |
| Come closer to a page | `Z`, `+` `=` `−`, `0` for the whole page, double tap, two fingers, `Ctrl` + wheel, □ and R3. Text books have letters instead | yes | yes | yes | yes | `reader-hand`, `reader/check.mjs` |
| Read from right to left, or from left to right | From the file or the folder; else it asks once a series. *Right to left* in the bar | yes | yes | yes | yes | `comics-shelf`, `comics/walk.mjs` |
| Go on reading where you left it | By itself; a finished one opens at the first page | yes | yes | yes | yes | `reader-keep`, `fallen.mjs` |
| Play or pause the music while you read | △, or *Music* in the bar | yes | yes | yes | yes | `comics/walk.mjs` |
| Choose the warm light and the sound of the paper | *Warm light* and *Paper sound*, in the bar and in Settings, Reading | yes | yes | yes | yes | `settings.mjs` |
| Choose how the letters of a book look | *Letter size*, *Font*, *Margins* and *Paper*, in the bar and in Settings, Reading | yes | yes | yes | different: Settings shows them, but its book has no letters to change | `settings.mjs` |
| Change the size of the letters with keys | `+` `=` `−` in a text book. It is not kept: only the panel and Settings keep it | yes | yes | yes | no, missing: it has no text book | by hand |
| Select and copy text of a book | Drag over the words of a text book | yes | yes | not settled: nothing tries it with a finger | no, missing: it has no text book | by hand |
| Reach the bar of what you read, clear of Android's buttons. **New** | By itself | no, on purpose: only Android has them | no, on purpose: only Android has them | yes | no, on purpose: only Android has them | `comics/clear.mjs`, `android-qa.mjs` |
| Be told that a page failed, and have it tried again. **New** for PDF | By itself | yes | yes | yes | yes | `pdf-pages` |

## Search

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Search by writing a name | There is none in any version | no, missing: nothing says so | no, missing: nothing says so | no, missing: nothing says so | no, missing: nothing says so | by hand |
| Sort music | `S`, or *Sort by* in the menu: artist, album, year, last played | yes | yes | yes | yes | `order` |
| Sort comics and books | The same, *Sort by*: series, author, title, year, last read | yes | yes | yes | yes | `order`, `media` |
| Jump to another letter or other years | `PgUp` `PgDn`, or *Group before* and *Next group* in the menu | yes | yes | yes | yes | `order`, `keyboard-flow.mjs` |
| See letters and years over the shelf | `H`, or *Letters, years* in Settings. A click on one goes there | yes | yes | yes | yes | `settings.mjs`, `guides.mjs` (by hand) |
| Find what is playing | `N`, or *Find it* in the menu | yes | yes | yes | yes | `menu` |

## Make it yours

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Change everything in one place, Settings. **New** | The menu, *Settings*. Before, it was all in the menu | yes | yes | yes | yes | `settings`, `settings.mjs` |
| Choose the language | *Language* in Settings, General: English or Español | yes | yes | yes | different: each language has its address, and a button changes it | `words`, `settings.mjs`, `languages.mjs` (by hand) |
| Choose the style of the cases | *Case style*: Translucent or Classic | yes | yes | yes | yes | `skin`, `settings.mjs` |
| See what you use most look more used | *Signs of use* and *Wear*: what is played or read most looks more used | yes | yes | yes | yes | `worn`, `uses` |
| Choose the quality of the picture | *Video quality*: Automatic, Low, Medium, High or Ultra | yes | yes | different: Automatic starts from the light one | yes | `quality`, `video-electron-all.mjs` |
| Fine-tune how sharp the picture is | *Fine-tune video*: *Resolution*, *Smooth edges*, *Glass and reflections* | yes | yes | yes | no, on purpose: away from the PC the page draws lightly | `video`, `video-electron-all.mjs` |
| Fine-tune the shine, the shadows, the detail and the pictures a second | *Disc shine*, *Shadows and haze*, *Cases in full detail*, *Frame limit* | yes | yes | yes | yes | `video`, `video-electron-all.mjs` |
| Hear the cases as you move them | *Sounds as you move* and *Movement sounds volume* | yes | yes | yes | yes | `touches`, `touches.mjs` |
| Move a volume between Comics and Books | *Move to Books* or *Move to Comics* in the menu, with the volume in the hand | yes | yes | yes | different: the menu offers it and it fails, as there is nobody to ask. A fault | `comics-kind` |
| Find what you chose there the next time | By itself: medium, order, size, volume, shuffle, lyrics and all of Settings | yes | yes | yes | yes | `settings.mjs` |
| Support Shelfworn. **New**: it opens Fourthwall | *Support Shelfworn* in Settings, Support | yes | yes | yes | yes | `links` |

## Sources

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Play FLAC, WAV, MP3, AAC, Vorbis and Opus | Put them in a folder: `.flac` `.wav` `.mp3` `.m4a` `.m4b` `.mp4` `.aac` `.ogg` `.oga` `.opus` | yes | yes | yes | no, on purpose: only its samples | `flac`, `ogg`, `formats.mjs` (by hand), `DiscTest` |
| Play Apple Lossless (ALAC) | The same: `.m4a` `.alac` | yes | yes | different: only where the phone can. Many cannot, and the case says so | no, on purpose: only its samples | `alac`, `mp4` |
| Play AIFF | The same: `.aif` `.aiff` `.aifc` | yes | yes | no, on purpose: Android has nothing for it, and the case says so | no, on purpose: only its samples | `library`, `formats.mjs` (by hand) |
| See on the shelf the music that is shown and not played | DSD `.dsf` `.dff`, `.ape`, WavPack `.wv`, `.tak`, `.tta`, `.wma`, Musepack `.mpc`, Matroska `.mka`, `.mp2`, `.ac3`, `.dts`, `.caf`, `.au`, `.w64`, `.shn`, RealAudio `.ra`, protected `.m4p` | yes | yes | yes | no, on purpose: only its samples | `library` |
| See the tracks of a disc that is one file, with its CUE | Both in the folder | yes | yes | yes | no, on purpose: only its samples | `library` |
| See your songs as discs, by their tags or their folders | `Artist/Album`, `Artist/1999 - Album`, `Artist - Album`, `CD1` and `CD2` | yes | yes | yes | no, on purpose: only its samples | `library`, `android` |
| See once a disc that you have in two formats | By itself, with the best copy | yes | yes | yes | no, on purpose: only its samples | `library` |
| See each disc with its cover | `cover`, `folder`, `front` or `album`, or inside the song | yes | yes | yes | no, on purpose: only its samples | `library`, `android` |
| See the disc itself with its own picture | `disc`, `cd`, `cdart`, `media` or `label` | yes | yes | yes | no, on purpose: only its samples | `local-disc-art`, `embedded-disc-art` |
| See the lyrics that you already have | By itself | yes | yes | yes | no, on purpose: only its samples | `lyrics` |
| Get missing names, years, covers and disc pictures from the internet | One switch in *Music folders*, off until it is turned on | yes | yes | yes | no, on purpose: it asks nobody for anything | `online`, `whole-collection`, `LookupTest` |
| Get missing lyrics from the internet | The same switch | yes | yes | yes | no, on purpose: it asks nobody for anything | `lyrics-online` |
| Read CBZ, CBR, CB7, CBT, ZIP, RAR, 7z and folders of pictures | Put them in a folder: `.cbz` `.cbr` `.cb7` `.cbt` `.zip` `.rar` `.7z` | yes | yes | yes | no, on purpose: only its samples | `comics`, `comics-archives` |
| Read PDF. **New**: damaged ones, and those on older phones, open more often | The same: `.pdf` | yes | yes | yes | no, on purpose: only its samples | `comics-pdf`, `pdf-older`, `android` |
| Read EPUB, of text and of pictures | The same: `.epub` | yes | yes | yes | no, on purpose: only its samples | `comics-epub` |
| See each volume with its series, number and author | From `ComicInfo.xml`, from the book, or from the names of file and folder | yes | yes | yes | no, on purpose: only its samples | `comics`, `comics-shelf` |
| Be told of the protected files, Kindle files and a few more that are named and not opened | By itself: any with a password or DRM, and `.mobi` `.azw` `.azw3` `.kfx` `.cba` `.djvu` `.fb2` | yes | yes | yes | no, on purpose: only its samples | `comics-formats`, `comics-shelf` |
| Read very large volumes. **New**: several at once, and one that is too large is said at once | By itself | yes | yes | yes | no, on purpose: only its samples | `comics-unpack` |
| Get the room of the large volumes back when it closes. **New** | By itself, and with the program when it is taken away | yes | yes | different: they stay until others need the room | no, on purpose: it unpacks nothing | `comics-unpack`, `audit-desktop` |

## Install and update

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Get it | `Shelfworn-Setup.exe`, `Shelfworn-Portable.exe` or `Shelfworn-Android.apk` | yes | no, missing: neither the README, the guide nor the website has its link | yes | yes | `web` |
| Install without an administrator | Open the file | yes | no, on purpose: nothing is installed | different: Android asks to allow it | no, on purpose: it is a page | `install.ps1`, `android-device.mjs` |
| Carry it on a USB drive, in one file with its data beside it. **New** | Open it. `Shelfworn-data` appears beside it | no, on purpose: it is the installed one | yes | no, on purpose: Android installs apps | no, on purpose: it is a page | `portable`, `portable.mjs` |
| Open the portable with another drive letter and still find the music it carries. **New** | By itself, with their places and use | no, on purpose: it stays on its PC | yes | no, on purpose: it stays on its phone | no, on purpose: it is a page | `portable`, `portable.mjs` |
| Use the installed one and the portable at the same time. **New** | Open both: they share nothing | yes | yes | no, on purpose: only one kind there | no, on purpose: it is a page | `portable.mjs` |
| Open it from the desktop or from Start | The installer makes them | yes | no, on purpose: it leaves nothing on the PC | different: its icon among the apps, also on a TV | no, on purpose: it is a page | `install.ps1`, `DeviceTest` |
| Take it away and choose what stays | Windows Settings, Apps. It asks, and “No” is the default | yes | different: delete the file and its folder | different: Android takes everything away without asking | no, on purpose: it is a page | `audit-desktop`, `install.ps1` |
| Put a newer one over the old one | Open the new file: what was chosen and found stays | yes | yes | yes | no, on purpose: it is a page | `upgrade.ps1`, `android-device.mjs` |
| Look for a new version. **New** | Settings, Updates; and by itself once a day, which can be turned off | yes | yes | yes | no, on purpose: it is always the last one | `updater`, `updates-page`, `UpdatesTest` |
| Update from inside. **New** | It asks once, and waits for the music or the book to end. *Not now* is kept | yes | different: it changes its own file | different: Android asks to confirm each time | no, on purpose: it is always the last one | `update.mjs`, `android-update.mjs` |
| Be safe from a false update. **New** | By itself | yes | yes | yes | no, on purpose: it has no updates | `updater`, `UpdatesTest` |
| Install it with no warning from Windows | Windows may say “Windows protected your PC” | no, on purpose: the guide says so | no, on purpose: the same | no, on purpose: it is not a Windows file; Android checks its own signature | no, on purpose: it is a page | by hand |
| Be told that the phone needs a newer WebView | A window with the way to update it | no, on purpose: it brings its own browser | no, on purpose: it brings its own browser | yes | different: a flat page without 3D | by hand |

## Control

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Open the menu | *Menu*: `O`, Options, the button on the screen; *Remote: hold OK* | yes | yes | yes | yes | `menu`, `menu.mjs` (by hand) |
| Pull the menu down to close it. **New**: it slides in | On a narrow screen | yes | yes | yes | yes | `pull`, `sliders.mjs` |
| Do everything with a mouse | Click, drag, wheel | yes | yes | not settled: nothing tries a mouse there | different: no die to click | `try.mjs`, `menu.mjs` (by hand) |
| Use the shelf and the menu with a keyboard | The keys of this page | yes | yes | not settled: only the keys of a remote are tried | yes | `keyboard-flow.mjs`, `keys.mjs` (by hand) |
| Use the shelf and the menu with a gamepad | Sony or Xbox: each with its own names | yes | yes | not settled: the same page, but nothing tries it | yes | `controller-flow.mjs`, `controller-electron.mjs`, `controller-input` |
| Do everything with a finger | The gestures of this page | yes | yes | yes | different: no die to tap | `touch-gestures`, `android.mjs` |
| Do everything with the remote of a TV | Arrows, OK, *Back*, hold OK or the menu key, the media keys | no, on purpose: it is for Android TV | no, on purpose: it is for Android TV | yes | no, on purpose: it is for Android TV | `android-remote.mjs`, `DeviceTest` |
| See the list of keys | `?`, or Settings, Controls | yes | yes | different: gestures, and keys when there is a keyboard | different: `?` works, but its button is not on the screen, and no reason is written | `words`, `help-fits.mjs` |
| See the list of gestures | Settings, Controls, on a touch screen | yes | yes | yes | yes | `settings.mjs` |
| Learn it with a guide of four steps | By itself the first time; *Interactive guide* in Settings, Controls | yes | yes | yes | no, on purpose: the guide is the program's | `tutorial`, `menu-controller.mjs` |
| Open it twice and still have one window | Opening it again brings the one that is open | yes | yes | yes | no, on purpose: it is a page | by hand |
| Quit from inside | *Quit Shelfworn* in the menu | yes | yes | no, on purpose: Back leaves, and the music goes on | no, on purpose: it is a page | `menu` |
| Be told what failed, until you close the message | ✕ or `Esc` | yes | yes | yes | yes | `notices`, `trouble.mjs` |
| Have it back by itself after it falls | By itself; after three times in five minutes, it asks | yes | yes | yes | no, on purpose: the browser does it | `fallen`, `fallen.mjs` |
| Go to its page, its privacy text and the video it follows | *GitHub*, *Privacy*, *The idea and the composition follow a video by yi.xiang*, support and the report. Nothing else opens outside | yes | yes | yes | yes | `links`, `LinksTest` |
| See which version it is | *Shelfworn* in Settings, About | yes | yes | yes | different: on its download page | `desktop-version`, `report` |
| Report a problem | *Report a problem* in Settings, About: it opens a page to read before sending | yes | yes | yes | different: a link in its support page | `report` |
| See the licences of what it is made with | [licences.md](licences.md), and *Licences* in About | different: files beside the program | different: files beside the program | yes | different: `credits.txt` | `packaging`, `android`, `web` |
| Keep the data in another folder | `SHELFWORN_DATA`, before opening it | yes | yes | no, on purpose: Android decides where | no, on purpose: it is a page | `portable` |

## Accessibility

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Have less movement | Turn animations off in the system | yes | yes | yes | yes | `double-motion.mjs`, `signature.mjs`, `web/tools/smoke.mjs` |
| Hear the names of things with a screen reader | The buttons, the case in front and the messages have them, in both languages | yes | yes | yes | yes | `languages.mjs` (by hand) |
| Count on it with Narrator, NVDA or TalkBack | Narrator, NVDA or TalkBack | not settled: nothing says anybody did | not settled: nothing says anybody did | not settled: nothing says anybody did | not settled: nothing says anybody did | by hand |
| Read the letters over any cover | By itself | yes | yes | yes | yes | `contrast.mjs`, `legible.mjs` (by hand) |
| Read with a font made to be easy to read | *Font*, Atkinson, in text books | yes | yes | yes | no, missing: it has no text book | `settings.mjs` |
| Use the high contrast of the system | Turn it on in the system | no, missing: the styles do not look at it | no, missing: the same | no, missing: the same | no, missing: the same | by hand |
| Make the letters of the menus larger | There is no setting; only the cases and the books grow | no, missing: nothing says so | no, missing: nothing says so | not settled: the code does not say if Android's own letter size reaches it | different: the zoom of the browser | by hand |

## Only on the website

| Function | How to use it | Windows | Portable | Android | Website | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Try a shelf without installing | 15 discs and 4 volumes that are free to share, and one disc more that says thank you | no, on purpose: they show your own | no, on purpose: they show your own | no, on purpose: they show your own | yes | `web`, `web/tools/check.mjs` (by hand) |
| Enter with sound or without it | The door | no, on purpose: it is of the website | no, on purpose: it is of the website | no, on purpose: it is of the website | yes | `web/tools/smoke.mjs` |
| See how to support it and download it, in cases | The words above, or `#support` and `#download` | no, on purpose: it is of the website | no, on purpose: it is of the website | no, on purpose: it is of the website | yes | `web`, `web/tools/flow.mjs` (by hand) |
| Hear every track as loud as the others | By itself | no, missing: no reason is written | no, missing: no reason is written | no, missing: no reason is written | yes | `web` |
| See the licence of the disc that is open | The line under it | no, on purpose: they show your own | no, on purpose: they show your own | no, on purpose: they show your own | yes | `web` |
| Share the page | The button on the support page | no, on purpose: it is of the website | no, on purpose: it is of the website | no, on purpose: it is of the website | yes | `web` |
| See it without 3D, or without JavaScript | A flat list, with its music; without JavaScript, only the text | no, on purpose: the shelf is 3D | no, on purpose: the shelf is 3D | no, on purpose: the shelf is 3D | yes | `web/tools/smoke.mjs` |
| Use it with no cookies and nothing asked outside | By itself | different: it looks for a new version once a day, and looks things up only when that is turned on | different: the same | different: the same | yes | `web/tools/smoke.mjs`, `privacy-provenance` |

## How many

169 functions, 24 of them new or changed since 0.5.1.

| | Windows | Portable | Android | Website |
| --- | --- | --- | --- | --- |
| yes | 141 | 137 | 118 | 73 |
| different | 2 | 4 | 15 | 19 |
| no, on purpose | 18 | 19 | 22 | 58 |
| no, missing | 7 | 8 | 5 | 16 |
| not settled | 1 | 1 | 9 | 3 |

## Missing, with no reason written

- **Open in the view that was used last**: everywhere.
- **See an album of two discs as one case with both inside**: Website.
- **Open a box of three discs or more**: Website.
- **Hear a disc with no silence between its tracks**: Website.
- **Shuffle this disc or all the music**: Website.
- **See the lyrics follow the song**: Website.
- **Read the lyrics freely**: Website.
- **Go to a line of the lyrics**: Website.
- **Have the music pause when the headset is unplugged or somebody calls**: Windows, Portable.
- **Read an EPUB of text**: Website.
- **Turn pages with a gamepad: EPUB of text**: everywhere.
- **Go to a chapter, a link or a note of a book, and come back**: Website.
- **Change the size of the letters with keys**: Website.
- **Select and copy text of a book**: Website.
- **Search by writing a name**: everywhere.
- **Get it**: Portable.
- **Read with a font made to be easy to read**: Website.
- **Use the high contrast of the system**: everywhere.
- **Make the letters of the menus larger**: Windows, Portable.
- **Hear every track as loud as the others**: Windows, Portable, Android.

## With no check

These have none, or only one that a person starts:

- Open in the view that was used last.
- See the case come out of its place and go back to it.
- Use the full screen.
- Start the music from the notification after closing the app.
- Turn pages with a gamepad: EPUB of text.
- Change the size of the letters with keys.
- Select and copy text of a book.
- Search by writing a name.
- Install it with no warning from Windows.
- Be told that the phone needs a newer WebView.
- Open it twice and still have one window.
- Hear the names of things with a screen reader.
- Count on it with Narrator, NVDA or TalkBack.
- Use the high contrast of the system.
- Make the letters of the menus larger.

On the website GitHub checks that it opens, in both languages, on a computer and on a phone, and the page without 3D. Its music, its volumes, its menu and its support and download pages have only checks that a person starts. On Android nothing checks a mouse, a keyboard or a gamepad.

## Only a person can confirm

`test/features.test.mjs` reads nothing in these rows. If one of these goes away, only a person or its own check notices.

- See which folders have music, and how many discs each has.
- Write where a folder is, also on another PC of the network.
- Have several folders, and take one away.
- Use one folder for music, comics and books.
- See the songs and volumes that you added to your folders.
- Keep on the shelf the discs of a disk that is not connected.
- Keep the folder chosen while Android had closed the app.
- Keep what is only in the cloud from being downloaded.
- Start from the folders of B-Side.
- Start with an empty shelf.
- Trust that your files are never changed.
- See the signature when it opens.
- Skip the signature at once.
- Open in the view that was used last.
- Show music, comics, books or all.
- Throw the shelf with the mouse and let it run.
- See the case come out of its place and go back to it.
- Find the shelf and the case at the size you left them.
- Open a box of three discs or more.
- See which tracks cannot play, crossed out.
- Go on after the graphics card fails.
- See what is playing, and how far it is.
- Turn the disc by hand and hear it.
- Hear a disc with no silence between its tracks.
- Keep listening while you do something else.
- Play from the lock screen, the headset or the notification.
- Start the music from the notification after closing the app.
- Have the music pause when the headset is unplugged or somebody calls.
- Be told that a song failed, and hear the next one.
- Play through AIMP.
- Listen on a phone to the music of the PC.
- Find the hidden snake that the sound draws.
- Read a comic, a manga or a PDF.
- Read an EPUB of text.
- Turn pages with a gamepad: EPUB of text.
- Go quickly through many pages.
- See one or two pages at a time.
- Go on reading where you left it.
- Select and copy text of a book.
- Reach the bar of what you read, clear of Android's buttons.
- Be told that a page failed, and have it tried again.
- Search by writing a name.
- Find what you chose there the next time.
- See the tracks of a disc that is one file, with its CUE.
- See your songs as discs, by their tags or their folders.
- See once a disc that you have in two formats.
- See each disc with its cover.
- See the disc itself with its own picture.
- See the lyrics that you already have.
- Get missing lyrics from the internet.
- See each volume with its series, number and author.
- Read very large volumes.
- Get the room of the large volumes back when it closes.
- Get it.
- Install without an administrator.
- Carry it on a USB drive, in one file with its data beside it.
- Open the portable with another drive letter and still find the music it carries.
- Use the installed one and the portable at the same time.
- Open it from the desktop or from Start.
- Take it away and choose what stays.
- Put a newer one over the old one.
- Look for a new version.
- Be safe from a false update.
- Install it with no warning from Windows.
- Be told that the phone needs a newer WebView.
- Pull the menu down to close it.
- Do everything with a mouse.
- Use the shelf and the menu with a keyboard.
- Use the shelf and the menu with a gamepad.
- Do everything with a finger.
- See the list of gestures.
- Open it twice and still have one window.
- Have it back by itself after it falls.
- Keep the data in another folder.
- Have less movement.
- Hear the names of things with a screen reader.
- Count on it with Narrator, NVDA or TalkBack.
- Read the letters over any cover.
- Use the high contrast of the system.
- Make the letters of the menus larger.
- Try a shelf without installing.
- Enter with sound or without it.
- See how to support it and download it, in cases.
- Hear every track as loud as the others.
- See the licence of the disc that is open.
- Share the page.
- See it without 3D, or without JavaScript.
- Use it with no cookies and nothing asked outside.

## Docs that do not match

- The guide says that everything can be done with a gamepad, the README says that everything works with one, and the help says that it turns pages. In an EPUB of text it does nothing. `docs/reader.md` says the same of every reader.
- The README, the guide and the website offer the installer and the Android app, and not the portable. The guide names it only to say where its data is.
- The release notes that the README links are those of 0.5.1. There are none for 0.5.2 in `docs/releases/`, and `package.json` still says 0.5.1.
- Nothing says that letters made larger with `+` in a text book are not kept.
- The guide's table of keys lacks `Z`, `=`, the media keys, and the keys of the readers and of a volume in the hand. Its table of the gamepad lacks the readers.
- The guide's list of formats that are shown and not played lacks Matroska, MP2, AC3, DTS, CAF, AU, W64, SHN and RealAudio.
- No page says that there is no search by name, that it always opens in Cascade, or that music added while it is open is seen the next time.
- `docs/comics-files.md` gives a RAR or a 7z as an example of a format that does not open. Both open.
- `docs/video.md` says *Antialiasing* and *Frame cap*. The program says *Smooth edges* and *Frame limit*.
- `docs/reader.md` has a broken sign in "0.1?1.3%".
- The first comment of `src/reader/text-reader.js` says that it reads MOBI, AZW3 and FB2. It gets only EPUB.
- The website's list of gestures and keys is the program's, so what the website lacks is named there too: the lyrics, shuffle and going to a lyric line.
