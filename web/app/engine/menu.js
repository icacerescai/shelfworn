// On the website's mixed sample shelf, keep the music player reachable from the menu.
import { createMenu as createAppMenu } from '../../../src/menu.js'

/** @type {typeof createAppMenu} */
export function createMenu(opener, panel, page, settings) {
  return createAppMenu(opener, panel, {
    ...page,
    now() {
      const now = page.now()
      return now.medium === 'all' ? { ...now, medium: 'music' } : now
    }
  }, settings)
}
