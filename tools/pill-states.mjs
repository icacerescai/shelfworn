// Whether what is pressed is read on its own ground in every state it can be in: at rest, with a pointer over it, or a finger that
// has just gone, which a telephone takes for the same, with the keyboard on it, and pressed; off and on. It is asked of all that is
// pressed on what is seen now. And whether a pill with a line says what it is: it fills for as long as it is pressed, and is full
// otherwise only while it is on. tools/look.mjs asks it of every screen, web/tools/check.mjs of the site.

/** To 1, as WCAG 2 counts it: of its words, and of its drawing, which is often all it has. */
const LEAST = 4.5
/** What a hand can do to it. Nothing is pressed with a pointer that is not over it. @type {[says: string, forced: string[]][]} */
const STATES = [
  ['at rest', []],
  ['under the pointer', ['hover']],
  ['with the keyboard on it', ['focus', 'focus-visible']],
  ['tapped', ['hover', 'focus', 'focus-visible']],
  ['pressed', ['hover', 'active']],
  ['pressed, with the keyboard on it', ['hover', 'active', 'focus', 'focus-visible']]
]

/** Marks all that is pressed and seen, and says how many they are. Runs in the page. */
function mark() {
  const top = [...document.querySelectorAll('dialog[open]')].filter((d) => !d.parentElement?.closest('dialog')).at(-1) ?? document.body
  const all = [...top.querySelectorAll('button, a[href], summary')].filter((e) => {
    const r = e.getBoundingClientRect()
    return !e.closest('[disabled], [inert]') && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight
  })
  for (const e of all) e.setAttribute('data-asked', '')
  // What is measured is where a colour gets to, and not the way there.
  const still = new CSSStyleSheet()
  still.replaceSync('*, *::before, *::after { transition: none !important }')
  Object.assign(window, { pillStill: still })
  document.adoptedStyleSheets.push(still)
  return all.length
}

/** Runs in the page. */
function unmark() {
  // All is as it was before anything can move again, or it would go back little by little.
  for (const e of document.querySelectorAll('[data-asked]')) getComputedStyle(e).getPropertyValue('color')
  for (const e of document.querySelectorAll('[data-asked]')) ['data-asked', 'data-lined'].forEach((name) => e.removeAttribute(name))
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== /** @type {any} */ (window).pillStill)
}

/**
 * Each that is not read, or is full when it is not to be, or is not when it is, as it is and the other way, off or on. Nothing else of the page runs meanwhile. Runs in the page.
 * @param {number} least @param {string} says @param {string[]} forced what a hand does to it now: nothing, the first time @returns {string[]}
 */
