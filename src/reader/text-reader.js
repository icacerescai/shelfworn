// Placeholder stub for Step 4's text-book reader so src/book-open.js typechecks cleanly from Step 3 onward.
/**
 * @param {Omit<Parameters<typeof import('./reader.js').openReader>[0], 'picture' | 'closed'> & {
 *   keep: ReturnType<typeof import('./keep.js').createKeep>,
 *   closed: (last: import('./reader.js').Last) => void
 * }} how
 * @returns {ReturnType<typeof import('./reader.js').openReader>}
 */
export function openTextReader(how) {
  throw new Error(`text reader not ready for ${how.volume.title}`)
}
