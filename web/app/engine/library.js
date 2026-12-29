// The app asks here for the folders of the PC's music. The page has only its samples: there is nothing to choose.
export const libraryNow = async () => null
export const openMusic = async () => {}
export const forVersion = () => {}
export const offerComics = () => {}
export const keepTicked = async () => {}
export const shareTicked = async () => {}
/** @param {string} text @param {Record<string, string | number>} what */
export const fill = (text, what) => text.replace(/\{(\w+)\}/g, (_, key) => String(what[key] ?? ''))
export const askOnlineConsent = async () => {}
export const connected = () => {}
export const againFor = () => []
