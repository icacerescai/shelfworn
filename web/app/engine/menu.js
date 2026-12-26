// On the website's mixed sample shelf, keep the music player and case-style controls reachable from the menu.
import { createMenu as createAppMenu, icon } from '../../../src/menu.js'

export { icon }

/** @type {typeof createAppMenu} */
export function createMenu(opener, panel, page) {
  return createAppMenu(opener, panel, {
    ...page,
    now() {
      const now = page.now()
      return now.medium === 'all' ? { ...now, medium: 'music' } : now
    }
  })
}
