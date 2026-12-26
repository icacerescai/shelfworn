# Shelfworn for Orca — Architecture

## Design Goals

1. **Single source of truth:** `orca/` imports directly from repository-root `src/` and `server/library/`. No upstream source files are duplicated inside `orca/`.
2. **Orca host compliance:** every panel asset and bundle stays strictly below Orca's 1 MiB per-file limit, the total packaged plugin stays well below 50 MiB, and `orca-plugin.json` requests `"capabilities": []`.
3. **Clear trust boundaries:** untrusted panel UI runs inside Orca's sandboxed iframe/webview; filesystem and WinRT access live behind explicit, validated RPC bridges in the trusted Node 24 worker.

## Directory & Module Map

```text
orca/
  orca-plugin.json            Plugin manifest (trusted-worker, 2 sidebar panels, capabilities: [])
  build.mjs                   esbuild pipeline: 4 panel/worker/worklet bundles + assets + optional worker bundle
  package.ps1                 Windows x64 staging script (bundles, native helper, notices, build-identity.mjs)
  native/                     C# .NET 10 WinRT SMTC helper (Shelfworn.Media.exe, stdio NDJSON)
  worker/
    main.mjs                  Trusted worker entrypoint wiring Now Playing + Local RPC namespaces
    contract.mjs              SMTC helper protocol schema and normalization
    helper.mjs                Verified child-process launcher (pinned SHA-256 via build-identity.mjs)
    bridge.mjs                Now Playing RPC handler, session state, artwork caching, and rate limiting
    local-library.mjs         Confined read-only library scanner wrapping server/library/{library,model,scan}.mjs
    fmp4-meta.mjs             Read-only fragmented MP4 (fMP4) duration probe when mvhd.duration is 0
    local-bridge.mjs          Local RPC handler (library, config, folder set/pick/reset, tracks, cover, ranged audio)
  panel/
    now-playing.{html,css}    Now Playing panel shell
    local.{html,css}          Shelfworn Local panel shell (loads all 7 src/lettering.js .woff2 fonts)
    LICENSES.md               Panel runtime license summary
    src/shared/               Shared texture management and user-facing media error copy
    src/now-playing/          Single-case Now Playing 3D stage, state model, transport, and 2D fallback
    src/local/                Multi-case 3D shelf wrapper (src/stage.js), direct audio player, DJ scratch, feeder worker
  tools/
    make-fixture.mjs          Deterministic WAV/sample album generator
    make-library-fixture.mjs  Multi-album / multi-disc library fixture generator for tests
    run-tests.mjs             Cross-suite Orca test runner
    smoke-packaged-worker.mjs End-to-end smoke check against a staged plugin directory
  test/
    fixtures/                 C# SMTC protocol fixture harness (Shelfworn.Fixtures.exe)
    helpers/                  Built feeder-worker test harness
    now-playing/              Bridge, art-fit, scene-controller, state-model, transport, integration tests
    local/                    Confinement, library browse, playback, UI, feeder bundle, compressed format tests
    packaging.test.mjs        Manifest, bundle-size, asset, and hygiene assertions
```

## Trust Boundaries

### 1. Sandboxed Sidebar Panels (`orca/panel/`)
- Loaded inside Orca's panel iframe/webview with no Node.js or direct filesystem APIs.
- Communicates exclusively through Orca's panel RPC bridge (`window.orca.plugin.request`).
- **Now Playing (`panel.js`)** renders one classic jewel case using `src/art.js`, `src/bevels.js`, `src/case-display.js`, `src/layers.js`, `src/quality.js`, `src/shaders.js`, and `src/spring.js`, plus an 18-line front-cover material helper.
- **Shelfworn Local (`local.js`)** wraps `src/stage.js` directly in `stage-wrapper.js` to render the multi-case shelf across all 6 upstream views (`src/views/index.js`), 2-disc `double.glb` trays, Translucent/Classic skins (`src/skin.js`), and interactive progress ring / DJ scratch controls.
- Audio decoding runs off the main thread in `feeder-worker.js` (`src/players/feeder.js` + `src/sounds/*`, with read-only fragmented MP4 support via `fmp4.js`), pulling ranged byte slices over RPC (`local.audio`) and feeding PCM frames into `reel-worklet.js` (`src/players/reel.js`) via a `MessagePort`.
- Background playback: `orca-plugin.json` configures `local-library` with `"whenHidden": "keep"` so audio continues when switching away from the sidebar, while `visibilitychange` pauses the WebGL `requestAnimationFrame` loop until the panel is visible again.

