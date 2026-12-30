// The views, in the order of their buttons and keys. To take one away: its file, its line here and its
// name in words.js.
import { crate } from './crate.js'
import { floor } from './floor.js'
import { shelf } from './shelf.js'
import { skewed } from './skewed.js'
import { wave } from './wave.js'

/** @type {import('./pose.js').View[]} */
export const VIEWS = [skewed, wave, shelf, crate, floor]
