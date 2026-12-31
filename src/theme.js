// Dark or light: which one was chosen, or whichever the system has, and who has to know when it changes. The page's own colours are in
// its style sheets, by name (public/style.css), and `data-theme` says which; what draws asks `isLight` or waits to be told by `onTheme`.

/** @typedef {'system' | 'light' | 'dark'} Theme */
export const THEMES = /** @type {const} */ (['system', 'light', 'dark'])
/** Ash by night: the ground of the page, panels and lines; and by day old white plastic, panels, lines, ink and the second ink: those of style.css, for what is drawn. */
export const NIGHT = '#3b3435', BOARD = '#4a4242', SEAM = '#7e7272'
export const CREAM = '#e6d6ab', PANEL = '#f2e8cb', LINE = '#c9b683', INK = '#1c1722', FAINT = '#4d4146'

/** For who never chose: dark, as it always was, unless the page says light (`data-usual`, as the site does). @type {Theme} */
const usual = typeof document !== 'undefined' && document.documentElement?.dataset?.usual === 'light' ? 'light' : 'dark'
/** What was kept says, or the page's usual one. Who installs the app now is given the light one as it starts: public/theme-start.js. @param {string | null} [kept] @returns {Theme} */
export const themeFrom = (kept) => THEMES.find((t) => t === kept) ?? usual

/** @param {string} css @returns {[number, number, number]} from 0 to 1, as the page has it */
export const parts = (css) => /** @type {[number, number, number]} */ ([1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16) / 255))
/** What the last pass, which holds back what is brightest, has to be given for a colour to come out as it is written. @param {string} css @returns {[number, number, number]} */
export const lit = (css) => /** @type {[number, number, number]} */ (parts(css).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).map((v) => (v > 0.75 ? 0.75 - Math.log(1 - (v - 0.75) / 0.25) / 2.2 : v)))

const system = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null
/** @type {Set<(light: boolean) => void>} */
const told = new Set()
/** What the program around the page says the system has: a WebView can be late to know. @type {boolean | null} */
let said = null
let chosen = /** @type {Theme} */ ('dark')
let light = false
export const isLight = () => light
export const themeChosen = () => chosen
/** @param {(light: boolean) => void} hear @returns {() => void} no more */
export function onTheme(hear) {
  told.add(hear)
  return () => void told.delete(hear)
}
/** @param {Theme} theme */
export function setTheme(theme) {
  chosen = theme
  const now = chosen === 'system' ? said ?? Boolean(system?.matches) : chosen === 'light'
  if (now === light) return
  light = now
  if (typeof document !== 'undefined') {
    if (light) document.documentElement.dataset.theme = 'light'
    else delete document.documentElement.dataset.theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? CREAM : NIGHT) // the bar of a browser
  }
  for (const hear of [...told]) hear(light)
}
/** @param {boolean} night */
export function systemSays(night) {
  said = !night
  setTheme(chosen)
}
system?.addEventListener('change', () => setTheme(chosen))
/** What was chosen the last time; what keeps nothing answers null. */
function kept() {
  try {
    return localStorage.getItem('theme')
  } catch {
    return null
  }
}
if (typeof localStorage !== 'undefined' && typeof document !== 'undefined') setTheme(themeFrom(kept()))

/**
 * A material that is another by day: its program has LIGHT defined then, and `looks` is what else changes. It follows the theme until it is thrown away.
 * @template {import('three').ShaderMaterial} M @param {M} material @param {{ light: object, dark: object }} [looks] @returns {M}
 */
export function themed(material, looks) {
  if (!looks && !/#ifn?def LIGHT\b/.test(material.fragmentShader)) return material
  const turn = () => {
    const defines = { ...material.defines }
    if (light) defines.LIGHT = 1
    else delete defines.LIGHT
    Object.assign(material, looks?.[light ? 'light' : 'dark'], { defines, needsUpdate: true })
  }
  turn()
  material.addEventListener('dispose', onTheme(turn))
  return material
}
