// EPUB 2 & EPUB 3 reader (fixed layout AND reflowable) over Shelfworn's hardened range-based ZIP reader.
// Detects DRM via META-INF/encryption.xml (ignoring benign font obfuscation), extracts cover, metadata, TOC,
// routes pure-image fixed-layout EPUBs directly to Shelfworn's WebGL page reader, and sanitizes text chapters cleanly.
import { dirname } from 'node:path'
import { fail, isSafePath, LIMITS } from './common.mjs'
import { assertNoEntities, bookImageMime, decodeEntities, parseAttrs, resolveBookPath, sanitizeBookHtml } from './html-safe.mjs'
import { openZipContainer } from './zip-raw.mjs'

const FONT_OBFUSCATION = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC'
])
const FONT_EXT = /\.(?:ttf|otf|woff2?)$/i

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
  const blocks = [...xml.matchAll(/<(?:[a-z0-9_-]+:)?EncryptedData\b[\s\S]*?<\/(?:[a-z0-9_-]+:)?EncryptedData>/gi)]
  if (!blocks.length && /EncryptedData/i.test(xml)) fail('drm')
  for (const [block] of blocks) {
    const algMatch = /EncryptionMethod\b[^>]*Algorithm\s*=\s*["']([^"']+)["']/i.exec(block)
    const uriMatch = /CipherReference\b[^>]*URI\s*=\s*["']([^"']+)["']/i.exec(block)
    const alg = algMatch?.[1] ?? ''
    const uri = uriMatch?.[1] ?? ''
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
  const m = /<rootfile\b([^>]*)>/i.exec(xml)
  if (!m) fail('invalid_epub')
  const attrs = parseAttrs(m[1])
  const fullPath = (attrs['full-path'] ?? '').replaceAll('\\', '/').replace(/^\.\//, '')
  if (!fullPath || !isSafePath(fullPath)) fail('unsafe_path')
  return fullPath
}

/** Extracts text inside the first matching XML tag (ignoring namespace prefixes). @param {string} xml @param {string} localName */
function firstTagText(xml, localName) {
  const m = new RegExp(`<(?:[a-z0-9_-]+:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?${localName}>`, 'i').exec(xml)
  return m ? decodeEntities(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 300) : ''
}

/** Parses EPUB 3 Nav or EPUB 2 NCX table of contents into `{ id, title, href, chapter }[]`. @param {Awaited<ReturnType<typeof openZipContainer>>} zip @param {string} opfDir @param {{ href: string, mediaType: string, properties: string } | null} navItem @param {{ href: string } | null} ncxItem @param {string[]} spinePaths */
async function parseToc(zip, opfDir, navItem, ncxItem, spinePaths) {
  /** @type {import('./common.mjs').TocEntry[]} */
  const out = []
  const chapterIndexFor = (/** @type {string} */ target) => {
    const low = target.toLowerCase()
    const i = spinePaths.findIndex((p) => p.toLowerCase() === low)
    return i >= 0 ? i : 0
  }
  if (navItem) {
    const navPath = resolveBookPath(opfDir, navItem.href)
    const raw = navPath ? await zip.read(navPath, LIMITS.xml) : null
    if (raw && navPath) {
      const html = raw.toString('utf8')
      assertNoEntities(html)
      const navBlock = /<nav\b[^>]*epub:type\s*=\s*["'][^"']*\btoc\b[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i.exec(html)?.[1] ?? html
      const navDir = dirname(navPath) === '.' ? '' : dirname(navPath)
      let idx = 0
      for (const m of navBlock.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
        const attrs = parseAttrs(m[1])
        const title = decodeEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 200)
        const [rawHref = '', rawHash = ''] = (attrs.href ?? '').split('#')
        const resolved = rawHref ? resolveBookPath(navDir, rawHref) : null
        if (title && resolved) {
          out.push({ id: `toc-${idx++}`, title, href: resolved, ...(rawHash ? { hash: rawHash } : {}), chapter: chapterIndexFor(resolved) })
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
      for (const m of xml.matchAll(/<navPoint\b[^>]*>[\s\S]*?<text>([\s\S]*?)<\/text>[\s\S]*?<content\b([^>]*)>/gi)) {
        const title = decodeEntities(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 200)
        const attrs = parseAttrs(m[2])
        const [rawSrc = '', rawHash = ''] = (attrs.src ?? '').split('#')
        const resolved = rawSrc ? resolveBookPath(ncxDir, rawSrc) : null
        if (title && resolved) {
          out.push({ id: `toc-${idx++}`, title, href: resolved, ...(rawHash ? { hash: rawHash } : {}), chapter: chapterIndexFor(resolved) })
        }
      }
    }
  }
  return out
}

/** Checks if a fixed-layout spine XHTML page wraps a single pure image (comic/manga FXL). @param {string} xhtml @param {string} baseDir @param {Awaited<ReturnType<typeof openZipContainer>>} zip */
function extractSingleImage(xhtml, baseDir, zip) {
  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(xhtml)?.[1] ?? xhtml
  const strippedText = body.replace(/<[^>]+>/g, '').replace(/\s+/g, '')
  if (strippedText.length > 40) return null // Has real text content, not pure image page
  const srcs = []
  for (const m of body.matchAll(/<(?:img|image)\b([^>]*)>/gi)) {
    const attrs = parseAttrs(m[1])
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
  for (const m of opfXml.matchAll(/<item\b([^>]*)>/gi)) {
    const a = parseAttrs(m[1])
    if (a.id && a.href) {
      manifest.set(a.id, { id: a.id, href: a.href, mediaType: (a['media-type'] ?? '').toLowerCase(), properties: a.properties ?? '' })
    }
  }

  // Parse spine & reading direction
  const spineOpen = /<spine\b([^>]*)>/i.exec(opfXml)
  if (!spineOpen) fail('invalid_epub')
  const spineAttrs = parseAttrs(spineOpen[1])
  const ppd = (spineAttrs['page-progression-direction'] ?? '').toLowerCase()
  const rtl = ppd === 'rtl' ? true : ppd === 'ltr' ? false : null
  const ncxId = spineAttrs.toc ?? ''

  /** @type {{ id: string, path: string, properties: string, size: number }[]} */
  const spine = []
  const spineBlock = /<spine\b[^>]*>([\s\S]*?)<\/spine>/i.exec(opfXml)?.[1] ?? ''
  for (const m of spineBlock.matchAll(/<itemref\b([^>]*)>/gi)) {
    const a = parseAttrs(m[1])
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
  const isFxl = /<meta\b[^>]*property\s*=\s*["']rendition:layout["'][^>]*>\s*pre-paginated\s*<\/meta>/i.test(opfXml) ||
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
    for (const m of opfXml.matchAll(/<meta\b([^>]*)>/gi)) {
      const a = parseAttrs(m[1])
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
    let allImages = true
    for (const s of spine) {
      if (bookImageMime(s.path)) {
        fxlImages.push(s.path)
        continue
      }
      const raw = await zip.read(s.path, LIMITS.textChapter)
      if (!raw) { allImages = false; break }
      const img = extractSingleImage(raw.toString('utf8'), dirname(s.path) === '.' ? '' : dirname(s.path), zip)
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
  const spinePaths = spine.map((s) => s.path)
  const totalHtmlBytes = spine.reduce((sum, s) => sum + s.size, 0)
  const estimatedPages = Math.max(16, Math.min(2000, Math.round(totalHtmlBytes / 2400)))

  /** @type {import('./common.mjs').TocEntry[] | null} */
  let cachedToc = null
  const getToc = async () => (cachedToc ??= await parseToc(zip, opfDir, navItem, ncxItem, spinePaths))

  return {
    format: 'epub',
    mode: 'text',
    kind: 'book',
    book: true,
    pages: estimatedPages,
    chapters: spine.length,
    strangers: 0,
    info: async () => ({ title: title || null, author: author || null, year, rtl: rtl ?? false, kind: 'book', book: true, language }),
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
          const resolved = resolveBookPath(baseDir, src)
          return resolved && bookImageMime(resolved) && zip.has(resolved) ? resolved : null
        },
        resolveLink(href) {
          if (href.startsWith('#')) return href
          const [filePart, hash] = href.split('#')
          const resolved = resolveBookPath(baseDir, filePart)
          if (!resolved) return null
          const ch = spinePaths.findIndex((p) => p.toLowerCase() === resolved.toLowerCase())
          return ch >= 0 ? `chapter:${ch}${hash ? `#${hash}` : ''}` : null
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
