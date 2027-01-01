// The opening at the site's door: the app's signature (src/signature-play.js), as it goes when the shelf is ready. Things
// fall, the word slides out, and that is all: the site never plays what the app does after that while it waits. The
// finished logo stays still until the shelf is there, and leaves as it does in the app.
import { holdControllers } from '../../src/controller-input.js'
import { hold, openingLevel, PASS, play } from '../../src/signature-play.js'
import { LONG, stuckPanel } from '../../src/start.js'
import { tell } from './measure.js'

/**
 * @param {{ cover: HTMLElement, theme: 'dark' | 'light', silent: boolean, context: AudioContext, sounds: Promise<any>,
 *   ready: Promise<unknown>, words: { start_slow: string, start_failed: string, start_again: string, retry: string } }} how
 * `cover` is where it is drawn; `ready`, that the shelf is there
 */
export function opening({ cover, theme, silent, context, sounds, ready, words }) {
  const place = cover.appendChild(document.createElement('div'))
  let skipped = false
  /** @type {() => void} */
  let stop = () => {}
  /** @type {() => void} */
  let ends = () => {}
  const ended = new Promise((resolve) => { ends = () => resolve(null) })
  const end = () => {
    if (skipped) return
    skipped = true
    stop()
    ends()
  }
  const pressed = () => {
    if (!skipped) tell('signature_skipped')
    end()
  }
  /** Takes away what is said of a shelf that takes long. */
  let unsay = () => {}
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  const wait = () => {
    timer = setTimeout(() => {
      if (/** @type {HTMLDialogElement} */ (document.getElementById('stuck')).open) return // the app is saying it already
      const panel = stuckPanel({ says: { slow: words.start_slow, failed: words.start_failed, again: words.start_again }, again: words.retry })
      panel.say('slow')
      void panel.pressed().then(() => location.reload())
      unsay = panel.done
    }, LONG)
  }
  /** @type {ReturnType<typeof hold> | null} */
  let keys = null
  /** @type {ReturnType<typeof holdControllers> | null} */
  let controllers = null
  const release = () => {
    clearTimeout(timer)
    unsay()
    keys?.release()
    controllers?.release()
    document.removeEventListener('visibilitychange', end)
  }
  return {
    /** Resolves once it is over and the shelf is there. */
    async play() {
      // What is pressed on the panel that says it takes long is the panel's.
      keys = hold(window, pressed, '#stuck')
      controllers = holdControllers(pressed)
      document.addEventListener('visibilitychange', end, { once: true }) // the picture would stop and the sound would not
      wait()
      const played = play({
        cover,
        place,
        theme,
        still: false,
        level: silent ? 0 : openingLevel(),
        context: () => context,
        sounds: sounds.then((all) => Object.fromEntries(Object.entries(all).filter(([name]) => name !== 'cassette-shake'))),
        free: Promise.resolve(), // it always leaves early: what comes after that is never seen nor heard here
        skipped: () => skipped,
        stops: (how) => { stop = how },
        begins() {}
      })
      try {
        await Promise.race([played, ended])
        await ready
      } finally {
        release()
      }
    },
    /** It goes from over the shelf as it does in the app. */
    async leave() {
      await cover.animate({ opacity: [1, 0] }, { duration: PASS, fill: 'forwards' }).finished
    },
    destroy() {
      end()
      release()
      cover.replaceChildren()
    }
  }
}
