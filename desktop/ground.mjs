// What the window is painted with before the page is there, and which of its two looks Windows gives to its frame. The page keeps the
// theme in its own storage, which nobody can read before the window opens: so it says it here too, and one word of it is kept.
import { readFileSync, writeFileSync } from 'node:fs'
import { CREAM, NIGHT, THEMES } from '../src/theme.js'

/**
 * @param {string} file where the word is kept
 * @param {{ themeSource: import('../src/theme.js').Theme, shouldUseDarkColors: boolean }} system Electron's nativeTheme
 */
export function createGround(file, system) {
  /** Null until somebody chooses: it is all as it always was then, dark and in the frame that Windows has. @type {import('../src/theme.js').Theme | null} */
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
  return {
    /** @param {unknown} said @returns {boolean} whether it is another one */
    choose(said) {
      if (!take(said)) return false
      try {
        writeFileSync(file, String(theme))
      } catch (error) {
        console.error(error) // the next start has the colour of before for a moment
      }
      return true
    },
    colour: () => (theme && !system.shouldUseDarkColors ? CREAM : NIGHT)
  }
}
