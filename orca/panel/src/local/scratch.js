// SPDX-License-Identifier: GPL-3.0-or-later
// Listener-cleanup wrapper of src/scratch.js for the Shelfworn Orca panel.
// Imports createTurntable and gesture constants directly from src/.

import { createTurntable, HAPTIC_REVERSE_MS, HUB_RADIUS, NOMINAL_SPEED, secondsToRadians, TURN } from '../../../../src/dj-feel.js'
import { TAP_SLOP } from '../../../../src/touch-gestures.js'

const TAP = { touch: { far: TAP_SLOP, long: 300 }, mouse: { far: 5, long: 160 } }
const SPIN_UP = 0.25

/**
 * @param {HTMLCanvasElement} canvas
 * @param {import('../../../../src/players/player.js').Player} player
 * @param {import('../../../../src/players/player.js').Now} now
 * @param {{
 *   open: () => ({ album: string, playing?: number } | null),
 *   project: (c: any, x: number, y: number, playing?: number) => ({ turn: number, radius: number, near: boolean } | null),
 *   wake: () => void, stop: () => void, restful: () => boolean, tap: () => void,
 *   fingers: { active: () => boolean, down: (p: any) => void }
 * }} hooks
 */
export function bindLocalScratch(canvas, player, now, hooks) {
  const table = createTurntable({ deck: { turn: player.turn, release: player.release } })
  /** @type {PointerEvent | null} */
  let held = null
  let session = /** @type {number | undefined} */ (undefined)
  let start = /** @type {PointerEvent | null} */ (null)
  let moved = false
  let previous = NaN
  let reached = false
  let destroyed = false
  /** @type {Array<() => void>} */
  const removers = []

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

  /** @param {PointerEvent} e @param {{ angle: number, radius: number, near: boolean, atMs: number } | null} hit */
  const takes = (e, hit) => hit !== null && hit.radius >= HUB_RADIUS && hit.radius < 1 && !(e.pointerType === 'touch' && hit.near)

  function drop(flick = false) {
    if (!held) return
    held = null
    table.release(performance.now(), { flick })
    canvas.classList.remove('dragging')
    hooks.wake()
  }

  /** @param {EventTarget} target @param {string} type @param {EventListener} listener @param {boolean} [capture] */
  function listen(target, type, listener, capture) {
    target.addEventListener(type, listener, capture)
    removers.push(() => target.removeEventListener(type, listener, capture))
  }

  if (player.grab) {
    listen(canvas, 'pointerdown', (raw) => {
      const e = /** @type {PointerEvent} */ (raw)
      if (destroyed) return
      if (held && held.pointerType === 'touch' && e.pointerType === 'touch') {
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

    listen(canvas, 'pointermove', (raw) => {
      const e = /** @type {PointerEvent} */ (raw)
      if (destroyed) return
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
        if (haptic && e.pointerType === 'touch' && !hooks.restful()) navigator.vibrate?.(HAPTIC_REVERSE_MS)
      }
      hooks.wake()
    }, true)

    for (const event of /** @type {const} */ (['pointerup', 'pointercancel', 'lostpointercapture'])) {
      listen(canvas, event, (raw) => {
        const e = /** @type {PointerEvent} */ (raw)
        if (destroyed || e.pointerId !== held?.pointerId) return
        e.stopImmediatePropagation()
        drop(event === 'pointerup')
        if (event === 'pointerup' && !moved && start && e.timeStamp - start.timeStamp < tapOf(e).long && now.playing && player.position()?.session === session) hooks.tap()
      }, true)
    }
    listen(window, 'blur', () => drop())
    listen(document, 'visibilitychange', () => { if (document.hidden) drop() })
  }

  return {
    /** @param {boolean} reach */
    look(reach) {
      if (!destroyed && reach !== reached) player.ready?.(reached = reach)
    },
    /** @param {{ spin: number, whirl: number }} disc @param {number} dt */
    follow(disc, dt) {
      if (destroyed) return false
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
      const turned = live ? secondsToRadians(at - previous || 0) : disc.whirl * dt
      previous = live ? at : NaN
      disc.spin = (disc.spin + turned % TURN + TURN) % TURN
      return true
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      if (held) drop(false)
      while (removers.length) removers.pop()?.()
      canvas.style.cursor = ''
    }
  }
}
