// Made-up comics with made-up books beside them, for the tools that want every medium on one shelf.
import { cp, link, mkdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeComics } from './comics/made.mjs'
import { zipOf } from './reader/zip.mjs'

export const BOOKS = /** @type {const} */ ([
  ['Clara Paz', 'The Orchard Ledger'], ['Clara Paz', 'A Winter of Small Lamps'], ['Tomás Ibarra', 'La casa de los relojes'],
  ['N. Okafor', 'Salt Roads'], ['N. Okafor', 'The Cartographer Who Would Not Draw the Sea'], ['June Halloway', 'Minor Weather'],
  ['June Halloway', 'Sunday Index'], ['Ana Ruiz', 'Cartas desde el puerto']
])

/** An EPUB of made-up text, with no cover. @param {string} author @param {string} title */
function epubOf(author, title) {
  const chapter = (/** @type {number} */ n) => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${n}</title></head><body><h1>Chapter ${n}</h1>${'<p>The lamps along the quay were lit one after another, and nobody in the town could say who had started the habit.</p>'.repeat(30)}</body></html>`
  const opf = `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:date>2019</dc:date></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`
  return zipOf(/** @type {[string, Buffer][]} */ ([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['content.opf', opf], ['c1.xhtml', chapter(1)], ['c2.xhtml', chapter(2)]
  ].map(([name, text]) => [name, Buffer.from(text)])))
}

/**
 * A folder again somewhere else, each file under another name and not written twice: the volumes are half a gigabyte, and
 * nothing here writes in them. What is on another disk is copied. @param {string} from @param {string} to @param {(path: string) => boolean} [filter]
 */
export const again = (from, to, filter = () => true) => cp(from, to, {
  recursive: true,
  filter: async (path, at) => {
    if (!filter(path)) return false
    if ((await stat(path)).isDirectory()) return true
    await mkdir(dirname(at), { recursive: true })
    return link(path, at).then(() => false, () => true)
  }
})

/** The made-up comics with some made-up books beside them, made once. */
export async function makeShelves(to = fileURLToPath(new URL('../dist/media', import.meta.url))) {
  if (await stat(join(to, 'made.txt')).catch(() => null)) return to
  await again(await makeComics(), to, (path) => !path.endsWith('made.txt'))
  for (const [author, title] of BOOKS) {
    const at = join(to, 'Books', author, `${title}.epub`)
    await mkdir(dirname(at), { recursive: true })
    await writeFile(at, epubOf(author, title))
  }
  await writeFile(join(to, 'made.txt'), 'made up by tools/made-shelves.mjs')
  return to
}
