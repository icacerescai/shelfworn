# Run it, build it, and how it is made

## Run it from here

It needs Node 24, and Chrome or Edge.

```
npm install
npm start          # the server and a window of the browser
npm run app        # the program, as it is installed
npm run installer  # dist/Shelfworn-Setup.exe
npm run portable   # dist/Shelfworn-Portable.exe, out of what the installer was made of
```

`npm run shortcut` makes a shortcut in this folder that does what `npm start` does. With `?n=20` in the address, twenty discs by different artists. The sound can come out of AIMP, through [B-Side](https://github.com/icacerescai/b-side), with `{ "output": "aimp" }` in a `config.json` in this folder.

## How it is made

- `blender/case.py` models the case and the disc and writes `public/models/case.glb` (`npm run model`, with Blender).
- `src/views/` has a view in each file, and `index.js` puts them in order. `src/layouts.js` takes the cases from one to another.
- `src/shaders.js` has the materials. `src/stage.js` draws the cases from the farthest to the nearest, so that each is seen through the next.
- `src/glass.js` is the glass of the controls. It is smoked glass that darkens only what is inside its shape, and the letters have a thin shadow, so they can be read over any cover. The discs never change. `src/hud.js` says when they come and go.
- `src/art.js` paints the disc and the worn spine out of the cover.
- `src/words.js` has all the texts, in English, Spanish and Japanese; how the Japanese is written is in [japanese.md](japanese.md).
- `src/players/` has the two ways for the sound to come out. `src/sounds/` can open each format.
- `server/library/` reads the folders, works out the discs and keeps the index. `online.mjs` (MusicBrainz and the Cover Art Archive) and `lrclib.mjs` (lyrics) are the only files there that go out to the internet.
- `server/` serves the page and the music on 127.0.0.1.
- `desktop/` is the program: a window with no access to the PC but through the server.
- `src/layers.js` is the copy of what is behind, shared by the cases that do not touch. `src/waking.js` makes the first pictures of a movement lighter, while the card wakes up.
- `src/quality.js` chooses how sharp it is. The 3D picture is drawn with the pixels of 1920x1080 at most; on a larger screen `STRETCH`, in `src/shaders.js`, stretches it along its edges.

`npm run check` runs types, style and the tests of `test/`; `npm run test:installer` makes a test installer apart from the program, and is not part of it. The files in `tools/` use the app as a person would, in a hidden browser and without sound, and each says at its top what it looks at. `tools/install.ps1` does the same with the installer, on a Windows where it never was; GitHub runs it for each version. For a pull request GitHub runs what its files can break, as `tools/what-changed.mjs` says. A change on top of another one has only the types, the style and the unit tests, and the rest when it comes into the version. Everything runs on `main`, for a version's tag, and once on the branch of a version when it is asked for, with `gh workflow run check.yml --ref <branch>`: there is no draft release without it. What they leave in `shots/` and `stages/` is ignored by git, because it can show covers.

What the tests and the tools leave in the temporary folder goes when they end, also when they fail: `tools/own-folder.mjs` gives each run a folder of its own in there and removes only that one. With `KEEP=1` it stays, and its path is said.

`npm audit` has to find nothing, neither in what the program is made of nor among the tools that make it. `overrides` in `package.json` brings `tar`, `semver` and `minimatch` up to date before electron-builder does; they can go once it does.

## The portable

`Shelfworn-Portable.exe` is one file that opens with nothing installed. The first time, it unpacks the program in `Shelfworn-data\app`, beside itself, and from then on it only opens it. Settings, index and covers are in `Shelfworn-data` too, and `%LOCALAPPDATA%\Shelfworn` is not touched. Only `%TEMP%` is used for a while: for the packed program the first time, and for the pages of large comics. `desktop/portable.nsi` is that file, and `desktop/portable.mjs` is how the program knows it is one. `node tools/portable.mjs` opens it as a person would: twice, beside an installed one, on a drive whose letter changes, in a folder where nothing can be written, and after it was closed by force.

An update is unpacked beside the previous program and checked before it takes its place. If unpacking fails, the launcher says so and opens the previous program when it is available. GitHub builds the portable and checks this with a refused staging folder and made-up data.
The launcher keeps the executable's size, last-write time and digest after extraction. An ordinary start checks the size and time without reading the whole executable; if either changes or the saved information is missing, it checks the digest and unpacks again if needed. Damage that leaves both size and last-write time unchanged is not noticed immediately. Settings and library data remain beside it.

It has to be usable from a cheap USB stick, where each small write can take a second. So on any drive that Windows does not call a fixed disk, a USB stick or a network, the portable leaves off Chromium's caches of the page, of its code and of the graphics card's programs, about 23 MB in 130 files. On a disk of the PC they stay: without them the longest wait between two frames in the reader went from about 50 ms to 200. The launcher says which it is, in `SHELFWORN_SLOW`. The launcher stays on the screen until the window of the program is there.

`Shelfworn-data\drive.json` says where the portable was the last time. When it is somewhere else, the chosen folders inside its own folder follow it and the ones outside stay, but for the letter of its drive. A folder does not follow when its files are still where they were and are not in the new place. Ids are made of paths, and covers, wear and reading places are kept by id, so `names` in that file has what each place was called at first.

## Updating from inside

The program and the Android app can look for a newer version, ask once, and put it in place. `shelfwornUpdates` in `package.json` says where the list is and which two keys are good, the one in use and its spare. Without it there is no button and no request, as in a debug or a trial APK.

- The telemetry is counted by `src/usage.js`, and `src/usage-list.js` is all it can say and where it starts off: nothing else can leave. `desktop/usage.mjs` sends it on Windows and `Usage.kt` on Android, to the one address that `shelfwornUsage` in `package.json` says. Only one for people sends anything. From its source, with a version like `0.5.4-trial`, with a test id, hidden for the tools, or as Android's debug and trial packages, nothing is counted or sent, and neither the switch nor the box is there. To see it, `SHELFWORN_USAGE=http://127.0.0.1:<port>/` points a PC at a server of its own, and `SHELFWORN_USAGE=trial` sends to a place apart from that of people. No other is taken that way.
- `desktop/update-list.mjs` reads the list, `updates/latest.json`: the version, and the size and SHA-256 of each file, signed. `desktop/updater.mjs` does the steps on Windows, `Updates.kt` on Android, and `src/updates.js` draws them.
- `node tools/sign-update.mjs` makes the key and signs the list of a version. The key has a password, stays with whoever publishes, and is never on GitHub.
- `node tools/update.mjs portable` makes two versions with a key of that run and updates one to the other; `setup` does it with the installer, only where Shelfworn never was. `tools/android-update.mjs` does it on an emulator. GitHub runs the three.

The list is on `main`, and is read from `raw.githubusercontent.com`. It is not a file of the release because GitHub shows how many times each of those was downloaded, and with a daily look that would count the installations in public.

Each version ends with these steps. The files are published first, because an app that reads the list may download them at once.

1. Download the installer, the portable and the signed APK from the draft release into an empty folder, and look at their SHA-256.
2. With the version's tag checked out and `SHELFWORN_KEY_PASSWORD` set, run `node tools/sign-update.mjs --key <key.pem> --code <versionCode> <folder>`. It writes `updates/latest.json`.
3. Publish the release.
4. Take `updates/latest.json` to `main` in a pull request of its own, and merge it once the check `all` has passed. From then on people are asked.
5. Publish the site from that `main`, as [web/README.md](../web/README.md#deploying-shelfworndev) says. Its demo is the app's own code, and until this is done it is the app of the version before.

## The Android app

It needs JDK 21 and the Android SDK, with `platforms;android-37.2` and `build-tools;37.0.0`, on top of `npm install`. From `android/`:

```
./gradlew :app:assembleDebug   # android/app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:assembleRelease # android/app/build/outputs/apk/release/app-release-unsigned.apk: whoever publishes it signs it
```

The one to sign and publish is `Shelfworn-release-unsigned-apk`, of the `checks` of `main`: it is only there once everything passed.

`npm run android:web` makes only its page, in `dist/android/`. `node tools/android.mjs` goes through that page in a hidden browser, with a made-up telephone behind it; `node tools/android-device.mjs <apk>` goes through the app itself on an emulator, and GitHub runs it for each change that can break it. The tests of its Kotlin half on a device (`:app:connectedDebugAndroidTest`) need the songs that `node tools/android-tones.mjs` makes, with ffmpeg. For a change they fail on what a person would hear, about a quarter of a second of music missing or repeated; each night, with `-Pandroid.testInstrumentationRunnerArguments.fine=true`, on hundredths of a second, and nothing waits for that. It empties `Music/Shelfworn` on the device: use one with nothing of value. [How it is made](android.md).

## The pictures of the README

`tools/readme.py` draws the logo and what the program does, in each language, and writes `docs/readme/*.svg`. It needs Python with `fonttools`, `brotli` and `uharfbuzz`. The views use the numbers of `src/views/`. After a change in how the program looks, see that the drawings still say the truth.
