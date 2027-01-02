// The open book: puts the pages, the hand, the sound and the bar together. It draws only while something moves.
import { createDirectionRepeater, createPresses, spendPress, watchControllers } from '../controller-input.js'
import { metricsOf } from '../volume/metrics.js'
import { firstOf, lastOf, openingsOf, openingWith, placeOf, sidesOf, startOf, wanted } from './book.js'
import { createCloser } from './closer.js'
import { createHand, pagesFor, SLOP } from './hand.js'
import { TASTES } from './light.js'
import { createPages, roomFor } from './pages.js'
import { clearDesk, createPainter, prepareDesk } from './paint.js'
import { filled } from '../parts.js'
import { besideButtons, chaptersPanel, optionsButton, panelTitle, sideLine, slider, tasteLines, signButton } from './options.js'
import { onTheme } from '../theme.js'
import { createPace } from './pace.js'
import { createPlayButton } from './play-button.js'
import { createPaper } from './paper.js'
import { createStack, MOST, stackFrameTime } from './stack.js'
import { createStir } from '../stir.js'
import { fill, WORDS } from './words.js'

/** @typedef {import('./options.js').Beside} Beside */
/** @typedef {import('./book.js').Volume} Volume */
/** @typedef {{ sound: number, light: number }} Tastes from 0 to 1 each */
/** How it was when it was closed: the picture of the screen, and where in it the page already read and the next one are; `seen`: whether it was on the screen yet. @typedef {{ canvas: HTMLCanvasElement, at: number, rtl: boolean, seen: boolean, before: Rect | null, after: Rect | null }} Last */
/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/** The music that plays meanwhile. @typedef {{ playing: () => boolean, title: () => string, toggle: () => void }} Music */

const ORDINARY = 1.42 // a page's height by its width, until one is known
const EDGE = 0.09 // of a page: the most the pages on one side are thick
const SLIVER = 0.048 // and by one page alone, where there is no room to spare
const OPEN_TWO = 0.38 // foreshortened stack width per unit of thickness/width in a two-page spread
const OPEN_ONE = 0.22 // and beside a single page on a narrow screen
const AIR = 0.975 // of the screen's height that two pages take: a page that is lifted needs somewhere to go
const BAR = 3500 // milliseconds that the bar stays
const LIMP = -0.26 // how much later the corner of soft paper goes that is not held
const BESIDE = 120 // milliseconds that the first page waits for the one beside it
const UPSIDE = 1.12 // how much wider than tall a screen is to show two pages
/** What this device can do is known once, and holds for the next volume. */
const pace = createPace()
const smooth = () => devicePixelRatio < 2
/** A book may be opened soon, or none will. @param {boolean} soon */
export const expectBook = (soon) => (soon ? prepareDesk(smooth()) : clearDesk())

/**
 * @param {{
 *   into: HTMLElement, volume: Volume, picture: (id: string, n: number) => Promise<import('./pages.js').Picture>, worker: () => Worker,
 *   left?: (at: number, begun?: boolean) => void, closed?: (last: Last) => void, music?: Music | null, smalls?: import('./pages.js').Smalls | null,
 *   turned?: (rtl: boolean) => void, unsure?: boolean, tastes?: Tastes, tasted?: (tastes: Tastes) => void, barred?: (on: boolean) => void, menu?: (() => void) | null, beside?: Beside, language?: import('../words.js').Language, paper?: ReturnType<typeof createPaper> | null, sounds?: (sound: import('./paper.js').Sound) => Promise<{ data: Float32Array, rate: number }>, still?: () => boolean, limp?: boolean, chapters?: () => Promise<import('./pdf-pages.js').Chapter[]>
 * }} how `chapters`: those of a file that lists them, asked for once there is a page to read; `barred`: told as the bar comes and goes; `limp`: its paper turns as soft paper does; `picture`: asks for a page; `left`: told the page each time it changes, to be kept; `still`: less movement was asked for;
 *   `turned`: the person said which way this one is read, to be remembered for its whole series; `unsure`: nothing says which
 *   way it is, so it is asked over the first page, without keeping anyone from reading
 */
