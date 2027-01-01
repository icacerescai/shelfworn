// The reading options of a comic and of a book: the same place of the bar, beside the menu, and in its panel the same lines in the same order.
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

/** Letters where they are what is chosen, and the sign of the settings where the pages are pictures. @param {string} label @param {boolean} letters */
export function optionsButton(label, letters) {
  const button = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: label, title: label, ariaExpanded: 'false' })
  if (letters) Object.assign(button, { className: 'reader-letters', textContent: 'Aa' })
  else button.append(icon('sliders'))
  return button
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

/**
 * The side it is read to, for the person to say: the two of them, with the one it has marked. `tell`: it was changed from outside the panel.
 * @param {boolean} rtl @param {typeof import('./words.js').WORDS.en} words @param {(rtl: boolean) => void} act
 */
export function sideLine(rtl, words, act) {
  const [line, name, group] = ['div', 'span', 'div'].map((tag) => document.createElement(tag))
  line.className = 'reader-opt'
  group.className = 'group'
  name.textContent = words.side
  const ways = [false, true].map((to) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = to ? 'reader-rtl' : 'reader-ltr'
    b.textContent = to ? words.rtl : words.ltr
    b.addEventListener('click', () => act(to))
    return b
  })
  const tell = (/** @type {boolean} */ now) => ways.forEach((b, i) => b.setAttribute('aria-pressed', String(now === Boolean(i))))
  tell(rtl)
  group.append(...ways)
  line.append(name, group)
  return { line, tell }
}

/** The volumes of its series that come before and after, where there are. @typedef {{ before: (() => void) | null, after: (() => void) | null }} Beside */
/** @param {string} name of the icon @param {string} label @param {() => void} act @param {string} [cls] */
export function signButton(name, label, act, cls = '') {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = cls
  b.ariaLabel = b.title = label
  b.append(icon(name))
  b.addEventListener('click', act)
  return b
}
/** The buttons to the volumes beside this one, those there are. @param {Beside | undefined} beside @param {{ before: string, after: string }} words */
export function besideButtons(beside, words) {
  const one = (/** @type {'before' | 'after'} */ side, /** @type {string} */ name) => {
    const act = beside?.[side]
    return act ? [signButton(name, words[side], act, `reader-${side}`)] : []
  }
  return { before: one('before', 'volumeBefore'), after: one('after', 'volumeAfter') }
}
