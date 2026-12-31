// The words of a song, beside its case and in the case's own plane: what is sung is bright, and goes by the middle.
// They come from the person's files, and those from anywhere: they are only ever text.
import { isLight } from './theme.js'
import { laidOn } from './standing.js'
import { lineTime } from './lyrics.js'

/** Where they are on the plane, in centimetres from the middle of the case, and how tall their letters are. */
export const ROOM = { left: -27.6, top: 9.1, width: 18.4, height: 17.4, letters: 0.98 }
const MIDDLE = 0.44 // of its height, where the line that is sung goes
const START = 0.14 // and where the first one is, when the person moves them
const EDGE = 0.2 // of its height, where they fade above and below
/** How much of a line that is not sung: well under the one that is, and still 4.5 to 1 on the page (test/verses.test.mjs). */
export const FAINT = { dark: 0.6, light: 0.68 }
const faintNow = () => (isLight() ? FAINT.light : FAINT.dark)
/** And the ones not sung while the person looks for one: they are being read. */
const BROWSED = 0.75
/** Seconds without a finger before timed words go back to the line that is sung. */
export const WAIT = 4
const DOUBLE_TAP = 300 // milliseconds between the two taps that go back at once
const LATE = 100 // milliseconds after its time that a wait ends when the page was busy: a tap given meanwhile is still on its way
const SLOP = 10 // pixels a finger may stray and still be a tap
const ROLLED = 120 // milliseconds without the wheel, or two fingers on a touchpad, before it has stopped
const NOTCH = 40 // pixels from which it is a wheel that turns by notches, and the words go smoothly from one to the next
const GLIDE = 325 // milliseconds in which a thrown roll loses two thirds of its speed

