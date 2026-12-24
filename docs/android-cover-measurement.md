# Measuring covers

`node benchmarks/cover-speed.mjs --baseline` runs the page and painter from the fetched `origin/main`; omit `--baseline` for the working tree. Run each command alone, redirecting stdout to separate JSONL files, and run `node benchmarks/cover-summary.mjs BEFORE.jsonl AFTER.jsonl` for median and worst values. Each case starts a new browser process twice with the same profile and server-side cache, and repeats that pair five times. It uses 40 or 500 albums, approximately 100 KB or 3 MB JPEGs, and Chrome's 4x or 6x CPU setting. Four touch swipes are sent with fixed input timestamps so delayed event handling does not turn the 6x gesture into a slower gesture; the swipe interval starts at the final finger-up and ends when the shelf has settled and all cases intersecting the viewport have skins, followed by two animation frames for drawing. The opening interval starts at navigation, after Chrome has launched, and uses the same visible-cover and drawing check. Individual records include each completed painter job's fetch/read, decode, resize, paint, worker queue and texture-upload elapsed time, movement frame intervals, browser-process memory, and mock-cache disk use. `schedule` measures from the first frame that wanted an album to its painter submission; it is null for a job submitted before that album was wanted. Upload time includes waiting for frame-budgeted uploads, not just GPU execution. Per-job steps can overlap and must not be summed as the total user wait.

The server is a local stand-in behind the Android `BroadcastChannel` request bridge: the unmodified Android path receives full images, while a size request is answered from disk or by a reduced WebP made with `sharp`; an already-small image is returned directly. The mock disables library startup and scanning; navigation is timed after Chrome launches. It serves original fixture bytes from memory and does not include the native SAF read or source hashing performed even on an Android cache hit. The resized response estimates the effect of native resizing but is not Android's `BitmapFactory`, SAF storage, or the Android cache implementation. Chrome's CPU throttle applies to the page, **not worker targets or the Node mock server**; the worker throttle failures are kept in the records. By default Chrome is asked for the PC's integrated graphics, and the actual adapter is recorded; `--software` instead uses SwiftShader. Neither is a phone GPU. The single generated image content is reused across album IDs, though each album has a separate mock cache entry. These results cannot establish phone latency, thermal behavior, battery use, or absence of black frames. The script takes an exclusive temporary lock; after an interrupted run, check the PID named in the lock before removing a stale lock.

For the shared painter and queue on Windows, add `--windows` to both commands. This uses a 1024 by 768 viewport, direct HTTP instead of the Android bridge, and a five-repeat 40-album, 3 MB, 4x scenario. The desktop check waits for all cases within reach, which can exceed the visible area. It is a desktop browser proxy, not a measurement of the packaged Windows executable. An additional `--smoke --frames` run samples screenshots during swipes for fully black frames; screenshot capture changes timing, so do not use that run's latency or frame intervals as performance measurements. Sampling cannot rule out flashes between samples.

For a more reliable comparison when the PC's speed drifts, run `node benchmarks/cover-paired.mjs --small docs/cover-paired-small-before.jsonl docs/cover-paired-small-after.jsonl` and the same command with `--large` and distinct `large-before`/`large-after` filenames. Use `--windows` and separate filenames for the desktop proxy. For each case and repeat it runs both versions sequentially, alternates which goes first, and starts each with its own empty mock cache. Each output path must be new; after interruption, `--resume` accepts the same paths and skips complete pairs. Record any interruption and check system conditions before resuming, since the paired runs may no longer be close in time. The earlier unpaired matrices remain useful for seeing the first change, but the paired results are the stronger comparison.

The native cache currently covers sidecar images and directly addressable embedded pictures up to 8 MiB. Online, packed, and larger pictures follow the original browser-painting path after a header-size check. Native cache and bitmap tests do not establish the performance of those fallback paths. The cache keeps no additional process-memory thumbnail layer, so there is no new in-memory thumbnail cache to trim when Android reports memory pressure.

## Redmi Note 12 Pro+ 5G over USB

