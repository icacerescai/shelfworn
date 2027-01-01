// When the controls show. At rest there is nothing on screen but the discs: they come with the mouse, a tap on
// nothing, a key or a controller, and leave by themselves where LEAVES says so. Pure but for its clock: node --test checks it.
import { createStir } from './stir.js'

const STAY = 2600 // milliseconds after the last thing that brought them
export const TOUCH_STAY = 4500 // longer on a touchscreen, which cannot hover to keep them open
export const LONGER = 4500 // after a click on nothing, which asks for them
export const FIRST = 9000 // the first time somebody opens it, to find out they are there

/**
 * Where they leave once nothing is touched, and where they stay: the one place that says it. With the case open they are
 * what a player is for, and the case leaves their room at the foot, which would be a hole without them.
 * What is read has a bar of its own, in src/reader, which leaves too.
 */
export const LEAVES = Object.freeze({ explore: true, inspect: true, play: false, read: true, lyrics: true })

/** @param {{ out: boolean, open: boolean, reads: boolean, lyrics: boolean }} is `out`: something is in the hand; `open`: and it is a case with its lid open @returns {keyof typeof LEAVES} */
export const placeOf = ({ out, open, reads, lyrics }) => (reads ? 'read' : open ? 'play' : lyrics ? 'lyrics' : out ? 'inspect' : 'explore')

/**
 * @param {{
 *   changed: (shown: boolean) => void, held: () => boolean, now?: () => number,
 *   later?: (act: () => void, ms: number) => unknown, forget?: (timer: any) => void,
 *   doc?: { hidden?: boolean, addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null
 * }} how
 *   `held`: whether they have to stay: the place is one they do not leave, the pointer is on them, something is being dragged, a panel is open
 */
export function createHud({ changed, held, now = () => performance.now(), later = setTimeout, forget = clearTimeout, doc = typeof document === 'undefined' ? null : document }) {
  let shown = false
  let until = 0
  /** @type {unknown} */
  let timer = null
  /** Paused while the page is hidden or something holds the controls, until an event ends it. */
  let paused = false
  const stir = createStir(now)

  /** @param {boolean} to */
  function set(to) {
    if (!to) {
      paused = false
      stir.settle()
    }
    if (shown === to) return
    shown = to
    changed(to)
  }
  function stopTimer() {
    forget(timer)
    timer = null
  }
  function wait() {
    stopTimer()
    if (!shown) return
    if (doc?.hidden) {
      paused = true
      return
    }
    paused = false
    timer = later(() => {
      timer = null
      if (doc?.hidden) {
        paused = true
        return
      }
      if (held()) {
        until = now() + STAY // and when it lets go, as long as ever
        if (doc) {
          paused = true
          return
        }
      }
      if (now() >= until) set(false)
      else wait()
    }, Math.max(0, until - now()))
  }
  function release() {
    if (!shown || !paused || doc?.hidden || held()) return
    until = Math.max(until, now() + STAY)
    wait()
  }
  function onFocusOut() {
    release()
    if (paused) queueMicrotask(release)
  }
  function visibility() {
    if (doc?.hidden) {
      if (!shown) return
      stopTimer()
      paused = true
    } else release()
  }
  if (doc?.addEventListener) {
    doc.addEventListener('visibilitychange', visibility)
    doc.addEventListener('close', release, true)
    for (const what of ['pointerout', 'pointerup', 'pointercancel']) doc.addEventListener(what, release)
    doc.addEventListener('focusout', onFocusOut)
  }
  /** They come, or stay for longer. @param {number} [ms] */
  function come(ms = STAY) {
    until = Math.max(until, now() + ms)
    set(true)
    wait()
  }
  function go() {
    until = 0
    stopTimer()
    if (held()) return come()
    set(false)
  }

  return {
    shown: () => shown,
    come,
    /** The mouse is here. @param {number} x @param {number} y */
    moved(x, y) {
      if (stir.moved(x, y)) come()
    },
    /** The mouse left the window. */
    left() {
      stir.left()
      go()
    },
    /** A finger on nothing. @param {number} [ms] */
    tapped: (ms = STAY) => (shown ? go() : come(ms))
  }
}
