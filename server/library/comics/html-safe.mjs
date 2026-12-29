// Safe XML entity decoding, path normalization, and strict HTML/XHTML sanitization for EPUB, MOBI/AZW3, and FB2.
// Never expands DTD entities (XXE/billion-laughs safe) and strips all scripts, event handlers, iframes, and external URLs.
import { fail } from './common.mjs'
import { anySpace, between, elementIn, elementsIn, tagsIn, upToLastTag, without } from './markup.mjs'

const HTML_ENTITIES = /** @type {Record<string, string>} */ ({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', copy: '©', reg: '®', trade: '™',
  laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿', bull: '•', middot: '·', sect: '§', deg: '°'
})

/** Rejects DTD entity declarations (`<!ENTITY`) to prevent XXE and billion-laughs attacks. @param {string} xml */
export function assertNoEntities(xml) {
  if (/<!\s*ENTITY\b/i.test(xml)) fail('xml_entities')
}

/** Decodes standard XML/HTML character references safely. @param {string} text */
export function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, name) => {
    if (name.startsWith('#x') || name.startsWith('#X')) {
      const cp = parseInt(name.slice(2), 16)
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    }
    if (name.startsWith('#')) {
      const cp = parseInt(name.slice(1), 10)
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    }
    return HTML_ENTITIES[name.toLowerCase()] ?? all
  })
}

/** Escapes text for safe insertion into HTML text nodes or attributes. @param {string} text */
const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Parses HTML/XML tag attributes into a lowercased map. @param {string} attrText */
export function parseAttrs(attrText) {
  /** @type {Record<string, string>} */
  const out = {}
  // Its name first, whole, and then what it says: looked for together, a long name with nothing after it would be tried from each of its letters.
  const names = /[^\s=/>]+/g
  const value = /\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/y
  for (let name; (name = names.exec(attrText));) {
    value.lastIndex = names.lastIndex
    const m = value.exec(attrText)
    if (!m) continue
    out[name[0].toLowerCase()] = decodeEntities(m[1] ?? m[2] ?? m[3] ?? '')
    names.lastIndex = value.lastIndex
  }
  return out
}

/** Resolves a relative href inside an archive against `baseDir`, returning null if it escapes root or is external. @param {string} baseDir @param {string} href */
export function resolveBookPath(baseDir, href) {
  const clean = href.split('#')[0].split('?')[0].trim()
  if (!clean) return null
  if (/^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith('//')) return null
  let decoded = clean
  try { decoded = decodeURIComponent(clean) } catch { /* keep raw */ }
  const combined = clean.startsWith('/') ? decoded.slice(1) : baseDir ? `${baseDir}/${decoded}` : decoded
  /** @type {string[]} */
  const parts = []
  for (const seg of combined.replaceAll('\\', '/').split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(seg)
  }
  return parts.join('/')
}

const ALLOWED_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'span', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav',
  'blockquote', 'pre', 'code', 'em', 'i', 'strong', 'b', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'cite', 'q', 'abbr', 'dfn', 'kbd', 'samp', 'var', 'time',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'br', 'hr', 'wbr',
  'figure', 'figcaption', 'img', 'a',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'ruby', 'rt', 'rp', 'bdi', 'bdo'
])
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'applet', 'form', 'input', 'button', 'select', 'textarea', 'noscript', 'template', 'head', 'title', 'meta', 'link', 'audio', 'video', 'canvas', 'math'])
const VOID_TAGS = new Set(['br', 'hr', 'img', 'wbr'])

/**
 * Sanitizes book XHTML/HTML into safe, self-contained HTML for the text reader.
 * Strips all scripts, styles, iframes, forms, event handlers, and external URLs; rewrites local images via `resolveImage`.
 * @param {string} rawHtml
 * @param {{ resolveImage?: (src: string) => string | null, resolveLink?: (href: string) => string | null }} [hooks]
 */
