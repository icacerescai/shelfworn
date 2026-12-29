// On Android there is also its own way back, and on a television a remote.
import { GESTURES as FINGERS } from '../../src/gestures.js'

export { gestureList } from '../../src/gestures.js'

/** @type {typeof FINGERS} */
export const GESTURES = [...FINGERS, ['touch_back', 'touch_back_does'], ['remote_tracks', 'remote_tracks_does'], ['remote_menu', 'remote_menu_does']]
