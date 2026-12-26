# License & Third-Party Notices — Shelfworn for Orca

Shelfworn for Orca is part of Shelfworn and is licensed under the **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)**. See the repository root [LICENSE](../LICENSE) for the full license text.

## Third-Party Components

1. **Three.js** — MIT License (bundled into `panel.js` and `local.js` via `esbuild` from the repository's `node_modules/three`).
2. **AMD FidelityFX Super Resolution 1 (EASU)** — MIT License (`src/shaders.js`, repository root [licenses/fsr1.txt](../licenses/fsr1.txt)).
3. **ALAC Decoder** — Apache License 2.0 (`src/sounds/alac.js`, repository root [licenses/alac.txt](../licenses/alac.txt)).
4. **Open-Source Fonts** — SIL Open Font License 1.1 (staged from repository root `public/font/*.woff2` alongside `public/font/OFL*.txt`).
5. **.NET 10 Runtime & Windows SDK Projection** (Windows packaged plugin only) — MIT License / Microsoft Windows SDK License; `orca/package.ps1` copies `dotnet-LICENSE.txt`, `dotnet-THIRD-PARTY-NOTICES.TXT`, and `windows-sdk.nuspec` into `notices/` in the staged plugin package.

See [panel/LICENSES.md](./panel/LICENSES.md) for the panel runtime notice bundled alongside the UI assets.
