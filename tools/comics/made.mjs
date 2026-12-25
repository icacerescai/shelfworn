// node tools/comics/made.mjs [folder]: a made-up collection of comics and manga, as CBZ files in the folders people keep them
// in. The pages are those of the reader's trial, drawn here; each volume has a cover of its own. Nothing comes from a published one.
import { Buffer } from 'node:buffer'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { BOOKS, drawBooks, nameOf, pageOf } from '../reader/draw.mjs'
import { zipOf } from '../reader/zip.mjs'

export const PLACE = fileURLToPath(new URL('../../dist/comics', import.meta.url))
const PAGES = fileURLToPath(new URL('../../dist/reader/pages', import.meta.url))
/** `like`: whose pages it has; `says`: what a ComicInfo.xml in it says of the way it is read. @type {{ folder: string, series: string, title: string, like: 'manga' | 'comic', volumes: number, says?: string, zip?: number }[]} */
export const SERIES = [
  { folder: 'Manga', series: 'The Lamp at Kilometre Nine', title: 'Night Rounds', like: 'manga', volumes: 6 },
  { folder: 'Manga', series: 'Rainy Station', title: 'Platform Two', like: 'manga', volumes: 3 },
  { folder: 'Comics', series: 'Bolt and Biscuit', title: 'The Tin Harbour', like: 'comic', volumes: 6 },
  { folder: 'Comics', series: 'Salt Lantern', title: 'Low Tide', like: 'comic', volumes: 3 },
  { folder: 'Comic Manga', series: 'Paper Boats', title: 'The Long Gutter', like: 'manga', volumes: 3, zip: 3 }, // which way it is read, nothing says
  { folder: 'Unsorted', series: 'Windmill Post', title: 'Air Mail', like: 'manga', volumes: 2, says: 'YesAndRightToLeft' }
]
/** @param {string} [to] @returns {Promise<string>} the folder, made once */
export async function makeComics(to = PLACE) {
  if (await stat(join(to, 'made.txt')).catch(() => null)) return to
  await drawBooks(PAGES)
  for (const [k, { folder, series, title, like, volumes, says, zip }] of SERIES.entries()) {
    const book = /** @type {typeof BOOKS[number]} */ (BOOKS.find((b) => b.id === like))
    const pages = await Promise.all(Array.from({ length: book.pages - 1 }, async (_, i) => /** @type {[string, Buffer]} */ ([`${String(i + 2).padStart(3, '0')}.webp`, await readFile(join(PAGES, nameOf(like, i + 1)))])))
    await mkdir(join(to, folder, series), { recursive: true })
    for (let number = 1; number <= volumes; number++) {
      const { svg } = pageOf({ ...book, series, title, number }, 0)
      const cover = await sharp(Buffer.from(svg)).modulate({ hue: (k * 67 + number * 41) % 360, brightness: 0.92 + (number % 3) * 0.1 }).webp({ quality: 80 }).toBuffer()
      const info = says ? [/** @type {[string, Buffer]} */ (['ComicInfo.xml', Buffer.from(`<?xml version="1.0"?><ComicInfo><Series>${series}</Series><Number>${number}</Number><Manga>${says}</Manga></ComicInfo>`)])] : []
      await writeFile(join(to, folder, series, `${series} ${String(number).padStart(2, '0')}.${zip === number ? 'zip' : 'cbz'}`), zipOf([['001.webp', cover], ...pages, ...info]))
    }
  }
  await writeFile(join(to, 'Comic Manga', 'Paper Boats', 'Paper Boats 04.cbr'), 'made up: a format that is not opened yet')
  await writeFile(join(to, 'made.txt'), 'made up by tools/comics/made.mjs')
  return to
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(await makeComics(process.argv[2] && resolve(process.argv[2])))
