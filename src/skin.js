// Temporary interface until the case-skins implementation lands.
let skin = 'translucent'
const listeners = new Set()
export const getSkin = () => skin
/** @param {string} name */
export function setSkin(name) {
  if (!['translucent', 'classic'].includes(name) || name === skin) return
  skin = name
  for (const listener of listeners) listener(skin)
}
/** @param {(name: string) => void} listener */
export function onSkinChange(listener) { listeners.add(listener); return () => listeners.delete(listener) }
