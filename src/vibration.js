// How strong a telephone vibrates with what the hand does, from off to strong, as the person left it. Only the Android app can
// say how strong: a browser says how long, and there this is not used. Pure: node --test can check it.
import { APART } from './feedback.js'

/** Where it starts: each vibration as Android gives it when nobody says how strong, which is how it was before there was a choice. */
export const USUAL = 0.5
/** How long the one that is felt while it is chosen is, in milliseconds: that of a case that opens. */
const SAMPLE = 15
/** The least a motor is asked for, of the 255 there are: with less, many do not move at all in so short a time. */
const LEAST = 50

/** `strength`: whether this telephone can be told how strong, and not only how long; `off`: nothing of the app vibrates, Back neither.
 * @typedef {{ strength: boolean, vibrate: (ms: number, strength: number | null) => void, off: (off: boolean) => void }} Motor */

/**
 * The level that was kept. Who never chose goes on as it was: the vibration came with the sounds, so with them off there was none.
 * @param {string | null} kept @param {boolean} sounds
 */
export function levelFrom(kept, sounds) {
  const level = kept === null || kept === '' ? NaN : Number(kept)
  return level >= 0 && level <= 1 ? level : sounds ? USUAL : 0
}

/**
 * What the motor is asked for, or null for nothing. Under the usual level it is softer, or shorter where how strong cannot be said.
 * Over it, it is longer, up to twice: most telephones give all their strength at the usual one.
 * @param {number} ms how long it is at the usual level @param {number} level from 0 to 1 @param {boolean} strength
 * @returns {{ ms: number, strength: number | null } | null} `strength`: from 1 to 255, or null for the telephone's own
 */
export function pulse(ms, level, strength) {
  if (level <= 0) return null
  const part = level / USUAL
  if (part > 1) return { ms: Math.round(ms * part), strength: strength ? 255 : null }
  if (part === 1) return { ms, strength: null }
  return strength ? { ms, strength: Math.round(LEAST + (255 - LEAST) * part) } : { ms: Math.max(1, Math.round(ms * (0.5 + part / 2))), strength: null }
}

/**
 * @param {Motor} motor @param {{ level: number, still: () => boolean, keep: (level: number) => void, now?: () => number }} how
 *   `still`: less movement was asked for, and then there is none
 */
export function createVibration(motor, { level, still, keep, now = () => performance.now() }) {
  let last = -Infinity
  /** @param {number} ms how long it is at the usual level */
  function feel(ms) {
    const asked = still() || now() - last < APART ? null : pulse(ms, level, motor.strength)
    if (!asked) return
    last = now()
    motor.vibrate(asked.ms, asked.strength)
  }
  // Kept from the first day, so that the sounds turned on or off later do not move it.
  keep(level)
  if (!level) motor.off(true)
  return {
    feel,
    level: () => level,
    /** It is felt as it is chosen. @param {number} to */
    set(to) {
      const next = Math.max(0, Math.min(1, to))
      if (!next !== !level) motor.off(!next)
      level = next
      keep(level)
      feel(SAMPLE)
    }
  }
}
