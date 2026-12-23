# Shelfworn on Android

The same page, on a telephone: a small native app shows `src/` in the WebView that Android already has, lets it read the folders the person chose, and makes the sound. There is no Node and no server in it.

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
| `/native/file?path=&from=&length=` | the bytes, fewer at the end of the file, and how long the whole file is in `x-size`. `Range` is not used |
| `/native/ask?url=&accept=` | a lookup on the internet, below |
| anything else | a file of the page, from the APK; or 404 |

What goes wrong has a status and a body of `{ "error": … }`:

| `error` | Status | When |
| --- | --- | --- |
| `gone` | 404 | there is no such file |
| `closed` | 403 | Android does not let it be read, or it is outside the folders chosen |
| `away` | 503 | its storage is not there: an SD card that was taken out |
| `bad` | 400 | the request makes no sense |
| `failed` | 500 | anything else |

`/native/ask` is only used when the person turned lookups on, by the same code as on the PC. The app takes only `https` and the hosts `musicbrainz.org`, `coverartarchive.org`, `archive.org` with those under it, and `lrclib.net`. It sends the name of the program, as on the PC, and `accept` (`json` or `image`), and nothing else: no cookie, no page it comes from. It follows no redirect: the page's half does, with its own rules. The answer is always 200, because a WebView does not take a 3xx from an app: what the service said is in `x-status`, `x-location` and `x-retry-after`. With no connection it is `away`.

### Messages, with the page only

JSON text, through `WebViewCompat.addWebMessageListener` with the name `android`, allowed only for the page's own origin and its main frame. The page sends `{ id, do, … }`, and each gets one answer: `{ id, ok }` or `{ id, error }`, where `error` is `bad` (it makes no sense) or `failed`. Android also sends `{ event, … }` without being asked, once `hello` was said.

| `do` | What it does |
| --- | --- |
| `hello` | says what there is: the version, Android's, the formats it can play, what sounds now, the volume, the insets. The page can start again with the music on, and learns it here |
| `choose` | opens the system's folder picker, and keeps the permission to read. `path` is null if the person went back |
| `keep` | the folders in use: the permission of any other is given back. The same list twice changes nothing |
| `play` | plays these songs from `index`, at the second `at`; `paused` leaves it ready. What was playing goes |
| `artwork` | the cover of the disc that sounds, for the notification of each of its songs: a JPEG in base64 of 512 pixels at most; it is left out if its disc is no longer the one that sounds |
| `pause`, `resume` | |
| `skip` | the next song, or the one before; back goes first to the start of the song, after three seconds of it |
| `seek` | to a second of the song |
| `volume` | the telephone's own music volume, from 0 to 1 |
| `open` | an `https` address, in the person's browser |
| `leave` | to the home screen, with the music as it was |

| `event` | When |
| --- | --- |
| `now` | what sounds, or whether it does, changed, or it moved to another second. The page counts the time in between |
| `trouble` | a song could not be played: it goes on with the next one. When its storage went (`away`) it stays there, paused |
| `volume` | it was changed with the telephone's buttons |
| `insets` | the room the system's bars and the camera take, in CSS pixels |
| `back` | the Back button or its gesture. The page goes one step back, or asks to `leave` |

### What the page counts on

- `node android/web/build.mjs <folder>` makes the page in a folder: Gradle runs it for the APK's assets, after `npm ci`. `/` is its `index.html`. Each file goes with its type (`text/html`, `text/javascript`, `text/css`, `model/gltf-binary`, `font/woff2`, `image/svg+xml`): a module with another one does not run. The page brings its own content policy.
- The version is the one in `package.json`.
- JavaScript, DOM storage and sound without a touch are on. The page draws under the system's bars, and keeps clear of them by `insets`.
- Turning the phone, or another size, does not start the page again. If Android closes the page and keeps the music, the page asks `hello` when it is back.
- When the app comes back to the front, `now` is sent again.
- A song is known by its `id` and its disc's: both come back in `now` as they went.
- It needs a WebView of version 111 or later. With an older one the app says so, in the phone's language, and offers to update it.

What the native half does by itself, and does not ask the page: audio focus (it pauses for a call and lowers for a notification), pausing when the headset is unplugged, the media notification, the lock screen and the buttons of a headset, going on from song to song with no gap, and all of it with the page asleep.

## Fingers

`src/touch-gestures.js` says what fingers do, for any page that is touched and not only this one; a mouse, a pen, the keys and a gamepad do not go through it. Back goes one step at a time: it closes what is open over the page, then takes the zoom out, shuts the lid, puts the disc back on the shelf, and leaves with the music on. With no folder chosen yet, it leaves.

On a small screen the picture is framed for the hand: upright, the open case stands with the lyrics under it and Cascade climbs instead of going aside; on its side, the case fills the height. `restIn` and `readIn` in `src/layouts.js` say how.

## What it does not do yet

- **Serpent.** It has to hear the sound inside the page, and here the sound is Android's.
- **Every format of the PC.** It plays what the telephone has a decoder for. Apple Lossless is missing on many and AIFF on all; those tracks are on the shelf, crossed out, and the open case says why.
- **Folders in the cloud.** Android's picker can offer them. Shelfworn cannot tell a file that is not on the telephone yet from one that is, and reading its tags may bring it down.
- **Starting the music from the notification** once Android has closed the app for good. It opens at the shelf, with nothing playing.
- **Its own volume.** The control in the menu moves the telephone's.
