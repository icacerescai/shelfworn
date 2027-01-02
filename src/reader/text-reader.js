// Tactile open-book paginated text reader (EPUB, MOBI, AZW3, FB2):
// Warm paper texture, center fold, stacked page edges, lamp falloff, night paper mode, language-aware hyphenation,
// sharp selectable text, footnote/link navigation with return stack, and reading place preserved across reflows.
import { paintText } from './text-picture.js'
import { paperIn, TASTES } from './light.js'
import { DEFAULT_TEXT, TEXT_CHOICES, TEXT_SIZE, TEXT_WORDS } from './text-tastes.js'
import { filled, icon } from '../parts.js'
import { NIGHT, onTheme } from '../theme.js'
import { besideButtons, chaptersPanel, optionsButton, panelTitle, sideLine, tasteLines, signButton } from './options.js'
import { createPaper } from './paper.js'
import { createPlayButton } from './play-button.js'
import { bookAnchor, bookHtml } from './book-html.js'
import { createDirectionRepeater, createPresses, spendPress, watchControllers } from '../controller-input.js'
import { createCloser } from './closer.js'
import { tapAt } from './hand.js'
import { createStir } from '../stir.js'
import { WORDS as READS } from './words.js'

/** @typedef {import('./text-tastes.js').TextTastes} TextTastes */
/**
 * `at`: the letter or picture of the chapter that was first on the page, counted. Whatever the page looks like the next time, it
 * is the one that has it. `fraction`: which part of the pages that was, for a place that an older version kept, or a page with nothing to count.
 * @typedef {{ chapter: number, fraction: number, at?: number | null }} TextPlace
 */

const FONTS = {
  serif: '"Literata", Georgia, "Yu Mincho", "Yu Gothic Medium", serif',
  hyper: '"Atkinson Hyperlegible", system-ui, "Yu Gothic Medium", sans-serif',
  sans: '"Schibsted Grotesk", system-ui, "Yu Gothic Medium", sans-serif'
}
const MARGINS = { narrow: 22, medium: 46, wide: 82 }
const BAR_MS = 4500

const READER_WORDS = {
  en: {
    loading: 'Opening…', failed: 'Could not open this chapter.', back: '← Back',
    pageOf: (/** @type {number} */ p, /** @type {number} */ n) => `Page ${p} of ${n}`,
    chShort: (/** @type {number} */ c, /** @type {number} */ n) => `Ch. ${c}/${n}`,
    chLong: (/** @type {number} */ c, /** @type {number} */ n) => `Ch. ${c} of ${n}`
  },
  es: {
    loading: 'Abriendo…', failed: 'No se pudo abrir este capítulo.', back: '← Volver',
    pageOf: (/** @type {number} */ p, /** @type {number} */ n) => `Pág. ${p} de ${n}`,
    chShort: (/** @type {number} */ c, /** @type {number} */ n) => `Cap. ${c}/${n}`,
    chLong: (/** @type {number} */ c, /** @type {number} */ n) => `Cap. ${c} de ${n}`
  },
  ja: {
    loading: '開いています...', failed: 'この章を開けませんでした。', back: '← 戻る',
    pageOf: (/** @type {number} */ p, /** @type {number} */ n) => `${p}/${n} ページ`,
    chShort: (/** @type {number} */ c, /** @type {number} */ n) => `${c}/${n} 章`,
    chLong: (/** @type {number} */ c, /** @type {number} */ n) => `第 ${c} 章 (全 ${n} 章)`
  }
}

/** @type {Promise<void> | null} */
let styled = null
/** How it looks, before it is there: without it the page and its bar would be seen as they are laid out, and go to their places. */
export const styles = () => (styled ??= new Promise((done, wrong) => {
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/src/reader/text-reader.css' })
  link.onload = () => done()
  link.onerror = () => {
    styled = null
    link.remove()
    wrong(new Error('text-reader.css'))
  }
  document.head.append(link)
}))

/** Generates a tiny tileable organic paper-fiber texture as a `blob:` URL (strictly CSP-safe, ~16 KB). @returns {Promise<string | null>} */
async function createPaperGrainUrl() {
  if (typeof document === 'undefined') return null
  const size = 128
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(size, size)
  let seed = 0x51a7f319
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  const d = img.data
  for (let y = 0; y < size; y++) {
    const fiber = (rand() - 0.5) * 6
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const grain = (rand() - 0.5) * 18 + fiber * 0.45
      const v = Math.max(200, Math.min(255, Math.round(244 + grain)))
      d[i] = v
      d[i + 1] = Math.max(195, v - 3)
      d[i + 2] = Math.max(185, v - 9)
      d[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), 'image/png')
  })
}

/** Classifies monochrome/grayscale illustrations (engravings, line art, text buttons) so dark mode blends them onto dark paper without inverting color photos. @param {HTMLImageElement} img */
function classifyMonoImage(img) {
  if (!img.naturalWidth || !img.naturalHeight) return
  try {
    const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 })
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 16, 16)
    ctx.drawImage(img, 0, 0, 16, 16)
    const { data } = ctx.getImageData(0, 0, 16, 16)
    let colored = 0
    for (let i = 0; i < data.length; i += 4) {
      const spread = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])
      if (spread > 26) colored++
    }
    img.classList.toggle('mono', colored <= 12)
  } catch { /* ignore */ }
}

/** Normalizes a BCP-47 language tag (or returns '' if absent/unknown). @param {string | null | undefined} raw */
function normalizeLang(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const clean = raw.trim().replaceAll('_', '-')
  if (!clean || /^und$/i.test(clean)) return ''
  return /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(clean) ? clean : ''
}

/**
 * Pure helper computing column page metrics for any viewport width and margin setting.
 * Exported so unit tests can verify pagination math without a full browser DOM.
 * @param {number} viewportWidth @param {number} contentWidth @param {number} gap
 */
export function textPageMetrics(viewportWidth, contentWidth, gap) {
  const stride = Math.max(1, viewportWidth + gap)
  const total = Math.max(1, Math.ceil((contentWidth + gap) / stride))
  return { stride, total }
}

