// EPUB 2 & EPUB 3 reader (fixed layout AND reflowable) over Shelfworn's hardened range-based ZIP reader.
// Detects DRM via META-INF/encryption.xml (ignoring benign font obfuscation), extracts cover, metadata, TOC,
// routes pure-image fixed-layout EPUBs directly to Shelfworn's WebGL page reader, and sanitizes text chapters cleanly.
import { dirname } from 'node:path'
import { fail, isSafePath, LIMITS } from './common.mjs'
import { assertNoEntities, bookImageMime, decodeEntities, parseAttrs, resolveBookPath, sanitizeBookHtml } from './html-safe.mjs'
import { anySpace, bare, elementIn, elementsIn, find, saidOf, tagIn, tagsIn } from './markup.mjs'
import { openZipContainer } from './zip-raw.mjs'

const FONT_OBFUSCATION = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC'
])
const FONT_EXT = /\.(?:ttf|otf|woff2?)$/i

/** What the last attribute of a name says in the first tag that has it: in what is locked, what by and which file. @param {string} block @param {string} tag @param {string} name */
function lockSays(block, tag, name) {
  const from = new RegExp(`${tag}\\b`, 'gi')
  /** @type {{ start: number, value: string }[]} */
  const said = [...saidOf(block, name)].filter(({ value }) => value)
  let next = 0
  while (from.exec(block)) {
    const close = block.indexOf('>', from.lastIndex)
    const end = close < 0 ? block.length : close
    let last = null
    for (; next < said.length && said[next].start < end; next++) if (said[next].start >= from.lastIndex) last = said[next].value
    if (last !== null) return last
    from.lastIndex = end
  }
  return ''
}

/** Checks `META-INF/encryption.xml` and `META-INF/license.lcpl` for real book DRM (never decrypted). @param {Awaited<ReturnType<typeof openZipContainer>>} zip */
async function checkEpubDrm(zip) {
  if (zip.has('META-INF/license.lcpl') || zip.has('META-INF/rights.xml')) {
    const enc = zip.get('META-INF/encryption.xml')
    if (enc) fail('drm')
  }
  const encBytes = await zip.read('META-INF/encryption.xml', LIMITS.xml)
  if (!encBytes) return
  const xml = encBytes.toString('utf8')
  assertNoEntities(xml)
  const blocks = [...elementsIn(xml, anySpace('EncryptedData'))]
  if (!blocks.length && /EncryptedData/i.test(xml)) fail('drm')
  for (const { inner } of blocks) {
    const alg = lockSays(inner, 'EncryptionMethod', 'Algorithm')
    const uri = lockSays(inner, 'CipherReference', 'URI')
    if (FONT_OBFUSCATION.has(alg) && FONT_EXT.test(uri)) continue // Benign font obfuscation, not DRM
    fail('drm')
  }
}

