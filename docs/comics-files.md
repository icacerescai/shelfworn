# Comics and manga: reading the files

`openSource(path)` in `formats.mjs` (and `openVolume` in `volume.mjs`) opens CBZ, CBR, CB7, CBT, ZIP, folders of pictures, PDF and EPUB. It only reads, by ranges where the format allows it. Protected files (DRM or password) and Kindle files (MOBI, AZW, AZW3, KFX) are refused and reported as skipped.

A ComicInfo.xml that cannot be trusted does not keep anyone from reading: the names are used, and `trouble` says what was wrong with it.

## Page formats

JPEG, PNG, WebP, GIF and still AVIF pages are accepted. Animated AVIF pages are refused.

## Limits

10,000 entries (or files and folders of a folder), 8 MiB of ZIP directory, 64 MiB a page, 200 to 1 of compression over 1 MiB, 24 folders one inside another, 256 KiB of ComicInfo.xml, 300 characters of each of its values, 16,384 pixels a side and 50 million pixels a page. A volume whose pages cannot be unpacked one by one (a solid CBR over 16 MiB, or a CB7 or compressed CBT over 16 MiB) is unpacked whole the first time a page needs it, and may take 512 MiB unpacked: one that says it takes more is refused when it is listed. Reading one page takes up to twice its size in memory; how many are asked for at once is the caller's to bound.

## Errors

A `ComicError` with one of these as its `code`: `invalid_zip`, `truncated`, `unsupported_format` (a RAR or 7z), `unsupported_zip` (ZIP64 or split), `unsupported_compression`, `encrypted`, `unsafe_path`, `too_many_entries`, `directory_too_large`, `too_deep`, `page_too_large`, `zip_bomb`, `archive_too_large` (more than there is room for, unpacked), `bad_crc`, `invalid_compression`, `no_pages`, `page_not_found`, `changed` (a folder's file is no longer where it was), `invalid_image`, and, for ComicInfo.xml, `xml_entities`, `invalid_xml`, `metadata_too_large`. What the system says keeps its own code, such as `ENOENT`.

## Checked

`test/comics.test.mjs` builds its own archives, good and hostile, and 1,200 damaged ones. It also bundles the reader as `android/web/build.mjs` does, over the telephone's stand-ins. Such a bundle was also run once in Chrome 159 without GPU, over ZIPs made by Windows' `tar` and `Compress-Archive` with 1600 x 2400 pictures: a page in 9 to 26 ms, decoding included, and about 85 ms for a PNG of 11 MB.

## Not yet

- Protected files (DRM or password) and Kindle files (MOBI, AZW, AZW3, KFX).
- No ZIP64 (over 4 GiB or 65,534 files), no ZIP with something in front of it.
- `width` and `height` are as stored: a rotation said by EXIF or AVIF swaps them on screen. An AVIF gives the largest size it declares.
- ZIP entry names are decoded as UTF-8 or CP932 where possible, with a byte-for-byte fallback; names in other encodings may show wrong letters.
