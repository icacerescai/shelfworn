// Format-aware bridge between src/comics.js and format-specific page/cover/reader engines (PDF and text books).
// Keeping this logic outside src/comics.js keeps merge conflicts with memory-tuning work in src/comics.js minimal.
import { bookCover } from './book-cover.js'
import { createPdfSession, renderSinglePdfPage } from './reader/pdf-pages.js'

/** @typedef {import('../server/library/comics/shelf.mjs').Shelved} Shelved */
/** The PDF of a volume that is out of the shelf, open. @typedef {ReturnType<typeof createPdfSession>} BookFile */

/** Of a volume that is not a PDF there is nothing to keep open. @param {Shelved} volume @param {boolean} handheld @returns {BookFile | null} */
export const bookFileOf = (volume, handheld) => (volume.mode === 'pdf' ? createPdfSession(volume, handheld) : null)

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
 *   file: BookFile | null,
 *   openPages: typeof import('./reader/reader.js').openReader,
 *   options: Omit<Parameters<typeof import('./reader/reader.js').openReader>[0], 'picture' | 'closed'>,
 *   keep: ReturnType<typeof import('./reader/keep.js').createKeep>,
 *   closed: (last: import('./reader/reader.js').Last) => void,
 *   printed: (last: import('./reader/reader.js').Last) => void,
 *   comes: Promise<boolean>,
 *   pixels: () => number,
 *   says: (text: string | null) => void
 * }} how `file`: of a PDF, as its volume has it open: whoever opened it closes it; `says`: what it is doing that takes long, or that it no longer is; `printed`, `comes`, `pixels`: of a book of text, whose pages are only known once they are laid out. It `comes` when the volume is open, and is told whether that has the same words on; `pixels`: how many to paint for each of the page
 */
export async function openBookReader({ volume, file, openPages, options, keep, closed, printed, comes, pixels, says }) {
  if (volume.mode === 'text') {
    const { openTextReader, styles } = await import('./reader/text-reader.js')
    await styles()
    return openTextReader({ ...options, keep, closed, printed, comes, pixels })
  }
  if (file) return openPages({ ...options, picture: (_id, n) => file.picture(n), chapters: () => file.chapters(), closed })
  // For page-image archives (including large solid CBR/CB7), surface live unpacking progress if a page read takes > 350 ms.
  const es = options.language === 'es'
  let active = 0
  /** @type {ReturnType<typeof openPages> | null} */
  let reader = null
  /** @type {ReturnType<typeof setTimeout> | null} */
  let delay = null
  /** @type {ReturnType<typeof setInterval> | null} */
  let poll = null
  const hideProgress = () => {
    if (delay) { clearTimeout(delay); delay = null }
    if (poll) { clearInterval(poll); poll = null }
    says(null)
  }
  const showProgress = (/** @type {number} */ pct) => {
    says(pct > 0
      ? (es ? `Descomprimiendo tomo… ${pct}%` : `Unpacking volume… ${pct}%`)
      : (es ? 'Descomprimiendo tomo…' : 'Unpacking volume…'))
  }
  const startWatch = (/** @type {string} */ id) => {
    if (delay || poll) return
    delay = setTimeout(() => {
      delay = null
      if (!active) return
      const check = async () => {
        const res = await fetch(`/api/comic-progress/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        if (!active) return hideProgress()
        // The pages after the one that is looked at are nobody's wait.
        if (reader?.there()) says(null)
        else if (res?.busy) showProgress(Math.round((Number(res.fraction) || 0) * 100))
      }
      void check()
      poll = setInterval(() => void check(), 250)
    }, 350)
  }
  reader = openPages({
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
  return reader
}
