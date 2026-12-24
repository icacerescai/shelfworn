// With F11, Edge keeps its own bar at the top of the screen: it comes over the page when the mouse goes there, and takes
// the clicks, and the page is told nothing. So the bubble and the menu go under it. In the full screen a page asks for
// there is no such bar.

/** Its tabs and its address, in the screen's points whatever the page's zoom. Measured in Edge 159, as web/app/strip.js. */
const BAR = 80

/** @param {{ agent: string, full: boolean, asked: boolean }} how */
export const hasBar = ({ agent, full, asked }) => /\bEdg\//.test(agent) && full && !asked

/** How much of the page's top that bar covers, in the page's points. @param {{ agent: string, full: boolean, asked: boolean, inner: number, outer: number }} how `full`: the window fills the screen; `asked`: because the page asked */
export const covered = (how) => (hasBar(how) ? Math.round((BAR * how.inner) / how.outer) : 0)

export function keepUnderBar() {
  const fills = matchMedia('(display-mode: fullscreen)')
  const follow = () => document.documentElement.style.setProperty('--bar', `${covered({ agent: navigator.userAgent, full: fills.matches, asked: Boolean(document.fullscreenElement), inner: innerWidth, outer: outerWidth })}px`)
  for (const what of ['resize', 'fullscreenchange']) addEventListener(what, follow)
  fills.addEventListener('change', follow)
  follow()
}
