// The reading options of a comic and of a book: the same button in the same place of the bar, and in its panel the same lines in the same order.
import { filled, icon } from '../parts.js'

/** @param {string} label @param {number} most @param {number} value @param {(v: number) => void} act */
export function slider(label, most, value, act) {
  const s = document.createElement('input')
  Object.assign(s, { type: 'range', min: 0, max: most, step: 1, ariaLabel: label })
  s.value = String(value)
  filled(s)
  s.addEventListener('input', () => {
    filled(s)
    act(Number(s.value))
  })
  return s
}

/** Letters where there are letters to choose, and a sun where there is only light. @param {boolean} letters @param {string} label */
export function optionsButton(letters, label) {
  const b = document.createElement('button')
  b.type = 'button'
  b.ariaLabel = b.title = label
  if (letters) {
    b.className = 'reader-letters'
    b.textContent = 'Aa'
  } else b.append(icon('sun'))
  return b
}

/** What the panel is, in full, over what it has. @param {string} label */
export function panelTitle(label) {
  const title = document.createElement('h2')
  title.textContent = label
  return title
}

/**
 * The warm light and the sound of the paper. The light is seen as it moves; the sound is heard once let go.
 * @param {import('./reader.js').Tastes} mode @param {typeof import('./words.js').WORDS.en} words @param {'en' | 'es'} language @param {(which: keyof import('./reader.js').Tastes) => void} tasted
 */
export function tasteLines(mode, words, language, tasted) {
  /** @type {(() => void)[]} */
  const levels = []
  const lines = (/** @type {const} */ (['light', 'sound'])).map((which) => {
    const line = document.createElement('label')
    line.className = 'reader-taste'
    const value = document.createElement('output')
    const say = () => { value.textContent = mode[which] ? `${Math.round(mode[which] * 100)}${language === 'es' ? ' %' : '%'}` : words.off }
    const s = slider(words[which], 20, mode[which] * 20, (v) => {
      mode[which] = v / 20
      say()
      if (which === 'light') tasted(which)
    })
    if (which === 'sound') s.addEventListener('change', () => tasted(which))
    say()
    levels.push(() => {
      s.value = String(mode[which] * 20)
      filled(s)
      say()
    })
    line.append(Object.assign(document.createElement('span'), { textContent: words[which] }), s, value)
    return line
  })
  /** `tell`: they were changed from outside the panel. */
  return { lines, tell: () => { for (const each of levels) each() } }
}