Use the candidate debug APK, not a release build. Prepare four music folders with 40 and 500 albums respectively and with approximately 100 KB or 3 MB embedded or sidecar covers; keep the same folders for the before and after builds. Select one folder at a time in Shelfworn. Let the library scan finish before recording. Keep the display, brightness, power mode, orientation, shelf view, and swipe distance the same throughout, disconnect charging if comparing battery behavior, and allow the phone to cool between long sets.

In PowerShell on this PC, configure the existing Android kit for this shell:

```powershell
$env:JAVA_HOME = 'C:\Dev\Android\jdk-21.0.13.1+2'
$env:ANDROID_HOME = 'C:\Dev\Android\sdk'
$env:GRADLE_USER_HOME = 'C:\Dev\Android\gradle-cache'
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
```

To compare the exact baseline used here with the candidate, first make sure `git status --short` is empty. From the repository root, build both debug APKs with the same local debug key; the existing dependencies must already be present:

```powershell
git switch --detach 670ac59580da3369ab6172a337d65b80a2599e68
Push-Location android
./gradlew.bat --offline :app:assembleDebug
Copy-Item app/build/outputs/apk/debug/app-debug.apk "$env:TEMP/shelfworn-before.apk"
Pop-Location
git switch perf/android-cover-loading
Push-Location android
./gradlew.bat --offline :app:assembleDebug
Copy-Item app/build/outputs/apk/debug/app-debug.apk "$env:TEMP/shelfworn-after.apk"
Pop-Location
```

1. Enable Developer options and USB debugging on the phone, connect the cable, and accept its debugging prompt. On the PC run `adb devices -l`; the device must say `device`.
2. Install the chosen build with `adb install -r "$env:TEMP/shelfworn-before.apk"` or `adb install -r "$env:TEMP/shelfworn-after.apk"`. Select the test folder and wait for the scan to finish. Repeat the same matrix for each APK.
3. Note the current touch indicator with `adb shell settings get system show_touches`, then enable it with `adb shell settings put system show_touches 1`. Restore the original value afterwards with `adb shell settings put system show_touches VALUE`, or `adb shell settings delete system show_touches` if it was `null`.
4. For a cold cache, close the app with `adb shell am force-stop dev.shelfworn.app.debug` and clear only this debug app's cover copies with `adb shell run-as dev.shelfworn.app.debug rm -rf cache/covers`. Return to the home screen. In one terminal start `adb shell screenrecord --time-limit 30 /sdcard/Download/shelfworn-cover.mp4`; on the phone tap the Shelfworn icon, wait until the visible covers are shown, and make four quick swipes in the same direction. Wait until the last visible covers have appeared. The recording ends after 30 seconds.
5. Copy it with `adb pull /sdcard/Download/shelfworn-cover.mp4`, rename the PC copy to identify build, folder, and repetition, then run `adb shell rm /sdcard/Download/shelfworn-cover.mp4` before the next recording. Step through the recording frame by frame: measure from the tap indicator to the first frame where every visible case has its cover, and from the final finger-up to the first settled frame where every visible case has its cover. Record the frame rate; 30 fps recordings quantize each time to about 33 ms. Check the intervening frames for black flashes and stutter.
6. For the second opening, force-stop the app again but **do not** clear `cache/covers`, then repeat the recording. Repeat the cold/second pair at least five times for each of the four folders, without overlapping runs. Report the median and worst time, separately for opening and swipe, plus the recording frame rate.
7. Immediately after each measured set, record app memory with `adb shell dumpsys meminfo dev.shelfworn.app.debug` and cache size with `adb shell run-as dev.shelfworn.app.debug du -sk cache/covers`. If the directory does not exist, its size is zero; small originals do not create it. These are snapshots, not peaks. Use a USB-connected Perfetto trace and Chrome remote debugging of the debug WebView for a deeper CPU and rendering investigation; the PC mock's step times cannot be substituted for native timings.

`run-as` requires the debug package and may be disabled by the phone's vendor policy; if it fails, report that the cache was not cleared or measured rather than treating the run as cold.
