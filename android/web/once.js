/**
 * The same opening for whoever asks. One that failed is not kept: whoever asks next opens it again.
 * @template T @param {() => Promise<T>} open @returns {() => Promise<T>}
 */
export function keptOnce(open) {
  /** @type {Promise<T> | undefined} */
  let kept
  return () => (kept ??= open().catch((error) => {
    kept = undefined
    throw error
  }))
}
