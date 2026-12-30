// On the website the language is the one of its address, and there are no folders to choose.
import { createSettings as createAppSettings } from '../../../src/settings.js'

/** @type {typeof createAppSettings} */
export const createSettings = (panel, page) => createAppSettings(panel, { ...page, now: () => ({ ...page.now(), folders: false, comics: false, speaks: false }) })