/**
 * Opens the paginated text-book reader over `into`, matching the lifecycle contract of `openReader`.
 * @param {Omit<Parameters<typeof import('./reader.js').openReader>[0], 'picture' | 'closed'> & {
 *   keep: ReturnType<typeof import('./keep.js').createKeep>,
 *   closed: (last: import('./reader.js').Last) => void,
 *   printed?: (last: import('./reader.js').Last) => void,
 *   comes?: Promise<boolean>,
 *   pixels?: () => number
 * }} how `printed`: is given its pages as they will be seen, for the volume to open at them; `comes`: once the volume is open, and this is to be seen, and whether the volume has the same words on; `pixels`: how many to paint for each of the page
 * @returns {ReturnType<typeof import('./reader.js').openReader>}
 */
export function openTextReader({
  into, volume, left = () => {}, closed, music = null, tastes = TASTES, tasted = () => {}, barred = () => {}, menu = null, beside,
  language = 'en', paper: lent = null, keep, turned = () => {}, printed = () => {}, comes = Promise.resolve(false), pixels = () => 1, still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
}) {
  void styles().catch(() => {})
  let w = READER_WORDS[language] ?? READER_WORDS.en
  let says = TEXT_WORDS[language] ?? TEXT_WORDS.en
  const mode = { sound: tastes.sound, light: tastes.light }
  /** @type {TextTastes} */
  const textTastes = { ...DEFAULT_TEXT }
  const paper = lent ?? createPaper({ context: () => new AudioContext({ latencyHint: 'interactive' }), volume: () => mode.sound })
  paper.holds(volume)

  /** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {Partial<HTMLElementTagNameMap[K]>} [props] @param {...(Node | string)} kids @returns {HTMLElementTagNameMap[K]} */
  const make = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props)
    e.append(...kids)
    return e
  }

  const flow = make('div', { className: 'text-reader-flow' })
  const viewport = make('div', { className: 'text-reader-viewport' }, flow)
  const frame = make('div', { className: 'text-reader-frame' }, viewport)
  const backBtn = make('button', { type: 'button', className: 'text-reader-back', textContent: w.back, hidden: true })
  const footTitle = make('span', { className: 'text-reader-foot-title' })
  const footLeft = make('div', { className: 'text-reader-foot-left' }, backBtn, footTitle)
  const footRight = make('span', { className: 'text-reader-foot-right' })
  const foot = make('div', { className: 'text-reader-foot' }, footLeft, footRight)

  const grain = make('div', { className: 'text-reader-grain' })
  const lamp = make('div', { className: 'text-reader-lamp' })
  const gutter = make('div', { className: 'text-reader-gutter' })
  const sweep = make('div', { className: 'text-reader-sweep' })
  const sheet = make('article', { className: 'text-reader-sheet' }, frame, foot, grain, lamp, gutter, sweep)
  const edgeL = make('div', { className: 'text-reader-edge text-reader-edge-l' })
  const edgeR = make('div', { className: 'text-reader-edge text-reader-edge-r' })
  const book = make('div', { className: 'text-reader-book' }, edgeL, sheet, edgeR)
  const stage = make('div', { className: 'text-reader-stage' }, book)
  const root = make('section', { className: `text-reader${still() ? ' still' : ''}`, tabIndex: -1 }, stage)
  root.setAttribute('role', 'document')
  root.setAttribute('aria-label', volume.title)
  into.append(root)

  /** @type {string | null} */
  let grainUrl = null
  void createPaperGrainUrl().then((url) => {
    if (ended) { if (url) URL.revokeObjectURL(url); return }
    grainUrl = url
    if (url) grain.style.backgroundImage = `url("${url}")`
  })

  let ended = false
  /** Where the pictures of the chapter are, for this page alone. @type {string[]} */
  const pictures = []
  let roomFrame = 0
  // Two things: the side the pages go to, which is for the person to say, and the way its letters are written, which is the file's.
  let rtl = Boolean(volume.rtl)
  let script = rtl
  let reads = READS[language] ?? READS.en
  let bookLang = ''
  let chaptersCount = 1
  let chapterIdx = 0
  let pageInChapter = 0
  let pagesInChapter = 1
  let stride = 1
  let colGap = 64
  let isSpread = false
  let targetFraction = 0
  /** Where the person is in the chapter, as in `TextPlace`. Only they move it: whatever is laid out again only looks for its page. @type {number | null} */
  let at = null
  /** What is first on the page as it was last laid out. @type {number | null} */
  let top = null
  /** The texts and pictures of the chapter, with how many letters and pictures go before each. @type {{ node: Text | HTMLImageElement, from: number }[]} */
  let pieces = []
  let size = 0
  /** Whether pictures of the chapter are still to come. */
  let arriving = false
  /** The screen there was the last time, so that a turned one is told from a frame that only settles. */
  let screen = ''
  /** Whether what is open is the chapter, and not the wait for it or its failure: only then is there a place to keep. */
  let loaded = false
  /** Counts the chapters asked for: only the answer of the last one is shown. */
  let asked = 0
  /** Whether the last one asked for is still to come. */
  let coming = false
  /** @type {{ id: string, title: string, chapter: number, href?: string, hash?: string }[]} */
  let toc = []
  /** @type {TextPlace[]} */
  const backStack = []

  // --- Floating bar ----------------------------------------------------------------------------------------
  const barTitle = make('strong', { textContent: volume.title })
  const barPos = make('span')
  const barHead = make('div', { className: 'reader-title text-reader-bar-head' }, barTitle, barPos)
  const chapters = chaptersPanel(reads.chapters, (i) => goToChapter(listed()[i]))
  const tocPanel = chapters.panel
  const typePanel = make('div', { className: 'reader-panel text-reader-panel', hidden: true })

  const slider = make('input', { type: 'range', min: '0', max: '0', step: '1', value: '0' })
  const closeBtn = signButton('back', reads.close, () => shut(), 'reader-back')
  const others = besideButtons(beside, reads)
  const typeBtn = optionsButton(reads.look)
  /** What the button of the music says: another language changes it in its place. */
  const playWords = { ...reads }
  const song = music ? createPlayButton(music, playWords) : null
  // A finger and a mouse have the size of the letters: only a controller needs it here.
  const zoomBtn = make('button', { type: 'button', textContent: reads.zoom, hidden: true })
  const menuBtn = menu ? make('button', { type: 'button', className: 'reader-menu', ariaLabel: reads.menu, title: reads.menu }, icon('menu')) : null
  const barRow = make('div', { className: 'reader-line text-reader-bar-row' }, closeBtn, ...others.before, ...others.after, slider, zoomBtn, ...(song ? [song.button] : []), typeBtn, ...(menuBtn ? [menuBtn] : []))
  const bar = make('div', { className: 'text-reader-bar' }, barHead, tocPanel, typePanel, barRow)
  bar.setAttribute('role', 'toolbar')
  root.append(bar)

  /** @type {ReturnType<typeof setTimeout> | null} */
  let barTimer = null
  let barShown = false
  /** The mouse brought it, and nobody asked for it: going back is not about it. */
  let passing = false
  const inTheWay = () => barShown && !(passing && tocPanel.hidden && typePanel.hidden)
  const stir = createStir()
  const stayBar = () => {
    if (barTimer) clearTimeout(barTimer)
    barTimer = setTimeout(() => {
      if (tocPanel.hidden && typePanel.hidden && !bar.matches(':hover') && !bar.querySelector(':focus-visible')) showBar(false)
      else stayBar()
    }, BAR_MS)
  }
  const showBar = (/** @type {boolean} */ on, byMouse = false) => {
    if (!barShown || !byMouse) passing = byMouse
    if (byMouse && barShown) return stayBar()
    barShown = on
    if (!on) stir.settle()
    bar.classList.toggle('shown', on)
    barred(on)
    if (on) {
      zoomBtn.hidden = !document.body.classList.contains('controller-connected')
      slider.max = String(Math.max(0, chaptersCount - 1))
      slider.value = String(chapterIdx)
      filled(slider)
      stayBar()
    } else {
      openPanel(null)
      if (barTimer) clearTimeout(barTimer)
      closer.settle()
    }
  }

  function saveTextTastes() {
    void keep.put('text-tastes', { ...textTastes }).catch(() => {})
    applyStyle()
  }

  function buildTypePanel() {
    typePanel.replaceChildren(panelTitle(reads.look))
    // Letter size
    const minus = make('button', { type: 'button', textContent: 'A−' })
    const sizeOut = make('span', { textContent: `${textTastes.size} px` })
    const plus = make('button', { type: 'button', textContent: 'A+' })
    minus.addEventListener('click', () => { textTastes.size = Math.max(TEXT_SIZE.min, textTastes.size - TEXT_SIZE.step); sizeOut.textContent = `${textTastes.size} px`; saveTextTastes() })
    plus.addEventListener('click', () => { textTastes.size = Math.min(TEXT_SIZE.max, textTastes.size + TEXT_SIZE.step); sizeOut.textContent = `${textTastes.size} px`; saveTextTastes() })
    typePanel.append(make('div', { className: 'reader-opt' }, make('span', { textContent: says.size }), make('div', { className: 'group' }, minus, sizeOut, plus)))

    for (const key of /** @type {const} */ (['font', 'margin', 'theme'])) {
      const group = make('div', { className: 'group' }, ...TEXT_CHOICES[key].map((option) => {
        const b = make('button', { type: 'button', textContent: says[option] })
        b.setAttribute('aria-pressed', String(textTastes[key] === option))
        b.addEventListener('click', () => {
          Object.assign(textTastes, { [key]: option })
          for (const other of group.children) other.setAttribute('aria-pressed', String(other === b)) // not made again: the focus is on it
          saveTextTastes()
        })
        return b
      }))
      typePanel.append(make('div', { className: 'reader-opt' }, make('span', { textContent: says[key] }), group))
    }

    const side = sideLine(rtl, reads, (to) => {
      readTo(to)
      side.tell(to)
    })
    typePanel.append(side.line)

    typePanel.append(...tasteLines(mode, reads, language, (which) => {
      if (which === 'light') applyTheme()
      tasted({ ...mode })
    }).lines)
  }

  /** Read the other way from now on: the words stay, and all that has a side changes to the other one. @param {boolean} to */
  function readTo(to) {
    holdPlace()
    rtl = to
    layoutColumns()
    savePlace()
    turned(to)
  }

  /** @returns {{ title: string, chapter: number, hash?: string }[]} the chapters as the book lists them, or as many as it has */
  const listed = () => (toc.length ? toc : Array.from({ length: chaptersCount }, (_, i) => ({ title: `${i + 1}`, chapter: i })))
  const renderToc = () => {
    const all = listed()
    chapters.list(all.map(({ title }) => title), (i) => all[i].chapter === chapterIdx)
  }
  /** @param {{ chapter: number, hash?: string }} to */
  function goToChapter({ chapter, hash }) {
    showBar(false)
    if (chapter === chapterIdx && hash) jumpToHash(hash)
    else void loadChapter(chapter, 0, hash ?? '')
  }

  function applyTheme() {
    const dark = textTastes.theme === 'dark'
    root.classList.toggle('dark', dark)
    root.style.setProperty('--text-night', NIGHT) // round dark paper it is night, also by day
    if (dark) {
      const warmLift = Math.round(mode.light * 10)
      // Ash as the night round it, and a little lighter: it lies on it.
      const bg = `rgb(${64 + warmLift}, ${57 + Math.round(warmLift * 0.7)}, ${58 + Math.round(warmLift * 0.4)})`
      sheet.style.backgroundColor = bg
      flow.style.backgroundColor = bg
      edgeL.style.backgroundColor = `rgb(${74 + warmLift}, ${66 + Math.round(warmLift * 0.7)}, ${66 + Math.round(warmLift * 0.4)})`
      edgeR.style.backgroundColor = edgeL.style.backgroundColor
      sheet.style.color = `rgb(${222 - Math.round(mode.light * 8)}, ${214 - Math.round(mode.light * 10)}, ${198 - Math.round(mode.light * 14)})`
      return
    }
    const pageRgb = paperIn(mode.light).map((v) => Math.round(v * 255))
    const paperCss = `rgb(${pageRgb.join(',')})`
    sheet.style.backgroundColor = paperCss
    flow.style.backgroundColor = paperCss
    const edgeRgb = pageRgb.map((v) => Math.max(0, Math.round(v * 0.88)))
    edgeL.style.backgroundColor = `rgb(${edgeRgb.join(',')})`
    edgeR.style.backgroundColor = `rgb(${edgeRgb.join(',')})`
    const darkInk = Math.round(28 + mode.light * 16)
    sheet.style.color = `rgb(${darkInk}, ${Math.round(darkInk * 0.94)}, ${Math.round(darkInk * 0.86)})`
  }

  function bookFraction() {
    const chapFrac = pagesInChapter > 1 ? pageInChapter / (pagesInChapter - 1) : 0
    if (chaptersCount <= 1) return chapFrac
    return Math.max(0, Math.min(1, (chapterIdx + chapFrac) / chaptersCount))
  }

  const placeNow = () => /** @type {TextPlace} */ (at === null ? { chapter: chapterIdx, fraction: targetFraction } : { chapter: chapterIdx, fraction: partOf(pageInChapter), at })
  const partOf = (/** @type {number} */ page) => (pagesInChapter > 1 ? page / (pagesInChapter - 1) : 0)

  function savePlace() {
    if (!loaded) return
    void keep.put(`text-place:${volume.id}`, placeNow()).catch(() => {})
    // The last page is kept only once the end was seen: with one short chapter at the end, its part of the book is not the whole.
    const end = chapterIdx + 1 >= chaptersCount && pageInChapter >= pagesInChapter - 1
    left(end ? Math.max(0, volume.pages - 1) : Math.max(0, Math.min(volume.pages - 2, Math.round(bookFraction() * (volume.pages - 1)))), chapterIdx > 0 || pageInChapter > 0)
  }

  function updateEdges() {
    const prog = bookFraction()
    if (isSpread) {
      const maxEdge = Math.min(14, Math.max(5, Math.round(Math.log2(Math.max(16, volume.pages)) * 1.4)))
      const leftPx = Math.round(3 + (rtl ? 1 - prog : prog) * maxEdge)
      const rightPx = Math.round(3 + (rtl ? prog : 1 - prog) * maxEdge)
      edgeL.style.width = `${leftPx}px`
      edgeR.style.width = `${rightPx}px`
    } else {
      edgeL.style.width = '0px'
      edgeR.style.width = '4px'
    }
  }

  function updateFooter() {
    const pct = Math.round(bookFraction() * 100)
    const pgLabel = w.pageOf(pageInChapter + 1, pagesInChapter)
    const chShort = w.chShort(chapterIdx + 1, chaptersCount)
    const chLong = w.chLong(chapterIdx + 1, chaptersCount)
    footTitle.textContent = toc.find((t) => t.chapter === chapterIdx)?.title || volume.title
    footRight.textContent = chaptersCount > 1 ? `${pgLabel} · ${chShort} · ${pct}%` : `${pgLabel} · ${pct}%`
    barPos.textContent = chaptersCount > 1 ? `${chLong} · ${pct}%` : `${pgLabel} · ${pct}%`
    backBtn.hidden = backStack.length === 0
    slider.value = String(chapterIdx)
    filled(slider)
    updateEdges()
  }

  function applyTransform() {
    const sign = rtl ? 1 : -1
    flow.style.transform = `translate3d(${sign * pageInChapter * stride}px, 0, 0)`
    updateFooter()
  }

  /** Plays a gentle GPU-composited shadow sweep across the open spread on page turns. @param {number} delta */
  function flashTurn(delta) {
    if (still()) return
    sweep.classList.remove('sweep-next', 'sweep-prev')
    void sweep.offsetWidth
    const forward = rtl ? delta < 0 : delta > 0
    sweep.classList.add(forward ? 'sweep-next' : 'sweep-prev')
  }

  function countPieces() {
    pieces = []
    size = 0
    const all = document.createTreeWalker(flow, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    for (let node = all.nextNode(); node; node = all.nextNode()) {
      if (!(node instanceof Text || node instanceof HTMLImageElement)) continue
      pieces.push({ node, from: size })
      size += node instanceof Text ? node.length : 1
    }
  }

  const range = document.createRange()
  /** The first letter or picture from the one at `n` on that takes room, and its page; null when there is none. @param {number} n @param {DOMRect} [home] */
  function pageOf(n, home = flow.getBoundingClientRect()) {
    let [low, high] = [0, pieces.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (pieces[middle].from <= n) low = middle + 1
      else high = middle
    }
    for (let i = Math.max(0, low - 1); i < pieces.length; i++) {
      const { node, from } = pieces[i]
      /** @type {DOMRect | undefined} */
      let box
      let inside = 0
      if (node instanceof Text) {
        const first = Math.max(0, n - from)
        inside = first + node.data.slice(first).search(/\S/)
        if (inside < first) continue // only spaces from there on
        range.setStart(node, inside)
        range.setEnd(node, inside + 1)
        box = range.getClientRects()[0]
      } else if (n <= from) box = node.getClientRects()[0]
      if (!box) continue
      // What sticks out to the side of its column is still of it: half of what is between two is let go by.
      const along = (rtl ? home.right - box.right : box.left - home.left) + colGap / 2
      return { at: from + inside, page: Math.max(0, Math.min(pagesInChapter - 1, Math.floor(along / stride))) }
    }
    return null
  }

  /** What is first on a page. @param {number} page */
  function firstOn(page) {
    const home = flow.getBoundingClientRect()
    let [low, high] = [0, size]
    while (low < high) {
      const middle = (low + high) >> 1
      if ((pageOf(middle, home)?.page ?? Infinity) >= page) high = middle
      else low = middle + 1
    }
    const found = pageOf(low, home)
    if (found?.page === page) return found.at
    // The cells of a table go back up for each column, and then the page is not to be found by halves.
    for (const { from } of pieces) {
      const one = pageOf(from, home)
      if (one?.page === page) return one.at
    }
    return null
  }

  /** The person is on this page now. @param {number} page */
  function goToPage(page) {
    pageInChapter = page
    targetFraction = partOf(page)
    at = top = firstOn(page)
  }

  /** The page of the place. */
  function findPage() {
    const found = at === null || !loaded ? null : pageOf(at)
    pageInChapter = found?.page ?? Math.max(0, Math.min(pagesInChapter - 1, Math.round(targetFraction * (pagesInChapter - 1))))
  }

  /** The words that are seen are the place from now on, where only a part of the chapter was known. */
  const holdPlace = () => { at ??= top }

  /** Lays the columns out again, and goes to the page that has the place. */
  function layoutColumns() {
    if (ended) return
    const outer = frame.getBoundingClientRect()
    if (outer.width < 10 || outer.height < 10) return
    screen = `${root.clientWidth} ${root.clientHeight}`
    isSpread = outer.width >= 760
    sheet.classList.toggle('spread', isSpread)

    const padX = isSpread
      ? Math.min(MARGINS[textTastes.margin] + 8, Math.round(outer.width * 0.09))
      : Math.min(Math.round(MARGINS[textTastes.margin] * 0.65) + 6, Math.round(outer.width * 0.1))
    const padY = Math.round(Math.max(18, Math.min(38, outer.height * 0.042)))
    frame.style.padding = `${padY}px ${padX}px ${Math.max(8, Math.round(padY * 0.45))}px`

    const innerW = Math.max(160, Math.floor(viewport.getBoundingClientRect().width))
    // Keep the center gap generous on two-page spreads so the spine fold sits cleanly between the columns.
    colGap = isSpread ? Math.max(64, Math.round(padX * 1.45)) : 32
    const colW = isSpread ? Math.floor((innerW - colGap) / 2) : innerW

    // Hyphenate using the book's language; left-align on narrow columns or unknown language so phones never get wide rivers. Japanese has no spaces to widen, and is set in full lines.
    if (bookLang) flow.lang = bookLang
    else flow.removeAttribute('lang')
    const canJustify = (colW >= 340 && Boolean(bookLang)) || /^ja\b/.test(bookLang)
    flow.style.textAlign = canJustify ? 'justify' : 'left'
    flow.style.hyphens = bookLang ? 'auto' : 'none'

    flow.style.columnWidth = `${colW}px`
    flow.style.columnGap = `${colGap}px`
    flow.style.width = `${innerW}px`
    flow.style.fontFamily = FONTS[textTastes.font]
    flow.style.fontSize = `${textTastes.size}px`
    flow.style.lineHeight = String(textTastes.leading)
    flow.style.direction = rtl ? 'rtl' : 'ltr'
    flow.style.transform = 'none'
    slider.dir = rtl ? 'rtl' : 'ltr'

    const metrics = textPageMetrics(innerW, flow.scrollWidth, colGap)
    stride = metrics.stride
    pagesInChapter = metrics.total
    findPage()
    if (loaded) top = at ?? firstOn(pageInChapter)
    applyTransform()
  }

  /** Jumps to an element `#hash` inside the currently loaded chapter. @param {string} hash */
  function jumpToHash(hash) {
    const clean = hash.replace(/^#/, '')
    if (!clean) return false
    const target = flow.querySelector(`#${CSS.escape(bookAnchor(clean))}`)
    if (!target) return false
    const flowRect = flow.getBoundingClientRect()
    const elRect = target.getBoundingClientRect()
    const dx = rtl ? flowRect.right - elRect.right : elRect.left - flowRect.left
    goToPage(Math.max(0, Math.min(pagesInChapter - 1, Math.floor(Math.max(0, dx) / stride))))
    // It is the place itself, and not what goes before it on its page: the pictures to come may part them.
    const own = pieces.find(({ node }) => target.contains(node) || target.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    if (own && pageOf(own.from)?.page === pageInChapter) at = top = own.from
    applyTransform()
    savePlace()
    return true
  }

  function applyStyle() {
    holdPlace()
    applyTheme()
    layoutColumns()
    savePlace()
  }

  /** The chapter's pictures, three at a time and in their order. They are asked for with `fetch`, the one way that both the PC's server and the Android app answer. One that does not come, as from a server that is busy, is asked for again after a while, and then once more. @param {number} mine which chapter asked for them @param {HTMLImageElement[]} [all] @param {number[]} [again] milliseconds to wait before each other time */
  async function showPictures(mine, all = [...flow.querySelectorAll('img')], again = [1000, 5000]) {
    const left = all.values()
    /** @type {HTMLImageElement[]} */
    const missed = []
    const some = async () => {
      for (const img of left) {
        try {
          const res = await fetch(img.dataset.bookSrc ?? '')
          const bytes = res.ok ? await res.blob() : null
          if (ended || mine !== asked) return
          if (!bytes) {
            missed.push(img) // its other text stays in its place
            continue
          }
          const opened = await new Promise((done) => {
            img.onload = () => done(true)
            img.onerror = () => done(false)
            pictures.push(img.src = URL.createObjectURL(bytes))
          })
          if (ended || mine !== asked) return
          if (!opened) missed.push(img)
          classifyMonoImage(img)
          pictureCame()
        } catch { missed.push(img) }
      }
    }
    arriving = true
    await Promise.all([some(), some(), some()])
    if (ended || mine !== asked) return
    arriving = false
    layoutColumns()
    holdPlace()
    savePlace()
    if (!missed.length || !again.length) return
    await new Promise((done) => setTimeout(done, again[0]))
    if (!ended && mine === asked) await showPictures(mine, missed, again.slice(1))
  }

  /** Makes room for the pictures that came, once for all those of a frame: a long chapter takes long to lay out. */
  function pictureCame() {
    roomFrame ||= requestAnimationFrame(() => {
      roomFrame = 0
      if (!loaded) return
      layoutColumns()
      wearPictures()
    })
  }

  /** The pictures of the page that the volume has on, before this is seen. @type {string | null} */
  let wears = null
  /** The volume opens at the page with its pictures too, once all those of the page are there. */
  function wearPictures() {
    if (wears === null || ended || root.classList.contains('open')) return
    const page = viewport.getBoundingClientRect()
    const seen = [...flow.querySelectorAll('img')].filter((img) => {
      const { left, right, top, bottom, width } = img.getBoundingClientRect()
      return width > 0 && left < page.right && right > page.left && top < page.bottom && bottom > page.top
    })
    const says = seen.map((img) => img.src).join(' ')
    if (says === wears || !seen.every((img) => img.complete && img.naturalWidth)) return
    wears = says
    printed(picture())
  }

  function dropPictures() {
    for (const url of pictures.splice(0)) URL.revokeObjectURL(url)
  }

  /** @param {number} idx @param {number} [fraction] @param {string} [hash] @param {number | null} [unit] the place in its words, where it is known */
  async function loadChapter(idx, fraction = 0, hash = '', unit = null) {
    const clamped = Math.max(0, Math.min(chaptersCount - 1, idx))
    const mine = ++asked
    coming = true
    chapterIdx = clamped
    targetFraction = fraction
    at = unit
    top = null
    loaded = false
    backBtn.hidden = backStack.length === 0
    flow.textContent = w.loading
    dropPictures()
    try {
      const res = await fetch(`/api/book/${volume.id}/chapter/${clamped}`)
      if (!res.ok) throw new Error(String(res.status))
      const data = await res.json()
      if (ended || mine !== asked) return
      coming = false
      chaptersCount = Math.max(1, Number(data.chapters) || chaptersCount)
      // The columns go to the side it is read to; inside them the letters go as the book writes them.
      flow.replaceChildren(make('div', { dir: script ? 'rtl' : 'ltr' }, bookHtml(data.html || '', volume.id)))
      countPieces()
      void showPictures(mine)
      for (const link of flow.querySelectorAll('a[data-book-href]')) {
        link.addEventListener('click', (e) => {
          e.preventDefault()
          const target = link.getAttribute('data-book-href') ?? ''
          const current = placeNow()
          if (target.startsWith('#')) {
            backStack.push(current)
            if (!jumpToHash(target)) backStack.pop()
            else updateFooter()
            return
          }
          const m = /^chapter:(\d+)(?:#(.*))?$/.exec(target)
          if (m) {
            const destCh = Number(m[1])
            const destHash = m[2] ?? ''
            backStack.push(current)
            if (destCh === chapterIdx && destHash) {
              if (!jumpToHash(destHash)) backStack.pop()
              else updateFooter()
            } else {
              void loadChapter(destCh, 0, destHash)
            }
          }
        })
      }
      loaded = true
      layoutColumns()
      if (hash) jumpToHash(hash)
      renderToc()
      savePlace()
    } catch {
      if (ended || mine !== asked) return
      coming = false
      flow.textContent = w.failed
    }
  }

  /** @param {number} delta +1 forward, -1 backward */
  function turn(delta) {
    if (ended || coming) return // the pages it would go by are those of the chapter that was left
    if (arriving) layoutColumns() // a picture may have moved the words since
    const next = pageInChapter + delta
    if (next >= 0 && next < pagesInChapter) {
      goToPage(next)
      paper.turn()
      flashTurn(delta)
      applyTransform()
      savePlace()
    } else if (delta > 0 && chapterIdx + 1 < chaptersCount) {
      paper.turn()
      flashTurn(delta)
      void loadChapter(chapterIdx + 1, 0)
    } else if (delta < 0 && chapterIdx > 0) {
      paper.turn()
      flashTurn(delta)
      void loadChapter(chapterIdx - 1, 1)
    } else if (delta > 0) {
      showBar(true)
    }
  }

  function shut() {
    if (ended) return
    spendPress() // the one that closes it is not for the shelf under it too
    savePlace()
    if (!lent) paper.close()
    closer.back(true)
    book.style.transform = ''
    try {
      closed(picture())
    } finally {
      end()
    }
  }

  /** @returns {import('./reader.js').Last} what is on the screen now, for the volume to wear */
  function picture() {
    const rect = sheet.getBoundingClientRect()
    const k = pixels()
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(2, Math.round(innerWidth * k)), height: Math.max(2, Math.round(innerHeight * k)) })
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.scale(k, k)
      ctx.fillStyle = root.style.backgroundColor
      ctx.fillRect(0, 0, innerWidth, innerHeight)
      ctx.fillStyle = sheet.style.backgroundColor
      ctx.fillRect(rect.left, rect.top, rect.width, rect.height)
      paintText(ctx, flow, viewport)
    }
    const page = (/** @type {number} */ x, /** @type {number} */ width) => ({ x: x * k, y: rect.top * k, width: width * k, height: rect.height * k })
    const [left, right] = [page(rect.left, rect.width / 2), page(rect.left + rect.width / 2, rect.width / 2)]
    const approx = Math.min(Math.max(0, volume.pages - 1), Math.round(bookFraction() * Math.max(1, volume.pages - 1)))
    const pages = isSpread ? { before: rtl ? right : left, after: rtl ? left : right } : { before: null, after: page(rect.left, rect.width) }
    return { canvas, at: approx, rtl, seen: root.classList.contains('open'), ...pages }
  }

  function end() {
    if (ended) return
    ended = true
    if (barTimer) clearTimeout(barTimer)
    if (grainUrl) { URL.revokeObjectURL(grainUrl); grainUrl = null }
    cancelAnimationFrame(roomFrame)
    dropPictures()
    quit.abort()
    unwatch()
    untold()
    ro.disconnect()
    root.remove()
  }

  // --- Events ----------------------------------------------------------------------------------------------
  const quit = new AbortController()
  const on = (/** @type {EventTarget} */ target, /** @type {string} */ ev, /** @type {(e: any) => void} */ fn, opts = {}) => target.addEventListener(ev, fn, { signal: quit.signal, ...opts })

  // The same buttons as the picture reader; the bar keeps focus until it is dismissed.
  let pageBounds = book.getBoundingClientRect()
  const closer = createCloser(() => {
    const { paddingLeft, paddingTop, paddingRight, paddingBottom } = getComputedStyle(stage)
    const bottom = Math.max(parseFloat(paddingBottom), barShown ? innerHeight - bar.offsetTop : 0)
    return { width: innerWidth, height: innerHeight, page: pageBounds, over: { left: parseFloat(paddingLeft), top: parseFloat(paddingTop), right: parseFloat(paddingRight), bottom } }
  })
  const openingPad = [...navigator.getGamepads?.() ?? []].find((p) => p?.connected)
  const repeater = createDirectionRepeater(openingPad)
  const presses = createPresses(openingPad)
  let padId = openingPad?.id ?? ''
  let lastPadTime = 0
  let nextFan = 0
  let padTransform = ''
  /** Whether the menu or Settings was over it: the press that closes them is not for the page. */
  let under = false
  function barKey(/** @type {string} */ key) {
    const all = /** @type {HTMLElement[]} */ ([...bar.querySelectorAll('button, input')].filter((e) => e.getClientRects().length))
    const i = all.indexOf(/** @type {HTMLElement} */ (document.activeElement))
    const focused = all[i]
    stayBar()
    if (focused instanceof HTMLInputElement && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      focused.value = String(Number(focused.value) + ((key === 'ArrowRight') === (focused.dir !== 'rtl') ? 1 : -1))
      focused.dispatchEvent(new Event('change', { bubbles: true }))
    } else if (key.startsWith('Arrow')) {
      all[(i + (key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1) + all.length) % all.length]?.focus()
    } else focused?.click()
  }
  function togglePadBar() {
    showBar(!barShown)
    if (barShown) typeBtn.focus()
    else root.focus({ preventScroll: true })
  }
  function padBack() {
    if (inTheWay()) { showBar(false); root.focus({ preventScroll: true }) }
    else if (closer.closer()) closer.back()
    else shut()
  }
  const unwatch = watchControllers((time) => {
    if (ended) return false
    const pad = [...navigator.getGamepads?.() ?? []].find((p) => p?.connected)
    const { down: buttons, hit } = presses.read(pad)
    if (!pad) { padId = ''; repeater.reset(); lastPadTime = 0; nextFan = 0; return }
    const covered = document.querySelector('dialog[open]') !== null
    if (covered || under) { under = covered; repeater.reset(); lastPadTime = 0; return }
    if (pad.id !== padId) { repeater.reset(); padId = pad.id }
    const dt = Math.min(0.05, Math.max(0, (time - (lastPadTime || time)) / 1000))
    lastPadTime = time
    for (const i of repeater.read(buttons, pad.axes, time)) {
      const direction = /** @type {const} */ (['up', 'down', 'left', 'right'])[i - 12]
      if (barShown) barKey(`Arrow${direction[0].toUpperCase()}${direction.slice(1)}`)
      else if (closer.closer()) closer.move(direction === 'left' ? innerWidth * 0.22 : direction === 'right' ? -innerWidth * 0.22 : 0, direction === 'up' ? innerHeight * 0.22 : direction === 'down' ? -innerHeight * 0.22 : 0)
      else turn(direction === 'up' ? -1 : direction === 'down' ? 1 : (direction === 'right') !== rtl ? 1 : -1)
    }
    if (hit(0) && barShown) barKey('Enter')
    if (hit(1)) padBack()
    if (hit(2)) music?.toggle()
    if (hit(4)) turn(rtl ? 1 : -1)
    if (hit(5)) turn(rtl ? -1 : 1)
    if (hit(9) && !(menu && barShown)) togglePadBar() // the next one is for the menu, where there is one
    const push = (rtl ? -1 : 1) * ((pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0))
    if (Math.abs(push) > 0.08 && time >= nextFan) {
      turn(Math.sign(push))
      nextFan = time + 400 - Math.abs(push) * 200
    } else if (Math.abs(push) <= 0.08) nextFan = 0
    closer.step(dt, still())
    const transform = closer.now.size === 1 && !closer.now.x && !closer.now.y ? '' : `translate(${closer.now.x}px, ${closer.now.y}px) scale(${closer.now.size})`
    if (transform !== padTransform) {
      // About the middle of the screen, as closer.js has it: the camera and the buttons leave the book a little aside of it.
      book.style.transformOrigin = `${innerWidth / 2 - pageBounds.left}px ${innerHeight / 2 - pageBounds.top}px`
      book.style.transform = transform
      padTransform = transform
    }
  })

  zoomBtn.addEventListener('click', () => {
    showBar(false)
    root.focus({ preventScroll: true })
    if (!closer.closer()) pageBounds = book.getBoundingClientRect()
    closer.twice(innerWidth / 2, innerHeight / 2)
  })
  menuBtn?.addEventListener('click', () => menu?.())
  /** One of the two panels, or none. @param {HTMLElement | null} panel */
  const openPanel = (panel) => {
    for (const its of [tocPanel, typePanel]) its.hidden = its !== panel
    typeBtn.ariaExpanded = String(panel === typePanel)
  }
  typeBtn.addEventListener('click', () => { openPanel(typePanel.hidden ? typePanel : null); stayBar() })
  openPanel(null)
  song?.button.addEventListener('click', stayBar)
  slider.addEventListener('change', () => void loadChapter(Number(slider.value), 0))
  backBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    const prev = backStack.pop()
    if (!prev) return
    if (prev.chapter === chapterIdx) {
      targetFraction = prev.fraction
      at = top = prev.at ?? null
      findPage()
      applyTransform()
      savePlace()
    } else {
      void loadChapter(prev.chapter, prev.fraction, '', prev.at)
    }
  })

  // The mouse brings the bar, as it brings what is over the shelf. With its button down it does something else.
  on(root, 'pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    const moved = stir.moved(e.clientX, e.clientY)
    if (e.buttons) stir.settle()
    else if (moved) showBar(true, true)
  })

  // Pointer tap (left / center bar / right) and horizontal swipe
  let downX = 0, downY = 0, downTime = 0
  /** What is pressed is neither a tap nor a swipe: it began on the bar, there are two fingers, or there are words chosen, which it lets go of. */
  let other = true
  const chosen = () => getSelection()?.isCollapsed === false
  on(root, 'pointerdown', (e) => {
    other = !e.isPrimary || !stage.contains(e.target) || bar.contains(e.target) || chosen()
    downX = e.clientX; downY = e.clientY; downTime = e.timeStamp
  }, { capture: true })
  on(stage, 'pointerup', (e) => {
    if (e.button || other || chosen() || bar.contains(e.target) || e.target?.closest?.('a[data-book-href], .text-reader-back')) return
    const dx = e.clientX - downX, dy = e.clientY - downY
    const dt = e.timeStamp - downTime
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 600) {
      const forward = rtl ? dx > 0 : dx < 0
      return turn(forward ? 1 : -1)
    }
    if (Math.hypot(dx, dy) < 14 && dt < 400) {
      const to = tapAt(e.clientX, innerWidth, rtl ? -1 : 1)
      if (to) turn(to)
      else showBar(!barShown)
    }
  })

  on(root, 'wheel', (e) => {
    if (bar.contains(e.target)) return
    e.preventDefault()
    if (Math.abs(e.deltaY) + Math.abs(e.deltaX) < 12) return
    turn((e.deltaY || e.deltaX) > 0 ? 1 : -1)
  }, { passive: false })

  on(window, 'keydown', (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey || document.querySelector('dialog[open]')) return
    if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') {
      e.preventDefault()
      if (inTheWay()) showBar(false)
      else shut()
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
      e.preventDefault()
      turn(rtl && e.key === 'ArrowRight' ? -1 : 1)
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
      e.preventDefault()
      turn(rtl && e.key === 'ArrowLeft' ? 1 : -1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      showBar(!barShown)
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault()
      textTastes.size = Math.min(TEXT_SIZE.max, textTastes.size + TEXT_SIZE.step)
      buildTypePanel(); saveTextTastes()
    } else if (e.key === '-') {
      e.preventDefault()
      textTastes.size = Math.max(TEXT_SIZE.min, textTastes.size - TEXT_SIZE.step)
      buildTypePanel(); saveTextTastes()
    } else if (e.key === 'Home') {
      e.preventDefault()
      void loadChapter(0, 0)
    } else if (e.key === 'End') {
      e.preventDefault()
      void loadChapter(chaptersCount - 1, 1)
    }
  }, { capture: true })

  const ro = new ResizeObserver(() => {
    if (screen !== `${root.clientWidth} ${root.clientHeight}`) {
      holdPlace()
      closer.back(true) // where the page was on the other screen says nothing of this one
      book.style.transform = padTransform = ''
    }
    layoutColumns()
  })
  ro.observe(viewport)

  // --- Initialize ------------------------------------------------------------------------------------------
  applyTheme()
  const untold = onTheme(applyTheme)
  void (async () => {
    const savedTastes = await keep.get('text-tastes').catch(() => null)
    if (savedTastes && typeof savedTastes === 'object') Object.assign(textTastes, savedTastes)
    buildTypePanel()
    const meta = await fetch(`/api/book/${volume.id}/meta`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (ended) return
    if (meta) {
      chaptersCount = Math.max(1, Number(meta.chapters) || 1)
      toc = Array.isArray(meta.toc) ? meta.toc : []
      script = Boolean(meta.rtl)
      bookLang = normalizeLang(meta.language)
    }
    const savedPlace = /** @type {TextPlace | null} */ (await keep.get(`text-place:${volume.id}`).catch(() => null))
    const startCh = savedPlace && Number.isInteger(savedPlace.chapter) ? savedPlace.chapter : 0
    // Nobody said how many chapters there are: the one that was being read is asked for all the same.
    if (!meta) chaptersCount = Math.max(1, startCh + 1)
    const startFrac = savedPlace && typeof savedPlace.fraction === 'number' ? savedPlace.fraction : 0
    applyTheme()
    const startAt = savedPlace && Number.isInteger(savedPlace.at) ? savedPlace.at : null
    await loadChapter(startCh, startFrac, '', startAt)
    if (!ended) {
      wears = ''
      printed(picture())
      wearPictures()
    }
    const worn = await comes
    if (!ended) {
      // The volume has these very words on, in the same place: they change in one picture, and only the shade of the page comes in.
      if (worn) root.classList.add('worn')
      root.classList.add('open')
      root.focus({ preventScroll: true })
    }
  })()

  return /** @type {any} */ ({
    turn,
    readTo,
    goTo: (/** @type {number} */ p) => void loadChapter(Math.min(chaptersCount - 1, Math.floor((p / Math.max(1, volume.pages)) * chaptersCount)), 0),
    close: shut,
    end,
    /** Whether there are any to choose from, for the menu, which opens them. */
    chapters: () => listed().length > 1,
    openChapters() {
      showBar(true)
      openPanel(tocPanel)
      chapters.look()
    },
    wake: () => {},
    /** Changed from outside it: in Settings, over the page. @param {'light' | 'sound'} which @param {number} level */
    taste(which, level) {
      mode[which] = level
      buildTypePanel()
      applyTheme()
    },
    /** @param {Partial<TextTastes>} change */
    text(change) {
      Object.assign(textTastes, change)
      buildTypePanel()
      applyStyle()
    },
    /** @param {import('../words.js').Language} to */
    speak(to) {
      ;[w, says, reads] = [READER_WORDS[to], TEXT_WORDS[to], READS[to]]
      for (const [e, text] of /** @type {const} */ ([[backBtn, w.back], [zoomBtn, reads.zoom]])) e.textContent = text
      for (const [e, text] of /** @type {[HTMLButtonElement | undefined, string][]} */ ([[closeBtn, reads.close], [others.before[0], reads.before], [others.after[0], reads.after]])) if (e) e.ariaLabel = e.title = text
      typeBtn.ariaLabel = typeBtn.title = reads.look
      chapters.says(reads.chapters)
      if (menuBtn) menuBtn.ariaLabel = menuBtn.title = reads.menu
      Object.assign(playWords, reads)
      song?.sing()
      buildTypePanel()
      updateFooter()
    },
    sings: () => song?.sing(),
    back: () => (barShown ? showBar(false) : shut()),
    state: () => ({ place: chapterIdx, page: pageInChapter, last: pagesInChapter - 1, end: chapterIdx + 1 >= chaptersCount && pageInChapter >= pagesInChapter - 1, seen: [pageInChapter], openings: pagesInChapter, two: isSpread, drawn: 1, blank: 0, fanning: false, asks: false, moves: false, doing: 'idle', turned: pageInChapter, edge: null, ...closer.now, rtl, bar: barShown, sound: paper.state(), memory: { sharp: 0, small: 0, pixels: 0 }, sharp: true, ready: true, bounds: { left: 0, right: innerWidth, top: 0, bottom: innerHeight } })
  })
}
