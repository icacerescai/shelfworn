# Shelfworn on Android

The same page, on a telephone: a small native app shows `src/` in the WebView that Android already has, lets it read the folders the person chose, and makes the sound. There is no Node and no server in it.

## Do Not Disturb while listening or reading

The control is offered from Android 10 (API 29), when an automatic rule gained its own `ZenPolicy` and could be activated with `setAutomaticZenRuleState`. Android 8 and 9 have automatic rules but not a policy of their own, so the control is absent there. On Android 15 and later an app targeting API 35 or later cannot change the global interruption filter directly: Android makes an app-owned rule instead. Newer Android also lets a person change or turn off rules in system settings. Calls and alarms are left unspecified in Shelfworn's policy so the person's own policy applies; system-critical and explicitly exempted notifications can still interrupt. See [automatic rules](https://developer.android.com/reference/android/app/AutomaticZenRule), [notification policy](https://developer.android.com/reference/android/service/notification/ZenPolicy.Builder), and [Android 15 changes](https://developer.android.com/about/versions/15/behavior-changes-15#DND).

After an unexpected process death, a restarted playback service clears the app's rule; an inexact alarm is a fallback. Android may deliver that alarm up to an hour after its trigger, or later with battery restrictions. Force-stop cancels the alarm on Android 15 and later, so the rule is cleared when the person starts Shelfworn again. See [alarm timing](https://developer.android.com/develop/background-work/services/alarms) and [force-stop](https://developer.android.com/about/versions/15/behavior-changes-all#stopped-state).

Windows can detect a focus session, but starting one through its official API requires a limited-access token and a session does not necessarily turn on Do Not Disturb. A web page can post its own notifications but has no equivalent control over the device's other notifications. Neither shows the control. See [Windows focus sessions](https://learn.microsoft.com/en-us/windows/apps/windows-app-sdk/applifecycle/focus-session), [their limited-access start API](https://learn.microsoft.com/en-us/uwp/api/windows.ui.shell.focussessionmanager.trystartfocussession), and the [web Notifications API](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API).

With the control off, playback is unchanged: Media3 manages audio focus. A transient loss pauses playback and it resumes when focus returns; Android can instead lower music for a request that permits ducking. The existing device test covers transient and permanent focus loss, not a notification's actual sound level. See [Android's audio focus guidance](https://developer.android.com/media/optimize/audio-focus).

## Why this way

Three ways were compared in December 2026.

| | A native shell and a WebView | Capacitor | Node inside the app |
| --- | --- | --- | --- |
| Uses `src/` | yes | yes | yes |
| Uses `server/library/` | yes, unchanged: 82 KB in a worker, with stand-ins for six modules of Node | the same | in part: what opens folders cannot work |
| Reads a folder chosen with the system's picker | yes, through a bridge | yes, through a plugin that would have to be written | no: the picker gives a `content://` address and not a path, and `node:fs` only opens paths. It would need the permission for all files |
| Plays with the screen off | yes: Media3 in a service | through a plugin that would have to be written | the same |
| What it adds | AndroidX and Media3 | those, and Capacitor with its plugins | a library of 52 to 54 MB of downloads, still on Node 18 (its last version is of October 2024); Shelfworn needs Node 24, and `sharp` has no build for Android |

**The first one was chosen.** Everything hard on a telephone (folders, sound, the media notification) is native in the three, so Capacitor would add a layer and take no work away. Node cannot reach the music without a permission the app must not ask for.

What was run to be sure: `server/library/library.mjs`, bundled as it is over the stand-ins of `android/web/node/`, reads 2000 made-up albums and gives the same discs as over Node, asking for about two things of each file. `test/android.test.mjs` keeps it so.

**The sound is native, and not Web Audio as on the PC.** A page can be put to sleep when nobody sees it; a media service is not, and the notification, the headset, calls and other apps' sound come with it. The page already talks to a player it does not make itself (AIMP), so this is one more. What is lost at first: Serpent, which needs to hear the sound inside the page, and the formats Android has no decoder for.

## Who does what

- `android/web/`: the JavaScript half. `build.mjs` makes the page out of `src/`, with a few modules changed for its own, as `web/build.mjs` does. A worker runs `server/library/` and answers what the PC's server answers under `/api/`.
- `android/app/`: the native half, in Kotlin. It knows nothing of discs. It serves the files of the page, reads folders, plays a list of songs, and says what the system says.

## The bridge

The types are in [`android/web/bridge.d.ts`](../android/web/bridge.d.ts), and are what counts. The page is at `https://appassets.androidplatform.net/`, a name that Google keeps for this and that leads nowhere. Every request of the WebView is answered by the app itself, in `shouldInterceptRequest`: nothing it asks for goes to the network.

### Paths

The page never sees a `content://` address. A folder that was chosen has a path that a person can read, such as `/Internal storage/Music` or `/SD card/Discs`: the storage's name and the way to the folder. Android keeps which address each one is. What is inside goes by its name: `/Internal storage/Music/Artist/Album/01.flac`. Two folders that would have the same path are told apart with ` (2)`. The same folder chosen again keeps its path.

A path outside the folders chosen, or with `..`, is `closed`.

### Files: `GET`, from the page and its workers

| Address | Answer |
| --- | --- |
| `/native/list?path=` | `{ entries: [{ name, dir, size, mtime }] }`, one folder, in one query |
| `/native/stat?path=` | `{ dir, size, mtime }` |
| `/native/file?path=&from=&length=` | the bytes, 2 MiB at most in one answer, since the app holds each whole, and fewer at the end of the file, and how long the whole file is in `x-size`. `Range` is not used |
| `/native/ask?url=&accept=` | a lookup on the internet, below |
| anything else | a file of the page, from the APK; or 404 |

What goes wrong has a status and a body of `{ "error": … }`:

| `error` | Status | When |
| --- | --- | --- |
| `gone` | 404 | there is no such file |
| `closed` | 403 | Android does not let it be read, or it is outside the folders chosen |
| `away` | 503 | its storage is not there: an SD card that was taken out. Of a lookup, nobody could be reached |
| `slow` | 504 | only of a lookup: the service was reached, and its answer did not come whole |
| `bad` | 400 | the request makes no sense |
| `full` | 503 | there is no memory for that answer now |
| `failed` | 500 | anything else |

`/native/ask` is only used when the person turned lookups on, by the same code as on the PC. The app takes only `https`, on the usual port, and the hosts `musicbrainz.org`, `coverartarchive.org`, `archive.org` with those under it, and `lrclib.net`; what it checks is what it connects to. It sends the name of the program, as on the PC, and `accept` (`json` or `image`), and nothing else: no cookie, no page it comes from. It follows no redirect: the page's half does, with its own rules. The answer is always 200, because a WebView does not take a 3xx from an app: what the service said is in `x-status`, `x-location` and `x-retry-after`. With no connection it is `away`, and all the lookups of that service rest; `slow` is only that answer, and the rest go on. An answer longer than the PC would take (2 MiB from `lrclib.net`, 12 MiB from the others) is not held: `x-status` says 413, and the page goes on to the next one, since asking again would bring the same.

### Messages, with the page only

JSON text, through `WebViewCompat.addWebMessageListener` with the name `android`, allowed only for the page's own origin and its main frame. The page sends `{ id, do, … }`, and each gets one answer: `{ id, ok }` or `{ id, error }`, where `error` is `bad` (it makes no sense) or `failed`. Android also sends `{ event, … }` without being asked, once `hello` was said.

| `do` | What it does |
| --- | --- |
| `hello` | says what there is: the version, Android's, the formats it can play, what sounds now, the volume, and in `motor` whether the telephone can be told how strong to vibrate (`strength`), only how long (`length`), or has nothing to do it with (`null`, and then Settings has no slider for it). The page can start again with the music on, and learns it here |
| `choose` | opens the system's folder picker, at the folder `at` if one is said, or in Music while there is no folder, and keeps the permission to read, also of a folder that is known already. `path` is null if the person went back; with `picker: false` too where the device has no picker, as on many Android TVs. `refuses` is true from Android 11 on, which gives no app [the whole of Download, nor the root of a storage](https://developer.android.com/training/data-storage/shared/documents-files#document-tree-access-restrictions) |
| `roots` | the names of the folders whose permissions are kept, so they can be offered again if comics settings need to be recovered |
| `keep` | the folders in use: the permission of any other is given back. The same list twice changes nothing |
| `play` | plays these songs from `index`, at the second `at`; `paused` leaves it ready. What was playing goes |
| `line` | other songs before and after the one that sounds, which goes on untouched; `tracks[index]` has to be it. Shuffled, the songs are of several discs, each says its own, and the page sends a part of the whole order and more before it runs out |
| `extend` | adds up to 40 songs at a named edge of the line, only if that edge and the line are still there; the song sounding is untouched |
| `cancelLine` | cancels pending line changes before a new play or shuffle order |
| `artwork` | the cover of a disc, for the notification of each of its songs that Android holds: a JPEG in base64 of 512 pixels at most; it is left out if it holds none |
| `pause`, `resume` | |
| `theme` | the theme that was chosen, `system`, `light` or `dark`: the bars and what is behind the page follow it, and so does the picture of the next start from Android 12 on. One that was just installed begins as `light`. Before Android 12 there is no picture, as it could not know the theme |
| `full` | the whole screen, or not, as `on` says: Android's bars go, and the page has the whole screen but for a black strip where a camera is. A swipe from an edge shows the bars for a moment, over the page. A new installation begins so. It is kept for the next start, and `hello` says how it is: `null` on a television, which has no bars, and there the answer is `bad` |
| `awake` | what keeps the screen on: `reading`, while the reader is open, until nobody has touched anything for ten minutes; `disc`, while the disc in the hand sounds and the person asked for it in Settings, with no limit. Android's own flag on the window (`FLAG_KEEP_SCREEN_ON`), which needs no permission and counts only while the app is seen. The page tells it of a change only |
| `vibrate` | one vibration of `ms` milliseconds, from 1 to 100. `strength`, from 1 to 255, goes with it where `hello` said `strength` in `motor`; without it, it is the telephone's own. There is none with the telephone in silence, as with a WebView's own. What each level of the slider asks for is in `src/vibration.js` |
| `backVibrates` | whether the Back button vibrates, which Android does by itself: not once the person has the vibration off |
| `skip` | the next song, or the one before; back goes first to the start of the song, after three seconds of it |
| `seek` | to a second of the song |
| `update` | one step of an update from inside, named in `what`: `state`, `daily`, `look`, `download`, `install`, `allow`, `skip`, `on` or `off`. The answer is how it is now, and it comes without being asked too, as the event `update`. `bad` where the app has no updates |
| `ready` | the disc can be reached by a hand, or no longer: the music around it is kept decoded meanwhile. A grab works without it, but the disc takes longer to stop |
| `grab` | a hand is on the disc, which stops under it. `failed` if nothing plays |
| `turn` | the hand moved it: `by` seconds of music, signed, at the moment `at` of the page. A whole turn is 1.8 |
| `release` | the disc goes back to normal speed from where it is, and the music goes on. With `still` it stops first: it was not thrown. `rate` is how fast the hand went as it lifted, signed: the disc goes on from that, and not from the speed it has at that moment, because the moves of a finger come in bursts |
| `volume` | the telephone's own music volume, from 0 to 1 |
| `open` | a new report, or one of the links of Settings, in the person's browser: those of `src/links.js`, as on the PC, and no other |
| `usage` | the telemetry: `hello` asks whether there is a way out (`bad` without one), `send` hands over some, and `stop` leaves what is on its way. They go through `Usage.kt`, to one address and not through `/native/ask`. `away` is only what never left |
| `leave` | to the home screen, with the music as it was |

| `event` | When |
| --- | --- |
| `now` | what sounds, or whether it does or is about to, changed, or it moved to another second. The page counts the time in between. `loading`: it was told to sound and is not there yet; play/pause then pauses it. `ended`: the queue ran out, and its last song is still the one named; what is added after it does not sound by itself |
| `trouble` | a song could not be played: it goes on with the next one. When its storage went (`away`), or Android no longer lets its folder be read (`closed`), it stays there, paused |
| `chosen` | a folder was chosen when Android had ended the app behind the picker, for want of memory. `hello` says it if the page comes later. It joins the music's and the comics' |
| `scratch` | sixty times a second, from the grab until the music is as before: where the disc is, as it is heard, and how fast it goes, signed. The last one has `on: false`, whoever ended it |
| `volume` | it was changed with the telephone's buttons |
| `back` | the Back button or its gesture. The page goes one step back, or asks to `leave` |
| `menu` | a remote's menu key, or its OK held down: the menu opens, or closes |
| `night` | the phone went dark, or light: `on` says which. `hello` says it too |
| `connected` | there is a connection to the internet, and there was none, or it is another. The page hears it as a browser's `online`, and the lookups that rested go on |

With the app hidden, nothing stops the lookups: they go on for as long as Android lets the app live, which is while music plays, and usually not long without it. The page stops asking how they go and draws nothing. If Android ends the app, the next time it is opened they go on from where they were, since what is left is worked out from what is kept.

### What the page counts on

- `node android/web/build.mjs <folder>` makes the page in a folder: Gradle runs it for the APK's assets, after `npm ci`. `/` is its `index.html`. Each file goes with its type (`text/html`, `text/javascript`, `text/css`, `model/gltf-binary`, `font/woff2`, `image/svg+xml`): a module with another one does not run. The page brings its own content policy.
- The version is the one in `package.json`.
- JavaScript, DOM storage and sound without a touch are on. What Android takes of the screen is not the page's: the status bar, the three buttons and a camera in the screen have a black strip, and the WebView is inside it. The line of the gestures takes no tap, so the page goes to the glass under it.
- Turning the phone, or another size, does not start the page again. If Android closes the page and keeps the music, the page asks `hello` when it is back.
- When the app comes back to the front, `now` is sent again.
- A song is known by its `id` and its disc's: both come back in `now` as they went.
- It needs a WebView of version 111 or later. With an older one the app says so, in the phone's language, and offers to update it.

The media session is there for other apps to read, so nothing in it says where a song lies: each goes with its id, its names and its length, and a failure to read it is said without its words.

What the native half does by itself, and does not ask the page: audio focus (it pauses for a call and lowers for a notification), pausing when the headset is unplugged, the media notification, the lock screen and the buttons of a headset, going on from song to song with no gap, and all of it with the page asleep.

When an SD card or a USB drive is ejected, Android ends any app that still has a file open on it. So the service stops the player and lets go of the disc as soon as Android says the drive is going, if the songs at hand are on it. The list stays: pressing play says that the card or disk is not connected, or plays again once it is back. A drive that is pulled out without being ejected gives no notice first: there Android still ends the app, and the shelf and the chosen folder are there when it is opened again.

## The disc under a hand

What it is and how it has to feel is in [scratch.md](scratch.md). The page says what the hand does (`grab`, `turn`, `release`), and the app makes the sound. `android/web/scratch.js` gives the page what the player of the PC gives it, by the same names: `grab()`, `turn(deltaSeconds, atMilliseconds)`, `release()`, and a `position()` with `rate`, `scratching`, `tapeAt` and `session`. It has one more, `ready(on)`, for when the case of the disc that plays is opened or closed.

Two ways were compared in December 2026.

| | The app makes it | The page's Web Audio takes over meanwhile |
| --- | --- | --- |
| From the finger to the sound | one message to the app, and then the shortest way out Android gives to Java | no message, but the WebView's own way out |
| Memory | a window of 4 MB, whatever the length of the song | the whole song decoded, 85 MB for four minutes and over a gigabyte for a disc in one file; or decoders and readers of each format written again in JavaScript |
| Handing over | both sounds are the app's: it knows what each is playing at each moment | two programs that only talk by messages, each with a delay the other does not know |
| A call, a headset pulled out | the player hears of it, and the disc with it | the app would have to tell the page, which may be asleep, to be quiet |
| Formats | those of Android's decoders, as in the player | those of the WebView, which are others |

**The first one was chosen**, with `AudioTrack` and not Oboe: Oboe is a library in C++ and needs its tools to build, and would take off some milliseconds at most where a phone has a faster way than `AudioTrack` gets.

- `AlbumReader.kt` keeps the music decoded some seconds each way in a `PcmWindow`, through the whole disc: its songs are one tape, and where one ends the next begins. What comes next follows on; what came before is read in pieces, and joined where the two sound the same, because in some files a place is only a guess. It stops at the two ends of the disc. While the case is open it stays, through a pause and to another place in it. `Decoder.kt` is what it reads with: the player's own reader of files, so that a place is the same for both, and Android's decoders, without what an encoder leaves before and after the music.
- `Voice.kt` is the needle: it follows the hand over that window, and has no Android in it. It has to feel as on the PC, so it does what `src/players/reel.js` does, with the same numbers: it follows the hand within 3 ms, goes silent in 3 ms under a still one, and speeds up again as `src/dj-feel.js` says. `VoiceTest` compares the two sample by sample.
- `Deck.kt` puts it together. The player goes on in silence under the hand, so a call, another app, the headset and the notification go on being its business, and whatever stops it stops the disc, with the player left where the disc was. After the release the player is brought to where the disc is, still in silence; it is measured how far it is from the disc, by comparing the music itself, and when both sound the same at the same moment one gives way to the other, at a moment of the music that neither has got to yet: a change of volume is heard sooner or later on each phone. If the hand goes to another song, the player goes there at once, and with it the notification and the lock screen. Until then the disc goes on making the sound, so there is no hurry and no gap. It goes on at its own speed too: for its first seconds after a jump Android does not know well what is being heard, and what is corrected meanwhile is the player, which waits or leaves some music out while it is silent. One gives way to the other only after the two were together twice, 0.4 s apart.

With the screen off or another app in front, the disc is let go by itself.

`./gradlew :app:testDebugUnitTest` tries the needle and the tape with made-up files, on any PC. `DiscTest`, on an emulator or a telephone, does it with Android's own decoders and listens to the whole phone meanwhile; `node tools/android-tones.mjs` makes its songs first, and needs ffmpeg.

How long a telephone takes from the finger to the sound, only it can say. In the app for testing (the debug APK), turn the disc for a few seconds and then hold it still for three: it shows how long it took, how much of it was on the way to the app, and what way out Android gave. It is what Android says of itself. A Bluetooth headset adds its own, and not all of them say how much.

## Fingers

One finger goes along the discs, and two zoom and move a closed case or volume that is in the hand. The shelf itself does not zoom until it is asked for in Settings: `node tools/zoom.mjs` tries both with fingers, and on a PC with the wheel and the keys.

`src/touch-gestures.js` says what fingers do, for any page that is touched and not only this one; a mouse, a pen, the keys and a gamepad do not go through it. Back goes one step at a time: it closes what is open over the page, then takes the zoom out, shuts the lid, puts the disc back on the shelf, and leaves with the music on. With no folder chosen yet, it leaves.

The lyrics are the one exception, because they are words on the page and not part of the picture: `src/verses.js` moves them under a finger, or with a mouse and its wheel, and a quick throw glides on. Meanwhile they stop following the song. Four seconds after the last touch they go back to the line being sung, and two taps take them there at once. One tap on a line still moves the song there. Words with no times stay where they were left. `node tools/lyrics-finger.mjs` tries all of it, and `node tools/lyrics.mjs` the same with a mouse.

On a small screen the picture is framed for the hand: upright, the open case stands with the lyrics under it on its side, the case fills the height. `restIn` and `readIn` in `src/layouts.js` say how. The five views are the PC's own, seen through a tall window: nothing in them is bent or brought together, the window is before the case in focus, and what does not fit stays outside. Crate and Floor stand back a little, so that case is whole. That is `windowOn`.

The controls hide by themselves, where `docs/look.md` says. Any touch brings them and does what it does besides. One on the bottom edge is only for them, with a case under it or not.

## Moving evenly

A telephone draws in tiles, and each copy made in the middle of a picture sends it through all of them again. So here, unlike on the PC:

- A case close up is drawn in one go: its plastic lets through what is behind instead of bending it by less than a pixel.
- Only the covers seen through the window, or about to be, are loaded, and eighteen are kept.
- The signature that covers the opening is drawn in a worker (`src/signature-painter.js`), so nothing the page does stops it. It ends early when the shelf is ready before its name comes out, with the covers in sight on their cases and, on a PC, the card measured; but not before its pile has landed: 2.8 seconds at the least, and 6 when it plays whole. A press ends it once the shelf can be seen. If the worker goes quiet once it has begun, the signature leaves by itself a second and a half after it should have. When Android had ended the page behind another app it makes no sound: the person is coming back, not starting. `node tools/signature-return.mjs` checks that. Under it the shelf's programs and first pictures go to the card one after another, and none is asked for before the last is done. `node tools/signature.mjs` and `node tools/signature-short.mjs` check it.
- Where nothing else is seen while the shelf comes, the covers of what is on its way are hung on the screen as they are read, small, over the word that it opens (`src/meanwhile.js`, `src/wall.js`): once the signature is over and there is no shelf yet, when the page starts again without it, and behind the panel while the folders are read for the first time. Never over the signature. Its forty places are shared by the discs, the comics and the books there are, so that a few volumes among many discs are all there, spread among them; those that are found once it is full take the place of some discs. A book with no cover in its file, and a PDF, hang the one that the shelf draws for them. It is the wall of the page where somebody opens a folder of their own on the web. It takes from the shelf that is being made, so it is made only of small covers that are kept on the device (`src/kept.js`), from the first reading or from another day, drawn by the processor: to open, none is asked for whole, on a PC either. A telephone away from the PC keeps none, and asks for twelve at the size its shelf asks for. On a Redmi Note 8 with 26 discs the shelf then came 3 % later after a touch that ended the signature and 4 % on a page that started again, the middle one of six each, by turns with a build without them. `node tools/covers-come.mjs` checks it.
- A texture of one pixel is never asked for smaller sizes of itself: on an Adreno 610 that closes the app. `node tools/opening.mjs` looks for it, with discs and with comics.
- What the library answers goes only to who asked (`android/web/calls.js`). When every worker heard it, each kept every picture.
- The prints seen as the app opens are kept in the page's own storage (`src/kept.js`), and are on their cases before the signature leaves. The covers are read all the same, once it has gone, and a print that comes out different takes its place.
- Up to three painters make the prints. They start before the shelf does: a worker needs the page's own thread to begin, and the first picture keeps that one busy.
- The opening and a fast swipe bring discs sooner than their prints can be made. A case waiting for its own wears a glimpse of it meanwhile (`src/glimpses.js`): the cover at 128 pixels and the spine at 24. They are made one at a time while nothing moves, or as an album is painted, and kept in the page's own storage, 7 to 18 kB each and 2000 at most. The 96 nearest are on the card, 0.12 MB each. Only a case that has no glimpse yet has a plain disc and spine, so the shelf never goes black.
- While the shelf is on its way somewhere, what will be in front where it stops is painted before what it goes past.
- The finer print of the case in focus is made as the shelf comes to rest. The track list waits until the case has come out.
- A sharper picture waits until nothing moves, and one that is late because of the page, not of the graphics, does not make it coarser: that would be uglier and no faster.
- The plastic is most of what a picture costs, so its light is worked out with half as many digits (`HALF` in `src/shaders.js`). Nobody can see the difference.
- A card that cannot keep up at the level before the last goes to the last one. There, what moves has 0.7 of the pixels each way, in a corner of the same buffers, and is whole again three pictures after it stops. The rings in the corners of the cases have 1,904 triangles instead of 8,720. The phone remembers it for the next day, and tries the level above again every four minutes.

`node tools/fling.mjs` throws the shelf five times, and fails if a case is ever plain.

On a Redmi Note 8 (Adreno 610) with 57 discs in Cascade, a picture took 25 to 26 ms before the last two points above, and takes 17.

`node tools/first-covers.mjs` counts the cases that are still waiting for their covers as the app opens, the first time and the second; with `--stages` it says how long each part took. An APK built with `STAGES=1` in the environment says the same to Android's own log: `adb logcat -s chromium | grep stages`.

`node tools/swipe.mjs` swipes, and opens the app, with no print made in time, and fails if a picture comes out black. With `--slow 4 --gpu` it measures how long the prints take instead.

## What it does not do yet

- **Serpent.** It has to hear the sound inside the page, and here the sound is Android's.
- **Every format of the PC.** It plays what the telephone has a decoder for. Apple Lossless is missing on many and AIFF on all; those tracks are on the shelf, crossed out, and the open case says why.
- **Folders in the cloud.** Android's picker can offer them. Shelfworn cannot tell a file that is not on the telephone yet from one that is, and reading its tags may bring it down.
- **Starting the music from the notification** once Android has closed the app for good. It opens at the shelf, with nothing playing.
- **Its own volume.** The control in the menu moves the telephone's.
