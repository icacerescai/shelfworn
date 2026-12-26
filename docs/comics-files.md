# Comics and manga: reading the files

`openVolume(path, id, at)` in `volume.mjs` takes a CBZ (or a ZIP) or a folder of pictures, and gives `{ volume, trouble, page }`. `volume` is `{ id, series, number, title, pages, rtl, at }`: `number` is a number or null, `title` is `''` when nothing says one. `page(n)`, from 0, gives `{ bytes, type, width, height }`. `id` and `at` are the caller's to keep. It only reads, by ranges, and needs no new package.

A ComicInfo.xml that cannot be trusted does not keep anyone from reading: the names are used, and `trouble` says what was wrong with it.

## Page formats

JPEG, PNG, WebP, GIF and still AVIF pages are accepted. Animated AVIF pages are refused.

## Limits

10,000 entries (or files and folders of a folder), 8 MiB of ZIP directory, 64 MiB a page, 200 to 1 of compression over 1 MiB, 24 folders one inside another, 256 KiB of ComicInfo.xml, 300 characters of each of its values, 16,384 pixels a side and 50 million pixels a page. Reading one page takes up to twice its size in memory; how many are asked for at once is the caller's to bound.

## Errors

A `ComicError` with one of these as its `code`: `invalid_zip`, `truncated`, `unsupported_format` (a RAR or 7z), `unsupported_zip` (ZIP64 or split), `unsupported_compression`, `encrypted`, `unsafe_path`, `too_many_entries`, `directory_too_large`, `too_deep`, `page_too_large`, `zip_bomb`, `bad_crc`, `invalid_compression`, `no_pages`, `page_not_found`, `changed` (a folder's file is no longer where it was), `invalid_image`, and, for ComicInfo.xml, `xml_entities`, `invalid_xml`, `metadata_too_large`. What the system says keeps its own code, such as `ENOENT`.

## Checked

`test/comics.test.mjs` builds its own archives, good and hostile, and 1,200 damaged ones. It also bundles the reader as `android/web/build.mjs` does, over the telephone's stand-ins. Such a bundle was also run once in Chrome 159 without GPU, over ZIPs made by Windows' `tar` and `Compress-Archive` with 1600 x 2400 pictures: a page in 9 to 26 ms, decoding included, and about 85 ms for a PNG of 11 MB.

## Not yet

- Not tried on a real telephone.
- No ZIP64 (over 4 GiB or 65,534 files), no ZIP with something in front of it.
- `width` and `height` are as stored: a rotation said by EXIF or AVIF swaps them on screen. An AVIF gives the largest size it declares.
- ZIP entry names are decoded as UTF-8 or CP932 where possible, with a byte-for-byte fallback; names in other encodings may show wrong letters.

## CBR, CB7 and PDF (not done)

- **CBR and CB7:** `libarchive-wasm` 1.2.0 (wrapper MIT; libarchive BSD-2-Clause, its bundled notices to be checked): 613 KB of WebAssembly and about 165 KB of JavaScript. It takes the whole archive in memory, so reading by ranges needs another build or wrapper, and a solid archive has to be unpacked up to the page wanted. Its RAR5 reading would need trying. `node-unrar-js` should not be used: the UnRAR licence does not go with the GPL.
- **PDF:** `pdfjs-dist` 6.5.438 (Apache-2.0): 1.75 MB for the two minified files, and about 0.4 MB of image decoders, more with its fonts and character maps. It can ask for ranges, and draws on a canvas, so it belongs with the reader and not here. On Android alone, the system's `PdfRenderer` adds nothing, but needs the native half.
