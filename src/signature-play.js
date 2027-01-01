// How the signature is played, wherever it opens something: the app's own opening (src/signature.js) and the door of the
// site (web/app/main.js). It does nothing by being imported.
import { effectsLevel, openingOn } from './effects.js'

export const PASS = 280 // milliseconds from the signature to the collection
const SOUND = 900 // milliseconds the signature waits for its sound: after that it goes without
const PAINTER = 3000 // and for the worker that draws it: after that the page draws it itself
const SOON = 100 // from saying when it begins to beginning, so that the picture and the sound both know in time
const FADES = 0.16 // seconds in which its sound falls to a third when it ends early: it goes down as the picture comes to rest
const SPARE = 1500 // how much longer than it lasts it may take to be drawn: after that it leaves as it is
export const [WIDE, TALL, ROUND] = [1400, 420, 90] // the stage of the drawing, in its own units, and the room over and under it

const POINTER = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'auxclick', 'contextmenu']

/**
 * Keeps what the person presses from the app until `release`, and calls `skip` at each press. The press
 * that was on its way then is kept to its end: its click, its repeats and its key coming up are not the app's.
 * What is pressed on an element that `spared` selects is left alone.
 * @param {EventTarget} target @param {() => void} skip @param {string} [spared]
 */
export function hold(target, skip, spared) {
  let held = true
  let press = false
  /** @type {Set<string>} */
  const keys = new Set()
  /** @param {Event} event */
  function ours(event) {
    const { type } = event
    if (type === 'wheel') return held
    if (type === 'keydown' || type === 'keyup') {
      const { code, repeat } = /** @type {KeyboardEvent} */ (event)
      if (type === 'keyup') return keys.delete(code) || held
      press = false
      if (held) keys.add(code)
      else if (!repeat) keys.delete(code)
      return keys.has(code)
    }
    if (type === 'pointerdown') press = held
    const answer = press || held
    if (type === 'click') press = false
    return answer
  }
  /** @param {Event} event */
  function take(event) {
    if (spared && /** @type {Element} */ (event.target).closest?.(spared)) return
    if (!ours(event)) return
    event.stopImmediatePropagation()
    const { ctrlKey, altKey, metaKey, key = '' } = /** @type {KeyboardEvent} */ (event)
    // Closing the window or starting the page again is asked of the browser, not of the app.
    if (event.cancelable && !ctrlKey && !altKey && !metaKey && !/^F\d/.test(key)) event.preventDefault()
    if (held && (event.type === 'pointerdown' || event.type === 'keydown')) skip()
  }
  for (const what of [...POINTER, 'wheel', 'keydown', 'keyup']) target.addEventListener(what, take, { capture: true, passive: false })
  return {
    release() {
      held = false
    }
  }
}

/** A browser that keeps nothing answers null. @param {() => string | null} ask */
export function kept(ask) {
  try {
    return ask()
  } catch {
    return null
  }
}

/** How loud it opens: the volume counts as it does for the music. Nothing, where the opening is not to sound. */
export function openingLevel() {
  const read = (/** @type {string} */ key) => kept(() => localStorage.getItem(key))
  return openingOn(read) ? 0.95 * Math.min(1, Number(read('volume') ?? 0.8) || 0) ** 3 * effectsLevel(read) : 0
}

/**
 * Draws it in a worker, so that nothing the page does holds it back. @param {HTMLElement} cover @param {HTMLElement} place where the stage goes @param {'dark' | 'light'} theme
 * @returns {Promise<{ play: (at: number) => Promise<import('./signature-painter.js').Went>, leave: (then: (at: number) => void) => void, stop: () => void, giveUp: () => void }>}
 */
