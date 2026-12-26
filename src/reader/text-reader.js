// Comfortable paginated text-book reader (EPUB, MOBI, AZW3, FB2): adjustable letter size, margins, line height,
// OFL font choice, warm lamp light, paper sounds, chapters TOC, and reading place kept across reflows.
import { paperIn, TASTES } from './light.js'
import { roomOf } from './paint.js'
import { createPaper } from './paper.js'

/** @typedef {{ size: number, margin: 'narrow' | 'medium' | 'wide', leading: number, font: 'serif' | 'hyper' | 'sans' }} TextTastes */
/** @typedef {{ chapter: number, fraction: number }} TextPlace */

const DEFAULT_TEXT = /** @type {TextTastes} */ ({ size: 19, margin: 'medium', leading: 1.65, font: 'serif' })
const FONTS = {
  serif: '"Literata", Georgia, serif',
  hyper: '"Atkinson Hyperlegible", system-ui, sans-serif',
  sans: '"Schibsted Grotesk", system-ui, sans-serif'
}
const MARGINS = { narrow: 24, medium: 48, wide: 84 }
const BAR_MS = 4500

const TEXT_WORDS = {
  en: {
    chapters: 'Chapters', typography: 'Type', close: 'Close', font: 'Font',
    serif: 'Literata', hyper: 'Atkinson', sans: 'Grotesk',
    size: 'Letter size', margins: 'Margins', narrow: 'Narrow', medium: 'Medium', wide: 'Wide',
    leading: 'Spacing', light: 'Lamp', sound: 'Sound', music: 'Music', loading: 'Opening…', failed: 'Could not open this chapter.'
  },
  es: {
    chapters: 'Capítulos', typography: 'Letra', close: 'Cerrar', font: 'Fuente',
    serif: 'Literata', hyper: 'Atkinson', sans: 'Grotesk',
    size: 'Tamaño', margins: 'Márgenes', narrow: 'Angosto', medium: 'Medio', wide: 'Amplio',
    leading: 'Interlineado', light: 'Lámpara', sound: 'Sonido', music: 'Música', loading: 'Abriendo…', failed: 'No se pudo abrir este capítulo.'
  }
}

let cssLoaded = false
function ensureCss() {
  if (cssLoaded || typeof document === 'undefined') return
  cssLoaded = true
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/src/reader/text-reader.css' })
  document.head.append(link)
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
 *   closed: (last: import('./reader.js').Last) => void
 * }} how
 * @returns {ReturnType<typeof import('./reader.js').openReader>}
 */
