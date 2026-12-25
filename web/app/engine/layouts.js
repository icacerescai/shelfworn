// Where the app puts things, and how it frames them, but for a telephone: there the app fills its screen, and here
// framing.js and frame.js leave room for the tabs and the words, counting on the app's framing for a computer.
import { ACROSS, restIn as appRestIn } from '../../../src/layouts.js'

export * from '../../../src/layouts.js'
/** @param {number} aspect */
export const restIn = (aspect) => appRestIn(aspect)
export const windowOn = () => ({ wide: ACROSS, x: 0, back: 0 })
// A telephone's window is widened here already.
export const normalIn = () => 1