### 2. Trusted Node 24 Worker (`orca/worker/`)
- Runs in Orca's trusted-worker process.
- In development/tests, `orca/worker/main.mjs` imports `../../server/library/{library,model,scan}.mjs` directly.
- During staging (`orca/package.ps1`), `orca/build.mjs --worker-out` bundles `orca/worker/main.mjs` into a single Node 24 ESM file, inlining the repository version for `server/library/online.mjs` while keeping `./build-identity.mjs` external so `package.ps1` can generate exact SHA-256 digests after native publish.

### 3. Native Windows SMTC Helper (`orca/native/`)
- `Shelfworn.Media.exe` talks to Windows `GlobalSystemMediaTransportControlsSessionManager` and exchanges bounded NDJSON messages over stdin/stdout.
- `worker/helper.mjs` verifies the executable path and SHA-256 digest against `build-identity.mjs` (when packaged) before spawning.
- Lazy startup: the helper is only launched when the Now Playing panel requests a snapshot (`snapshot`); using Shelfworn Local alone never launches `Shelfworn.Media.exe`.

## RPC Surface

### Now Playing (registered by `orca/worker/bridge.mjs`)
- `snapshot` — lazily starts the native helper (when needed) and returns the current SMTC session snapshot, revision, connection status, and leased control capabilities.
- `wait` — long-polls on `{ revision }` until the next state revision arrives (or returns the current view on timeout).
- `artwork` — returns bounded cover art (`{ revision, dataUrl }`) for the current `artRevision`.
- `select` — pins a specific SMTC `sourceId` (or `null` for automatic selection) using a monotonic `intent`.
- `control` — forwards `play`, `pause`, `previous`, `next`, or bounded `seek` (`positionMs`) for the leased `sourceId` and `selection` token.

### Shelfworn Local (`local.*`, registered by `orca/worker/local-bridge.mjs`)
- `local.library` — lists scanned albums (`{ configured, albums }`) with track/disc counts and sorting metadata.
- `local.config` — returns the active mode (`sample` / `folder`), status, folder label/path, album count, and any folder error code.
- `local.setFolder` — validates and canonicalizes `{ path }`, scans albums read-only via `server/library/library.mjs` (with online lookups disabled), persists the chosen folder in plugin-owned config storage, and switches active library state atomically on success.
- `local.pickFolder` — user-gesture-only native Windows folder picker (`chooseFolder()` from `server/library/scan.mjs`), validated through `validateLibraryFolder` and applied cleanly, returning `{ cancelled, config }`.
- `local.resetFolder` — clears saved folder configuration and falls back to the bundled synthetic sample album, returning the updated config snapshot.
- `local.tracks` — returns track and disc metadata (`{ albumId, tracks }`) for a validated `albumId`.
- `local.cover` — returns a bounded PNG/JPEG data URL (`{ albumId, dataUrl, mime, bytes }`) for a validated `albumId` (rate-limited; the panel never permanently caches transient rate-limit rejections).
- `local.audio` — returns ranged audio bytes (`{ trackId, offset, length, requestedLength, total, type, base64 }`, capped at 128 KiB per transfer) for a validated `trackId` within the active library root.

## Security & Resource Invariants

- **Confinement:** `validateLibraryFolder` enforces string type, length ≤ 1024, no control characters (`\p{Cc}`), pre-`realpath` UNC/network path rejection (`\\server\share`), absolute local paths, no `.` or `..` traversal segments, `fs.realpath` canonicalization, post-`realpath` UNC rejection, readable directory verification (`stat().isDirectory()` + read-only `readdir()`), and non-overlap with plugin-owned `protectedDirs` (such as `configDir`). Track and cover lookups re-verify canonical path containment under the active root via `realpath` + `isWithin`.
- **Read-only guarantee:** no scan, cover read, or audio read writes to the music directory.
- **No silent texture leaks or black-screen resets:** applying an invalid folder path preserves the currently rendered shelf and live textures; panel unmount and stage replacement cleanly dispose GPU textures, geometries, and materials.
- **Bounded memory & rates:** RPC payloads, cover art responses, audio chunk reads, and concurrent helper/folder-picker calls are strictly bounded.