export function openTextReader({
  into, volume, left = () => {}, closed, music = null, tastes = TASTES, tasted = () => {},
  language = 'en', paper: lent = null, keep, still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
}) {
  ensureCss()
  const w = TEXT_WORDS[language] ?? TEXT_WORDS.en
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
  const footLeft = make('span')
  const footRight = make('span')
  const foot = make('div', { className: 'text-reader-foot' }, footLeft, footRight)
  const sheet = make('article', { className: 'text-reader-sheet' }, frame, foot)
  const stage = make('div', { className: 'text-reader-stage' }, sheet)
  const root = make('section', { className: `text-reader${still() ? ' still' : ''}`, tabIndex: -1 }, stage)
  root.setAttribute('role', 'document')
  root.setAttribute('aria-label', volume.title)
  into.append(root)

  let ended = false
  let rtl = Boolean(volume.rtl)
  let chaptersCount = 1
  let chapterIdx = 0
  let pageInChapter = 0
  let pagesInChapter = 1
  let stride = 1
  let colGap = 40
  let targetFraction = 0
  /** @type {{ id: string, title: string, chapter: number, href?: string }[]} */
  let toc = []

  // --- Floating bar ----------------------------------------------------------------------------------------
  const barTitle = make('strong', { textContent: volume.title })
  const barPos = make('span')
  const barHead = make('div', { className: 'text-reader-bar-head' }, barTitle, barPos)
  const tocList = make('ul', { className: 'text-reader-toc' })
  const tocPanel = make('div', { className: 'text-reader-panel', hidden: true }, tocList)
  const typePanel = make('div', { className: 'text-reader-panel', hidden: true })

  const slider = make('input', { type: 'range', min: '0', max: '0', step: '1', value: '0' })
  const closeBtn = make('button', { type: 'button', textContent: w.close })
  const tocBtn = make('button', { type: 'button', textContent: w.chapters })
  const typeBtn = make('button', { type: 'button', textContent: w.typography })
  const musicBtn = music ? make('button', { type: 'button', textContent: w.music }) : null
  const barRow = make('div', { className: 'text-reader-bar-row' }, closeBtn, slider, tocBtn, typeBtn, ...(musicBtn ? [musicBtn] : []))
  const bar = make('div', { className: 'text-reader-bar' }, barHead, tocPanel, typePanel, barRow)
  bar.setAttribute('role', 'toolbar')
  root.append(bar)

  /** @type {ReturnType<typeof setTimeout> | null} */
  let barTimer = null
  let barShown = false
  const stayBar = () => {
    if (barTimer) clearTimeout(barTimer)
    barTimer = setTimeout(() => {
      if (tocPanel.hidden && typePanel.hidden) showBar(false)
      else stayBar()
    }, BAR_MS)
  }
  const showBar = (/** @type {boolean} */ on) => {
    barShown = on
    bar.classList.toggle('shown', on)
    if (on) {
      slider.max = String(Math.max(0, chaptersCount - 1))
      slider.value = String(chapterIdx)
      stayBar()
    } else {
      tocPanel.hidden = true
      typePanel.hidden = true
      if (barTimer) clearTimeout(barTimer)
    }
  }

  function buildTypePanel() {
    typePanel.replaceChildren()
    const saveTextTastes = () => {
      void keep.put('text-tastes', { ...textTastes }).catch(() => {})
      applyStyle(true)
    }
    // Letter size
    const minus = make('button', { type: 'button', textContent: 'A−' })
    const sizeOut = make('span', { textContent: `${textTastes.size} px` })
    const plus = make('button', { type: 'button', textContent: 'A+' })
    minus.addEventListener('click', () => { textTastes.size = Math.max(14, textTastes.size - 2); sizeOut.textContent = `${textTastes.size} px`; saveTextTastes() })
    plus.addEventListener('click', () => { textTastes.size = Math.min(30, textTastes.size + 2); sizeOut.textContent = `${textTastes.size} px`; saveTextTastes() })
    typePanel.append(make('div', { className: 'text-reader-opt' }, make('span', { textContent: w.size }), make('div', { className: 'group' }, minus, sizeOut, plus)))

    // Font family
    const fontGroup = make('div', { className: 'group' })
    for (const key of /** @type {const} */ (['serif', 'hyper', 'sans'])) {
      const b = make('button', { type: 'button', textContent: w[key] })
      b.setAttribute('aria-pressed', String(textTastes.font === key))
      b.addEventListener('click', () => { textTastes.font = key; buildTypePanel(); saveTextTastes() })
      fontGroup.append(b)
    }
    typePanel.append(make('div', { className: 'text-reader-opt' }, make('span', { textContent: w.font }), fontGroup))

    // Margins
    const marginGroup = make('div', { className: 'group' })
    for (const key of /** @type {const} */ (['narrow', 'medium', 'wide'])) {
      const b = make('button', { type: 'button', textContent: w[key] })
      b.setAttribute('aria-pressed', String(textTastes.margin === key))
      b.addEventListener('click', () => { textTastes.margin = key; buildTypePanel(); saveTextTastes() })
      marginGroup.append(b)
    }
    typePanel.append(make('div', { className: 'text-reader-opt' }, make('span', { textContent: w.margins }), marginGroup))

    // Lamp light slider (shared with Shelfworn tastes)
    const lightInput = make('input', { type: 'range', min: '0', max: '20', step: '1', value: String(Math.round(mode.light * 20)) })
    lightInput.addEventListener('input', () => {
      mode.light = Number(lightInput.value) / 20
      applyTheme()
      tasted({ ...mode })
    })
    typePanel.append(make('div', { className: 'text-reader-opt' }, make('span', { textContent: w.light }), lightInput))
  }

  function renderToc() {
    tocList.replaceChildren()
    const items = toc.length ? toc : Array.from({ length: chaptersCount }, (_, i) => ({ id: String(i), title: `${i + 1}`, chapter: i }))
    for (const item of items) {
      const btn = make('button', { type: 'button', textContent: item.title, className: item.chapter === chapterIdx ? 'current' : '' })
      btn.addEventListener('click', () => {
        showBar(false)
        void loadChapter(item.chapter, 0)
      })
      tocList.append(make('li', {}, btn))
    }
  }

  function applyTheme() {
    const room = roomOf(mode.light).map((v) => Math.round(v * 255))
    const pageRgb = paperIn(mode.light).map((v) => Math.round(v * 255))
    root.style.backgroundColor = `rgb(${room.join(',')})`
    sheet.style.backgroundColor = `rgb(${pageRgb.join(',')})`
    const darkInk = Math.round(28 + mode.light * 18)
    sheet.style.color = `rgb(${darkInk}, ${Math.round(darkInk * 0.96)}, ${Math.round(darkInk * 0.9)})`
  }

  function savePlace() {
    const fraction = pagesInChapter > 1 ? pageInChapter / (pagesInChapter - 1) : 0
    void keep.put(`text-place:${volume.id}`, /** @type {TextPlace} */ ({ chapter: chapterIdx, fraction })).catch(() => {})
    const approx = Math.min(Math.max(0, volume.pages - 1), Math.round(((chapterIdx + fraction) / Math.max(1, chaptersCount)) * Math.max(1, volume.pages - 1)))
    left(approx)
  }

  function updateFooter() {
    const chLabel = `${chapterIdx + 1} / ${chaptersCount}`
    const pgLabel = `${pageInChapter + 1} / ${pagesInChapter}`
    footLeft.textContent = toc.find((t) => t.chapter === chapterIdx)?.title || volume.title
    footRight.textContent = `${pgLabel} · ${chLabel}`
    barPos.textContent = `${pgLabel} · ${chLabel}`
    slider.value = String(chapterIdx)
  }

  function applyTransform() {
    const sign = rtl ? 1 : -1
    flow.style.transform = `translate3d(${sign * pageInChapter * stride}px, 0, 0)`
    updateFooter()
  }

  /** Re-computes column pagination, preserving reading position by fractional anchor when `keepPlace` is true. @param {boolean} [keepPlace] */
  function layoutColumns(keepPlace = false) {
    if (ended) return
    const prevFrac = keepPlace && pagesInChapter > 1 ? pageInChapter / (pagesInChapter - 1) : targetFraction
    const outer = frame.getBoundingClientRect()
    if (outer.width < 10 || outer.height < 10) return
    const padX = Math.min(MARGINS[textTastes.margin], Math.round(outer.width * 0.16))
    const padY = Math.round(Math.max(18, Math.min(36, outer.height * 0.04)))
    frame.style.padding = `${padY}px ${padX}px`
    const innerW = Math.max(160, Math.floor(viewport.getBoundingClientRect().width))
    const twoCols = innerW >= 780
    colGap = twoCols ? 48 : 32
    const colW = twoCols ? Math.floor((innerW - colGap) / 2) : innerW
    flow.style.columnWidth = `${colW}px`
    flow.style.columnGap = `${colGap}px`
    flow.style.width = `${innerW}px`
    flow.style.fontFamily = FONTS[textTastes.font]
    flow.style.fontSize = `${textTastes.size}px`
    flow.style.lineHeight = String(textTastes.leading)
    flow.style.direction = rtl ? 'rtl' : 'ltr'
    flow.style.transform = 'none'
    const metrics = textPageMetrics(innerW, flow.scrollWidth, colGap)
    stride = metrics.stride
    pagesInChapter = metrics.total
    pageInChapter = Math.max(0, Math.min(pagesInChapter - 1, Math.round(prevFrac * (pagesInChapter - 1))))
    targetFraction = pagesInChapter > 1 ? pageInChapter / (pagesInChapter - 1) : 0
    applyTransform()
  }

  function applyStyle(preserve = true) {
    applyTheme()
    layoutColumns(preserve)
    savePlace()
  }

  /** @param {number} idx @param {number} [fraction] */
  async function loadChapter(idx, fraction = 0) {
    const clamped = Math.max(0, Math.min(chaptersCount - 1, idx))
    chapterIdx = clamped
    targetFraction = fraction
    flow.textContent = w.loading
    try {
      const res = await fetch(`/api/book/${volume.id}/chapter/${clamped}`)
      if (!res.ok) throw new Error(String(res.status))
      const data = await res.json()
      if (ended) return
      chaptersCount = Math.max(1, Number(data.chapters) || chaptersCount)
      // Server sanitized HTML (no scripts, no external URLs, no event handlers).
      flow.innerHTML = data.html || ''
      for (const link of flow.querySelectorAll('a[data-book-href]')) {
        link.addEventListener('click', (e) => {
          e.preventDefault()
          const target = link.getAttribute('data-book-href') ?? ''
          const m = /^chapter:(\d+)/.exec(target)
          if (m) void loadChapter(Number(m[1]), 0)
        })
      }
      layoutColumns(false)
      renderToc()
      savePlace()
    } catch {
      if (!ended) flow.textContent = w.failed
    }
  }

  /** @param {number} delta +1 forward, -1 backward */
  function turn(delta) {
    if (ended) return
    const next = pageInChapter + delta
    if (next >= 0 && next < pagesInChapter) {
      pageInChapter = next
      targetFraction = pagesInChapter > 1 ? pageInChapter / (pagesInChapter - 1) : 0
      paper.turn()
      applyTransform()
      savePlace()
    } else if (delta > 0 && chapterIdx + 1 < chaptersCount) {
      paper.turn()
      void loadChapter(chapterIdx + 1, 0)
    } else if (delta < 0 && chapterIdx > 0) {
      paper.turn()
      void loadChapter(chapterIdx - 1, 1)
    } else if (delta > 0) {
      showBar(true)
    }
  }

  function shut() {
    if (ended) return
    savePlace()
    if (!lent) paper.close()
    // Produce a crisp canvas snapshot of the current book page so the 3D volume closes cleanly into the hand.
    const rect = sheet.getBoundingClientRect()
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(2, Math.round(innerWidth)), height: Math.max(2, Math.round(innerHeight)) })
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const bg = paperIn(mode.light).map((v) => Math.round(v * 255))
      ctx.fillStyle = `rgb(${bg.join(',')})`
      ctx.fillRect(rect.left, rect.top, rect.width, rect.height)
      ctx.fillStyle = '#24201c'
      ctx.font = `600 18px ${FONTS[textTastes.font]}`
      ctx.fillText(volume.title.slice(0, 60), rect.left + 32, rect.top + 56, Math.max(40, rect.width - 64))
    }
    const approx = Math.min(Math.max(0, volume.pages - 1), Math.round(((chapterIdx + (pagesInChapter > 1 ? pageInChapter / (pagesInChapter - 1) : 0)) / Math.max(1, chaptersCount)) * Math.max(1, volume.pages - 1)))
    try {
      closed({ canvas, at: approx, rtl, before: null, after: { x: rect.left, y: rect.top, width: rect.width, height: rect.height } })
    } finally {
      end()
    }
  }

  function end() {
    if (ended) return
    ended = true
    if (barTimer) clearTimeout(barTimer)
    quit.abort()
    ro.disconnect()
    root.remove()
  }

  // --- Events ----------------------------------------------------------------------------------------------
  const quit = new AbortController()
  const on = (/** @type {EventTarget} */ target, /** @type {string} */ ev, /** @type {(e: any) => void} */ fn, opts = {}) => target.addEventListener(ev, fn, { signal: quit.signal, ...opts })

  closeBtn.addEventListener('click', shut)
  tocBtn.addEventListener('click', () => { typePanel.hidden = true; tocPanel.hidden = !tocPanel.hidden; stayBar() })
  typeBtn.addEventListener('click', () => { tocPanel.hidden = true; typePanel.hidden = !typePanel.hidden; stayBar() })
  musicBtn?.addEventListener('click', () => { music?.toggle(); stayBar() })
  slider.addEventListener('change', () => void loadChapter(Number(slider.value), 0))

  // Pointer tap (left / center bar / right) and horizontal swipe
  let downX = 0, downY = 0, downTime = 0
  on(stage, 'pointerdown', (e) => {
    if (e.button || bar.contains(e.target)) return
    downX = e.clientX; downY = e.clientY; downTime = e.timeStamp
  })
  on(stage, 'pointerup', (e) => {
    if (e.button || bar.contains(e.target) || e.target?.closest?.('a[data-book-href]')) return
    const dx = e.clientX - downX, dy = e.clientY - downY
    const dt = e.timeStamp - downTime
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 600) {
      const forward = rtl ? dx > 0 : dx < 0
      return turn(forward ? 1 : -1)
    }
    if (Math.hypot(dx, dy) < 14 && dt < 400) {
      const rel = e.clientX / Math.max(1, innerWidth)
      if (rel < 0.28) turn(rtl ? 1 : -1)
      else if (rel > 0.72) turn(rtl ? -1 : 1)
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
    if (e.altKey || e.metaKey || e.ctrlKey) return
    if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') {
      e.preventDefault()
      if (barShown) showBar(false)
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
      textTastes.size = Math.min(30, textTastes.size + 2)
      buildTypePanel(); applyStyle(true)
    } else if (e.key === '-') {
      e.preventDefault()
      textTastes.size = Math.max(14, textTastes.size - 2)
      buildTypePanel(); applyStyle(true)
    } else if (e.key === 'Home') {
      e.preventDefault()
      void loadChapter(0, 0)
    } else if (e.key === 'End') {
      e.preventDefault()
      void loadChapter(chaptersCount - 1, 1)
    }
  }, { capture: true })

  const ro = new ResizeObserver(() => layoutColumns(true))
  ro.observe(viewport)

  // --- Initialize ------------------------------------------------------------------------------------------
  applyTheme()
  void (async () => {
    const savedTastes = await keep.get('text-tastes').catch(() => null)
    if (savedTastes && typeof savedTastes === 'object') Object.assign(textTastes, savedTastes)
    buildTypePanel()
    const meta = await fetch(`/api/book/${volume.id}/meta`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (ended) return
    if (meta) {
      chaptersCount = Math.max(1, Number(meta.chapters) || 1)
      toc = Array.isArray(meta.toc) ? meta.toc : []
      rtl = Boolean(meta.rtl)
    }
    const savedPlace = /** @type {TextPlace | null} */ (await keep.get(`text-place:${volume.id}`).catch(() => null))
    const startCh = savedPlace && Number.isInteger(savedPlace.chapter) ? savedPlace.chapter : 0
    const startFrac = savedPlace && typeof savedPlace.fraction === 'number' ? savedPlace.fraction : 0
    await loadChapter(startCh, startFrac)
    if (!ended) {
      root.classList.add('open')
      root.focus({ preventScroll: true })
    }
  })()

  return /** @type {any} */ ({
    turn,
    readTo: (/** @type {boolean} */ to) => { rtl = to; layoutColumns(true) },
    goTo: (/** @type {number} */ p) => void loadChapter(Math.min(chaptersCount - 1, Math.floor((p / Math.max(1, volume.pages)) * chaptersCount)), 0),
    close: shut,
    end,
    wake: () => {},
    back: () => (barShown ? showBar(false) : shut()),
    state: () => ({ place: chapterIdx, page: pageInChapter, last: pagesInChapter - 1, seen: [pageInChapter], openings: pagesInChapter, two: false, drawn: 1, blank: 0, fanning: false, asks: false, moves: false, doing: 'idle', turned: pageInChapter, edge: null, size: 1, x: 0, y: 0, rtl, bar: barShown, sound: paper.state(), memory: { sharp: 0, small: 0, pixels: 0 }, sharp: true, ready: true, bounds: { left: 0, right: innerWidth, top: 0, bottom: innerHeight } })
  })
}
