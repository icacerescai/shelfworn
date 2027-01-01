// Where the app puts things, and how it frames them. The collection is framed here by the app's own rule, as on every
// screen: the site only frames what is its own, the pile its entrance ends as, and the open case with a page's words.
import { frameIn as appFrameIn, restIn as appRestIn } from '../../../src/layouts.js'

export * from '../../../src/layouts.js'
/** @param {number} aspect */
export const restIn = (aspect) => appRestIn(aspect)
/** @param {Parameters<typeof appFrameIn>} how */
export const frameIn = (...how) => (how[0].id === 'pile' ? { size: 1, y: 0 } : appFrameIn(...how))