async function drawnApart(cover, place, theme) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:absolute;left:0;width:100%'
  const lie = () => {
    const { left, top, width } = place.getBoundingClientRect()
    const [k, dots] = [width / WIDE, devicePixelRatio]
    const height = (TALL + 2 * ROUND) * k
    Object.assign(canvas.style, { top: `${top - ROUND * k}px`, height: `${height}px` })
    return { width: Math.round(innerWidth * dots), height: Math.round(height * dots), unit: k * dots, x: left * dots, y: ROUND * k * dots }
  }
  const lies = lie()
  Object.assign(canvas, { width: lies.width, height: lies.height })
  cover.append(canvas)
  const paper = canvas.transferControlToOffscreen()
  const worker = new Worker('/src/signature-painter.js', { type: 'module' })
  const said = (/** @type {'ready' | 'over'} */ what) => new Promise((done, wrong) => {
    worker.addEventListener('message', ({ data }) => data[what] && done(data[what]))
    worker.addEventListener('error', () => wrong(new Error('the painter of the signature')))
  })
  /** It is not waited for any more. @type {() => void} */
  let giveUp = () => {}
  const over = Promise.race([said('over'), new Promise((resolve) => { giveUp = () => resolve({ pictures: null, early: null }) })])
  over.catch(() => {})
  try {
    const ready = said('ready')
    worker.postMessage({ canvas: paper, lies, theme }, [paper])
    await Promise.race([ready, new Promise((_, wrong) => setTimeout(wrong, PAINTER, new Error('the painter of the signature is late')))])
  } catch (error) {
    worker.terminate()
    canvas.remove()
    throw error
  }
  const turned = () => worker.postMessage({ lies: lie() })
  addEventListener('resize', turned)
  void over.catch(() => {}).then(() => {
    removeEventListener('resize', turned)
    setTimeout(() => worker.terminate(), 2 * PASS)
  })
  return {
    play(at) {
      worker.postMessage({ at })
      return over
    },
    leave(then) {
      worker.addEventListener('message', ({ data }) => data.leaves !== undefined && then(data.leaves))
      worker.postMessage({ leave: true })
    },
    stop: () => worker.postMessage({ stop: true }),
    giveUp
  }
}

/** As the worker counts them too: milliseconds, as `Date` does. */
const now = () => performance.timeOrigin + performance.now()

/**
 * The sound of all of it, to begin when the picture does. A browser that lets nothing sound yet lets it join at the first press.
 * @param {AudioContext} context @param {AudioBuffer} track @param {number} level @param {number} at
 * @returns {(from?: number, dies?: number) => void} ends it, from then on and in so many seconds: at once, unless it is told
 */
function soundFrom(context, track, level, at) {
  /** @type {[AudioBufferSourceNode, GainNode] | null} */
  let node = null
  /** The first that it can fall, once it has come in. */
  let whole = 0
  /** When it is to end, and in how long. @type {[number, number] | null} */
  let ends = null
  const wake = () => void context.resume()
  const on = ['pointerdown', 'pointerup', 'keydown']
  const deaf = () => on.forEach((what) => removeEventListener(what, wake, true))
  if (context.state !== 'running') on.forEach((what) => addEventListener(what, wake, true))
  void context.resume().then(() => {
    deaf()
    if (ends && ends[0] <= now()) return
    const [source, gain] = [context.createBufferSource(), context.createGain()]
    const late = (now() - at) / 1000
    source.buffer = track
    gain.gain.value = level
    if (late > 0) {
      gain.gain.setValueAtTime(0, context.currentTime) // no click when it joins half way
      whole = context.currentTime + 0.03
      gain.gain.linearRampToValueAtTime(level, whole)
    }
    source.connect(gain).connect(context.destination)
    source.start(context.currentTime + Math.max(0, -late), Math.max(0, late))
    node = [source, gain]
    end()
  }).catch(() => {})
  function end() {
    if (!node || !ends) return
    const [from, dies] = [Math.max(whole, context.currentTime + Math.max(0, ends[0] - now()) / 1000), ends[1]]
    node[1].gain.setTargetAtTime(0, from, dies)
    node[0].stop(from + 8 * dies)
  }
  return (from = 0, dies = 0.01) => {
    if (!from) deaf()
    if (!ends || !from) ends = [from, dies]
    end()
  }
}

