// Rebuild a chapter as inert text and explicitly permitted HTML elements only.
const TAGS = new Set('h1 h2 h3 h4 h5 h6 p div span section article aside header footer main nav blockquote pre code em i strong b u s del ins mark small sub sup cite q abbr dfn kbd samp var time ul ol li dl dt dd br hr wbr figure figcaption img a table caption thead tbody tfoot tr th td ruby rt rp bdi bdo'.split(' '))
const DROP = new Set('script style template iframe object embed applet form input button select option textarea noscript head title meta link audio video canvas svg math'.split(' '))
const HTML = 'http://www.w3.org/1999/xhtml'
/** @param {string} name */
export const bookAnchor = (name) => `shelfworn-book-anchor-${name}`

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

/** Build a new fragment; never move parsed elements or their attributes into the live document. A picture says in
 * `data-book-src` where it is, and whoever shows the chapter gets it: no server answers an `<img>` inside the Android app.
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
    if (source.nodeType === Node.TEXT_NODE) {
      target.appendChild(document.createTextNode(source.textContent ?? ''))
      continue
    }
    let into = target
    if (source instanceof Element) {
      if (source.namespaceURI !== HTML || DROP.has(source.localName)) continue
      const tag = source.localName
      if (TAGS.has(tag)) {
        const clean = document.createElement(tag)
        const name = source.getAttribute('id')
        const dir = source.getAttribute('dir')
        const lang = source.getAttribute('lang')
        if (name && /^[a-z0-9_.:-]+$/i.test(name)) clean.setAttribute('id', bookAnchor(name))
        if (dir && /^(ltr|rtl|auto)$/.test(dir)) clean.setAttribute('dir', dir)
        if (lang && /^[a-z0-9-]+$/i.test(lang)) clean.setAttribute('lang', lang)
        if (tag === 'figure') clean.className = 'book-fig'
        if (tag === 'img') {
          const src = source.getAttribute('src') ?? ''
          if (!bookImage(src, id)) continue
          clean.setAttribute('data-book-src', src)
          clean.setAttribute('alt', (source.getAttribute('alt') ?? '').slice(0, 200))
        }
        if (tag === 'a') {
          const href = source.getAttribute('data-book-href') ?? ''
          if (/^(?:#[a-z0-9_.:-]+|chapter:\d+(?:#[a-z0-9_.:-]+)?)$/i.test(href)) {
            clean.setAttribute('href', '#')
            clean.setAttribute('data-book-href', href)
          }
        }
        if (tag === 'td' || tag === 'th') {
          for (const attr of ['colspan', 'rowspan']) {
            const value = source.getAttribute(attr)
            if (value && /^\d{1,2}$/.test(value)) clean.setAttribute(attr, value)
          }
        }
        target.appendChild(clean)
        into = clean
      }
    }
    const children = source.childNodes
    for (let i = children.length - 1; i >= 0; i--) pending.push({ source: children[i], target: into })
  }
  return result
}
