// On the website the language is the one of its address, and there are no folders to choose.
import { createSettings as createAppSettings } from '../../../src/settings.js'
import { setTheme, themeChosen, themeFrom } from '../../../src/theme.js'

// The app offers its theme only on its own computer: the site offers it too, with the same choice.
const looks = {
  look_theme: {
    now: themeChosen,
    set(/** @type {string} */ theme) {
      try { localStorage.setItem('theme', theme) } catch { /* for this visit only */ }
      setTheme(themeFrom(theme))
    }
  }
}

/** @type {typeof createAppSettings} */
export const createSettings = (panel, page) => createAppSettings(panel, { ...page, looks, now: () => ({ ...page.now(), folders: false, comics: false, speaks: false }) })
