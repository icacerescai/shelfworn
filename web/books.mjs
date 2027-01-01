// The whole books of the sample shelf, EPUB and PDF: what the app would ask its library is written here once, as plain
// files, and nothing of them is brought until one is opened.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { openEpub } from '../server/library/comics/epub.mjs'
import { decodeEntities } from '../server/library/comics/html-safe.mjs'
import { openPdf } from '../server/library/comics/pdf.mjs'

const named = (/** @type {Uint8Array} */ bytes, /** @type {string} */ end) => `${createHash('sha256').update(bytes).digest('hex').slice(0, 8).toUpperCase()}${end}`

/**
 * @param {string} dist the folder of the site @param {string} id @param {string} path the EPUB or the PDF
 * @returns {Promise<{ mode: 'text' | 'pdf', pages: number, file?: string }>} `file`: where a PDF is, to be read by its parts
 */
export async function writeBook(dist, id, path) {
  if (extname(path) === '.pdf') {
    const bytes = await readFile(path)
    const file = `/books/${named(bytes, '.pdf')}`
    await mkdir(join(dist, 'books'), { recursive: true })
    await writeFile(join(dist, file), bytes)
    return { mode: 'pdf', pages: (await openPdf(path)).pages, file }
  }
  const book = await openEpub(path)
  if (book.mode !== 'text' || !book.chapters || !book.chapter || !book.resource || !book.info || !book.toc) throw new Error(`${id} is read as pictures, and the site has no way for that here`)
  const at = `/api/book/${id}`
  for (const folder of ['chapter', 'res']) await mkdir(join(dist, at, folder), { recursive: true })
  /** Where each picture of the book went. @type {Map<string, string>} */
  const pictures = new Map()
  for (let index = 0; index < book.chapters; index++) {
    const { title, html } = await book.chapter(index)
    for (const [, src] of html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)) {
      const picture = pictures.has(src) ? null : await book.resource(decodeEntities(src))
      if (!picture) continue
      const to = `${at}/res/${named(picture.bytes, extname(decodeEntities(src)).toLowerCase())}`
      await writeFile(join(dist, to), picture.bytes)
      pictures.set(src, to)
    }
    const own = html.replace(/(<img\b[^>]*\bsrc=")([^"]+)(")/g, (_, pre, src, post) => `${pre}${pictures.get(src) ?? ''}${post}`)
    await writeFile(join(dist, at, 'chapter', String(index)), JSON.stringify({ index, title, html: own, chapters: book.chapters }))
  }
  const said = await book.info()
  await writeFile(join(dist, at, 'meta'), JSON.stringify({ format: 'epub', chapters: book.chapters, pages: book.pages, title: said?.title, author: said?.author ?? '', rtl: Boolean(said?.rtl), language: said?.language, toc: await book.toc() }))
  return { mode: 'text', pages: book.pages }
}
