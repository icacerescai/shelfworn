// Where the app puts things, and how it frames them, but for a telephone: there the app fills its screen, and here
// framing.js and frame.js leave room for the tabs and the words, counting on the app's framing for a computer.
import { ACROSS, restIn as appRestIn } from '../../../src/layouts.js'

export * from '../../../src/layouts.js'
/** @param {number} aspect */
export const restIn = (aspect) => appRestIn(aspect)
export const windowOn = () => ({ wide: ACROSS, x: 0, back: 0 })
// The site has its own rows, and widens a tall window itself (framing.js).
export const frameIn = () => ({ size: 1, y: 0 })
