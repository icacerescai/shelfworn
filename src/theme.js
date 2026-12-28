// A light Shelfworn: a trial, that nothing in the menu turns on. `?theme=light` does, and the app stays black without it. `&glass=raw`,
// `edge` or `tray` says how the clear plastic is seen on it, and `&backdrop=day` puts a room by day behind instead of the plain cream.
const asked = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search)

/** @typedef {'raw' | 'edge' | 'tray'} Plastic `raw`: as over black; `edge`: its edges take light instead of giving it; `tray`: that, and a dark tray under the disc */
/** What is light on the page, or null: it is black. @type {{ plastic: Plastic } | null} */
export const LIGHT = asked.get('theme') === 'light' ? { plastic: /** @type {const} */ (['raw', 'edge', 'tray']).find((g) => g === asked.get('glass')) ?? 'edge' } : null

/** Old white plastic, panels, lines, ink and the second ink. */
export const CREAM = '#e6d6ab', PANEL = '#f2e8cb', LINE = '#c9b683', INK = '#1c1722', FAINT = '#5a4d52'

/** @param {string} css @returns {[number, number, number]} from 0 to 255 */
const parts = (css) => /** @type {[number, number, number]} */ ([1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16)))
const linear = (/** @type {number} */ v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
/** What the last pass, which holds back what is brightest, has to be given for a colour to come out as it is written. @param {string} css @returns {[number, number, number]} */
export const lit = (css) => /** @type {[number, number, number]} */ (parts(css).map((v) => linear(v / 255)).map((v) => (v > 0.75 ? 0.75 - Math.log(1 - (v - 0.75) / 0.25) / 2.2 : v)))
/** A piece of a shader that is only there when the page is light. @param {string} text */
export const inLight = (text) => (LIGHT ? `#define LIGHT\n${LIGHT.plastic === 'raw' ? '' : '#define EDGES\n'}${text}` : text)

/** A colour of the page, by what it is for. @param {number} r @param {number} g @param {number} b @param {number} a @param {string} what the property it is in */
function turned(r, g, b, a, what) {
  const bright = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const said = (/** @type {string} */ css, alpha = a) => `rgb(${parts(css).join(' ')} / ${Math.round(alpha * 1000) / 1000})`
  if (Math.max(r, g, b) - Math.min(r, g, b) > 90) return bright > 170 ? said(r > 250 && b < 145 && g < 200 ? '#8a3a12' : INK) : null // what warns; pink stays
  if (bright > 150) return said(bright > 215 || a < 1 ? INK : FAINT)
  if (bright > 60) return null
  if (what === 'box-shadow') return `rgb(92 62 20 / ${Math.round(a * 550) / 1000})`
  return said(PANEL, what === 'text-shadow' ? a * 0.8 : a > 0.6 ? 1 - (1 - a) * 0.3 : a)
}
/** @param {string} text @param {string} what */
const lighten = (text, what) => text
  .replace(/#[0-9a-f]{3}\b(?![0-9a-f])/gi, (h) => `#${[...h.slice(1)].map((c) => c + c).join('')}`)
  .replace(/#([0-9a-f]{6})\b/gi, (h) => `rgb(${parts(h).join(' ')})`)
  .replace(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)/g, (whole, r, g, b, a = '1') => turned(Number(r), Number(g), Number(b), Number(a), what) ?? whole)

/** Turns the page's own style sheets over: what is read goes dark and what is under it light. A trial's way: for good, each would have its name. */
export function lightPage() {
  if (!LIGHT) return
  const done = new WeakSet()
  /** @param {CSSRuleList} rules @param {boolean} book of a book of text its paper has its own colours, and only what floats over it is the page's */
  const each = (rules, book) => {
    for (const rule of rules) {
      const { style, cssRules, selectorText = '' } = /** @type {any} */ (rule)
      if (book && !cssRules?.length && !/-(bar|panel|opt)\b|-book$/.test(selectorText)) continue
      if (style) for (const what of [...style]) {
        if (/mask/.test(what)) continue
        const was = style.getPropertyValue(what)
        const now = lighten(was, what)
        if (now !== was) style.setProperty(what, now, style.getPropertyPriority(what))
      }
      if (cssRules?.length) each(cssRules, book)
    }
  }
  const all = () => {
    for (const sheet of document.styleSheets) {
      if (done.has(sheet) || !sheet.href ) continue
      try {
        each(sheet.cssRules, /text-reader/.test(sheet.href))
        done.add(sheet)
      } catch { /* it has not come yet */ }
    }
  }
  all()
  // Dark letters on light are drawn thinner than light ones on dark: a little more weight makes up for it.
  document.styleSheets[0].insertRule('#menu, #views, #media, #help { font-weight: 540 }', 0)
  // And what is faint by being half there is fainter on light.
  document.styleSheets[0].insertRule('body #keys h2, body #keys section:last-child { opacity: 0.82 }', 0)
  document.addEventListener('load', all, true)
  const root = document.documentElement.style
  for (const [name, value] of Object.entries({ 'color-scheme': 'light', 'accent-color': INK, '--cream': INK, '--ash': FAINT, '--night': PANEL, '--glass': `rgb(${parts(PANEL).join(' ')} / 0.94)`, '--edge': `inset 0 0 0 1px ${LINE}` })) root.setProperty(name, value)
  document.body.style.background = root.background = CREAM
}
