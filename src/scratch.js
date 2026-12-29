// Only claim a pointer that lands on the face of the sounding disc. The shelf's existing
// handlers keep the ring, other discs, the case, modifier drags and two-finger gestures.
import { createTurntable, HAPTIC_REVERSE_MS, HUB_RADIUS, NOMINAL_SPEED, secondsToRadians, TURN } from './dj-feel.js'
import { TAP_SLOP } from './touch-gestures.js'

/** How far a tap may stray, in pixels, and how long it may last, in milliseconds. A finger rolls, and is slower than a click. */
const TAP = { touch: { far: TAP_SLOP, long: 300 }, mouse: { far: 5, long: 160 } }
/** Seconds the disc takes to turn as fast as a record when its case opens, to a third of the way. */
const SPIN_UP = 0.25

/**
 * @param {HTMLCanvasElement} canvas
 * @param {import('./players/player.js').Player} player
 * @param {import('./players/player.js').Now} now
 * @param {{
 *   open: () => (import('./stage.js').Placed & { album: string }) | null,
 *   project: Awaited<ReturnType<typeof import('./stage.js').createStage>>['roundDisc'],
 *   wake: () => void, stop: () => void, restful: () => boolean, tap: () => void,
 *   fingers: ReturnType<typeof import('./touch-gestures.js').createTouchGestures>
 * }} hooks
 */
export function bindScratch(canvas, player, now, hooks) {
  const table = createTurntable({ deck: { turn: player.turn, release: player.release } })
  /** @type {PointerEvent | null} */
  let held = null
  let session = /** @type {number | undefined} */ (undefined)
  let start = /** @type {PointerEvent | null} */ (null)
  let moved = false
  let previous = NaN
  let reached = false

  const tapOf = (/** @type {PointerEvent} */ e) => (e.pointerType === 'touch' ? TAP.touch : TAP.mouse)
  function sounding() {
    const c = hooks.open()
    return player.grab && now.playing && c?.album === now.albumId ? c : null
  }

  /** @param {PointerEvent} e */
  function point(e) {
    const c = sounding()
    const hit = c && hooks.project(c, e.clientX, e.clientY, c.playing)
    return hit ? { angle: TURN * hit.turn, radius: hit.radius, near: hit.near, atMs: e.timeStamp } : null
  }

  /** Whether the disc is for the hand there. A finger is not as fine as the ring round it, and takes that from its inner side too. @param {PointerEvent} e @param {ReturnType<typeof point>} hit */
  const takes = (e, hit) => hit !== null && hit.radius >= HUB_RADIUS && hit.radius < 1 && !(e.pointerType === 'touch' && hit.near)

  /** Only a hand that lifts throws the disc, as fast as it went then: a page that is busy may hear of it later. @param {number} [lifted] when it did */
  function drop(lifted) {
    if (!held) return
    held = null
    table.release(lifted ?? performance.now(), { flick: lifted !== undefined })
    canvas.classList.remove('dragging')
    hooks.wake()
  }

  if (player.grab) {
    canvas.addEventListener('pointerdown', (e) => {
      if (held && held.pointerType === 'touch' && e.pointerType === 'touch') {
        // Seed the ordinary pinch handler with the first finger at its latest place.
        hooks.fingers.down({ id: held.pointerId, x: held.clientX, y: held.clientY, time: e.timeStamp })
        return drop()
      }
      if (held || !e.isPrimary || e.button !== 0 || e.ctrlKey || hooks.fingers.active()) return
      const hit = point(e)
      if (!hit || !takes(e, hit) || !player.grab?.()) return
      e.stopImmediatePropagation()
      canvas.setPointerCapture(e.pointerId)
      canvas.classList.add('dragging')
      hooks.stop()
      session = player.position()?.session
      held = e
      start = e
      moved = false
      table.grab(hit)
      hooks.wake()
    }, true)

    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== held?.pointerId) {
        if (!held && !e.buttons && e.pointerType !== 'touch') {
          const hit = point(e)
          canvas.style.cursor = takes(e, hit) ? 'grab' : ''
        }
        return
      }
      e.stopImmediatePropagation()
      held = e
      if (start && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > tapOf(e).far) moved = true
      canvas.style.cursor = ''
      const hit = point(e)
      if (hit) {
        const { haptic } = table.move(hit)
        // A finger feels where it turned back, as a record catches under it.
        if (haptic && e.pointerType === 'touch' && !hooks.restful()) navigator.vibrate?.(HAPTIC_REVERSE_MS)
      }
      hooks.wake()
    }, true)

    for (const event of /** @type {const} */ (['pointerup', 'pointercancel', 'lostpointercapture'])) {
      canvas.addEventListener(event, (e) => {
        if (e.pointerId !== held?.pointerId) return
        e.stopImmediatePropagation()
        drop(event === 'pointerup' ? e.timeStamp : undefined)
        if (event === 'pointerup' && !moved && start && e.timeStamp - start.timeStamp < tapOf(e).long && now.playing && player.position()?.session === session) hooks.tap()
      }, true)
    }
    window.addEventListener('blur', () => drop())
    document.addEventListener('visibilitychange', () => { if (document.hidden) drop() })
  }

  return {
    /** Whether the disc that plays lies in an open case. What makes the sound may want the music around it at hand by then. @param {boolean} reach */
    look(reach) {
      if (reach !== reached) player.ready?.(reached = reach)
    },
    // During contact and the glide, use the reel's travelled distance. A frame dropped
    // by the renderer or a change of song cannot change the angle.
    /** @param {{ spin: number, whirl: number }} disc @param {number} dt */
    follow(disc, dt) {
      const place = sounding() && player.position()
      if (!place || (held && session !== place.session)) {
        drop()
        previous = NaN
        return false
      }
      const live = place.scratching && session === place.session
      const at = place.tapeAt ?? place.at
      if (live) disc.whirl = NOMINAL_SPEED * (place.rate ?? 1)
      else if (held) disc.whirl = 0
      else disc.whirl += (NOMINAL_SPEED - disc.whirl) * (1 - Math.exp(-dt / SPIN_UP))
      const turned = live ? secondsToRadians(at - previous || 0) : disc.whirl * dt // nothing yet the first time
      previous = live ? at : NaN
      disc.spin = (disc.spin + turned % TURN + TURN) % TURN
      return true
    }
  }
}
