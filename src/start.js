// What the page has to be told before it can show the discs, or their folders: asked for until it comes. What takes
// long or cannot be read is said, with a button to ask again. When it comes in time nothing is said, and nothing waits.

export const LONG = 10000 // milliseconds before it is said that it takes long
const BEAT = 400 // and how long "trying again" is left to be seen before what failed is said again

/** @typedef {'slow' | 'failed' | 'again'} Trouble */

/**
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} read asked for again from the start each time: `signal` leaves the one before
 * @param {{ say: (what: Trouble) => void, pressed: () => Promise<'again' | 'leave'>, done: () => void, slow?: number, beat?: number }} how
 *   `pressed`: the next press of a button; `done`: nothing has to be said any more
 * @returns {Promise<T | undefined>} undefined when the person left
 */
export async function askUntil(read, { say, pressed, done, slow = LONG, beat = BEAT }) {
  let button = pressed()
  for (let tried = false; ; tried = true) {
    const attempt = new AbortController()
    const timer = setTimeout(() => say('slow'), slow)
    const answer = (async () => {
      if (tried) await new Promise((resolve) => setTimeout(resolve, beat))
      return { value: await read(attempt.signal) }
    })().catch((error) => (attempt.signal.aborted || console.error(error), null))
    let got = await Promise.race([answer, button])
    clearTimeout(timer)
    if (got === null) {
      say('failed')
      got = await button
    }
    if (typeof got !== 'string') {
      done()
      return got.value
    }
    attempt.abort()
    if (got === 'leave') return void done()
    button = pressed()
    say('again')
  }
}

/**
 * The panel that says it: `#stuck` in the page. It is modal, so it is reached by touch, keys, a remote and a controller.
 * @param {{ says: Record<Trouble, string>, again: string, leave?: string, uncovered?: () => Promise<unknown> }} words
 *   `leave`: the button that goes back, where there is something to go back to; `uncovered`: what has to be gone first,
 *   as a modal panel would come over it
 */
export function stuckPanel({ says, again, leave, uncovered }) {
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
  const panel = /** @type {HTMLDialogElement} */ ($('stuck'))
  let wanted = false
  const show = () => {
    if (!wanted || panel.open) return
    panel.showModal()
    $('stuck-again').focus()
  }
  // A browser lets a second Escape shut a panel that refused the first one.
  panel.onclose = show
  return {
    /** @param {Trouble} what */
    say(what) {
      $('stuck-says').textContent = says[what]
      $('stuck-again').textContent = again
      $('stuck-leave').textContent = leave ?? ''
      $('stuck-leave').hidden = leave === undefined
      if (wanted) return
      wanted = true
      void (uncovered?.() ?? Promise.resolve()).then(show)
    },
    /** @returns {Promise<'again' | 'leave'>} */
    pressed: () => new Promise((resolve) => {
      $('stuck-again').onclick = () => resolve('again')
      $('stuck-leave').onclick = () => resolve('leave')
      panel.oncancel = (event) => {
        event.preventDefault()
        if (leave !== undefined) resolve('leave')
      }
    }),
    done() {
      wanted = false
      if (panel.open) panel.close()
    }
  }
}
