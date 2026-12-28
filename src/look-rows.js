// The two choices of how the app looks, its theme and its background, in one piece: whoever shows them gives the way to draw a row
// of choices, and puts `row` where it goes. They are not one list, for each theme goes with each background.
import { THEMES } from './theme.js'
import { BACKGROUNDS } from './backdrop.js'

/**
 * @typedef {{ theme: () => import('./theme.js').Theme, setTheme: (theme: import('./theme.js').Theme) => void,
 *   background: () => import('./backdrop.js').BackgroundId, setBackground: (id: import('./backdrop.js').BackgroundId) => void }} Looks
 */
/**
 * @param {Looks} looks
 * @param {(keys: string[], act: (key: string) => void) => HTMLElement} choice a row of buttons, each with its key and a place for its name
 */
export function createLookRows(looks, choice) {
  const rows = [
    { word: 'look_theme', row: choice([...THEMES], (key) => looks.setTheme(/** @type {import('./theme.js').Theme} */ (key))), now: looks.theme },
    { word: 'look_background', row: choice(BACKGROUNDS.map((b) => b.id), (key) => looks.setBackground(/** @type {import('./backdrop.js').BackgroundId} */ (key))), now: looks.background }
  ].map(({ word, row, now }) => {
    const label = document.createElement('p')
    label.className = 'sec-label'
    row.dataset.setting = word
    row.setAttribute('role', 'group')
    return { word, row, now, label }
  })
  const row = document.createElement('section')
  row.className = 'look-group look-rows'
  row.append(...rows.flatMap(({ label, row }) => [label, row]))
  return {
    row,
    /** Says its names and which are chosen. @param {typeof import('./words.js').WORDS.en} words */
    draw(words) {
      const word = (/** @type {string} */ key) => words[/** @type {'look_theme'} */ (key)]
      for (const { word: name, row, now, label } of rows) {
        if (label.textContent !== word(name)) {
          label.textContent = word(name)
          row.setAttribute('aria-label', word(name))
        }
        for (const e of row.children) {
          const key = /** @type {HTMLElement} */ (e).dataset.key
          const says = word(`${name}_${key}`)
          const on = String(key === now())
          if (e.firstElementChild && e.firstElementChild.textContent !== says) e.firstElementChild.textContent = says
          if (e.getAttribute('aria-pressed') !== on) e.setAttribute('aria-pressed', on)
        }
      }
    }
  }
}
