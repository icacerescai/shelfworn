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

/** The page's own colours are in its style sheets, by name (public/style.css). */
export function lightPage() {
  if (LIGHT) document.documentElement.dataset.theme = 'light'
}
