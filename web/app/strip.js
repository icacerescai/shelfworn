// With F11, Edge keeps its own bar at the top of the screen: it comes over the page when the mouse goes there, and takes
// the clicks, and the page is told nothing. So the words and the menu go under it. In the full screen a page asks for
// there is no such bar.

import { covered, hasBar } from '../../src/strip.js'

/** Already over the letters, in their row. */
const OVER = 16

function follow() {
  const how = { agent: navigator.userAgent, full: matchMedia('(display-mode: fullscreen)').matches, asked: Boolean(document.fullscreenElement), inner: innerWidth, outer: outerWidth }
  const { style } = document.documentElement
  if (hasBar(how)) style.setProperty('--top', `${covered(how) - OVER}px`)
  else style.removeProperty('--top')
}
export function keepUnderBar() {
  for (const what of ['resize', 'fullscreenchange']) addEventListener(what, follow)
  matchMedia('(display-mode: fullscreen)').addEventListener('change', follow)
  follow()
}
