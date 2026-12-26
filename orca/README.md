# Shelfworn for Orca

Two interactive 3D sidebar panels that bring Shelfworn's physical jewel-case experience into [Orca](https://orca.so):

- **Now Playing** — a single classic 3D jewel case driven by Windows System Media Transport Controls (SMTC), with live artwork, play/pause/skip transport, seek bar, and automatic 2D fallback when WebGL is unavailable.
- **Shelfworn Local** — a multi-case 3D shelf for browsing and playing a local music folder directly in the sidebar, with all 6 Shelfworn shelf views, single- and 2-disc (`double.glb`) cases, Translucent and Classic skins, direct Web Audio playback through Shelfworn's own `Reel` AudioWorklet (including background playback when you switch away from the sidebar), and DJ-style disc scratching.

Every shared 3D shader, jewel-case stage, view layout, audio parser, `Reel` worklet, and library scanner is imported directly from the repository root (`src/` and `server/library/`) with zero copied upstream sources.

## Preview

| Shelf (Cascade view) | Open Jewel Case & Track List | Crate View |
| :---: | :---: | :---: |
| ![Shelfworn Local shelf view](./docs/still-01-shelf.png) | ![Shelfworn Local open jewel case](./docs/still-02-open-case.png) | ![Shelfworn Local crate view](./docs/still-03-crate.png) |

## Requirements

- **Node.js 24** (for building, testing, and the Orca trusted worker)
- **Windows 10/11 (x64)** and **.NET 10 SDK** (for building the native SMTC helper `Shelfworn.Media.exe` and running native fixture tests; the pure-JS panel and local library tests run without .NET)

## Supported Local Audio Formats

Shelfworn Local decodes local audio inside a dedicated Web Worker (`src/players/feeder.js` + `src/sounds/*`) and streams PCM into `src/players/reel.js` (`AudioWorklet`):

| Format | Container / Extension | Decoder Path | Notes |
| --- | --- | --- | --- |
| WAV (PCM / IEEE float) | `.wav` | Pure-JS parser (`src/sounds/wav.js`) | Works across all Chromium/Electron builds |
| FLAC | `.flac` | Pure-JS framing + WebCodecs `AudioDecoder` | Works across all Chromium/Electron builds |
| ALAC | `.m4a` (standard & fragmented fMP4) | Pure-JS ALAC decoder (`src/sounds/alac.js` + `fmp4.js`) | Works across all Chromium/Electron builds |
| MP3 | `.mp3` | Pure-JS parser + WebCodecs `AudioDecoder` | Works across all Chromium/Electron builds |
| AAC | `.m4a` (standard & fragmented fMP4), `.aac` | Pure-JS MP4/fMP4/ADTS parser + WebCodecs `AudioDecoder` | Works across all Chromium/Electron builds |
| Opus | `.opus`, `.webm` | Pure-JS Ogg/WebM parser + WebCodecs `AudioDecoder` | Works across all Chromium/Electron builds |
| Ogg Vorbis | `.ogg` | Pure-JS Ogg parser + WebCodecs `AudioDecoder` | **Electron / Chromium caveat:** WebCodecs `AudioDecoder` support for `vorbis` varies by Chromium build. When the host browser rejects `vorbis` in `AudioDecoder.isConfigSupported`, Shelfworn Local reports an unsupported-format message instead of failing silently. |

## Interactions & Keyboard Shortcuts (Shelfworn Local)

### Mouse & Pointer
- **Browse the shelf:** scroll wheel or click left/right neighbors to bring an album into focus; drag a closed jewel case to tilt and inspect it.
- **Open & close cases:** click the centered closed case (or press `Enter`) to open the lid; for 2-disc albums (`double.glb`), use the **CD 1** / **CD 2** switcher buttons in the toolbar (or pick a track on Disc 2) to flip the tray between discs.
- **Play immediately:** single-click any track row on the open lid to start playing that track; single-click the exposed disc face while stopped or paused to play or resume.
- **DJ scratch:** press and drag circularly on the spinning disc face to scratch audio in real time through the `Reel` worklet.
- **Seek:** click or drag the progress ring/bead around the disc, or use `←` / `→` while a case is open.
- **Folder selection:** click **Browse…** to open the native Windows folder picker (`local.pickFolder`), or type/paste a folder path directly.

### Keyboard Shortcuts
| Key | Action |
| --- | --- |
| `←` / `→` (closed) | Previous / next album on the shelf |
| `←` / `→` (open) | Seek backward / forward by 5 seconds |
| `Home` / `End` | Jump to first / last album |
| `Enter` | Open focused case (or play selected track) |
| `Esc` | Close open case |
| `Space` (open) | Play / pause (`Space` while closed opens the focused case) |
| `,` / `.` (open) | Previous / next track |
| `1` – `6` (closed) | Switch between all 6 Shelfworn shelf views |
| `S` | Cycle album sort order (`Artist` / `Album` / `Year`) |
| `M` | Toggle mute |
| `↑` / `↓` (closed) | Adjust playback volume |
| `↑` / `↓` (open) | Move track selection up / down |
| `Alt+↑` / `Alt+↓` (open) | Adjust playback volume (scroll wheel also adjusts volume while open) |

The toolbar also provides toggles for **Skin** (`Translucent` / `Classic`), **Sort**, **View**, and **Volume / Mute**.

## Building, Testing & Packaging

Run commands from the repository root:

```sh
# 1. Build all 4 panel/worker/worklet bundles (< 1 MiB each) and stage models/fonts
npm run orca:build

# 2. Run the Orca unit, UI, bundle, and packaging test suites
npm run orca:test
```

### Building & Running Native Windows SMTC Fixtures

```powershell
dotnet publish orca/test/fixtures/Fixtures.csproj --configuration Release --output <fixture-dir>
& "<fixture-dir>/Shelfworn.Fixtures.exe"
$env:SHELFWORN_FIXTURE_EXE = "<fixture-dir>/Shelfworn.Fixtures.exe"
node --test orca/test/now-playing/bridge.test.mjs
```

### Staging a Windows Plugin Package

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File orca/package.ps1 -OutputRoot "<fresh-dir-outside-repo>"
node orca/tools/smoke-packaged-worker.mjs "<fresh-dir-outside-repo>/plugin"
orca plugin validate "<fresh-dir-outside-repo>/plugin" --json
orca plugin inspect "<fresh-dir-outside-repo>/plugin" --json
```

`orca/package.ps1` builds all panel bundles, bundles `orca/worker/main.mjs` (inlining `server/library/*` without copying source files), generates a deterministic synthetic sample album under `fixtures/synthetic-album`, publishes `Shelfworn.Media.exe`, stages third-party license notices, and writes a SHA-256 `worker/build-identity.mjs` manifest for `bin/win-x64/`.

## Privacy & Security

- **Zero extra Orca capabilities:** `orca-plugin.json` declares `"capabilities": []` and uses Orca's `trusted-worker` runtime model.
- **Strictly read-only local library access:** scanning and streaming never write, rename, or create files in the user's music folder.
- **Path confinement:** all folder paths (whether picked via **Browse…** or entered manually) and all track/cover requests are canonicalized via `fs.realpath`, confined to the active root, and checked post-`realpath` to reject UNC paths, symbolic-link escapes, and traversal attempts.
- **Process isolation:** `Shelfworn.Media.exe` is spawned only for the Now Playing SMTC bridge and is never started during Local playback; Shelfworn Local never registers `navigator.mediaSession`.
- **No background network calls:** online cover/metadata lookup is disabled in the Orca worker.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for module boundaries and RPC contracts, and [NOTICE.md](./NOTICE.md) for licensing.