/** Finds the OPF package path from `META-INF/container.xml`. @param {Awaited<ReturnType<typeof openZipContainer>>} zip */
async function findOpfPath(zip) {
  const bytes = await zip.read('META-INF/container.xml', LIMITS.xml)
  if (!bytes) fail('invalid_epub')
  const xml = bytes.toString('utf8')
  assertNoEntities(xml)
  const root = tagIn(xml, 'rootfile')
  if (!root) fail('invalid_epub')
  const attrs = parseAttrs(root.attrs)
  const fullPath = (attrs['full-path'] ?? '').replaceAll('\\', '/').replace(/^\.\//, '')
  if (!fullPath || !isSafePath(fullPath)) fail('unsafe_path')
  return fullPath
}

/** Extracts text inside the first matching XML tag (ignoring namespace prefixes). @param {string} xml @param {string} localName */
function firstTagText(xml, localName) {
  const found = elementIn(xml, anySpace(localName))
  return found ? decodeEntities(bare(found.inner)).replace(/\s+/g, ' ').trim().slice(0, 300) : ''
}

/** The part of a book's navigation with its chapters, when it says which it is. @param {string} html */
function tocBlock(html) {
  for (let nav = tagIn(html, 'nav'); nav; nav = tagIn(html, 'nav', nav.end)) {
    for (const { value } of saidOf(nav.attrs, 'epub:type')) if (/\btoc\b/i.test(value)) return elementIn(html, 'nav', nav.start)?.inner ?? html
  }
  return html
}

/** The chapters in the older list of them: of each point its text, and then where it goes. @param {string} xml @returns {Generator<{ label: string, attrs: string }>} */
function* navPoints(xml) {
  for (let at = 0; ;) {
    const point = tagIn(xml, 'navPoint', at)
    const from = point && find('<text>', xml, point.end)
    const to = from && find('<\\/text>', xml, from.end)
    const content = to && tagIn(xml, 'content', to.end)
    if (!content) return
    yield { label: xml.slice(from.end, to.start), attrs: content.attrs }
    at = content.end
  }
}

/** Parses EPUB 3 Nav or EPUB 2 NCX table of contents into `{ id, title, href, chapter }[]`. @param {Awaited<ReturnType<typeof openZipContainer>>} zip @param {string} opfDir @param {{ href: string, mediaType: string, properties: string } | null} navItem @param {{ href: string } | null} ncxItem @param {(path: string) => number | undefined} chapterAt */
async function parseToc(zip, opfDir, navItem, ncxItem, chapterAt) {
  /** @type {import('./common.mjs').TocEntry[]} */
  const out = []
  if (navItem) {
    const navPath = resolveBookPath(opfDir, navItem.href)
    const raw = navPath ? await zip.read(navPath, LIMITS.xml) : null
    if (raw && navPath) {
      const html = raw.toString('utf8')
      assertNoEntities(html)
      const navDir = dirname(navPath) === '.' ? '' : dirname(navPath)
      let idx = 0
      for (const link of elementsIn(tocBlock(html), 'a')) {
        const attrs = parseAttrs(link.attrs)
        const title = decodeEntities(bare(link.inner)).replace(/\s+/g, ' ').trim().slice(0, 200)
        const [rawHref = '', rawHash = ''] = (attrs.href ?? '').split('#')
        const resolved = rawHref ? resolveBookPath(navDir, rawHref) : null
        if (title && resolved) {
          out.push({ id: `toc-${idx++}`, title, href: resolved, ...(rawHash ? { hash: rawHash } : {}), chapter: chapterAt(resolved) ?? 0 })
        }
      }
      if (out.length) return out
    }
  }
  if (ncxItem) {
    const ncxPath = resolveBookPath(opfDir, ncxItem.href)
    const raw = ncxPath ? await zip.read(ncxPath, LIMITS.xml) : null
    if (raw && ncxPath) {
      const xml = raw.toString('utf8')
      assertNoEntities(xml)
      const ncxDir = dirname(ncxPath) === '.' ? '' : dirname(ncxPath)
      let idx = 0
      for (const point of navPoints(xml)) {
        const title = decodeEntities(bare(point.label)).replace(/\s+/g, ' ').trim().slice(0, 200)
        const attrs = parseAttrs(point.attrs)
        const [rawSrc = '', rawHash = ''] = (attrs.src ?? '').split('#')
        const resolved = rawSrc ? resolveBookPath(ncxDir, rawSrc) : null
        if (title && resolved) {
          out.push({ id: `toc-${idx++}`, title, href: resolved, ...(rawHash ? { hash: rawHash } : {}), chapter: chapterAt(resolved) ?? 0 })
        }
      }
    }
  }
  return out
}

/** Whether a book says that its pages are drawn already. @param {string} opfXml */
function saysPrePaginated(opfXml) {
  const said = /\s*pre-paginated\s*<\/meta>/iy
  for (const { attrs, end } of tagsIn(opfXml, 'meta')) {
    said.lastIndex = end
    if (/property\s*=\s*["']rendition:layout["']/i.test(attrs) && said.test(opfXml)) return true
  }
  return false
}

/** Checks if a fixed-layout spine XHTML page wraps a single pure image (comic/manga FXL). @param {string} xhtml @param {string} baseDir @param {Awaited<ReturnType<typeof openZipContainer>>} zip */
function extractSingleImage(xhtml, baseDir, zip) {
  const body = elementIn(xhtml, 'body')?.inner ?? xhtml
  const strippedText = bare(body).replace(/\s+/g, '')
  if (strippedText.length > 40) return null // Has real text content, not pure image page
  const srcs = []
  for (const image of tagsIn(body, '(?:img|image)')) {
    const attrs = parseAttrs(image.attrs)
    const s = attrs.src || attrs.href || attrs['xlink:href']
    if (s) srcs.push(s)
  }
  if (srcs.length !== 1) return null
  const resolved = resolveBookPath(baseDir, srcs[0])
  if (!resolved || !bookImageMime(resolved) || !zip.has(resolved)) return null
  return resolved
}

/** Whether `head` looks like a ZIP carrying an EPUB mimetype header at offset 30. @param {Buffer} head */
export function looksEpub(head) {
  if (head.length < 58) return false
  if (head[0] !== 0x50 || head[1] !== 0x4b || head[2] !== 0x03 || head[3] !== 0x04) return false
  return head.toString('latin1', 30, 58).includes('mimetypeapplication/epub+zip')
}

/**
 * Opens an EPUB 2 or EPUB 3 file (fixed-layout or reflowable) by byte ranges.
 * @param {string} path
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openEpub(path) {
  const zip = await openZipContainer(path)
  await checkEpubDrm(zip)
  const opfPath = await findOpfPath(zip)
  const opfBytes = await zip.read(opfPath, LIMITS.xml * 4)
  if (!opfBytes) fail('invalid_epub')
  const opfXml = opfBytes.toString('utf8')
  assertNoEntities(opfXml)

  const opfDir = dirname(opfPath) === '.' ? '' : dirname(opfPath)
  const title = firstTagText(opfXml, 'title')
  const author = firstTagText(opfXml, 'creator')
  const dateText = firstTagText(opfXml, 'date')
  const yearMatch = /([12]\d{3})/.exec(dateText)
  const year = yearMatch ? Number(yearMatch[1]) : null
  const language = firstTagText(opfXml, 'language') || null

  // Parse manifest items
  /** @type {Map<string, { id: string, href: string, mediaType: string, properties: string }>} */
  const manifest = new Map()
  for (const { attrs } of tagsIn(opfXml, 'item')) {
    const a = parseAttrs(attrs)
    if (a.id && a.href) {
      manifest.set(a.id, { id: a.id, href: a.href, mediaType: (a['media-type'] ?? '').toLowerCase(), properties: a.properties ?? '' })
    }
  }

  // Parse spine & reading direction
  const spineOpen = tagIn(opfXml, 'spine')
  if (!spineOpen) fail('invalid_epub')
  const spineAttrs = parseAttrs(spineOpen.attrs)
  const ppd = (spineAttrs['page-progression-direction'] ?? '').toLowerCase()
  const rtl = ppd === 'rtl' ? true : ppd === 'ltr' ? false : null
  // Japanese and Chinese go to that side because they are written downwards. Here their letters are laid across, and so are their pages.
  const across = rtl && /^(?:ja|zh)\b/i.test(language ?? '') ? false : rtl
  const ncxId = spineAttrs.toc ?? ''

  /** @type {{ id: string, path: string, properties: string, size: number }[]} */
  const spine = []
  for (const { attrs } of tagsIn(elementIn(opfXml, 'spine')?.inner ?? '', 'itemref')) {
    const a = parseAttrs(attrs)
    if (a.linear === 'no') continue
    const item = a.idref ? manifest.get(a.idref) : null
    if (!item) continue
    const resolved = resolveBookPath(opfDir, item.href)
    if (!resolved) continue
    const entry = zip.get(resolved)
    if (!entry) continue
    spine.push({ id: item.id, path: resolved, properties: a.properties ?? '', size: entry.unpacked })
  }
  if (!spine.length) fail('no_pages')

  // Detect fixed-layout (EPUB 3 rendition:layout = pre-paginated)
  const isFxl = saysPrePaginated(opfXml) ||
    spine.some((s) => /\brendition:layout-pre-paginated\b/.test(s.properties))

  // Locate cover image (EPUB 3 properties="cover-image" OR EPUB 2 <meta name="cover" content="id">)
  let coverPath = /** @type {string | null} */ (null)
  for (const item of manifest.values()) {
    if (/\bcover-image\b/.test(item.properties)) {
      coverPath = resolveBookPath(opfDir, item.href)
      break
    }
  }
  if (!coverPath) {
    for (const { attrs } of tagsIn(opfXml, 'meta')) {
      const a = parseAttrs(attrs)
      if (a.name?.toLowerCase() === 'cover' && a.content) {
        const item = manifest.get(a.content)
        if (item) coverPath = resolveBookPath(opfDir, item.href)
        break
      }
    }
  }

  // Fixed-layout fast path: if every spine page is a single-image wrapper (manga/comics FXL), serve directly as WebGL pages!
  if (isFxl && spine.length <= LIMITS.entries) {
    /** @type {string[]} */
    const fxlImages = []
    /** The image of each page, looked for once: a book can name the same page as often as it likes. @type {Map<string, string | null>} */
    const imageOf = new Map()
    let allImages = true
    for (const s of spine) {
      if (bookImageMime(s.path)) {
        fxlImages.push(s.path)
        continue
      }
      let img = imageOf.get(s.path)
      if (img === undefined) {
        const raw = await zip.read(s.path, LIMITS.textChapter)
        img = raw && extractSingleImage(raw.toString('utf8'), dirname(s.path) === '.' ? '' : dirname(s.path), zip)
        imageOf.set(s.path, img)
      }
      if (!img) { allImages = false; break }
      fxlImages.push(img)
    }
    if (allImages && fxlImages.length) {
      const fxlSignals = [title, firstTagText(opfXml, 'subject'), firstTagText(opfXml, 'type'), firstTagText(opfXml, 'description')].join(' ')
      const looksBookFxl = !rtl && !/\b(?:manga|comics?|graphic\s+novel|bande\s+dessin|historieta|manhwa|manhua)\b/i.test(fxlSignals) &&
        /\b(?:novel|fiction|children|picture\s+book|textbook|non-?fiction|manual|essay|biography|atlas|catalog)\b/i.test(fxlSignals)
      /** @type {import('./common.mjs').VolumeKind} */
      const fxlKind = looksBookFxl ? 'book' : 'comic'
      return {
        format: 'epub',
        mode: 'pages',
        kind: fxlKind,
        book: fxlKind === 'book',
        pages: fxlImages.length,
        strangers: 0,
        info: async () => ({ title: title || null, author: author || null, year, rtl: rtl ?? false, kind: fxlKind, book: fxlKind === 'book', language }),
        async page(number) {
          if (!Number.isInteger(number) || number < 0 || number >= fxlImages.length) fail('page_not_found')
          const bytes = await zip.read(fxlImages[number], LIMITS.page)
          if (!bytes) fail('page_not_found')
          return bytes
        }
      }
    }
  }

  // Reflowable (or rich HTML FXL) text book
  const navItem = [...manifest.values()].find((i) => /\bnav\b/.test(i.properties)) ?? null
  const ncxItem = (ncxId ? manifest.get(ncxId) : null) ?? [...manifest.values()].find((i) => i.mediaType === 'application/x-dtbncx+xml') ?? null
  /** Which chapter each file is, the first when it is several; without telling capitals apart. @type {Map<string, number>} */
  const chapters = new Map()
  spine.forEach(({ path }, i) => { if (!chapters.has(path.toLowerCase())) chapters.set(path.toLowerCase(), i) })
  const chapterAt = (/** @type {string} */ path) => chapters.get(path.toLowerCase())
  const totalHtmlBytes = spine.reduce((sum, s) => sum + s.size, 0)
  const estimatedPages = Math.max(16, Math.min(2000, Math.round(totalHtmlBytes / 2400)))

  /** @type {import('./common.mjs').TocEntry[] | null} */
  let cachedToc = null
  const getToc = async () => (cachedToc ??= await parseToc(zip, opfDir, navItem, ncxItem, chapterAt))

  return {
    format: 'epub',
    mode: 'text',
    kind: 'book',
    book: true,
    pages: estimatedPages,
    chapters: spine.length,
    strangers: 0,
    info: async () => ({ title: title || null, author: author || null, year, rtl: across ?? false, kind: 'book', book: true, language }),
    cover: async () => (coverPath && bookImageMime(coverPath) ? zip.read(coverPath, LIMITS.page) : null),
    toc: getToc,
    async chapter(index) {
      if (!Number.isInteger(index) || index < 0 || index >= spine.length) fail('page_not_found')
      const item = spine[index]
      const raw = await zip.read(item.path, LIMITS.textChapter)
      if (!raw) fail('page_not_found')
      const baseDir = dirname(item.path) === '.' ? '' : dirname(item.path)
      const toc = await getToc()
      const tocTitle = toc.find((t) => t.chapter === index)?.title || `${index + 1}`
      const html = sanitizeBookHtml(raw.toString('utf8'), {
        resolveImage(src) {
          // Some books name their files with the percent signs that others only write in the address.
          for (const said of [src, src.replaceAll('%', '%25')]) {
            const resolved = resolveBookPath(baseDir, said)
            if (resolved && bookImageMime(resolved) && zip.has(resolved)) return resolved
          }
          return null
        },
        resolveLink(href) {
          if (href.startsWith('#')) return href
          const [filePart, hash] = href.split('#')
          const resolved = resolveBookPath(baseDir, filePart)
          if (!resolved) return null
          const ch = chapterAt(resolved)
          return ch !== undefined ? `chapter:${ch}${hash ? `#${hash}` : ''}` : null
        }
      })
      return { index, title: tocTitle, html, base: baseDir }
    },
    async resource(href) {
      const clean = href.replaceAll('\\', '/').replace(/^\//, '')
      if (!isSafePath(clean)) fail('unsafe_path')
      const type = bookImageMime(clean)
      if (!type) return null
      const bytes = await zip.read(clean, LIMITS.page)
      return bytes ? { bytes, type } : null
    }
  }
}