export function sanitizeBookHtml(rawHtml, { resolveImage = () => null, resolveLink = () => null } = {}) {
  // Extract <body>...</body> if present so <head>/<style>/<script> are discarded cleanly.
  let html = elementIn(rawHtml, 'body')?.inner ?? rawHtml
  // Remove comments and XML processing instructions
  html = without(html, between(html, '<!--', '-->'))
  html = without(html, between(html, '<?', '?>'))
  html = upToLastTag(html, (some) => some.replace(/<!DOCTYPE[^>]*>/gi, ''))
  // Convert inline <svg><image href="..."/></svg> cover/illustration wrappers into safe <img> tags before stripping SVG
  // They keep the address the book gives them: every <img> is resolved below, once.
  html = without(html, elementsIn(html, anySpace('svg')), ({ inner }) => [...tagsIn(inner, anySpace('image'))].map((image) => {
    const attrs = parseAttrs(image.attrs)
    const src = attrs.href || attrs['xlink:href']
    return src && resolveImage(src) ? `<figure class="book-fig"><img src="${escapeHtml(src)}" alt="" /></figure>` : ''
  }).join(''))
  // Strip dangerous container elements along with their content
  for (const tag of DROP_WITH_CONTENT) {
    html = without(html, elementsIn(html, tag))
    html = without(html, tagsIn(html, tag))
  }

  // Rewrite every remaining tag against the strict allowlist, in one pass over the whole text: a `<` that begins none is only
  // a letter, and is written as one, or what is left when others go could join into a tag that nobody looked at.
  const end = html.lastIndexOf('>') + 1
  return html.slice(0, end).replace(/<(?:(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>|([!?/][^>]*>)?)/g, (_, close, rawTag, rawAttrs, selfClose, nothing) => {
    if (!rawTag) return nothing ? '' : '&lt;'
    const tag = rawTag.toLowerCase().replace(/^.*:/, '')
    if (!ALLOWED_TAGS.has(tag)) return ''
    if (close) return VOID_TAGS.has(tag) ? '' : `</${tag}>`
    const attrs = parseAttrs(rawAttrs)
    /** @type {string[]} */
    const kept = []
    if (attrs.id && /^[A-Za-z0-9_.:-]+$/.test(attrs.id)) kept.push(`id="${escapeHtml(attrs.id)}"`)
    else if (tag === 'a' && attrs.name && /^[A-Za-z0-9_.:-]+$/.test(attrs.name)) kept.push(`id="${escapeHtml(attrs.name)}"`)
    if (attrs.dir && (attrs.dir === 'ltr' || attrs.dir === 'rtl' || attrs.dir === 'auto')) kept.push(`dir="${attrs.dir}"`)
    if (attrs.lang && /^[A-Za-z0-9-]+$/.test(attrs.lang)) kept.push(`lang="${escapeHtml(attrs.lang)}"`)
    if (tag === 'img') {
      const src = attrs.src ? resolveImage(attrs.src) : null
      if (!src) return ''
      kept.push(`src="${escapeHtml(src)}"`, `alt="${escapeHtml((attrs.alt ?? '').slice(0, 200))}"`)
      return `<img ${kept.join(' ')} />`
    }
    if (tag === 'a') {
      const href = attrs.href ? resolveLink(attrs.href) : null
      if (href) kept.push(`href="#"`, `data-book-href="${escapeHtml(href)}"`)
    }
    if (tag === 'td' || tag === 'th') {
      if (attrs.colspan && /^\d{1,2}$/.test(attrs.colspan)) kept.push(`colspan="${attrs.colspan}"`)
      if (attrs.rowspan && /^\d{1,2}$/.test(attrs.rowspan)) kept.push(`rowspan="${attrs.rowspan}"`)
    }
    const attrStr = kept.length ? ` ${kept.join(' ')}` : ''
    return VOID_TAGS.has(tag) || selfClose ? `<${tag}${attrStr} />` : `<${tag}${attrStr}>`
  }) + html.slice(end).replaceAll('<', '&lt;')
}

/** Guesses safe image MIME type from file extension for embedded book resources. @param {string} path */
export function bookImageMime(path) {
  const low = path.toLowerCase()
  if (/\.(?:jpe?g|jpe|jfif)$/.test(low)) return 'image/jpeg'
  if (low.endsWith('.png')) return 'image/png'
  if (low.endsWith('.webp')) return 'image/webp'
  if (low.endsWith('.gif')) return 'image/gif'
  if (low.endsWith('.avif')) return 'image/avif'
  return null
}
