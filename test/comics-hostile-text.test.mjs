// A book somebody made to hold up the app: its text takes time by its size, and not by its square. What is counted is
// how much more twice the text takes, so a slow or busy machine does not change the answer.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { parseAttrs, sanitizeBookHtml } from '../server/library/comics/html-safe.mjs'
import { openBook } from '../server/library/comics/volume.mjs'
import { zipOf } from '../tools/reader/zip.mjs'

/** @type {string} */
let root
before(async () => { root = await mkdtemp(join(tmpdir(), 'shelfworn-hostile-')) })
after(() => rm(root, { recursive: true, force: true }))

const K = 1 << 10
/** @param {string} piece @param {number} size */
const full = (piece, size) => piece.repeat(Math.ceil(size / piece.length)).slice(0, size)
/** The least it took of so many times, in milliseconds. @param {() => unknown} work */
async function least(work, times = 3) {
  let best = Infinity
  for (let i = 0; i < times; i++) {
    const from = performance.now()
    await work()
    best = Math.min(best, performance.now() - from)
  }
  return best
}
/**
 * Four times the text is about four times the work; by its square it would be sixteen. Below a few milliseconds
 * the clock says nothing, and there is nothing to say.
 * @param {string} what @param {number} size @param {(size: number) => () => unknown} made
 */
async function bySize(what, size, made) {
  // Disturbed every time, the small one would let work by the square pass.
  let small = await least(made(size), 12)
  const from = performance.now()
  await made(size * 4)()
  let large = performance.now() - from
  // With other tests beside it, three times were not enough for one of them to go undisturbed. Work by the square does not
  // come under it however often it is timed.
  for (let i = 0; i < 6 && large > Math.max(40, small * 9); i++) {
    large = Math.min(large, await least(made(size * 4)))
    small = Math.min(small, await least(made(size)))
  }
  assert.ok(large <= Math.max(40, small * 9), `${what}: ${small.toFixed(1)} ms for ${size} letters and ${large.toFixed(1)} ms for ${size * 4}`)
}

/** What is repeated without ever being closed, or closed only by the wrong thing. */
const CHAPTERS = {
  'only openings': '<', 'no end of a comment': '<!--', 'no end of an instruction': '<?', 'no end of a type': '<!DOCTYPE',
  'bodies': '<body>', 'drawings': '<svg>', 'drawings that do not end': '<svg ', 'images in them': '<svg><image ', 'scripts': '<script>', 'scripts that do not end': '<script ',
  'styles': '<style>', 'titles': '<title>', 'paragraphs that do not end': '<p ', 'links': '<a href="x"', 'images': '<img src="x" ', 'ends': '</p', 'references': '&amp', 'numbers': '&#1'
}
test('a chapter takes time by its size, whatever it is full of', async () => {
  for (const [what, piece] of Object.entries(CHAPTERS)) await bySize(what, 32 * K, (size) => { const text = full(piece, size); return () => sanitizeBookHtml(text) })
  await bySize('drawings with images', 32 * K, (size) => { const text = `<svg>${full('<image ', size)}</svg>`; return () => sanitizeBookHtml(text) })
})
test('nothing that is left of a text can be a tag that was not allowed', () => {
  for (const [text, says] of /** @type {const} */ ([
    ['<<x>img src=x onerror=alert(1)>', '&lt;img src=x onerror=alert(1)>'],
    ['<<x>script>alert(1)<<x>/script>', '&lt;script>alert(1)&lt;/script>'],
    ['<p>ok</p><img src=x onerror=alert(1)', '<p>ok</p>&lt;img src=x onerror=alert(1)'],
    ['<<<x>x>img src=x onerror=alert(1)>', '&lt;&lt;x>img src=x onerror=alert(1)>'],
    ['<scr<script></script>ipt>alert(1)</script>', 'alert(1)'],
    ['<<!-- -->img src=x onerror=alert(1)>', ''],
    ['<!-<!-- -->- <p>in</p>', 'in</p>'],
    ['<<!DOCTYPE x>script>alert(1)', 'alert(1)'],
    // What books do have.
    ['<p>1 < 2, <font color="red">red</font> and <o:p>Word</o:p></p>', '<p>1 &lt; 2, red and <p>Word</p></p>'],
    ['<p title="a<b">x<br/>y &lt;b&gt;</p>', '<p>x<br />y &lt;b&gt;</p>'],
    ['<p>a<![CDATA[b]]>c</p>', '<p>ac</p>']
  ])) assert.equal(sanitizeBookHtml(text), says, text)
})
test('what a tag says takes time by its size', async () => {
  for (const [what, piece] of Object.entries({ 'one long name': 'a', spaces: ' ', 'names with no value': 'a ', 'no value after it': 'a= ', 'no end of a value': 'a="', 'two marks': `a="'`, equals: '=' })) {
    await bySize(what, 16 * K, (size) => { const text = `a${full(piece, size)}`; return () => parseAttrs(text) })
  }
})

