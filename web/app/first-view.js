// The view the web opens on, and the one time a kept one is not believed.
export const FIRST = 'floor'

/**
 * The page published before this one opened on the crate and kept that as if somebody had chosen it. Once in a browser
 * it is forgotten; what is chosen from then on is kept.
 */
export function forgetOldCrate() {
  try {
    if (localStorage.getItem('floor-first')) return
    localStorage.setItem('floor-first', '1')
    if (localStorage.getItem('view') === 'crate') localStorage.removeItem('view')
  } catch {
    // a browser that keeps nothing
  }
}
