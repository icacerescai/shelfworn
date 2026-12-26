// The light a page is read in, for the reader and for the volume that opens into it.

/** Until the person says otherwise. */
export const TASTES = { sound: 0.6, light: 0.35 }
/** What white paper looks like with the warm light so far up. The page's own program, in paint.js, says the same. @param {number} light @returns {[number, number, number]} */
export const paperIn = (light) => /** @type {[number, number, number]} */ ([0.8, 0.68, 0.5].map((v) => 1 + (v - 1) * light))
