// How a case looks: its skin. The choice is the person's, kept from one day to the next, and holds for every view.
// This is all the menu needs: `SKINS` to list, `getSkin()`, `setSkin(name)` and `onSkinChange(listener)`.
//   translucent  a clear case, with the album's cover printed on the disc
//   classic      the cover in the front of the case, as a booklet, and inside the disc with its own art

/** @typedef {'translucent' | 'classic'} Skin */
/** @type {readonly Skin[]} In the order a menu shows them; the first is what a new install has. */
export const SKINS = ['translucent', 'classic']
export const DEFAULT_SKIN = SKINS[0]
/** The name it is kept under in the browser's storage. */
export const SKIN_KEY = 'skin'

/** @param {unknown} name @returns {name is Skin} */
export const isSkin = (name) => SKINS.includes(/** @type {Skin} */ (name))

/**
 * A choice of skin, with where it is kept and who is told when it changes.
 * @param {{ read: () => string | null, write: (name: Skin) => void }} store
 */
export function createSkin({ read, write }) {
  /** @type {Skin} */
  let current = (() => {
    const kept = read()
    return isSkin(kept) ? kept : DEFAULT_SKIN
  })()
  /** @type {Set<(skin: Skin) => void>} */
  const listeners = new Set()
  return {
    get: () => current,
    /** Takes a skin by its name; anything else is left out, and nobody is told if nothing changes. @param {string} name @returns {boolean} whether it changed */
    set(name) {
      if (!isSkin(name) || name === current) return false
      current = name
      write(name)
      for (const listener of [...listeners]) listener(name)
      return true
    },
    /** @param {(skin: Skin) => void} listener @returns {() => void} the way to stop listening */
    on(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }
  }
}

/** The browser's own storage; a browser that keeps nothing keeps nothing. */
const storage = {
  read: () => {
    try {
      return localStorage.getItem(SKIN_KEY)
    } catch {
      return null
    }
  },
  /** @param {Skin} name */
  write: (name) => {
    try {
      localStorage.setItem(SKIN_KEY, name)
    } catch {
      // nothing to keep it in
    }
  }
}
let page = /** @type {ReturnType<typeof createSkin> | null} */ (null)
const here = () => (page ??= createSkin(storage))

export const getSkin = () => here().get()
/** @param {string} name `translucent` or `classic`; the page redraws every case with it, in every view @returns {boolean} whether it changed */
export const setSkin = (name) => here().set(name)
/** @param {(skin: Skin) => void} listener @returns {() => void} the way to stop listening */
export const onSkinChange = (listener) => here().on(listener)

/**
 * What a disc is printed with. The translucent skin prints the cover on it; the classic one prints the disc's own art, and without it
 * plain silver with the title: the cover is on the case there, and never comes to the disc.
 * @param {Skin} skin @param {boolean} hasArt whether the disc's own picture was found @returns {'cover' | 'art' | 'silver'}
 */
export const discLook = (skin, hasArt) => (skin === 'classic' ? (hasArt ? 'art' : 'silver') : 'cover')

/**
 * Whether a cached skin needs to be repainted after the server updates art availability.
 * Front cover changes affect every skin; disc art (`hasDiscArt`) affects only the classic skin.
 * @param {{ hasCover: boolean, hasDiscArt?: boolean }} before
 * @param {{ hasCover: boolean, hasDiscArt?: boolean }} after
 * @param {Skin} skin
 */
export const needsRedraw = (before, after, skin) =>
  before.hasCover !== after.hasCover || (skin === 'classic' && Boolean(before.hasDiscArt) !== Boolean(after.hasDiscArt))
