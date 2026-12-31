// Honest 6-page sample wrapper around the app's real reader: volumes keep their real thickness on the shelf,
// while the reader counts only the sample pages, labels them as a sample in both languages, and at the end
// quietly offers to close the book or go to Download.
import { openReader as openAppReader } from '../../../src/reader/reader.js'
import { SAYS } from '../words.js'

export { expectBook } from '../../../src/reader/reader.js'

/** @type {typeof openAppReader} */
export function openReader(options) {
  // A whole book (a PDF) is the app's to read, with nothing said of samples.
  if (/** @type {{ mode?: string }} */ (options.volume).mode) return openAppReader(options)
  /** @type {Record<string, string[]> | undefined} */
  const map = /** @type {any} */ (globalThis).__webComicPages
  const samplePages = map?.[options.volume.id]
  const count = samplePages?.length ?? options.volume.pages
  const lang = options.language === 'es' ? 'es' : 'en'
  const says = SAYS[lang]
  const last = count - 1
  const sampleHint = options.volume.kind === 'book' ? says.sample_book_hint : says.sample_hint
  const at = options.volume.at >= last ? 0 : options.volume.at

  /** @type {HTMLElement | null} */
  let endCard = null
  /** @type {HTMLElement | null} */
  let hint = null
  let hintTimer = 0
  let goDownload = false
  /** @type {ReturnType<typeof openAppReader> | null} */
  let handle = null

  /** @param {number} page */
  const syncEnd = (page) => {
    if (endCard) endCard.hidden = page < last
  }

  /** Let keyboard Enter/Space activate the end-card buttons before the reader's own window capture listener intercepts them. @param {KeyboardEvent} e */
  const onEndKey = (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    if (!endCard || endCard.hidden) return
    const active = document.activeElement
    if (!(active instanceof HTMLButtonElement) || !endCard.contains(active)) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.stopImmediatePropagation()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const buttons = [...endCard.querySelectorAll('button')]
      if (buttons.length > 1) {
        e.preventDefault()
        e.stopImmediatePropagation()
        buttons[active === buttons[0] ? 1 : 0].focus()
      }
    }
  }
  const cleanup = () => {
    clearTimeout(hintTimer)
    window.removeEventListener('keydown', onEndKey, { capture: true })
    endCard?.remove()
    hint?.remove()
  }
  // Register before openAppReader so this capture handler runs ahead of src/reader/reader.js's window capture handler.
  window.addEventListener('keydown', onEndKey, { capture: true })

  const wrapped = openAppReader({
    ...options,
    volume: {
      ...options.volume,
      pages: count,
      at,
      title: `${options.volume.title} · ${says.sample_tag}`
    },
    left(page) {
      syncEnd(page)
      options.left?.(page >= last ? 0 : page)
    },
    closed(state) {
      cleanup()
      options.closed?.(state)
      if (goDownload) {
        goDownload = false
        setTimeout(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-tab="download"]'))?.click(), 180)
      }
    }
  })
  handle = wrapped
  const appEnd = wrapped.end
  wrapped.end = () => {
    cleanup()
    appEnd()
  }

  const root = /** @type {HTMLElement | null} */ (options.into.querySelector('section.reader:last-of-type'))
  if (root) {
    // Label the reader bar as a sample in both languages alongside the volume title.
    const barTitle = root.querySelector('.reader-bar p span:first-child')
    if (barTitle && !barTitle.textContent?.includes(says.sample_tag)) {
      barTitle.textContent = `${barTitle.textContent} · ${says.sample_tag}`
    }
    // Quiet sample indicator on open (fades cleanly so the drawing stays clear).
    hint = Object.assign(document.createElement('p'), { className: 'sample-hint', textContent: sampleHint })
    hint.setAttribute('role', 'status')
    root.append(hint)
    hintTimer = window.setTimeout(() => hint?.classList.add('fade'), 2600)

    // Quiet end-of-sample card on the last page: close the book or open Download.
    endCard = document.createElement('aside')
    endCard.className = 'sample-end'
    endCard.hidden = true
    endCard.setAttribute('aria-label', says.sample_end_title)
    const heading = Object.assign(document.createElement('p'), { className: 'sample-end-title', textContent: says.sample_end_title })
    const note = Object.assign(document.createElement('p'), { className: 'sample-end-says', textContent: says.sample_end_says })
    const actions = document.createElement('div')
    actions.className = 'sample-end-actions'
    const download = Object.assign(document.createElement('button'), { type: 'button', className: 'sample-main', textContent: says.sample_download })
    const close = Object.assign(document.createElement('button'), { type: 'button', className: 'sample-side', textContent: says.sample_close })
    download.addEventListener('click', (e) => {
      e.stopPropagation()
      goDownload = true
      handle?.close()
    })
    close.addEventListener('click', (e) => {
      e.stopPropagation()
      handle?.close()
    })
    // Keep taps/clicks on the end card from turning a page behind it.
    for (const ev of ['pointerdown', 'pointerup', 'click']) endCard.addEventListener(ev, (e) => e.stopPropagation())
    actions.append(download, close)
    endCard.append(heading, note, actions)
    root.append(endCard)
    syncEnd(at)
  }

  return wrapped
}
