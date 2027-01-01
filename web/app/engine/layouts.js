// Where the app puts things, and how it frames them. The collection is framed here by the app's own rule, as on every
// screen: the site only frames what is its own, the open case with a page's words.
import { restIn as appRestIn } from '../../../src/layouts.js'

export * from '../../../src/layouts.js'
/** @param {number} aspect */
export const restIn = (aspect) => appRestIn(aspect)