export function openReader({ into, volume, picture, worker, left = () => {}, closed = () => {}, music = null, smalls = null, turned = () => {}, unsure = false, tastes = TASTES, tasted = () => {}, barred = () => {}, menu = null, beside, language = 'en', paper: lent = null, sounds, limp = false, chapters = async () => [], still = () => matchMedia('(prefers-reduced-motion: reduce)').matches }) {
  let words = WORDS[language]
  /** @type {import('./pdf-pages.js').Chapter[]} */
  let listed = []
  /** Which way the next page is: 1 at the right, -1 at the left. Everything that has a side asks this and nothing else. */
  let way = volume.rtl ? -1 : 1
  const make = (/** @type {string} */ tag, /** @type {Record<string, unknown>} */ props = {}, /** @type {Node[]} */ ...inside) => {
    const e = Object.assign(document.createElement(tag), props)
    e.append(...inside)
    return e
  }
  const painter = createPainter({
    smooth: smooth(), layers: roomFor(volume.pages),
    back: () => {
      pages.forget()
      want()
    }
  })
  const { canvas } = painter
  const number = make('output', { className: 'reader-number', hidden: true })
  const note = make('p', { className: 'reader-note', hidden: true })
  const root = make('section', { className: 'reader', tabIndex: -1 }, canvas, number, note)
  root.setAttribute('role', 'document')
  root.setAttribute('aria-label', volume.title)
  into.append(root)

  const mode = { sound: tastes.sound, light: tastes.light }
  /** Of whoever has the volume in the hand, who also opens and shuts it; or its own. */
  const paper = lent ?? createPaper({ context: () => new AudioContext({ latencyHint: 'interactive' }), volume: () => mode.sound, takes: sounds })
  paper.holds(volume)
  const stack = createStack({
    // Closer, a hand that goes across the whole screen goes over only a part of the page.
    still, halfway: () => (closer.closer() ? (two ? going * 0.7 : going > 0 ? 0.8 : 0.2) : two ? 0 : 0.5),
    landed: () => { if (handled) paper.lies(); handled = false },
    passed: (many, speed) => paper.fan(many, speed, lasted)
  })

  // --- The book on the screen --------------------------------------------------------------------------------
  let [width, height, dots] = [1, 1, 1]
  let two = false
  /** The wide pages as the book is laid out now, and the page it was laid out from. */
  let wide = /** @type {Set<number>} */ (new Set())
  let openings = openingsOf(volume.pages)
  let going = 1
  let handled = false
  let lasted = 0.016
  /** `first`: there is no page to read yet. The reader is not seen, and nothing is done with it but to go back. */
  let [first, ended] = [true, false]
  /** `alone`: it comes without the page beside it, which was waited for long enough. */
  let [waits, alone] = [0, false]
  /** The question of which way it is read, while it is on the screen. @type {HTMLElement | null} */
  let asks = null

  const pages = createPages({
    pages: volume.pages, picture: (n) => picture(volume.id, n), painter, worker, smalls,
    idle: () => !frame && !stack.held(),
    changed(n, found) {
      if (found) laidOut()
      if (awaited !== null && n >= 0) goTo(awaited)
      if (n < 0 || seenNow().includes(n) || moves) wake()
    }
  })
  /** What the telephone has over each side, in pixels of the page. */
  let clear = { left: 0, top: 0, right: 0, bottom: 0 }
  /** The same in pixels of the canvas, with the bar or a question if one is over more of it. @param {number} [bottom] */
  const over = (bottom = clear.bottom) => ({ left: clear.left * dots, top: clear.top * dots, right: clear.right * dots, bottom: bottom * dots })
  const closer = createCloser(() => {
    const low = bar.shown() ? bar.root : asks
    const bottom = low ? Math.max(clear.bottom, height - low.offsetTop) : clear.bottom
    return { width: canvas.width, height: canvas.height, page: bounds(), over: over(bottom) }
  })

  const now = () => openings[stack.place()]
  const seenNow = () => [now().before, now().after].filter((n) => n !== null)
  /** Physical volume metrics matching the shelf and hand, so the open book's stacks follow the real page thickness. */
  const bookMetrics = () => metricsOf({ id: volume.id, pages: volume.pages, rtl: way < 0, ...(volume.kind ? { kind: volume.kind } : {}), hard: volume.hard })
  /** Total open-book page stack width as a fraction of one page's width. */
  const stackRatio = () => {
    const m = bookMetrics()
    return Math.min(two ? EDGE : SLIVER, (m.thickness / m.width) * (two ? OPEN_TWO : OPEN_ONE))
  }
  /** The room there is for a page, in pixels of the canvas, and for a drawing over two: what the telephone has nothing over. The bar comes and goes, and the page stays as it is. */
  function room() {
    const stack = stackRatio()
    const { left, top, right, bottom } = over()
    const [free, high] = [canvas.width - left - right, Math.floor(canvas.height - top - bottom)]
    if (!two) {
      const alone = /** @type {[number, number]} */ ([Math.round(free * (1 - stack)), high])
      return { one: alone, double: alone }
    }
    const half = Math.floor(free / 2 / (1 + stack))
    const tall = Math.min(Math.round(canvas.height * AIR), high)
    return { one: /** @type {[number, number]} */ ([half, tall]), double: /** @type {[number, number]} */ ([half * 2, tall]) }
  }
  /** How large a page is seen. @param {number} n */
  function sizeOf(n) {
    const known = pages.page(n)
    const like = known.width ? known : pages.page(0).width && !wide.has(0) ? pages.page(0) : { width: 1, height: ORDINARY }
    const [w, h] = [Number(like.width), Number(like.height)]
    const { one, double } = room()
    const [most, tall] = w > h ? double : one
    const part = Math.min(most / w, tall / h)
    return { width: Math.round(w * part), height: Math.round(h * part), double: two && w > h }
  }
  /** How large the paper of an opening is, for each of its pages to fit. @param {Opening | undefined} o */
  function paperOf(o) {
    let [w, h] = [1, 1]
    for (const n of o ? [o.before, o.after] : []) {
      if (n === null) continue
      const size = sizeOf(n)
      w = Math.max(w, size.double ? size.width / 2 : size.width)
      h = Math.max(h, size.height)
    }
    return { w, h }
  }
  /** Where something so long begins: in the middle of the screen, or as near it as what is over the sides lets it. @param {number} long @param {number} all @param {number} before @param {number} after */
  const begins = (long, all, before, after) => Math.max(before, Math.min(all - after - long, (all - long) / 2))
  /** Where the book is and how large. Between two openings whose pages are not as large, it goes from one to the other as the page does. */
  function layout() {
    const turned = stack.turned()
    const i = Math.max(0, Math.floor(turned))
    const [from, to, part] = [openings[i], openings[Math.min(openings.length - 1, i + 1)], turned - i]
    const [a, b] = [paperOf(from), paperOf(to)]
    const [w, h] = /** @type {const} */ (['w', 'h']).map((side) => Math.round(a[side] + (b[side] - a[side]) * part))
    const sides = over()
    const top = Math.round(begins(h, canvas.height, sides.top, sides.bottom))
    const long = (two ? 2 : 1) * w * (1 + stackRatio())
    const middle = begins(long, canvas.width, sides.left, sides.right) + long / 2
    if (!two) return { width: w, height: h, top, spine: Math.round(middle - (way * long) / 2) }
    // A cover by itself is in the middle of the screen, and the book moves aside as it opens.
    const aside = (/** @type {Opening | undefined} */ o, /** @type {number} */ i) => (!o ? 0 : i === 0 && o.before === null ? -0.5 : i === openings.length - 1 && o.after === null ? 0.5 : 0)
    const shift = aside(from, i) * (1 - part) + aside(to, i + 1) * part
    return { width: w, height: h, top, spine: Math.round(middle + way * shift * w) }
  }
  /** @typedef {import('./book.js').Opening} Opening */
  /** The pages as they lie, in pixels from the corner of the canvas. */
  function bounds() {
    const { width: w, height: h, top, spine } = layout()
    const [before, after] = [two && now().before !== null, now().after !== null]
    const ends = [spine - (before ? way * w : 0), spine + (after ? way * w : 0)]
    return { left: Math.min(...ends), right: Math.max(...ends), top, bottom: top + h }
  }

  /** Where the fore-edge left the book, until it goes on from there. @type {number | null} */
  let leftAt = null
  /** What is printed on one side of a sheet. @param {number | null} n @param {boolean} turned the side already read @param {{ width: number, height: number }} sheet @returns {import('./paint.js').Side | null} */
  function sideOf(n, turned, sheet) {
    if (n === null) return null
    // One that goes by too fast to be read, before its own is ready, looks like its neighbour and not like nothing: in the
    // air, lying under those, and where they stop until its own comes.
    const known = pages.print(n) ?? (leftAt !== null && !pages.failed(n) ? pages.near(n) : null)
    if (!known && !first) blank++
    if (!known && pages.failed(n)) return null
    const print = known ?? {} // paper, and not a hole in the book
    const size = sizeOf(n)
    const own = size.double ? size.width / 2 : size.width
    // One that is larger than the paper is for now comes to its size as it lies down.
    const fits = Math.min(1, sheet.width / own, sheet.height / size.height)
    const [w, h] = [(own * fits) / sheet.width, (size.height * fits) / sheet.height]
    // Of a drawing over two, each side has the half that lies there.
    const right = turned === way < 0
    return { print, box: [two ? 0 : (1 - w) / 2, (1 - h) / 2, w, h], part: size.double ? [right ? 0.5 : 0, 0.5] : [0, 1] }
  }

  function draw() {
    const sheets = stack.sheets()
    const sides = sheets.map(({ index }) => sidesOf(openings, index))
    const at = layout()
    const place = stack.turned()
    if (stack.fanning()) leftAt = stack.place()
    else if (stack.place() !== leftAt) leftAt = null
    /** @type {import('./paint.js').Leaf[]} */
    const leaves = []
    sheets.forEach((sheet, i) => {
      if (!two && sheet.edge <= -1) return
      const front = sideOf(sides[i].front, false, at)
      const back = two ? sideOf(sides[i].back, true, at) : null
      // Soft paper that goes over by itself does not go all at once: one corner is first. Lying down it is straight.
      const tilt = limp ? sheet.tilt + LIMP * Math.max(0, sheet.along - 0.42) * (1 - sheet.edge * sheet.edge) : sheet.tilt
      leaves.push({ ...sheet, tilt, front, back, through: !two, order: -Math.abs(sheet.index + 0.5 - place) * 0.0012 })
    })
    const { extras, part } = pace.now()
    const near = drawnAt()
    /** @param {number} x */
    const seenAt = (x) => Math.min(canvas.width, Math.max(0, (x - canvas.width / 2) * near.size + canvas.width / 2 + near.x))
    // On both sides together the stacks follow the volume's real physical thickness, transferring from unread to read as pages turn.
    const m = bookMetrics()
    const most = stackRatio() * at.width
    const span = Math.max(1, openings.length - 1)
    const thick = (/** @type {number} */ many) => (many > 0.01 ? (most * many) / span : 0)
    const readCount = two ? place : 0
    const leftCount = openings.length - 1 - place
    const gutter = m.binding === 'stapled' ? 0.28 + Math.min(0.24, m.thickness * 1.1) : Math.min(1.2, 0.65 + m.thickness * 0.28)
    painter.draw({
      leaves, ...at, way, two, thick: [thick(readCount), thick(leftCount)], sheets: [Math.ceil(readCount), Math.ceil(leftCount)], gutter, closer: near, light: mode.light, dots, extras: extras || !moves, part: moves ? part : 1,
      clip: two ? null : way > 0 ? [seenAt(at.spine), canvas.width] : [0, seenAt(at.spine)]
    })
    drawn++
  }

  // --- Time --------------------------------------------------------------------------------------------------
  /** `blank`: how many times a page had nothing to show. */
  let [frame, before, drawn, blank] = [0, 0, 0, 0]
  let moves = false
  function wake() {
    if (!frame && !ended) frame = requestAnimationFrame(tick)
  }
  /** @param {number} time */
  function tick(time) {
    frame = 0
    // The first picture after a rest answers the hand with the time of one, and not of the rest.
    const elapsed = (time - before) / 1000
    const dt = moves ? stackFrameTime(elapsed, false) : 0.016
    if (moves) pace.took(time - before)
    before = time
    lasted = dt
    // Fanning uses exponential motion and must keep up with real time even when a picture is late.
    const stackDt = moves ? stackFrameTime(elapsed, stack.fanning()) : dt
    const [sheets, near, sits] = [stack.step(stackDt), closer.step(dt, still()), sit(dt)]
    if (handled || stack.held()) paper.follow(stack.fanning() ? 0 : stack.speed())
    shown()
    moves = sheets || near || sits
    // The one it comes to rest with is whole, whatever those of the way were.
    draw()
    if (moves) wake()
    else rested()
  }
  function rested() {
    paper.quiet()
    catchUp()
    want()
    keep()
    if (!stack.fanning()) number.hidden = true
    // A page that cannot be opened is said, and not waited for.
    const there = (/** @type {number} */ n) => pages.print(n) || pages.failed(n)
    if (!first || !there(seenNow()[0])) return
    // Over the volume, which has both, the one beside it would be a dark gap until it came. It is waited for a little, and
    // no more: in a large PDF it can be long.
    if (!seenNow().every(there) && !alone) {
      waits ||= window.setTimeout(() => { alone = true; wake() }, BESIDE)
      return
    }
    clearTimeout(waits)
    first = false
    root.classList.add('open')
    void chapters().then((all) => { if (all.length > 1) listed = all })
  }
  let kept = -1
  function keep() {
    const at = placeOf(openings, stack.place(), volume.pages)
    if (at === kept) return
    // They went on reading: it is not asked over the art any more, and the bar still says it and changes it.
    if (kept >= 0 && asks) {
      asks.remove()
      asks = null
    }
    kept = at
    left(at)
  }
  /** What the screen says of the place, apart from the page itself. */
  function shown() {
    const seen = seenNow()
    const text = seen.length > 1 && seen[0] !== seen[1] ? fill(words.pages, { first: seen[0] + 1, last: seen[1] + 1, pages: volume.pages }) : fill(words.page, { page: seen[0] + 1, pages: volume.pages })
    if (canvas.ariaLabel !== text) canvas.ariaLabel = text
    if (stack.fanning() && number.textContent !== String(lastOf(now()) + 1)) number.textContent = String(lastOf(now()) + 1)
    const broken = seen.find(pages.failed)
    note.hidden = broken === undefined
    if (broken !== undefined) note.textContent = fill(words.failed, { page: broken + 1 })
    bar?.place(seen[0])
  }
  /** @param {boolean} [only] the page that is open, and none of those near it */
  function want(only = false) {
    if (ended) return
    const { one, double } = room()
    const times = closer.closer() ? Math.min(closer.now.size, 3) : 1
    const larger = (/** @type {[number, number]} */ [w, h]) => /** @type {[number, number]} */ ([Math.min(painter.most, Math.round(w * times)), Math.min(painter.most, Math.round(h * times))])
    // Closer, only what is seen is as sharp as that: the next ones wait as they are for everybody.
    const [all, close] = [{ one, double }, { one: larger(one), double: larger(double) }]
    const seen = seenNow()
    const near = wanted(openings, stack.place(), going)
    const far = awaited === null ? [] : wanted(openings, openingWith(openings, awaited), 1).slice(0, 2)
    pages.want(only ? seen : [...new Set([...far, ...near])], (n) => (seen.includes(n) ? close : all))
  }

  /** The book is laid out again when the screen changes, or a wide page was found. What is being read stays where it is. */
  function laidOut(sized = false) {
    const known = pages.wide()
    if (!sized && (!two || (known.size === wide.size && [...known].every((n) => wide.has(n))))) return
    if (stack.held() || stack.fanning() || (moves && !sized)) return void (stale = true)
    stale = false
    wide = known
    const page = kept === volume.pages - 1 ? kept : firstOf(now())
    openings = openingsOf(volume.pages, { two, wide, from: page })
    stack.set(openings.length, openingWith(openings, page))
    want()
  }
  let stale = false
  function settled() {
    if (!closer.closer()) return
    closer.settle()
    wake()
  }
  function measure() {
    const box = root.getBoundingClientRect()
    if (!box.width || !box.height) return
    const { paddingLeft, paddingTop, paddingRight, paddingBottom } = getComputedStyle(root)
    const had = Object.values(clear).join()
    clear = { left: parseFloat(paddingLeft), top: parseFloat(paddingTop), right: parseFloat(paddingRight), bottom: parseFloat(paddingBottom) }
    settled()
    const density = Math.min(3, devicePixelRatio || 1)
    if (box.width === width && box.height === height && density === dots) {
      if (Object.values(clear).join() === had) return
      // As large as it was, with more or less over it: the same pages, in the room there is now.
      want()
      return wake()
    }
    ;[width, height, dots] = [box.width, box.height, density]
    const was = firstOf(now())
    // It may still have the size it had for the last book, and to be given one is to be made again.
    const [w, h] = [Math.round(width * dots), Math.round(height * dots)]
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    two = width > height * UPSIDE
    openings = openingsOf(volume.pages, { two, wide, from: was })
    stack.set(openings.length, openingWith(openings, was))
    closer.back(true)
    laidOut(true)
    makeWay(bar.opened())
    wake()
  }

  // --- What is done ------------------------------------------------------------------------------------------
  const pageWide = () => layout().width / dots
  /** What there is free for the pages while the options are open, and what they are on their way to: so much smaller, and so far down. */
  const seat = { size: 1, y: 0 }
  let goal = { ...seat }
  /** @param {number} dt @returns {boolean} whether they still move */
  function sit(dt) {
    const part = still() ? 1 : 1 - Math.exp(-16 * dt)
    seat.size += (goal.size - seat.size) * part
    seat.y += (goal.y - seat.y) * part
    const there = Math.abs(goal.size - seat.size) < 0.001 && Math.abs(goal.y - seat.y) < 0.3
    if (there) Object.assign(seat, goal)
    return !there
  }
  /** As it is drawn: as close as the hand has it, in what there is free. */
  const drawnAt = () => ({ size: closer.now.size * seat.size, x: closer.now.x * seat.size, y: closer.now.y * seat.size + seat.y })
  /** What is seen there, in pixels of the canvas as the book lies when it is not closer. @param {number} x @param {number} y */
  const under = (x, y) => {
    const at = drawnAt()
    return { x: (x * dots - canvas.width / 2 - at.x) / at.size + canvas.width / 2, y: (y * dots - canvas.height / 2 - at.y) / at.size + canvas.height / 2 }
  }
  /** Where a finger is, in widths of a page from the spine. @param {number} x */
  const across = (x) => (way * (under(x, 0).x - layout().spine)) / (pageWide() * dots)
  const catchUp = () => { if (stale && !stack.held() && !stack.fanning()) laidOut() }

  /** @param {number} to 1 for the next one, -1 for the one before */
  function turn(to) {
    if (first) return
    awaited = null
    catchUp()
    closer.back(still())
    going = to
    handled = false
    if (stack.turn(to)) {
      paper.turn()
      keep() // before it lies down: the app may be killed at any moment
    } else if (to > 0) bar?.come()
    wake()
  }
  /** The page that was asked for, while there is nothing of it to show yet. @type {number | null} */
  let awaited = null
  /** Straight to a page, once there is something of it to show: until then the one that is read stays. @param {number} page */
  function goTo(page) {
    if (first) return
    catchUp()
    awaited = null
    const i = openingWith(openings, Math.min(volume.pages - 1, Math.max(0, page)))
    if (i === stack.place()) return
    if (![openings[i].before, openings[i].after].every((n) => n === null || pages.print(n) || pages.failed(n))) {
      awaited = page
      return want()
    }
    going = i > stack.place() ? 1 : -1
    closer.back(true)
    const to = i - going
    // As far as the page beside it, and from there it turns.
    if (to !== stack.place()) stack.set(openings.length, to)
    turn(going)
  }
  /** Read the other way: the page stays, and all that has a side changes to the other one. @param {boolean} rtl */
  function readTo(rtl) {
    asks?.remove()
    asks = null
    if (rtl !== way < 0) {
      way = rtl ? -1 : 1
      stack.set(openings.length, stack.place())
      closer.back(true)
      bar.reads(rtl)
      wake()
    }
    turned(rtl)
  }
  /** Two buttons over the first page, one for each way. */
  function ask() {
    const one = (/** @type {boolean} */ rtl) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = rtl ? `← ${words.rtl}` : `${words.ltr} →`
      b.addEventListener('click', () => readTo(rtl))
      return b
    }
    const box = document.createElement('div')
    box.className = 'reader-ask'
    box.setAttribute('role', 'group')
    box.setAttribute('aria-label', words.asks)
    box.append(Object.assign(document.createElement('p'), { textContent: words.asks }), one(true), one(false))
    root.append(box)
    return box
  }
  function shut() {
    if (ended) return
    spendPress() // the one that closes it is not for the shelf under it too
    keep()
    if (!lent) paper.close()
    // The last picture, whole and still, is for whoever puts the book back: it is taken before the screen is let go.
    closer.back(true)
    Object.assign(seat, { size: 1, y: 0 })
    if (stack.held() || moves) stack.set(openings.length, stack.place())
    draw()
    const { width: w, height: h, top, spine } = layout()
    const rect = (/** @type {number | null} */ n, /** @type {number} */ side) => (n === null ? null : { x: two ? Math.min(spine, spine + side * w) : bounds().left, y: top, width: w, height: h })
    try {
      closed({ canvas, at: kept, rtl: way < 0, seen: root.classList.contains('open'), before: two ? rect(now().before, -way) : null, after: rect(now().after, way) })
    } finally {
      end()
    }
  }

  /** A mouse that turns a page is still there, and the bar with it: gone for the page, it would be back with the next movement. */
  let mouse = false
  const outOfWay = () => { if (!mouse) bar.go() }
  let takenAt = 0
  const hand = createHand({
    width: () => width, closer: closer.closer, ends: closer.ends, ahead: () => way,
    take(to, x, y) {
      catchUp()
      outOfWay()
      const { top, height: tall, width: w } = layout()
      takenAt = y
      going = to
      handled = true
      return stack.take(to, across(x), Math.min(1, Math.max(0, (under(0, y).y - top) / tall)), tall / w)
    },
    pull(x, y) {
      stack.pull(across(x), (y - takenAt) / pageWide() / closer.now.size)
      wake()
    },
    release(vx) {
      const speed = (way * vx) / pageWide() / closer.now.size
      const from = stack.turned()
      const went = stack.release(speed)
      // The next page is read from where it begins, as close as this one was, and the one before from its end.
      if (went && closer.closer()) closer.toCorner(-way * went, went)
      if (went && !still()) {
        // It goes over by itself from here: what is heard is that page, and no longer the hand.
        handled = false
        paper.quiet()
        paper.turn(Math.abs(speed), Math.min(1, Math.abs(stack.place() - from)))
      }
      keep()
      wake()
    },
    edge() {
      catchUp()
      outOfWay()
      stack.touchEdge()
      number.textContent = String(lastOf(now()) + 1)
      number.hidden = false
      wake()
    },
    slide(dy, speed) {
      const many = pagesFor(dy, speed, { height, count: openings.length, most: MOST })
      if (many) going = many > 0 ? 1 : -1
      stack.slide(many)
      wake()
    },
    leaveEdge() {
      stack.leaveEdge()
      wake()
    },
    pinch(times, x, y, dx, dy) {
      closer.pinch(times, x * dots, y * dots, dx * dots, dy * dots)
      wake()
    },
    drag(dx, dy) {
      bar.stay() // it does not go from over the page while the page is moved
      closer.drag(dx * dots, dy * dots)
      wake()
    },
    leave(vx, vy) {
      closer.leave(vx * dots, vy * dots)
      wake()
    },
    turn(to) {
      outOfWay()
      turn(to)
    },
    twice(x, y) {
      closer.twice(x * dots, y * dots)
      wake()
    },
    bar() {
      bar?.toggle()
      stir.settle()
    }
  })

  // --- The bar ----------------------------------------------------------------------------------------------
  /** With its options open the pages are as large as all of them is seen over those, on a screen held upright. On any other they fill the height. @param {boolean} open */
  function makeWay(open) {
    goal = { size: 1, y: 0 }
    if (open && height > width && !closer.closer()) {
      const page = bounds()
      const [from, to] = [(clear.top + 8) * dots, (bar.root.offsetTop - 8) * dots]
      const size = Math.min(1, (to - from) / (page.bottom - page.top))
      if (page.bottom > to && size > 0.5) goal = { size, y: to - canvas.height / 2 - (page.bottom - canvas.height / 2) * size }
    }
    wake()
  }
  const makeBar = () => createBar({
    words, language, pages: volume.pages, rtl: way < 0, barred, opens: makeWay, menu, beside, music, mode, title: `${volume.series}${volume.number === null ? '' : ` · ${volume.number}`}`,
    go: goTo, chapters: () => listed, close: shut, reads: readTo, gone() { stir.settle(); settled() },
    zoom() {
      bar.go()
      nearer()
    },
    tasted(which) {
      tasted({ ...mode })
      if (which === 'sound') paper.tried()
      wake()
    }
  })
  let bar = makeBar()
  root.append(bar.root)

  // --- Keys, wheel, controller, remote ----------------------------------------------------------------------
  const quit = new AbortController()
  const on = (/** @type {EventTarget} */ what, /** @type {string} */ type, /** @type {(e: any) => void} */ act, options = {}) => what.addEventListener(type, act, { signal: quit.signal, ...options })
  const touch = (/** @type {PointerEvent} */ e) => ({ id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, mouse: e.pointerType === 'mouse' })
  on(canvas, 'pointerdown', (e) => {
    if (e.button || first) return
    try { canvas.setPointerCapture(e.pointerId) } catch { /* it is already up */ }
    paper.ready()
    mouse = e.pointerType === 'mouse'
    hand.down(touch(e))
  })
  // It comes once for each picture, with the last place: when pictures are late, a quick finger would seem slow, or the other
  // way about, and more or fewer pages would go by than it asked for. Where it was in between comes along, except away from the PC.
  on(canvas, 'pointermove', (e) => {
    const all = e.getCoalescedEvents?.() ?? []
    for (const each of all.length ? all : [e]) hand.move(touch(each))
  })
  // The mouse brings the bar, as it brings what is over the shelf. One that has hold of a page moves the page.
  const stir = createStir()
  on(root, 'pointermove', (e) => {
    if (e.pointerType !== 'mouse' || first) return
    const moved = stir.moved(e.clientX, e.clientY)
    if (e.buttons) stir.settle()
    else if (moved) bar.come(true)
  })
  on(canvas, 'pointerup', (e) => hand.up(touch(e)))
  on(canvas, 'pointercancel', (e) => hand.cancel(e.pointerId))
  on(canvas, 'contextmenu', (e) => e.preventDefault())
  /**
   * A finger that was down before there was a page to see, and where it was as the page came. If it goes on from there it is a
   * swipe, of what is seen by now. A tap is not: it was for what was there before. @type {ReturnType<typeof touch> | null}
   */
  let early = null
  on(root, 'pointerdown', (e) => { if (first && !e.button) early = touch(e) })
  on(root, 'pointermove', (e) => {
    if (!early || early.id !== e.pointerId) return
    if (first) return void (early = touch(e))
    if (Math.hypot(e.clientX - early.x, e.clientY - early.y) < SLOP) return
    try { canvas.setPointerCapture(e.pointerId) } catch { /* it is already up */ }
    paper.ready()
    hand.down(early)
    hand.move(touch(e))
    early = null
  })
  for (const type of ['pointerup', 'pointercancel']) on(root, type, (e) => { if (early?.id === e.pointerId) early = null })

  let [rolled, rolledAt] = [0, 0]
  on(root, 'wheel', (e) => {
    if (bar.root.contains(e.target)) return
    e.preventDefault()
    if (first) return
    const lines = (e.deltaY || e.deltaX) * (e.deltaMode ? 40 : 1)
    if (e.ctrlKey) {
      closer.by(Math.exp(-lines * 0.004), e.clientX * dots, e.clientY * dots)
      return wake()
    }
    if (closer.closer()) {
      closer.move(-e.deltaX * dots, -e.deltaY * dots)
      return wake()
    }
    if (e.timeStamp - rolledAt > 200 || Math.sign(lines) !== Math.sign(rolled)) rolled = 0
    rolledAt = e.timeStamp
    rolled += lines
    if (Math.abs(rolled) < 60) return
    turn(Math.sign(rolled))
    rolled = 0
  }, { passive: false })

  /** What an arrow does, from the keys, a remote or a controller. @param {'left' | 'right' | 'up' | 'down'} where */
  function arrow(where) {
    const [dx, dy] = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[where]
    if (closer.closer()) {
      closer.move(dx * canvas.width * 0.22, dy * canvas.height * 0.22)
      wake()
    } else turn(dx ? -dx * way : -dy)
  }
  function back() {
    if (first) shut()
    else if (bar.shown() && !bar.passing()) bar.go()
    else if (closer.closer()) {
      closer.back()
      wake()
    } else shut()
  }
  function nearer() {
    closer.twice(canvas.width / 2, canvas.height / 3)
    wake()
  }
  const keys = /** @type {Record<string, () => void>} */ ({
    ArrowLeft: () => arrow('left'), ArrowRight: () => arrow('right'), ArrowUp: () => arrow('up'), ArrowDown: () => arrow('down'),
    ' ': () => turn(1), PageDown: () => turn(1), PageUp: () => turn(-1), Home: () => goTo(0), End: () => goTo(volume.pages - 1),
    Enter: () => bar.toggle(true), Escape: back, GoBack: back, BrowserBack: back, z: nearer,
    '+': () => { closer.by(1.35); wake() }, '-': () => { closer.by(1 / 1.35); wake() }, 0: () => { closer.back(); wake() }
  })
  on(window, 'keydown', (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey || document.querySelector('dialog[open]')) return
    if (first && keys[e.key] !== back) {
      // What is not seen has no use for it, and neither has the shelf under it.
      if (!(e.key in keys)) return
      e.preventDefault()
      return e.stopImmediatePropagation()
    }
    if (asks?.contains(document.activeElement) && ['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)) {
      if (e.key.startsWith('Arrow')) asks.querySelectorAll('button')[e.key === 'ArrowLeft' ? 0 : 1].focus()
      return
    }
    if (bar.root.contains(document.activeElement) && bar.shown() && bar.key(e.key)) return e.preventDefault()
    const act = e.key === ' ' && e.shiftKey ? () => turn(-1) : keys[e.key]
    if (!act) return
    e.preventDefault()
    e.stopImmediatePropagation()
    act()
  }, { capture: true })

  const openingPad = [...navigator.getGamepads?.() ?? []].find((p) => p?.connected)
  const repeater = createDirectionRepeater(openingPad)
  const presses = createPresses(openingPad)
  let read = 0
  /** Whether the menu or Settings was over it: the press that closes them is not for the page. */
  let behind = false
  const unwatch = watchControllers((time) => {
    const pad = [...navigator.getGamepads?.() ?? []].find((p) => p?.connected)
    if (ended) return false
    // One pulled out with its trigger down leaves no thumb on the edge.
    if (!pad) {
      if (thumb) { thumb = false; stack.leaveEdge(); wake() }
      return
    }
    const { down: buttons, hit } = presses.read(pad)
    // All of the time that went by, also when pictures take long: a slow device would go by slower than it is told to. Only
    // so much, for one that was not looked at meanwhile.
    const dt = Math.min(0.5, (time - read) / 1000)
    read = time
    const covered = document.querySelector('dialog[open]') !== null
    if (covered || behind) {
      behind = covered
      repeater.reset()
      return
    }
    if (first) return hit(1) ? back() : undefined
    for (const i of repeater.read(buttons, pad.axes, time)) {
      const where = /** @type {const} */ (['up', 'down', 'left', 'right'])[i - 12]
      if (asks && i > 13) asks.querySelectorAll('button')[i - 14].focus()
      else if (bar.shown()) bar.key(`Arrow${where[0].toUpperCase()}${where.slice(1)}`)
      else arrow(where)
    }
    // The buttons mean what they mean on the shelf: Cross only chooses, among what there is to choose, and Options is the bar.
    if (hit(0) && asks) /** @type {HTMLElement | null} */ (asks.querySelector('button:focus') ?? asks.querySelector('button:last-of-type'))?.click()
    else if (hit(0) && bar.shown()) bar.key('Enter')
    if (hit(1)) back()
    if (hit(2)) music?.toggle()
    if (hit(4)) turn(-way)
    if (hit(5)) turn(way)
    if (hit(9) && !(menu && bar.shown())) bar.toggle(true) // the next one is for the menu, where there is one
    // The triggers are the thumb on the fore-edge: the harder, the faster. Each goes to the side it is on, as L1 and R1.
    const push = way * ((pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0))
    if (Math.abs(push) > 0.08) {
      // Of the picture in which it is first seen down, who knows how long it was.
      const pushed = thumb ? dt : Math.min(0.05, dt)
      if (!thumb) stack.touchEdge()
      thumb = true
      going = Math.sign(push)
      number.hidden = false
      stack.slide(Math.sign(push) * (Math.abs(push) * 0.4 + push * push * openings.length * 0.4) * pushed * 6)
      wake()
    } else if (thumb) {
      thumb = false
      stack.leaveEdge()
      wake()
    }
  })
  let thumb = false

  const sized = new ResizeObserver(measure)
  sized.observe(root)
  on(document, 'visibilitychange', () => {
    if (!document.hidden) {
      want()
      return wake()
    }
    keep()
    paper.quiet()
  })

  function end() {
    if (ended) return
    ended = true
    cancelAnimationFrame(frame)
    quit.abort()
    untold()
    unwatch()
    sized.disconnect()
    bar.end()
    pages.end()
    painter.end()
    root.remove()
  }

  // --- It opens ---------------------------------------------------------------------------------------------
  const untold = onTheme(() => wake())
  const start = startOf(volume)
  openings = openingsOf(volume.pages, { from: start })
  stack.set(openings.length, start)
  measure()
  root.focus({ preventScroll: true })
  if (!lent) paper.open()
  if (unsure) {
    asks = ask()
    asks.querySelectorAll('button')[1].focus({ preventScroll: true })
  }

  return {
    turn, readTo, goTo, close: shut, end, wake, back,
    /** Whether there are any to choose from, for the menu, which opens them. */
    chapters: () => listed.length > 1,
    openChapters: () => bar.chapters(),
    /** Changed from outside it: in Settings, over the page. @param {keyof Tastes} which @param {number} level */
    taste(which, level) {
      mode[which] = level
      bar.tastes()
      wake()
    },
    /** @param {import('../words.js').Language} to */
    speak(to) {
      if (to === language) return
      language = to
      words = WORDS[to]
      const was = bar
      was.go()
      was.end()
      makeWay(false)
      bar = makeBar()
      bar.place(firstOf(now()))
      was.root.replaceWith(bar.root)
    },
    /** The music is another, or in another state. */
    sings: () => bar.sing(),
    /** Out of sight for long: only the page that is open stays. The ones near it are opened again as it is seen. */
    shed() {
      want(true)
      painter.rest()
    },
    /** Whether what is looked at can be seen, or is said that it cannot be opened. */
    there: () => !first && seenNow().every((n) => pages.print(n) || pages.failed(n)),
    /** For the checks: what is going on. */
    state: () => ({
      place: stack.place(), page: firstOf(now()), last: lastOf(now()), end: lastOf(now()) >= volume.pages - 1, seen: seenNow(), openings: openings.length, two, drawn, blank, fanning: stack.fanning(), asks: Boolean(asks), moves: Boolean(frame) || awaited !== null, doing: hand.doing(), turned: stack.turned(), edge: stack.sheets().find((s) => Math.abs(s.edge) < 1)?.edge ?? null,
      size: closer.now.size, x: closer.now.x, y: closer.now.y, seat: { ...seat }, rtl: way < 0, bar: bar.shown(), sound: paper.state(), memory: pages.count(), sharp: seenNow().every((n) => Boolean(pages.page(n).tex)), ready: !first && seenNow().every((n) => Boolean(pages.print(n))), bounds: bounds()
    })
  }
}

