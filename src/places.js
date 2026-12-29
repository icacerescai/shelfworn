// Where a folder is, as a person writes it: on Linux with "/", and where "Album" and "album" are two.

/** A PC with Linux. A telephone says Linux too, but not X11. */
export const LINUX = /\bX11; Linux\b/.test(globalThis.navigator?.userAgent ?? '')

/** A folder to compare with another. @param {string} path */
export const placeKey = (path, linux = LINUX) => (linux ? path : path.toLowerCase())

/** What was written, when it is a whole place; null when it is not. @param {string} said */
export function wholePlace(said, linux = LINUX) {
  const folder = said.trim().replace(/^"(.*)"$/, '$1')
  if (linux) return folder.startsWith('/') ? folder : null
  if (!/^([a-z]:|\\\\[^\\/]+[\\/][^\\/]+)/i.test(folder)) return null
  return /^[a-z]:$/i.test(folder) ? `${folder}\\` : folder
}
