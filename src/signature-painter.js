// Draws the signature in a worker, on a canvas that the page gave away: the page is busy bringing the collection
// meanwhile, and the pieces go on falling without a stop. What it draws goes by the clock that the sound goes by.

/** How the canvas lies: how many of its pixels a unit of the stage takes, and where the stage begins in it. @typedef {{ width: number, height: number, unit: number, x: number, y: number }} Lies */
/** `at`: when it begins, in milliseconds as `Date` counts them. @typedef {{ canvas?: OffscreenCanvas, lies?: Lies, theme?: 'dark' | 'light', at?: number, stop?: boolean, leave?: boolean }} Told */
/** How it went: how many pictures, the longest wait for one, and how many waits took more than 50 ms. @typedef {{ pictures: number, worst: number, late: number }} Went */
/** @typedef {{ ready?: true, over?: Went, leaving?: number }} Says */

/** The brand's own drawing. The PC's server and the app have it at this address. @type {Promise<typeof import('../public/brand/shelfworn-intro.js')>} */
const brand = import(/** @type {string} */ ('/brand/shelfworn-intro.js'))
const VERSION = 'stack'
const LATE = 50
const here = /** @type {any} */ (self)
const say = (/** @type {Says} */ what) => here.postMessage(what)
const now = () => performance.timeOrigin + performance.now()
/** @type {ReturnType<typeof import('../public/brand/shelfworn-intro.js').canvasIntro>} */
let paint = () => {}
let end = 0
let duration = 0
/** SAMPLE: the second at which it began to end, because the shelf is ready. @type {number | null} */
let leaving = null
/** SAMPLE: asked to. */
let asked = false

/** @type {OffscreenCanvas} */
let canvas
/** @type {OffscreenCanvasRenderingContext2D | null} */
let g = null
/** @type {Lies} */
let lies
let seconds = 0
/** @type {Went} */
const went = { pictures: 0, worst: 0, late: 0 }

function draw() {
  if (!g) return
  g.resetTransform()
  g.clearRect(0, 0, canvas.width, canvas.height)
  g.setTransform(lies.unit, 0, 0, lies.unit, lies.x, lies.y)
  ;/** @type {any} */ (paint)(g, seconds, leaving)
}

let early = { landed: 0, takes: 0, last: 0 }
let frame = 0
/** @param {number} at */
function play(at) {
  let last = 0
  const tick = () => {
    const t = now()
    if (t >= at) {
      seconds = Math.min(end, (t - at) / 1000)
      if (asked && leaving === null && seconds >= early.landed && seconds < early.last) {
        leaving = seconds
        end = seconds + early.takes
        say({ leaving: seconds })
      }
      draw()
      went.pictures++
      if (last) {
        went.worst = Math.max(went.worst, Math.round(t - last))
        if (t - last > LATE) went.late++
      }
      last = t
    }
    if (seconds < end) frame = requestAnimationFrame(tick)
    else say({ over: went })
  }
  frame = requestAnimationFrame(tick)
}

here.onmessage = async (/** @type {MessageEvent<Told>} */ { data }) => {
  if (data.lies) lies = data.lies
  if (data.canvas) {
    canvas = data.canvas
    const { canvasIntro, duration: lasts, LEAVING, canLeave } = /** @type {any} */ (await brand)
    let last = 0
    while (last < lasts(VERSION) && canLeave(VERSION, last)) last += 0.02
    early = { landed: LEAVING.landed, takes: LEAVING.takes + LEAVING.reads, last }
    ;[paint, end] = [canvasIntro(VERSION, data.theme), lasts(VERSION)]
    duration = end
    g = canvas.getContext('2d')
    // Once with all of it, where nobody sees it: the first time the letters are drawn takes longer.
    seconds = end
    draw()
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
    leaving = null
    seconds = duration
    draw()
    say({ over: went })
  }
}
