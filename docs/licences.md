# Licences

Shelfworn is free software, under the [GPL, version 3 or later](../LICENSE) (`GPL-3.0-or-later`).

## Libraries and resources

| What | Licence | What for |
| --- | --- | --- |
| [three.js](https://github.com/mrdoob/three.js) | MIT | WebGL, the only library of the page |
| [libarchive 3.8.12](https://github.com/libarchive/libarchive) with [liblzma 5.8.5](https://tukaani.org/xz/), [zlib 1.4](https://zlib.net/) and [bzip2 1.0.6](https://sourceware.org/bzip2/), compiled to WebAssembly by `tools/build-libarchive-wasm.mjs` | [BSD-2-Clause](../licenses/libarchive.txt), [0BSD](../licenses/xz.txt), [zlib](../licenses/zlib.txt), [bzip2](../licenses/bzip2.txt) | streaming CBR (RAR4, RAR5), CB7 (7-Zip) and compressed CBT archives without UnRAR |
| [Emscripten 7.0.5](https://github.com/emscripten-core/emscripten), with its C library [musl](https://musl.libc.org) | [MIT or NCSA](../licenses/emscripten.txt), [MIT](../licenses/musl.txt) | compiling those four; some of it stays in what comes out |
| [PDF.js (`pdfjs-dist`)](https://github.com/mozilla/pdf.js), with OpenJPEG, PDFium JBIG2 and QCMS (without QuickJS sandbox) | [Apache-2.0](../licenses/apache-2.0.txt), BSD-2-Clause, BSD-3-Clause, MIT | rendering PDF pages on demand by byte ranges |
| Liberation Sans 1.07.4, by Red Hat and Ascender, inside `pdfjs-dist`; [its source](https://packages.debian.org/source/bookworm/fonts-liberation) | GPL-2.0 with font exceptions, in its `LICENSE_LIBERATION` | the letters of a PDF that uses Helvetica or Arial and does not bring them, where the system has none like them |
| The Foxit fonts, from PDFium, inside `pdfjs-dist`; [their source](https://pdfium.googlesource.com/pdfium/+/refs/heads/main/core/fxge/fontdata/chromefontdata/) | BSD-3-Clause, in its `LICENSE_FOXIT` | the symbols of a PDF that does not bring them, and its Times and Courier where the system has none |
| The CMaps of Adobe, inside `pdfjs-dist`, only the Japanese ones; [their source](https://github.com/adobe-type-tools/cmap-resources) | BSD-3-Clause, in its `cmaps/LICENSE` | the letters of a Japanese PDF that names its font and does not bring it |
| [core-js 3.51.0](https://github.com/zloirock/core-js), inside the build of PDF.js for older browsers | [MIT](../licenses/core-js.txt) | PDF on a phone whose WebView is behind; only in the Android app and on the site |
| [FidelityFX Super Resolution 1](https://github.com/GPUOpen-Effects/FidelityFX-FSR), its idea to stretch | [MIT](../licenses/fsr1.txt) | the picture on screens larger than 1080p |
| [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), with fewer characters | [SIL Open Font License 1.1](../public/font/OFL.txt) | the letters of the controls and of some discs |
| [Atkinson Hyperlegible](https://github.com/googlefonts/atkinson-hyperlegible), with fewer characters | [SIL Open Font License 1.1](../public/font/OFL-atkinson-hyperlegible.txt) | the letters of some discs |
| [Literata](https://github.com/googlefonts/literata), with fewer characters | [SIL Open Font License 1.1](../public/font/OFL-literata.txt) | the large titles of some discs |
| [Inter](https://github.com/rsms/inter), its Cyrillic | [SIL Open Font License 1.1](../public/font/OFL-inter.txt) | the Cyrillic letters of some discs |
| The recordings in the signature, in `public/brand/` | CC0 1.0, from [Freesound](https://freesound.org): [388453](https://freesound.org/s/388453/), [403569](https://freesound.org/s/403569/), [551727](https://freesound.org/s/551727/), [551663](https://freesound.org/s/551663/), [504148](https://freesound.org/s/504148/), [535552](https://freesound.org/s/535552/), [504512](https://freesound.org/s/504512/), [456281](https://freesound.org/s/456281/) | the sound when it opens, and what each gesture is heard as |
| The recordings of a big volume, in `public/paper/soft.mp3` | CC0 1.0, from [Freesound](https://freesound.org): [734547](https://freesound.org/people/Vrymaa/sounds/734547/) "Book - Open, close, flipping pages" by Vrymaa; [403569](https://freesound.org/people/LamaMakesMusic/sounds/403569/) "Book_Take_Shelf_PutBack.wav" by LamaMakesMusic; [755251](https://freesound.org/people/IENBA/sounds/755251/) "Page Turn" by IENBA | the pages, opening and shutting it, taking it out and putting it back. `tools/reader/sounds.mjs` cuts them |
| The recordings of a small volume, in `public/paper/crisp.mp3` | CC0 1.0, from [Freesound](https://freesound.org): [164806](https://freesound.org/people/exterminat/sounds/164806/) "Page turns and book close/open" by exterminat; [822563](https://freesound.org/people/qubodup/sounds/822563/) "Pick Up Book Item" by qubodup; [403569](https://freesound.org/people/LamaMakesMusic/sounds/403569/) "Book_Take_Shelf_PutBack.wav" by LamaMakesMusic | the same, for a volume of fewer than 400 pages |
| The shelf sounds of volumes | CC0 1.0, the same recordings as the two `public/paper/` sets above | moving along the shelf and changing views; `src/browse-sounds.js` selects and levels their cover and shelf takes |
| [B-Side](https://github.com/icacerescai/b-side), its tag reader and its rules to work out the discs | [MIT](../server/library/LICENSE) | reading the collection |
| [Apple Lossless](https://github.com/macosforge/alac), what Apple published of the format | [Apache-2.0](../licenses/alac.txt) | playing it, written again in JavaScript |
| [sharp](https://github.com/lovell/sharp), with [libvips](https://github.com/libvips/libvips), and what it needs ([@img/colour](https://github.com/lovell/colour) MIT, [emnapi](https://github.com/toyobayashi/emnapi) MIT, [tslib](https://github.com/microsoft/tslib) 0BSD, [detect-libc](https://github.com/lovell/detect-libc) Apache-2.0, [semver](https://github.com/npm/node-semver) ISC) | Apache-2.0, LGPL-3.0-or-later | smaller covers for the telephone; none of it is in the installer |
| [Electron](https://github.com/electron/electron), with Chromium and Node inside | MIT, and the ones in its `LICENSES.chromium.html` | the program’s window |
| [electron-builder](https://github.com/electron-userland/electron-builder), with [NSIS](https://nsis.sourceforge.io) | MIT, zlib | making the installer |
| [puppeteer-core](https://github.com/puppeteer/puppeteer) | Apache-2.0 | the tools; not in the installer |
| [esbuild](https://github.com/evanw/esbuild) | MIT | building the web page of the project; not in the installer |
| [buffer](https://github.com/feross/buffer), with [base64-js](https://github.com/beatgammit/base64-js) (MIT) and [ieee754](https://github.com/feross/ieee754) (BSD-3-Clause) | MIT | reading the collection inside the Android app and on the site; not in the installer |
| [AndroidX](https://github.com/androidx/androidx), with [Media3](https://github.com/androidx/media), [Guava](https://github.com/google/guava), [Kotlin](https://github.com/JetBrains/kotlin) and what they bring | [Apache-2.0](../licenses/apache-2.0.txt) | the Android app: its window, its page and its sound; not in the installer |
| [Checker Framework qualifiers](https://github.com/typetools/checker-framework), which Guava brings | [MIT](../licenses/checker-qual.txt) | notes in the code of Guava; only in the Android app |
| [Gradle](https://github.com/gradle/gradle), with the Android Gradle Plugin | Apache-2.0 | building the Android app; only Gradle’s own starter is kept here |
| [TypeScript](https://github.com/microsoft/TypeScript) | Apache-2.0 | types |
| [ESLint](https://github.com/eslint/eslint), globals, @types | MIT | style |
| [Blender](https://www.blender.org) | GPL (the program, not what it makes) | making the model |

The Android app carries these texts with it: *Menu*, *Settings*, *About*, *Licences*. The site has them in [credits.txt](https://shelfworn.dev/credits.txt). Both take them from [`android/web/notices.mjs`](../android/web/notices.mjs), and neither can be built with a library, a font or a compiled piece that is not named there.

The model, the materials, the lights and the worn textures are its own, made by code. The letters on the discs, spines and lids are the faces above, the same on Windows and Android; Japanese, Korean and Chinese are the system's own. The idea and the composition follow a video by [yi.xiang](https://x.com/yixiang6688/status/2127591909258584370); no picture nor file of theirs was used. The names that are looked for come from MusicBrainz (CC0). The covers belong to their owners: they are brought to each person’s PC, and none is in here nor in the installer.
