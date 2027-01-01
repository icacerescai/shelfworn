// Shelfworn's signature when it opens: the collection loads behind it. It ends early when that can be seen before its name
// comes out, once its pile has landed, and otherwise plays whole. A press ends it.
import { holdControllers } from './controller-input.js'
import { createMeanwhile } from './meanwhile.js'
import { hold, kept, openingLevel, PASS, play, TALL, waiting, WIDE } from './signature-play.js'
import { isLight } from './theme.js'

/** As the page is when it opens: it is over before anybody can change it. */
const THEME = isLight() ? 'light' : 'dark'

export { hold }

/** Once for each time the window opens: not when the page starts again, nor for a window nobody sees. */
function wanted() {
  if (document.hidden || kept(() => sessionStorage.getItem('signed'))) return false
  kept(() => (sessionStorage.setItem('signed', '1'), null))
  return true
}

function open() {
  const meanwhile = createMeanwhile()
  const { says, brings } = meanwhile
  if (!wanted()) {
    meanwhile.begin(document.body)
    return { ready: meanwhile.end, seen: meanwhile.end, says, brings, begun: Promise.resolve(), over: Promise.resolve() }
  }
  const cover = document.createElement('div')
  cover.id = 'signature'
  cover.setAttribute('role', 'img')
  cover.setAttribute('aria-label', 'Shelfworn')
  cover.style.cssText = `position:fixed;inset:0;z-index:100;display:grid;place-items:center;background:var(--page)`
  const place = cover.appendChild(document.createElement('div'))
  place.style.cssText = `width:min(86vw,60rem);aspect-ratio:${WIDE}/${TALL}`
  document.body.append(cover)

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  let [skipped, able] = [false, false]
  /** @type {() => void} */
  let stop = () => {}
  /** @type {() => void} */
  let begins = () => {}
  /** It has begun, or will not: from here on the page can be as busy as it likes. */
  const begun = new Promise((resolve) => { begins = () => resolve(null) })
  /** @type {() => void} */
  let ends = () => {}
  const ended = new Promise((resolve) => { ends = () => resolve(null) })
  const end = () => {
    if (skipped) return
    skipped = true
    stop()
    begins()
    ends() // what of it is still being made is not waited for
    late()
  }
  /** There is no shelf yet, and nothing moves any more. */
  function late() {
    if (able || document.getElementById('signature-waiting')) return
    waiting(cover)
    meanwhile.begin(cover)
  }
  const { release } = hold(window, end)
  const controllers = holdControllers(end)
  document.addEventListener('visibilitychange', end, { once: true }) // the picture would stop and the sound would not
  /** @type {(calm?: Promise<unknown>) => void} */
  let ready = () => {}
  /** What would still be seen to stop the shelf. @type {Promise<unknown>} */
  let settled = Promise.resolve()
  const loaded = new Promise((resolve) => {
    ready = (calm) => {
      if (!able) performance.mark('signature ready')
      able = true
      if (calm) settled = calm.catch(() => {})
      resolve(null)
    }
  })
  /** From here on nothing keeps it from ending early. */
  const free = loaded.then(() => settled).then(() => void performance.mark('signature may leave'))
  // Whatever the app has to say when it cannot start is under this.
  for (const what of ['error', 'unhandledrejection']) addEventListener(what, () => ready(), { once: true })

  // Android ended the last page, and the person is only coming back to it.
  const back = /** @type {{ shelfworn?: { returned?: boolean } }} */ (globalThis).shelfworn?.returned
  /** @type {AudioContext | null} */
  let context = null
  const played = play({
    cover,
    place,
    theme: THEME,
    still,
    level: back ? 0 : openingLevel(),
    context: () => (context = new AudioContext()),
    free,
    skipped: () => skipped,
    stops: (how) => { stop = how },
    begins: () => begins()
  }).finally(() => setTimeout(() => void context?.close(), 600)) // the last sound dies away
  const over = Promise.all([Promise.race([played.then(late), ended]), loaded]).then(() => {
    meanwhile.end()
    release()
    controllers.release()
    cover.style.pointerEvents = 'none'
    cover.animate({ opacity: [1, 0] }, still ? 0 : PASS).finished.finally(() => cover.remove())
  })
  return { ready, seen() {}, says, brings, begun, over }
}

/**
 * `ready` says the collection can be seen, and what it is still busy with, if anything: it does not end early before that.
 * `seen` says that its first picture was asked for; `over` is when the app is the person's. `says` and `brings` are for whoever
 * waits with nothing else to look at: src/meanwhile.js.
 */
export const signature = typeof document === 'undefined' ? null : open()
// The page keeps its thread to itself for seconds as it starts, and a worker needs it to begin: all else waits these moments.
await signature?.begun