/**
 * The small bar: the page, the music, the light and the sound, and the way out.
 * @param {{ words: typeof WORDS.en, language: import('../words.js').Language, pages: number, rtl: boolean, music: Music | null, mode: Tastes, title: string, go: (page: number) => void, chapters: () => import('./pdf-pages.js').Chapter[], close: () => void, reads: (rtl: boolean) => void, zoom: () => void, gone: () => void, tasted: (which: keyof Tastes) => void, barred: (on: boolean) => void, opens: (on: boolean) => void, menu: (() => void) | null, beside?: Beside }} how `beside`: the volumes before and after it; `opens`: told as its options open and shut; `menu`: opens the menu of the shelf, where there is one; `zoom`: for a controller, which has no button of its own for it
 */
function createBar({ words, language, pages, rtl, music, mode, title, go, chapters, close, reads, zoom, gone, tasted, barred, opens, menu, beside }) {
  const root = document.createElement('div')
  root.className = 'reader-bar'
  root.setAttribute('role', 'toolbar')
  root.setAttribute('aria-label', words.bar)
  root.inert = true

  const place = slider(words.go, pages - 1, 0, (v) => { said.textContent = `${v + 1} / ${pages}` })
  place.addEventListener('change', () => go(Number(place.value)))
  const said = document.createElement('span')
  said.className = 'reader-place'
  const song = music && createPlayButton(music, words)
  const tastes = document.createElement('div')
  tastes.className = 'reader-panel reader-tastes'
  tastes.hidden = true
  const its = tasteLines(mode, words, language, tasted)
  const side = sideLine(rtl, words, reads)
  tastes.append(panelTitle(words.look), side.line, ...its.lines)
  /** @param {boolean} to */
  function read(to) {
    side.tell(to)
    place.dir = to ? 'rtl' : 'ltr'
  }
  read(rtl)
  const look = optionsButton(words.look)
  const list = chaptersPanel(words.chapters, (i) => {
    set(false)
    go(chapters()[i].page)
  })
  const shut = () => tastes.hidden && list.panel.hidden
  /** @param {boolean} to */
  function open(to) {
    list.panel.hidden = true
    tastes.hidden = !to
    look.ariaExpanded = String(to)
    opens(to)
  }
  look.addEventListener('click', () => open(tastes.hidden))
  // A finger pinches and a mouse has its wheel: only a controller needs it here.
  const nearer = Object.assign(document.createElement('button'), { type: 'button', textContent: words.zoom, onclick: zoom })
  nearer.hidden = true
  const line = document.createElement('div')
  line.className = 'reader-line'
  const others = besideButtons(beside, words)
  line.append(signButton('back', words.close, close, 'reader-back'), ...others.before, ...others.after, place, nearer, ...(song ? [song.button] : []), look)
  if (menu) {
    line.append(signButton('menu', words.menu, menu, 'reader-menu'))
  }
  const head = document.createElement('p')
  head.className = 'reader-title'
  head.append(Object.assign(document.createElement('span'), { textContent: title }), said)
  root.append(head, list.panel, tastes, line)

  let [shown, at] = [false, 0]
  /** The mouse brought it, and nobody asked for it: going back is not about it. */
  let passing = false
  function show() {
    place.value = String(at)
    filled(place)
    said.textContent = `${at + 1} / ${pages}`
  }
  /** @type {any} */
  let timer = null
  const stay = () => {
    clearTimeout(timer)
    timer = setTimeout(() => (!shut() || root.matches(':hover') || (root.contains(document.activeElement) && document.activeElement?.matches(':focus-visible')) ? stay() : set(false)), BAR)
  }
  /** @param {boolean} to */
  function set(to) {
    if (shown === to) return
    shown = to
    root.inert = !to
    root.classList.toggle('shown', to)
    barred(to)
    if (to) {
      nearer.hidden = !document.body.classList.contains('controller-connected')
      return show()
    }
    clearTimeout(timer)
    gone()
    open(false)
    ;/** @type {HTMLElement | null} */ (root.closest('.reader'))?.focus({ preventScroll: true })
  }
  for (const what of ['pointerdown', 'input', 'keydown']) root.addEventListener(what, stay)
  return {
    root,
    shown: () => shown,
    reads: read,
    /** They were changed from outside it. */
    tastes: its.tell,
    sing: () => song?.sing(),
    opened: () => !tastes.hidden,
    passing: () => passing && shut(),
    /** @param {boolean} [byMouse] only because the mouse moved */
    come(byMouse = false) {
      if (!shown || !byMouse) passing = byMouse
      set(true)
      stay()
    },
    go: () => set(false),
    chapters() {
      const all = chapters()
      passing = false
      set(true)
      open(false)
      list.list(all.map(({ title }) => title), (i) => i === all.findLastIndex(({ page }) => page <= at))
      list.panel.hidden = false
      list.look()
      stay()
    },
    stay: () => { if (shown) stay() },
    /** @param {boolean} [byKey] then its first button has the focus */
    toggle(byKey = false) {
      // A key asks for the one that the mouse only brought, if it is still there.
      if (!(byKey && passing && shown)) set(!shown)
      passing = false
      if (!shown) return
      stay()
      if (byKey) (song?.button ?? look).focus()
    },
    /** @param {number} page */
    place(page) {
      at = page
      if (shown && document.activeElement !== place) show()
    },
    /** A key while it has the focus. @param {string} key @returns {boolean} whether it was for the bar */
    key(key) {
      const all = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('button, input')].filter((e) => e.getClientRects().length))
      const i = all.indexOf(/** @type {HTMLElement} */ (document.activeElement))
      const on = all[i]
      stay()
      if (on instanceof HTMLInputElement && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        const step = (key === 'ArrowRight') === (on.dir !== 'rtl') ? 1 : -1
        on.value = String(Number(on.value) + step)
        on.dispatchEvent(new Event('input', { bubbles: true }))
        if (on !== place) on.dispatchEvent(new Event('change', { bubbles: true }))
      } else if (key.startsWith('Arrow')) {
        const to = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
        all[(i + to + all.length) % all.length].focus()
      } else if (key === 'Enter' || key === ' ') {
        if (on === place) go(Number(place.value))
        else on?.click()
      } else return false
      return true
    },
    end() {
      clearTimeout(timer)
      barred(false)
    }
  }
}
