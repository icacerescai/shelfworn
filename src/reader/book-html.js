// Rebuild a chapter as inert text and explicitly permitted HTML elements only.
const TAGS = new Set('h1 h2 h3 h4 h5 h6 p div span section article aside header footer main nav blockquote pre code em i strong b u s del ins mark small sub sup cite q abbr dfn kbd samp var time ul ol li dl dt dd br hr wbr figure figcaption img a table caption thead tbody tfoot tr th td ruby rt rp bdi bdo'.split(' '))
const HTML = 'http://www.w3.org/1999/xhtml'

/** @param {string} src @param {string} id */
function bookImage(src, id) {
  if (!/^[a-z0-9_-]+$/i.test(id)) return false
  const prefix = `/api/book/${id}/res/`
  if (!src.startsWith(prefix)) return false
  const encoded = src.slice(prefix.length)
  try {
    const path = decodeURIComponent(encoded)
    return Boolean(path && encodeURIComponent(path) === encoded && !/[\\\0]/.test(path) && !path.startsWith('/') && !path.split('/').some((part) => part === '..' || part === '.'))
  } catch { return false }
}

/** Build a new fragment; never move parsed elements or their attributes into the live document.
 * @param {string} html @param {string} id @returns {DocumentFragment} */
export function bookHtml(html, id) {
  // Template contents are inert: even resource-bearing elements do not load while parsing.
  const template = document.createElement('template')
  template.innerHTML = html
  const result = document.createDocumentFragment()
  /** @type {{ source: Node, target: Node }[]} */
  const pending = [{ source: template.content, target: result }]
  while (pending.length) {
    const { source, target } = /** @type {{ source: Node, target: Node }} */ (pending.pop())
    for (const child of source.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        target.appendChild(document.createTextNode(child.textContent ?? ''))
        continue
      }
      if (!(child instanceof Element) || child.namespaceURI !== HTML || !TAGS.has(child.localName)) continue
      const tag = child.localName
      const clean = document.createElement(tag)
      const name = child.getAttribute('id')
      const dir = child.getAttribute('dir')
      const lang = child.getAttribute('lang')
      if (name && /^[a-z0-9_.:-]+$/i.test(name)) clean.setAttribute('id', name)
      if (dir && /^(ltr|rtl|auto)$/.test(dir)) clean.setAttribute('dir', dir)
      if (lang && /^[a-z0-9-]+$/i.test(lang)) clean.setAttribute('lang', lang)
      if (tag === 'figure') clean.className = 'book-fig'
      if (tag === 'img') {
        const src = child.getAttribute('src') ?? ''
        if (!bookImage(src, id)) continue
        clean.setAttribute('src', src)
        clean.setAttribute('alt', (child.getAttribute('alt') ?? '').slice(0, 200))
      }
      if (tag === 'a') {
        const href = child.getAttribute('data-book-href') ?? ''
        if (/^(?:#[a-z0-9_.:-]+|chapter:\d+(?:#[a-z0-9_.:-]+)?)$/i.test(href)) {
          clean.setAttribute('href', '#')
          clean.setAttribute('data-book-href', href)
        }
      }
      if (tag === 'td' || tag === 'th') {
        for (const attr of ['colspan', 'rowspan']) {
          const value = child.getAttribute(attr)
          if (value && /^\d{1,2}$/.test(value)) clean.setAttribute(attr, value)
        }
      }
      target.appendChild(clean)
      pending.push({ source: child, target: clean })
    }
  }
  return result
}