function wrongs(least, says, forced) {
  /** @typedef {number[]} Colour red, green, blue and how much, of 1 */
  const read = (/** @type {string} */ css) => {
    const [r, g, b, a = 1] = (css.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)
    return /^color\(srgb/.test(css) ? [r, g, b, a] : [r / 255, g / 255, b / 255, a]
  }
  const over = (/** @type {Colour} */ a, /** @type {Colour} */ b) => {
    const much = a[3] + b[3] * (1 - a[3])
    return much ? [...[0, 1, 2].map((i) => (a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / much), much] : [0, 0, 0, 0]
  }
  /** What this comes to, where it is. @param {Element} e @param {'color' | 'boxShadow'} what @param {string} css */
  const comesTo = (e, what, css) => {
    const probe = e.appendChild(document.createElement('i'))
    probe.style[what] = css
    const is = getComputedStyle(probe)[what]
    probe.remove()
    return is
  }
  /** Whether its own ground is the colour of what is read, which is that of a full pill. @param {Element} e */
  const full = (e) => {
    const [its, own] = [read(comesTo(e, 'color', 'var(--read, var(--cream))')), read(getComputedStyle(e).backgroundColor)]
    return own.every((c, i) => Math.abs(c - its[i]) < 0.02)
  }
  /** Whether it is a pill with a line. A circle of glass has one too, of light, and is not one: it says that it is pressed another way. @param {Element} e */
  const lined = (e) => getComputedStyle(e).boxShadow === comesTo(e, 'boxShadow', 'var(--line-of, var(--outline))')
  const light = (/** @type {Colour} */ c) => [0.2126, 0.7152, 0.0722].reduce((sum, part, i) => sum + part * (c[i] <= 0.04045 ? c[i] / 12.92 : ((c[i] + 0.055) / 1.055) ** 2.4), 0)
  /** What is seen of this ink, and of the place it is in without it: each thing it is in adds its ground under both, and then fades and darkens both. @param {Element} from @param {string} css */
  function told(from, css) {
    let [ink, ground] = [read(css), [0, 0, 0, 0]]
    for (let e = /** @type {Element | null} */ (from); e && e !== document.body && ground[3] < 0.999; e = e.parentElement) { // the page's own ground is under the picture
      const s = getComputedStyle(e)
      const sheen = s.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/)
      const dim = Number(/brightness\(([\d.]+)\)/.exec(s.filter)?.[1] ?? 1)
      const own = sheen ? over(read(sheen[0]), read(s.backgroundColor)) : read(s.backgroundColor)
      ;[ink, ground] = [ink, ground].map((c) => over(c, own)).map(([r, g, b, a]) => [r * dim, g * dim, b * dim, a * Number(s.opacity)])
    }
    const against = (/** @type {Colour} */ under) => {
      const [a, b] = [light(over(ink, under)), light(over(ground, under))].sort((a, b) => b - a)
      return (a + 0.05) / (b + 0.05)
    }
    // Over the picture tools/legible.mjs measures it. Here, on the best that could be under it: what is faint is not read even there.
    return Math.max(against([0, 0, 0, 1]), against([1, 1, 1, 1]))
  }
  const all = [...document.querySelectorAll('[data-asked]')]
  // What takes no press while it works is faint meanwhile, as Look again while it reads, and is asked as it is once it does. In the bar nothing rests: all of it answers.
  const resting = all.filter((e) => e.matches('[aria-disabled="true"]') && !e.closest('#close-up'))
  for (const e of resting) e.setAttribute('aria-disabled', 'false')
  // The site has a button of its own that is full, the first of a page, and where the keys are in a search is told by filling it.
  const pills = all.filter((e) => !e.closest('.page, .sample-end') && !e.matches('#search-panel :is(.search-result, .key)'))
  if (!forced.length) for (const e of pills) e.toggleAttribute('data-lined', lined(e))
  /** @param {boolean} other */
  const ask = (other) => all.flatMap((e) => {
    if (other && !e.matches('[aria-pressed], [aria-expanded]')) return []
    const on = e.matches('[aria-pressed="true"], [aria-expanded="true"]')
    /** @type {Record<'word' | 'drawing', number>} */
    const is = { word: Infinity, drawing: Infinity }
    for (const part of [e, ...e.querySelectorAll('*')]) {
      if (!part.checkVisibility({ visibilityProperty: true })) continue
      if ([...part.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) is.word = Math.min(is.word, told(part, getComputedStyle(part).color))
      if (part.matches('path, circle, rect, line, polyline, polygon')) {
        const s = getComputedStyle(part)
        const drawn = s.stroke === 'none' ? s.fill : s.stroke
        if (/^(rgb|color)/.test(drawn)) is.drawing = Math.min(is.drawing, told(part, drawn))
      }
    }
    const over = e.id ? '' : e.parentElement?.closest('[id]')?.id
    const what = `${over ? `#${over} ` : ''}${e.id ? `#${e.id}` : e.className || e.tagName.toLowerCase()} "${(e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 26)}"${e.matches('[aria-pressed], [aria-expanded]') ? (on ? ', on' : ', off') : ''}`
    const pressed = forced.includes('active')
    return [
      ...(/** @type {const} */ (['word', 'drawing'])).filter((part) => is[part] < least).map((part) => `its ${part} is ${Math.round(is[part] * 100) / 100} to 1`),
      ...(pills.includes(e) && !pressed && !on && !e.matches('[aria-current]') && full(e) ? ['it is full, and it is not on'] : []),
      ...(pressed && e.hasAttribute('data-lined') && !full(e) ? ['it does not fill'] : [])
    ].map((why) => `${what}, ${says}: ${why}`)
  })
  const now = ask(false)
  const turn = () => {
    for (const e of all) for (const name of ['aria-pressed', 'aria-expanded']) if (e.hasAttribute(name)) e.setAttribute(name, String(e.getAttribute(name) !== 'true'))
  }
  turn()
  try {
    return [...now, ...ask(true)]
  } finally {
    turn()
    for (const e of resting) e.setAttribute('aria-disabled', 'true')
  }
}

/** @type {WeakMap<import('puppeteer-core').Page, Promise<import('puppeteer-core').CDPSession>>} */
const sessions = new WeakMap()

/** What is not read on its own ground, or is not as full as it is on, each with its state, and how many were asked. At rest it is as it was left: a finger that has just gone is still over it. @param {import('puppeteer-core').Page} page */
export async function pillStates(page) {
  if (!sessions.has(page)) sessions.set(page, page.createCDPSession().then(async (cdp) => {
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    return cdp
  }))
  const cdp = /** @type {import('puppeteer-core').CDPSession} */ (await sessions.get(page))
  // What a pointer does is only there for who has one, and it has to be there to be asked.
  if (await page.evaluate(() => matchMedia('(pointer: fine)').matches && !matchMedia('(hover: hover)').matches)) throw new Error('this page has a mouse that is never over anything')
  const asked = await page.evaluate(mark)
  /** @type {string[]} */
  const wrong = []
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 })
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-asked]' })
    const force = (/** @type {string[]} */ forced) => Promise.all(nodeIds.map((nodeId) => cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: forced })))
    for (const [says, forced] of STATES) {
      await force(forced)
      wrong.push(...await page.evaluate(wrongs, LEAST, says, forced))
    }
    await force([])
  } finally {
    await page.evaluate(unmark)
  }
  return { asked, wrong }
}

/** The same, and it fails with any. @param {import('puppeteer-core').Page} page @param {string} where @param {number} [least] how many there are to be */
export async function readInEveryState(page, where, least = 1) {
  const { asked, wrong } = await pillStates(page)
  if (wrong.length) throw new Error(`${where}, what is pressed is not as it has to be:\n  ${wrong.join('\n  ')}`)
  if (asked < least) throw new Error(`${where}: only ${asked} of what is pressed was asked`)
  return asked
}
