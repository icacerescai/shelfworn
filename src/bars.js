// The three bars by the song that plays: how high each one is, from 0 to 1. They follow what sounds, low notes, middle and high,
// where the page can hear it; where it cannot they move calmly by themselves. Pure: node --test checks it.

/** Bands the bars ask of the ear. */
export const BARS = 3
/** As they stand for who asks for less motion, and before any sound. */
const STILL = [0.45, 0.85, 0.6]
/** Music has less in its high notes: so many decibels are given back to each. */
const LIFT = [0, 7, 16]
/** From the loudest of late to so many decibels under it a bar goes from whole to nothing. */
const RANGE = 26
/** Fainter than this it is silence, however quiet the song is. */
const FAINT = -55
/** Seconds a bar takes to rise and to fall. */
const [RISES, FALLS] = [0.03, 0.17]

export function createBars() {
  const high = [...STILL]
  let top = FAINT
  let clock = 0
  return {
    high,
    /** @param {number} dt seconds @param {ArrayLike<number> | null} notes each band in decibels, or null where nobody hears @param {boolean} still */
    step(dt, notes, still) {
      if (still) return void high.splice(0, BARS, ...STILL)
      clock = (clock + dt) % 600
      const loud = notes && LIFT.map((more, i) => notes[i] + more)
      if (loud) top = Math.max(FAINT, top - 3 * dt, ...loud)
      for (let i = 0; i < BARS; i++) {
        const to = loud ? Math.max(0, Math.min(1, 1 + (loud[i] - top) / RANGE)) : 0.5 + 0.35 * Math.sin(clock * [2.1, 2.9, 2.5][i] + i * 1.9)
        high[i] += (to - high[i]) * (1 - Math.exp(-dt / (to > high[i] ? RISES : FALLS)))
      }
    }
  }
}