/** How much there is of something that fades between two values. */
const between = (/** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ v) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/**
 * How much of the words is seen when their plane is turned: whole while they read well, and nothing well before
 * they would be edge on, so that they are never seen from behind.
 * @param {import('three').Vector3} middle of the words, from the eye @param {import('three').Vector3} facing the way their plane looks
 */
export const seenAt = (middle, facing) => between(0.26, 0.5, -facing.dot(middle) / (middle.length() * facing.length()))

/** Where each line is, from top to bottom. @typedef {{ top: number, tall: number }[]} Rows */
/**
 * Where the words go: how far up, and how much of each line near them is seen.
 * @param {Rows} rows @param {number} room how tall it is @param {number} up what is above it @param {number} lit the line that is sung; -2 when nobody knows
 * @param {number} [faint] how much of a line that is not sung
 * @returns {{ line: number, seen: number }[]}
 */
export function seenIn(rows, room, up, lit, faint = faintNow()) {
  /** @type {{ line: number, seen: number }[]} */
  const all = []
  // The lines go down the page: the first that is in it is found by halves.
  let [from, to] = [0, rows.length]
  while (from < to) {
    const middle = (from + to) >> 1
    if (rows[middle].top + rows[middle].tall <= up) from = middle + 1
    else to = middle
  }
  for (let line = from; line < rows.length && rows[line].top < up + room; line++) {
    const { top, tall } = rows[line]
    const edge = Math.min(top - up, up + room - top - tall) / room
    const seen = between(-0.02, EDGE, edge) * (lit === -2 || lit === line ? 1 : faint)
    if (seen > 0.01) all.push({ line, seen })
  }
  return all
}

/** @param {HTMLElement} beside what they go after in the page @param {(at: number) => void} seek @param {() => boolean} canSeek */
export function createVerses(beside, seek, canSeek) {
  const box = document.createElement('div')
  box.id = 'lyrics'
  beside.after(box)
  const roll = box.appendChild(document.createElement('div'))
  /** @type {import('./lyrics.js').Lyrics | null} */
  let shown = null
  let lit = -1
  /** Pixels of a centimetre in the page (1 when stacked in screen pixels). */
  let scale = 0
  let stacked = false
  let lastWidth = 0
  /** @type {Rows} */
  let rows = []
  /** @type {Map<number, number>} */
  let seen = new Map()
  /**
   * Where the person put them, in the units of `scale`: what is above the box. Null when they have not: timed words are
   * then with the song, and the others at their first line.
   * @type {number | null}
   */
  let hand = null
  let up = 0 // pixels of the roll above the box, as last drawn
  let refit = 0
  let back = 0 // the wait to go back to the sung line
  let rolled = 0 // the wait to know that the wheel has stopped
  let coast = 0 // the picture of a throw that comes next
  let tap = 0 // a first tap, waiting to know whether it is one of two
  let tapped = 0 // when the finger gave it, which a busy page hears later
  let turn = 0 // and the pictures it lets go by at the end, for a second one that was given in time to be heard
  const holdTap = () => {
    clearTimeout(tap)
    cancelAnimationFrame(turn)
  }

  /** @type {{ id: number, x: number, y: number, locked: boolean, trail: { y: number, time: number }[] } | null} */
  let drag = null
  /** Whether the last touch moved them: the click that ends it is not one. */
  let dragged = false
  const stop = () => {
    clearTimeout(back)
    clearTimeout(rolled)
    holdTap()
    cancelAnimationFrame(coast)
    back = tap = coast = 0
    box.classList.remove('held')
  }
  /** With the song again, or at the first line. */
  function follow() {
    stop()
    hand = null
    settle()
  }
  /** Nothing moves them now: timed words go back after a while. */
  function rest() {
    box.classList.remove('held')
    clearTimeout(back)
    if (shown?.times && hand !== null) back = window.setTimeout(follow, WAIT * 1000)
  }
  /** Moves them so many pixels up the page. @param {number} by */
  function take(by) {
    if (!scale) return
    hand = (up + by) / scale
    settle()
  }
  /** From where they are seen, which on the way back to the sung line is not yet where they go: from there they go with the hand. */
  function hold() {
    up = -parseFloat(getComputedStyle(roll).translate.split(' ')[1] ?? '0') || 0
    box.classList.add('held')
  }
  /** What a finger leaves them with when it goes while moving. @param {number} speed pixels a millisecond, up the page */
  function throwOn(speed) {
    let last = performance.now()
    const step = () => {
      const now = performance.now()
      const ms = Math.min(48, now - last)
      last = now
      const before = up
      take(speed * ms)
      speed *= Math.exp(-ms / GLIDE)
      if (Math.abs(speed) < 0.05 || (ms > 4 && Math.abs(up - before) < 0.01)) return rest()
      coast = requestAnimationFrame(step)
    }
    coast = requestAnimationFrame(step)
  }

  /**
   * How fast a finger was going as it left, in pixels a millisecond up the page: none if it had stopped. A busy phone
   * can bring fewer than two moves in the last tenth of a second: the two last ones say it then.
   * @param {{ y: number, time: number }[]} trail @param {number} now
   */
  function speedOf(trail, now) {
    const last = trail[trail.length - 1]
    const recent = trail.filter((p) => last.time - p.time < 100)
    const first = recent.length > 1 ? recent[0] : trail.at(-2)
    if (!first || now - last.time > 90 || last.time - first.time < 4) return 0
    return Math.max(-4, Math.min(4, (first.y - last.y) / (last.time - first.time)))
  }

  // A press on them selects no letters, and leaves the frame of the line to who goes by keys or a controller.
  box.addEventListener('mousedown', (e) => {
    e.preventDefault()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  // A finger or the mouse on the words moves them, and nothing else: not the case, the shelf nor the song.
  box.addEventListener('pointerdown', (e) => {
    if (e.button) return
    // The same one again is another press: how the last one ended was not heard.
    if ((drag && drag.id !== e.pointerId) || !shown || !box.classList.contains('on')) return
    // A finger that catches a throw stops it, and chooses nothing.
    dragged = coast !== 0
    cancelAnimationFrame(coast)
    clearTimeout(back)
    clearTimeout(rolled)
    coast = 0
    // One of two, by when they were given: the first waits for this one to leave.
    if (e.timeStamp - tapped < DOUBLE_TAP) holdTap()
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, locked: false, trail: [{ y: e.clientY, time: e.timeStamp }] }
  })
  box.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return
    if (!drag.locked) {
      const across = Math.abs(e.clientX - drag.x)
      const along = Math.abs(e.clientY - drag.y)
      if (Math.hypot(across, along) < SLOP) return
      dragged = true
      if (across > along * 1.5) return
      drag.locked = true
      holdTap()
      tap = 0
      box.setPointerCapture?.(e.pointerId)
      hold()
    }
    e.stopPropagation()
    // The first move takes what the finger went before it was known to be a drag.
    const last = drag.trail.length > 1 ? drag.trail[drag.trail.length - 1].y : drag.y
    drag.trail.push({ y: e.clientY, time: e.timeStamp })
    if (drag.trail.length > 8) drag.trail.shift()
    take(last - e.clientY)
  })
  for (const what of /** @type {const} */ (['pointerup', 'pointercancel'])) {
    // Wherever it is let go: a mouse that has not gone far enough to hold them can leave them.
    addEventListener(what, (e) => {
      if (!drag || e.pointerId !== drag.id) return
      const { locked, trail } = drag
      drag = null
      if (tap && trail[0].time - tapped < DOUBLE_TAP) {
        tap = 0 // it was held for this one: if this is no tap, the next is not the second of two
        if (!dragged && what === 'pointerup') {
          dragged = true // its click has nothing more to say
          return follow()
        }
      }
      const speed = locked && what === 'pointerup' ? speedOf(trail, e.timeStamp) : 0
      if (Math.abs(speed) > 0.3 && !matchMedia('(prefers-reduced-motion: reduce)').matches) throwOn(speed)
      else rest()
    })
  }

  // The wheel, or two fingers on a touchpad: at the first line and at the last they stop, and it is nobody else's.
  box.addEventListener('wheel', (e) => {
    if (e.ctrlKey) return // that is the size of the picture
    e.preventDefault()
    if (drag || !shown || !box.classList.contains('on')) return
    const by = (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode ? 30 : 1)
    if (!by) return
    if (document.activeElement instanceof HTMLElement && box.contains(document.activeElement)) document.activeElement.blur()
    cancelAnimationFrame(coast)
    clearTimeout(back)
    clearTimeout(rolled)
    holdTap()
    coast = tap = 0
    if (Math.abs(by) >= NOTCH) box.classList.remove('held')
    else if (!box.classList.contains('held')) hold()
    take(by)
    rolled = window.setTimeout(rest, ROLLED)
  }, { passive: false })

  const lines = () => /** @type {HTMLCollectionOf<HTMLElement>} */ (roll.children)
  function settle() {
    if (!shown || !scale) return
    const room = stacked ? (box.clientHeight || 280) : ROOM.height * scale
    const last = rows[rows.length - 1]
    const middle = (/** @type {Rows[number] | undefined} */ row) => (row ? row.top + row.tall / 2 - room * MIDDLE : 0)
    if (hand === null) up = shown.times ? middle(rows[Math.max(0, lit)]) : -room * START
    else {
      // As far as the song would take them, or for words without times, until the last is well inside.
      const from = shown.times ? middle(rows[0]) : -room * START
      const to = shown.times ? middle(last) : (last ? last.top + last.tall : 0) - room * (1 - START)
      up = Math.max(from, Math.min(hand * scale, Math.max(from, to)))
      hand = up / scale
    }
    roll.style.translate = `0 ${Math.round(-up)}px`
    const now = new Map(seenIn(rows, room, up, shown.times ? lit : -2, hand === null ? faintNow() : BROWSED).map((r) => [r.line, r.seen]))
    for (const line of seen.keys()) if (!now.has(line)) { lines()[line].style.opacity = ''; lines()[line].style.pointerEvents = ''; lines()[line].classList.remove('seen') }
    for (const [line, much] of now) if (seen.get(line) !== much) {
      lines()[line].style.opacity = much.toFixed(2)
      lines()[line].style.pointerEvents = shown.times && canSeek() && much > 0.1 ? 'auto' : ''
      lines()[line].classList.add('seen')
    }
    seen = now
  }
  /** Their letters are made for a size, and the plane makes them larger or smaller. @param {number} to */
  function fit(to) {
    scale = to
    Object.assign(box.style, { width: `${ROOM.width * scale}px`, height: `${ROOM.height * scale}px`, fontSize: `${ROOM.letters * scale}px` })
    measure()
  }
  function measure() {
    rows = Array.from(lines(), (p) => ({ top: p.offsetTop, tall: p.offsetHeight }))
    settle()
  }
  return {
    /** Whether these are the ones it has. @param {import('./lyrics.js').Lyrics | null} lyrics */
    has: (lyrics) => lyrics === shown,
    /** @param {import('./lyrics.js').Lyrics} lyrics */
    bring(lyrics) {
      if (lyrics === shown) return
      roll.replaceChildren(...lyrics.lines.map((text, index) => {
        const line = Object.assign(document.createElement('p'), { textContent: text })
        if (lyrics.times && canSeek()) {
          line.classList.add('seek-line')
          line.tabIndex = -1
          line.addEventListener('click', (e) => {
            // `detail` is 0 for a key or a pad, which no finger's movement is about.
            if ((e.detail && dragged) || !((seen.get(index) ?? 0) > 0.1)) return
            const go = () => {
              const at = lineTime(lyrics, index)
              if (shown !== lyrics || !box.classList.contains('on') || !canSeek() || at === null) return
              follow()
              seek(at)
            }
            if (hand === null || !e.detail) return go()
            // While they are looked through, two taps go back to the sung line, and one goes to the tapped one.
            // One of two by when they were given: a busy page can hear a later tap while the first still waits, and that is
            // a tap of its own, on the line it was given on.
            if (tap) return e.timeStamp - tapped < DOUBLE_TAP ? follow() : go()
            tapped = e.timeStamp
            const due = performance.now() + DOUBLE_TAP
            const last = () => { turn = requestAnimationFrame(() => { turn = requestAnimationFrame(go) }) }
            tap = window.setTimeout(() => {
              if (performance.now() - due > LATE) tap = window.setTimeout(last, DOUBLE_TAP)
              else last()
            }, DOUBLE_TAP)
          })
        }
        return line
      }))
      stop()
      ;[shown, lit, hand, drag] = [lyrics, -1, null, null]
      seen = new Map()
      box.classList.toggle('unsynced', !lyrics.times)
      measure()
    },
    /** Move controller focus among visible, synced lines. @param {number} by */
    focus(by) {
      if (!shown?.times || !canSeek() || !box.classList.contains('on')) return false
      const visible = [...seen.keys()].filter((i) => lines()[i].style.pointerEvents === 'auto')
      if (!visible.length) return false
      const current = visible.findIndex((i) => lines()[i] === document.activeElement)
      const at = current < 0 ? Math.max(0, visible.indexOf(lit)) : (current + by + visible.length) % visible.length
      lines()[visible[at]].focus({ preventScroll: true })
      return true
    },
    activate() {
      const active = document.activeElement
      if (!(active instanceof HTMLElement) || !box.contains(active) || !active.classList.contains('seek-line') || !box.classList.contains('on') || !canSeek()) return false
      active.click()
      return true
    },
    /** @param {number} line */
    light(line) {
      if (line === lit) return
      lit = line
      settle()
    },
    /** The person moves them. @param {number} by in lines */
    move(by) {
      cancelAnimationFrame(coast)
      box.classList.remove('held')
      coast = 0
      take(by * (stacked ? 26 : ROOM.letters * 1.5 * scale))
    },
    /** How much of them there is. @param {number} much */
    show(much) {
      box.style.opacity = much.toFixed(3)
      box.classList.toggle('on', much > 0)
      // Put away, they are with the song again when they come back.
      if (much <= 0 && shown?.times && hand !== null) follow()
    },
    /** Portrait screen-space stacked layout below the spinning case. */
    placeStacked() {
      if (!stacked) {
        stacked = true
        follow() // their sizes are others now
        clearTimeout(refit)
        box.classList.add('stacked')
        Object.assign(box.style, { transform: '', width: '', height: '', fontSize: '' })
        scale = 1
        lastWidth = box.clientWidth
        measure()
      } else if (box.clientWidth !== lastWidth) {
        lastWidth = box.clientWidth
        measure()
      } else {
        settle()
      }
    },
    /** @param {import('./standing.js').Plane} plane its first point the corner they begin at, its ways a centimetre each */
    place(plane) {
      if (stacked) {
        stacked = false
        follow()
        box.classList.remove('stacked')
        scale = 0
      }
      const now = Math.hypot(plane.up.x, plane.up.y) / (plane.from.z + (plane.right.z * ROOM.width - plane.up.z * ROOM.height) / 2) // in their middle
      if (!scale) fit(now)
      box.style.transform = laidOn(plane, 1 / scale)
      // Letters of another size have to be made again: not while anything moves.
      clearTimeout(refit)
      if (now > scale * 1.2 || now < scale * 0.8) refit = window.setTimeout(() => {
        fit(now)
        box.style.transform = laidOn(plane, 1 / scale)
      }, 180)
    }
  }
}
