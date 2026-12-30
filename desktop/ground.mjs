// What the window is painted with before the page is there, and which of its two looks Windows gives to its frame. The page keeps the
// theme in its own storage, which nobody can read before the window opens: so it says it here too, and one word of it is kept.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { CREAM, NIGHT, THEMES } from '../src/theme.js'

/**
 * @param {string} file where the word is kept
 * @param {{ themeSource: import('../src/theme.js').Theme, shouldUseDarkColors: boolean }} system Electron's nativeTheme
 * @param {boolean} [fresh] it was just installed: it begins in the light, as if that were chosen
 */
export function createGround(file, system, fresh = false) {
  /** Null for who had it before and never chose: it is all as it always was then, dark and in the frame that Windows has. @type {import('../src/theme.js').Theme | null} */
  let theme = null
  const take = (/** @type {unknown} */ said) => {
    const known = THEMES.find((t) => t === said)
    if (!known || known === theme) return false
    theme = known
    system.themeSource = known
    return true
  }
  try {
    take(readFileSync(file, 'utf8'))
  } catch { /* nothing was chosen */ }
  const ground = {
    /** @param {unknown} said @returns {boolean} whether it is another one */
    choose(said) {
      if (!take(said)) return false
      try {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, String(theme))
      } catch (error) {
        console.error(error) // the next start has the colour of before for a moment
      }
      return true
    },
    /** For the page, which may have nothing kept: null when nobody chose. */
    theme: () => theme,
    colour: () => (theme && !system.shouldUseDarkColors ? CREAM : NIGHT)
  }
  if (fresh && !theme) ground.choose('light')
  return ground
}