const CONTAINER = '<container><rootfiles><rootfile full-path="b.opf"/></rootfiles></container>'
const CH = '<html><body><h1>One</h1><p>Text.</p></body></html>'
/** A book with some of its parts changed. @param {{ container?: string, encryption?: string, meta?: string, items?: string, spine?: string, after?: string, nav?: string, ncx?: string, chapter?: string }} how */
function book({ container = CONTAINER, encryption, meta = '<dc:title>Book</dc:title>', items = '', spine = '<itemref idref="c"/>', after: rest = '', nav, ncx, chapter = CH }) {
  const opf = `<package><metadata>${meta}</metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/>${nav ? '<item id="nav" href="nav.xhtml" properties="nav"/>' : ''}${ncx ? '<item id="ncx" href="t.ncx" media-type="application/x-dtbncx+xml"/>' : ''}${items}</manifest><spine>${spine}</spine></package>${rest}`
  return zipOf(/** @type {[string, Buffer][]} */ ([
    ['mimetype', 'application/epub+zip'], ['META-INF/container.xml', container], ...(encryption ? [['META-INF/encryption.xml', encryption]] : []), ['b.opf', opf],
    ...(nav ? [['nav.xhtml', nav]] : []), ...(ncx ? [['t.ncx', ncx]] : []), ['c.xhtml', chapter]
  ].map(([name, text]) => [name, Buffer.from(text)])))
}
let made = 0
/** @param {string} what @param {number} size @param {(text: (piece: string) => string) => Parameters<typeof book>[0]} how */
async function opens(what, size, how) {
  /** @type {Map<number, string>} */
  const files = new Map()
  for (const some of [size, size * 4]) {
    const path = join(root, `${++made}.epub`)
    await writeFile(path, book(how((piece) => full(piece, some))))
    files.set(some, path)
  }
  await bySize(what, size, (some) => async () => {
    // What is wrong with it is said too; what counts is when.
    const b = await openBook(/** @type {string} */ (files.get(some)), 'x').catch(() => null)
    if (b?.mode !== 'text') return
    await b.toc?.()
    await b.chapter?.(0)
  })
}
test('the folders are gone through in a time by the size of what the books say of themselves', async () => {
  for (const piece of ['<', '<b', '<dc:title>', '<dc:title ', '<dc:creator>', '<meta ', '<meta property="rendition:layout"', '<meta property="rendition:layout">']) await opens(`among its names, ${piece}`, 32 * K, (text) => ({ meta: text(piece) }))
  await opens('in its title', 32 * K, (text) => ({ meta: `<dc:title>${text('<')}</dc:title>` }))
  for (const piece of ['<item ', '<item id="a" href="b" ']) await opens(`among its parts, ${piece}`, 32 * K, (text) => ({ items: text(piece) }))
  await opens('in what comes after, <spine', 32 * K, (text) => ({ after: text('<spine ') }))
  await opens('among its chapters', 32 * K, (text) => ({ spine: `<itemref idref="c"/>${text('<itemref ')}` }))
  await opens('in where it says its book is', 16 * K, (text) => ({ container: text('<rootfile ') }))
  for (const piece of ['<EncryptedData>', '<EncryptedData ', 'EncryptionMethod ']) await opens(`in what is locked, ${piece}`, 16 * K, (text) => ({ encryption: text(piece) }))
  await opens('in what one lock says', 16 * K, (text) => ({ encryption: `<EncryptedData>${text('EncryptionMethod Algorithm CipherReference URI ')}</EncryptedData>` }))
})
test('a list of chapters takes time by its size', async () => {
  for (const piece of ['<nav ', '<nav epub:type="toc">', '<nav epub:type="', '<nav epub:type="toc ', '<a>', '<a ', '<']) await opens(`in the list, ${piece}`, 16 * K, (text) => ({ nav: text(piece) }))
  await opens('in what kind of list it is', 16 * K, (text) => ({ nav: `<nav epub:type="${text('toc ')}` }))
  for (const piece of ['<navPoint>', '<navPoint ', '<navPoint><text>', '<navPoint><text>a</text>', '<navPoint><text>a</text><content ']) await opens(`in the old list, ${piece}`, 16 * K, (text) => ({ ncx: text(piece) }))
})
test('links to the chapters are looked for once each, however many there are', async () => {
  const many = (/** @type {number} */ n) => {
    const names = Array.from({ length: n }, (_, i) => `t/chapter-${i}.xhtml`)
    const opf = `<package><metadata><dc:title>Many</dc:title></metadata><manifest>${names.map((name, i) => `<item id="c${i}" href="${name}"/>`).join('')}</manifest><spine>${names.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`
    const links = `<html><body>${names.map((name) => `<a href="${name.slice(2)}#x">${name}</a>`).join('').repeat(3)}</body></html>`
    return zipOf(/** @type {[string, Buffer][]} */ ([['mimetype', 'application/epub+zip'], ['META-INF/container.xml', CONTAINER], ['b.opf', opf], ...names.map((name, i) => [name, i ? CH : links])].map(([name, text]) => [name, Buffer.from(text)])))
  }
  const files = new Map()
  for (const n of [500, 2000]) {
    files.set(n, join(root, `many-${n}.epub`))
    await writeFile(files.get(n), many(n))
  }
  const books = new Map(await Promise.all([...files].map(async ([n, path]) => /** @type {const} */ ([n, await openBook(path, 'x')]))))
  await bySize('links', 500, (n) => () => books.get(n)?.chapter?.(0))
  const last = await books.get(2000)?.chapter?.(0)
  assert.match(last?.html ?? '', /data-book-href="chapter:1999#x"/)
})
test('a page that its book names again and again is opened once', async () => {
  const opf = (/** @type {number} */ n) => `<package><metadata><meta property="rendition:layout">pre-paginated</meta></metadata><manifest><item id="p" href="p.xhtml"/><item id="i" href="i.png"/></manifest><spine>${'<itemref idref="p"/>'.repeat(n)}</spine></package>`
  const page = `<html><body><img src="i.png"/>${' '.repeat(400 * K)}</body></html>`
  const files = new Map()
  for (const n of [1, 400]) {
    files.set(n, join(root, `same-${n}.epub`))
    await writeFile(files.get(n), zipOf([['mimetype', Buffer.from('application/epub+zip')], ['META-INF/container.xml', Buffer.from(CONTAINER)], ['b.opf', Buffer.from(opf(n))], ['p.xhtml', Buffer.from(page)], ['i.png', Buffer.from('89504e470d0a1a0a', 'hex')]]))
  }
  const one = await least(() => openBook(files.get(1), 'x'))
  const many = await least(() => openBook(files.get(400), 'x'))
  assert.ok(many <= Math.max(60, one * 20), `${one.toFixed(1)} ms for one and ${many.toFixed(1)} ms for 400`)
  assert.equal((await openBook(files.get(400), 'x')).volume.pages, 400)
})
