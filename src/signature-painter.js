// Draws the signature in a worker, on a canvas that the page gave away: the page is busy bringing the collection
// meanwhile, and the pieces go on falling without a stop. What it draws goes by the clock that the sound goes by.

/** How the canvas lies: how many of its pixels a unit of the stage takes, and where the stage begins in it. @typedef {{ width: number, height: number, unit: number, x: number, y: number }} Lies */
/** `at`: when it begins, in milliseconds as `Date` counts them. `leave`: it is to end early, if there is still time. @typedef {{ canvas?: OffscreenCanvas, lies?: Lies, theme?: 'dark' | 'light', at?: number, leave?: boolean, stop?: boolean }} Told */
/** How it went: how many pictures, the longest wait for one, how many waits took more than 50 ms, and the second at which it began to end early, if it did. @typedef {{ pictures: number, worst: number, late: number, early: number | null }} Went */
/** `leaves`: when it begins to end early, in milliseconds as `at`. @typedef {{ ready?: true, leaves?: number, over?: Went }} Says */

/** The brand's own drawing. The PC's server and the app have it at this address. @type {Promise<typeof import('../public/brand/shelfworn-intro.js')>} */
const brand = import(/** @type {string} */ ('/brand/shelfworn-intro.js'))
const VERSION = 'stack'
const LATE = 50
const here = /** @type {any} */ (self)
const say = (/** @type {Says} */ what) => here.postMessage(what)
const now = () => performance.timeOrigin + performance.now()
/** @type {ReturnType<typeof import('../public/brand/shelfworn-intro.js').canvasIntro>} */
let paint = () => {}
/** @type {(from?: number | null) => number} */
let lasts = () => 0
/** @type {(t: number) => number | null} */
let leavesAt = () => null
let asked = false

/** @type {OffscreenCanvas} */
let canvas
/** @type {OffscreenCanvasRenderingContext2D | null} */
let g = null
/** @type {Lies} */
let lies
let seconds = 0
/** @type {Went} */
const went = { pictures: 0, worst: 0, late: 0, early: null }

function draw() {
  if (!g) return
  g.resetTransform()
  g.clearRect(0, 0, canvas.width, canvas.height)
  g.setTransform(lies.unit, 0, 0, lies.unit, lies.x, lies.y)
  paint(g, seconds, went.early)
}

let frame = 0
/** @param {number} at */
function play(at) {
  let last = 0
  const tick = () => {
    const t = now()
    if (t >= at) {
      seconds = (t - at) / 1000
      if (asked) {
        asked = false
        went.early = leavesAt(seconds)
        if (went.early !== null) say({ leaves: at + went.early * 1000 })
      }
      seconds = Math.min(lasts(went.early), seconds)
      draw()
      went.pictures++
      if (last) {
        went.worst = Math.max(went.worst, Math.round(t - last))
        if (t - last > LATE) went.late++
      }
      last = t
    }
    if (seconds < lasts(went.early)) frame = requestAnimationFrame(tick)
    else say({ over: went })
  }
  frame = requestAnimationFrame(tick)
}

here.onmessage = async (/** @type {MessageEvent<Told>} */ { data }) => {
  if (data.lies) lies = data.lies
  if (data.canvas) {
    canvas = data.canvas
    const { canvasIntro, duration, leavesAt: from } = await brand
    ;[paint, lasts, leavesAt] = [canvasIntro(VERSION, data.theme), (early) => duration(VERSION, early), (t) => from(VERSION, t)]
    g = canvas.getContext('2d')
    // Once with all of it, where nobody sees it: the first time the letters are drawn takes longer.
    seconds = lasts()
    draw()
    // Asked for as a picture, or it would be wiped before it had ever been drawn.
    ;(await createImageBitmap(canvas)).close()
    seconds = 0
    g?.clearRect(0, 0, canvas.width, canvas.height)
    g?.resetTransform()
    g?.clearRect(0, 0, canvas.width, canvas.height)
    say({ ready: true })
  } else if (data.lies) {
    Object.assign(canvas, { width: lies.width, height: lies.height })
    draw()
  }
  if (data.at !== undefined) play(data.at)
  if (data.leave) asked = true
  if (data.stop) {
    cancelAnimationFrame(frame)
    seconds = lasts(went.early)
    draw()
    say({ over: went })
  }
}
