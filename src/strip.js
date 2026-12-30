// With F11, Edge keeps its own bar at the top of the screen: it comes over the page when the mouse goes there, and takes
// the clicks, and the page is told nothing. So while the mouse is up there the buttons and the menu go under it, and the
// rest of the time they are at the top, as in any full screen. In the one a page asks for there is no such bar.

/** Its tabs and its address, in the screen's points whatever the page's zoom. Measured in Edge 159, as web/app/strip.js. */
const BAR = 80

/** @param {{ agent: string, full: boolean, asked: boolean }} how */
export const hasBar = ({ agent, full, asked }) => /\bEdg\//.test(agent) && full && !asked

/** How much of the page's top that bar covers, in the page's points. @param {{ agent: string, full: boolean, asked: boolean, inner: number, outer: number }} how `full`: the window fills the screen; `asked`: because the page asked */
export const covered = (how) => (hasBar(how) ? Math.round((BAR * how.inner) / how.outer) : 0)

/** From how near the screen's edge the mouse brings that bar, in the page's points: a little before it does. */
const EDGE = 4
/** How far down it has to come for the buttons to go back up: past the bar and past them, so that none leaves from under it. In bars. */
const CLEAR = 2.5

/**
 * Whether that bar may be out. @param {boolean} was @param {{ y: number, bar: number, busy: boolean }} mouse `y`: how far from the
 * top; `bar`: what the bar covers, 0 when there is none; `busy`: a panel is open, and does not move under the hand
 */
export const barOut = (was, { y, bar, busy }) => bar > 0 && (y <= EDGE || (was && (busy || y < bar * CLEAR)))

export function keepUnderBar() {
  const fills = matchMedia('(display-mode: fullscreen)')
  let out = false
  let y = Infinity
  const follow = () => {
    const bar = covered({ agent: navigator.userAgent, full: fills.matches, asked: Boolean(document.fullscreenElement), inner: innerWidth, outer: outerWidth })
    out = barOut(out, { y, bar, busy: Boolean(document.querySelector('dialog[open]')) })
    document.documentElement.style.setProperty('--bar', `${out ? bar : 0}px`)
  }
  for (const what of ['resize', 'fullscreenchange']) addEventListener(what, follow)
  fills.addEventListener('change', follow)
  addEventListener('mousemove', (e) => {
    y = e.clientY
    if (out || y <= EDGE) follow()
  }, { passive: true })
  follow()
}
