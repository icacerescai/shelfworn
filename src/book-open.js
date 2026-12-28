// Format-aware bridge between src/comics.js and format-specific page/cover/reader engines (PDF and text books).
// Keeping this logic outside src/comics.js keeps merge conflicts with memory-tuning work in src/comics.js minimal.
import { bookCover } from './book-cover.js'
import { createPdfSession, renderSinglePdfPage } from './reader/pdf-pages.js'

/** @typedef {import('../server/library/comics/shelf.mjs').Shelved} Shelved */

/**
 * Fetches one page's picture data for `volume` (`pages` via `/api/comic/`, `pdf` via on-demand pdfjs-dist).
 * @param {Shelved} volume @param {number} n @param {{ maxSide?: number }} [opts]
 * @returns {Promise<import('./reader/pages.js').Picture>}
 */
export async function bookPictureOf(volume, n, { maxSide = 1280 } = {}) {
  const { id } = volume
  if (volume.mode === 'pdf') return renderSinglePdfPage(id, n, maxSide)
  const answer = await fetch(`/api/comic/${id}/${n}`)
  // A text book has a page 0 only when its file has a cover.
  if (answer.status === 404 && volume.mode === 'text' && n === 0) return { data: await bookCover(volume), width: 0, height: 0 }
  if (!answer.ok) throw new Error(`page ${n}: ${answer.status}`)
  return { data: await answer.arrayBuffer(), width: 0, height: 0 }
}

/**
 * Opens the appropriate reader for `volume`: the WebGL page reader (with an on-demand PDF session when `mode === 'pdf'`),
 * or the dedicated text-book reader when `mode === 'text'`.
 * @param {{
 *   volume: Shelved,
 *   handheld: boolean,
 *   openPages: typeof import('./reader/reader.js').openReader,
 *   options: Omit<Parameters<typeof import('./reader/reader.js').openReader>[0], 'picture' | 'closed'>,
 *   keep: ReturnType<typeof import('./reader/keep.js').createKeep>,
 *   closed: (last: import('./reader/reader.js').Last) => void,
 *   printed: (last: import('./reader/reader.js').Last) => void,
 *   comes: Promise<boolean>,
 *   pixels: () => number
 * }} how `printed`, `comes`, `pixels`: of a book of text, whose pages are only known once they are laid out. It `comes` when the volume is open, and is told whether that has the same words on; `pixels`: how many to paint for each of the page
 */
export async function openBookReader({ volume, handheld, openPages, options, keep, closed, printed, comes, pixels }) {
  if (volume.mode === 'text') {
    const { openTextReader, styles } = await import('./reader/text-reader.js')
    await styles()
    return openTextReader({ ...options, keep, closed, printed, comes, pixels })
  }
  const session = volume.mode === 'pdf' ? createPdfSession(volume, handheld) : null
  if (session) {
    return openPages({
      ...options,
      picture: (_id, n) => session.picture(n),
      closed(last) {
        void session.close()
        closed(last)
      }
    })
  }
  // For page-image archives (including large solid CBR/CB7), surface live unpacking progress if a page read takes > 350 ms.
  const es = options.language === 'es'
  /** @type {HTMLOutputElement | null} */
  let pill = null
  let active = 0
  /** @type {ReturnType<typeof setTimeout> | null} */
  let delay = null
  /** @type {ReturnType<typeof setInterval> | null} */
  let poll = null
  const hideProgress = () => {
    if (delay) { clearTimeout(delay); delay = null }
    if (poll) { clearInterval(poll); poll = null }
    pill?.remove()
    pill = null
  }
  const showProgress = (/** @type {number} */ pct) => {
    if (!pill) {
      pill = Object.assign(document.createElement('output'), { className: 'reader-note' })
      pill.style.cssText = 'position:fixed;left:50%;bottom:calc(26px + var(--safe-bottom, 0px));transform:translateX(-50%);z-index:45;padding:7px 14px;border-radius:999px;background:rgb(var(--panel) / 0.9);color:var(--cream);font:13px/1.3 "Schibsted Grotesk",system-ui,sans-serif;pointer-events:none;box-shadow:0 6px 20px rgba(0,0,0,0.4)'
      options.into.append(pill)
    }
    pill.textContent = pct > 0
      ? (es ? `Descomprimiendo tomo… ${pct}%` : `Unpacking volume… ${pct}%`)
      : (es ? 'Descomprimiendo tomo…' : 'Unpacking volume…')
  }
  const startWatch = (/** @type {string} */ id) => {
    if (delay || poll) return
    delay = setTimeout(() => {
      delay = null
      if (!active) return
      const check = async () => {
        const res = await fetch(`/api/comic-progress/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        if (!active) return hideProgress()
        if (res?.busy) showProgress(Math.round((Number(res.fraction) || 0) * 100))
      }
      void check()
      poll = setInterval(() => void check(), 250)
    }, 350)
  }
  return openPages({
    ...options,
    async picture(id, n) {
      active++
      startWatch(id)
      try {
        return await bookPictureOf(volume, n)
      } finally {
        if (--active <= 0) { active = 0; hideProgress() }
      }
    },
    closed(last) {
      active = 0
      hideProgress()
      closed(last)
    }
  })
}