/** A quiet sign that the shelf is on its way. The graphics card moves it, so it goes on while the page is busy. @param {HTMLElement} cover */
export function waiting(cover) {
  const dots = cover.appendChild(document.createElement('div'))
  dots.id = 'signature-waiting'
  dots.style.cssText = 'position:absolute;left:50%;bottom:18%;translate:-50%;display:flex;gap:.75rem'
  for (let i = 0; i < 3; i++) {
    const dot = dots.appendChild(document.createElement('div'))
    dot.style.cssText = 'width:.5rem;height:.5rem;border-radius:50%;background:var(--bright);opacity:.2'
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) dot.animate({ opacity: [0.2, 0.7, 0.2] }, { duration: 1200, delay: i * 200, iterations: Infinity })
  }
}

/**
 * The signature itself, in `cover`, with its stage in `place`: its picture and its sound, drawn apart where that can be,
 * and ending early once it is `free` to, if that can still be seen before its name comes out.
 * @param {{ cover: HTMLElement, place: HTMLElement, theme: 'dark' | 'light', still: boolean, level: number,
 *   context: () => AudioContext, sounds?: Promise<any>, free: Promise<unknown>, skipped: () => boolean,
 *   stops: (stop: () => void) => void, begins: () => void }} how `context` is asked for only if it is to sound, and is
 *   closed by whoever gave it; `sounds` are the recordings, if they were decoded before; `begins` is called once it has begun
 */
export async function play({ cover, place, theme, still, level, context: sounder, sounds, free, skipped, stops, begins }) {
  try {
    const { createIntro, loadSounds, mix, duration, leavesAt } = await import(/** @type {string} */ ('/brand/shelfworn-intro.js'))
    if (still) return createIntro(place, { version: 'stack', theme }).skip()
    const context = level ? sounder() : null
    const sounding = context && Promise.race([sounds ?? loadSounds(context), new Promise((resolve) => setTimeout(resolve, SOUND, null))]).then((made) => {
      if (!made || !context) return null
      const data = mix('stack', context.sampleRate, made)
      const track = context.createBuffer(1, data.length, context.sampleRate)
      track.copyToChannel(data, 0)
      return track
    }).catch(() => null)
    const [apart, track] = await Promise.all([drawnApart(cover, place, theme).catch((error) => void console.warn(String(error))), sounding])
    if (skipped()) return apart?.stop() // drawn whole, under the sign that the shelf is coming
    const at = now() + SOON
    /** @type {ReturnType<typeof soundFrom>} */
    const hush = context && track ? soundFrom(context, track, level, at) : () => {}
    if (apart) {
      stops(() => {
        hush()
        apart.stop()
      })
      // When it began and how it went: for the checks.
      performance.mark('signature begins', { detail: at - performance.timeOrigin })
      const went = apart.play(at)
      begins()
      let playing = true
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let limit
      // A worker can end without a word, and nobody should have to tap to get out from under it.
      const lasts = (/** @type {number} */ seconds) => {
        clearTimeout(limit)
        if (playing) limit = setTimeout(() => {
          console.warn('The painter of the signature went quiet')
          hush()
          apart.stop()
          apart.giveUp()
        }, at + seconds * 1000 + SPARE - now())
      }
      lasts(duration('stack'))
      void free.then(() => {
        lasts(duration('stack', leavesAt('stack', (now() - at) / 1000)))
        apart.leave((from) => hush(from, FADES))
      })
      const how = await went
      playing = false
      clearTimeout(limit)
      performance.mark('signature', { detail: how })
      return
    }
    const it = createIntro(place, { version: 'stack', theme })
    const stop = () => {
      hush()
      it.skip()
    }
    stops(stop)
    const late = setTimeout(stop, duration('stack') * 1000 + SPARE)
    const began = now()
    /** As the worker says it. @type {number | null} */
    let early = null
    performance.mark('signature begins', { detail: began - performance.timeOrigin })
    const plays = it.play()
    begins()
    void free.then(() => {
      const left = it.leave()
      if (left === null) return
      early = (now() - began) / 1000 + left
      hush(now() + left * 1000, FADES)
    })
    await plays
    clearTimeout(late)
    performance.mark('signature', { detail: { pictures: null, early } }) // it does not count them
  } catch (error) {
    console.warn('The signature did not play:', error)
  } finally {
    begins()
  }
}
