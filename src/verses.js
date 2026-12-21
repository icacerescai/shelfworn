// The words of a song, beside its case and in the case's own plane: what is sung is bright, and goes by the middle.
// They come from the person's files, and those from anywhere: they are only ever text.
import { laidOn } from './standing.js'
import { lineTime } from './lyrics.js'

/** Where they are on the plane, in centimetres from the middle of the case, and how tall their letters are. */
export const ROOM = { left: -27.6, top: 9.1, width: 18.4, height: 17.4, letters: 0.98 }
const MIDDLE = 0.44 // of its height, where the line that is sung goes
const START = 0.14 // and where the first one is, when the person moves them
const EDGE = 0.2 // of its height, where they fade above and below
const FAINT = 0.4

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
 * @returns {{ line: number, seen: number }[]}
 */
export function seenIn(rows, room, up, lit) {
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
    const seen = between(-0.02, EDGE, edge) * (lit === -2 || lit === line ? 1 : FAINT)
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
  /** Pixels of a centimetre in the page. */
  let scale = 0
  /** @type {Rows} */
  let rows = []
  /** @type {Map<number, number>} */
  let seen = new Map()
  /** How far the person moved them, in centimetres. */
  let moved = 0
  let refit = 0

  const lines = () => /** @type {HTMLCollectionOf<HTMLElement>} */ (roll.children)
  function settle() {
    if (!shown || !scale) return
    const room = ROOM.height * scale
    const last = rows[rows.length - 1]
    let up = 0
    if (shown.times) {
      const row = rows[Math.max(0, lit)]
      up = row ? row.top + row.tall / 2 - room * MIDDLE : 0
    } else {
      moved = Math.max(0, Math.min(moved, (last ? last.top + last.tall : 0) / scale - ROOM.height * (1 - 2 * START)))
      up = moved * scale - room * START
    }
    roll.style.translate = `0 ${Math.round(-up)}px`
    const now = new Map(seenIn(rows, room, up, shown.times ? lit : -2).map((r) => [r.line, r.seen]))
    for (const line of seen.keys()) if (!now.has(line)) { lines()[line].style.opacity = ''; lines()[line].style.pointerEvents = '' }
    for (const [line, much] of now) if (seen.get(line) !== much) {
      lines()[line].style.opacity = much.toFixed(2)
      lines()[line].style.pointerEvents = shown.times && canSeek() && much > 0.1 ? 'auto' : ''
    }
    seen = now
  }
  /** Their letters are made for a size, and the plane makes them larger or smaller. @param {number} to */
  function fit(to) {
    scale = to
    Object.assign(box.style, { width: `${ROOM.width * scale}px`, fontSize: `${ROOM.letters * scale}px` })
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
          line.addEventListener('click', () => {
            const at = lineTime(lyrics, index)
            if (shown === lyrics && box.classList.contains('on') && canSeek() && at !== null) seek(at)
          })
        }
        return line
      }))
      ;[shown, lit, moved] = [lyrics, -1, 0]
      seen = new Map()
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
      moved += by * ROOM.letters * 1.5
      settle()
    },
    /** How much of them there is. @param {number} much */
    show(much) {
      box.style.opacity = much.toFixed(3)
      box.classList.toggle('on', much > 0)
    },
    /** @param {import('./standing.js').Plane} plane its first point the corner they begin at, its ways a centimetre each */
    place(plane) {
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
