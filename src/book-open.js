// Format-aware bridge between src/comics.js and format-specific page/cover/reader engines (PDF and text books).
// Keeping this logic outside src/comics.js keeps merge conflicts with memory-tuning work in src/comics.js minimal.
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
 *   closed: (last: import('./reader/reader.js').Last) => void
 * }} how
 */
export async function openBookReader({ volume, handheld, openPages, options, keep, closed }) {
  if (volume.mode === 'text') {
    const { openTextReader } = await import('./reader/text-reader.js')
    return openTextReader({ ...options, keep, closed })
  }
  const session = volume.mode === 'pdf' ? createPdfSession(volume, handheld) : null
  const picture = session ? (/** @type {string} */ _, /** @type {number} */ n) => session.picture(n) : (/** @type {string} */ _, /** @type {number} */ n) => bookPictureOf(volume, n)
  return openPages({
    ...options,
    picture,
    closed(last) {
      void session?.close()
      closed(last)
    }
  })
}
