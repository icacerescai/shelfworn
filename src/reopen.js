// The book that was open when the system ended the page: it is opened again, once. If the page goes again under the same
// book, before the person has shut it, that book may be why, and the shelf is what comes back. Pure: node --test checks it.

/** Where Settings was, as it was written: `id`, its page, and `top`, how far that one was rolled. @param {string | null | undefined} written @returns {{ id: string | null, top: number } | null} */
export function placeIn(written) {
  try {
    const at = JSON.parse(written || 'null')
    return at && (at.id === null || typeof at.id === 'string') && Number.isFinite(at.top) ? { id: at.id, top: at.top } : null
  } catch { return null }
}

/**
 * @param {{ returned: boolean, read: () => string | null, write: (what: string) => void }} how
 *   `returned`: whether the system ended the last page, and not the person
 */
export function createReopen({ returned, read, write }) {
  /** @type {string | null} */
  let open = null
  /** It is on its way out of the shelf by itself, and not read yet. */
  let coming = false
  /** @param {string | null} id @param {boolean} [again] whether it was opened by itself */
  const keep = (id, again = false) => write(id === null ? '' : JSON.stringify({ id, again }))
  return {
    /** As the page starts. @returns {string | null} the book to open again */
    start() {
      /** @type {{ id?: unknown, again?: unknown } | null} */
      let last = null
      try { last = JSON.parse(read() || 'null') } catch { /* it is not one of ours */ }
      const id = returned && typeof last?.id === 'string' && !last.again ? last.id : null
      if (last || id) keep(id, true)
      open = id
      coming = id !== null
      return id
    },
    /** Which book is being read now, if any. @param {string | null} id */
    reads(id) {
      if (coming && id === null) return
      coming = false
      if (id === open) return
      open = id
      keep(id)
    }
  }
}
