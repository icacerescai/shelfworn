// One continuous interval of decoded album frames. Zero is the beginning of the song
// selected at start or seek. Earlier songs have negative positions.
import { scratchFrame } from './scratch-sample.js'
import { MAX_RATE, CATCH_LOW_RATE, CATCH_HIGH_RATE, TAU_COAST, TAU_UP } from '../dj-feel.js'
import { capacity } from './window.js'

const FOLLOW = 1 - Math.exp(-1 / (0.003 * sampleRate))
const FADE = 1 / (0.003 * sampleRate)
const COAST = 1 - Math.exp(-1 / (TAU_COAST * sampleRate))
const CATCH = 1 - Math.exp(-1 / (TAU_UP * sampleRate))
/** Milliseconds a movement may come late, by the page's pictures and the device's blocks, and still be heard at the hand's speed. */
const LATE = 16

export class Reel extends AudioWorkletProcessor {
  /** @type {Float32Array[]} */
  ring = []
  oldest = 0
  written = 0
  played = 0
  session = 0
  ending = false
  blocks = 0
  /** @type {MessagePort | null} */
  feeder = null

  held = false
  // Negative while the motor catches up, then the number of frames to align to PCM.
  glide = 0
  tail = 0
  rate = 1
  gain = 1
  target = 0
  cursor = 0
  // Where the hand went, movement by movement, that is not heard yet.
  /** @type {{ to: number, frames: number }[]} */
  path = []
  last = NaN
  // The least that a movement took to come here, by two clocks that do not begin together.
  soonest = Infinity
  // How fast the hand went as it lifted, until the disc does.
  thrown = NaN

  constructor() {
    super()
    const hear = (/** @type {MessageEvent} */ { data }) => {
      if (data.feeder) {
        this.feeder = /** @type {MessagePort} */ (data.feeder)
        this.feeder.onmessage = hear
      } else if (data.start !== undefined) {
        const size = capacity(data.ahead, sampleRate)
        if (this.ring[0]?.length !== size) this.ring = [new Float32Array(size), new Float32Array(size)]
        this.session = data.start
        this.oldest = this.written = this.played = data.at ?? 0
        this.glide = this.tail = 0
        this.gain = this.rate = 1
        this.held = this.ending = false
      } else if (data.session !== this.session) return
      else if (data.end) this.ending = true
      else if (data.sound) this.store(data.at, data.sound)
      else if (data.grab && this.played < this.written) {
        this.held = true
        this.glide = this.tail = 0
        this.path = []
        this.last = this.thrown = NaN
        this.soonest = Infinity
        this.target = this.cursor = this.played
      } else if (this.held && data.deltaSeconds !== undefined) this.turn(data.deltaSeconds, data.atMilliseconds)
      else if (data.settle) {
        // Nobody hears it by now: whatever the hand was doing is over, and what comes next is plain music.
        this.held = false
        this.glide = this.tail = 0
        this.rate = this.gain = 1
        this.played = Math.round(this.played)
      } else if (this.held && data.release) {
        this.held = false
        this.glide = -1
        this.target = this.cursor
        this.path = []
        // It stays under the hand, where it is, until it has stopped.
        if (data.still) this.tail = Math.round(0.018 * sampleRate)
        // Between two movements the disc is slower or faster than the hand: it goes on as the hand did.
        else if (Number.isFinite(data.rate)) this.thrown = Math.max(-MAX_RATE, Math.min(MAX_RATE, data.rate))
      }
    }
    this.port.onmessage = hear
  }

  // A refill arrives in forward sample order, abutting either end of the live interval.
  // The feeder leaves room on the far side for a direction change while a read is in flight.
  /** @param {number} at @param {Float32Array[]} sound */
  store(at, sound) {
    const size = this.ring[0].length
    const end = at + sound[0].length
    if (at === this.written) {
      this.written = end
      this.oldest = Math.max(this.oldest, end - size)
    } else if (end === this.oldest) {
      this.oldest = at
      if (this.written > at + size) {
        this.written = at + size
        this.ending = false
      }
    } else return
    const start = (at % size + size) % size
    const n = Math.min(size - start, end - at)
    for (let c = 0; c < 2; c++) {
      const plane = sound[c] ?? sound[0]
      this.ring[c].set(plane.subarray(0, n), start)
      if (n < plane.length) this.ring[c].set(plane.subarray(n))
    }
    if (this.held || this.tail) {
      this.target = this.clamp(this.target)
      this.cursor = this.clamp(this.cursor)
      for (const move of this.path) move.to = this.clamp(move.to)
    }
  }

  /** @param {number} at */
  clamp(at) {
    return Math.max(this.oldest, Math.min(this.written - 1, at))
  }

  /** @param {number} seconds @param {number} stamp */
  turn(seconds, stamp) {
    // Movements come unevenly: each is heard by the same delay after its own time, or an
    // even hand would sound in jerks. Bound catch-up after a long pause or a stalled page.
    const took = currentTime * 1000 - stamp
    this.soonest = Math.min(this.soonest, took)
    const apart = Number.isNaN(this.last) ? 8 : Math.min(24, Math.max(0, stamp - this.last))
    this.last = stamp
    this.target = this.clamp(this.target + seconds * sampleRate)
    const from = this.path.reduce((sum, { frames }) => sum + frames, 0)
    const until = (apart + LATE + this.soonest - took) * sampleRate / 1000
    // What it lags is made up for little by little.
    this.path.push({ to: this.target, frames: Math.max(1, Math.round(Math.max(0.8 * apart * sampleRate / 1000, until - from))) })
  }

  /** The hand's next step, in frames of music. */
  step() {
    const next = this.path[0]
    if (!next) return 0
    const owed = next.to - this.cursor
    const step = Math.max(-MAX_RATE, Math.min(MAX_RATE, owed / next.frames))
    // At the fastest it can go it may not be there in time: what is left is for the next, or takes longer.
    if (next.frames > 1) next.frames--
    else if (step === owed || this.path.length > 1) this.path.shift()
    return step
  }

  /** @param {Float32Array[]} out @param {number} i */
  scratch(out, i) {
    if (this.gain) scratchFrame(this.ring, this.oldest, this.written - 1, this.played, this.rate, this.gain, out, i)
    if (this.held || this.tail) {
      const step = this.step()
      this.cursor += step
      if (this.tail) this.tail--
      // A 3 ms one-pole on position smooths speed too, without accumulating drift.
      this.rate = FOLLOW * (this.cursor - this.played)
      if (Math.abs(this.rate) < 1e-6 && !step) {
        this.rate = 0
        this.played = this.cursor
      }
    } else if (!Number.isNaN(this.thrown)) {
      this.rate += FOLLOW * (this.thrown - this.rate)
      if (Math.abs(this.thrown - this.rate) < 0.02) this.thrown = NaN
    } else if (this.glide < 0) {
      // The motion module's motor, evaluated at audio rate without per-sample objects.
      const coast = this.rate < CATCH_LOW_RATE || this.rate > CATCH_HIGH_RATE
      this.rate += (1 - this.rate) * (coast ? COAST : CATCH)
      if (this.rate < 0) this.rate = Math.max(this.rate, (this.oldest - this.played) * FOLLOW)
      if (Math.abs(1 - this.rate) < 0.0005) this.glide = Math.round(sampleRate * 0.001)
    } else {
      // Land on a whole sample. Distribute the sub-sample correction over the last
      // millisecond so the next block can go straight back to exact copies.
      this.rate = 1 + (Math.round(this.played) - this.played) / this.glide
      this.glide--
    }
    const room = this.rate < 0 ? this.played - this.oldest : this.written - this.played
    const stopping = Math.abs(this.rate) < 0.02 || room <= Math.abs(this.rate) / FADE
    this.gain = Math.max(0, Math.min(1, this.gain + (stopping ? -FADE : FADE)))
    this.played = Math.max(this.oldest, Math.min(this.written, this.played + this.rate))
    if (!this.held && !this.glide) {
      this.played = Math.round(this.played)
      this.rate = 1
    }
  }

  /** @param {Float32Array[][]} _ @param {Float32Array[][]} outputs */
  process(_, [out]) {
    const returning = this.glide !== 0
    let filled = 0
    const length = out[0].length
    while (filled < length && this.played < this.written) {
      if (this.held || this.glide) this.scratch(out, filled++)
      else {
        const size = this.ring[0].length
        const at = (this.played % size + size) % size
        const n = Math.min(length - filled, size - at, this.written - this.played)
        for (let c = 0; c < 2; c++) out[c].set(this.ring[c].subarray(at, at + n), filled)
        this.played += n
        filled += n
      }
    }
    // Thrown to where there is nothing more yet: it does not go on flying when there is.
    if (this.glide < 0 && filled < length) this.rate = Math.min(1, this.rate)
    const done = this.ending && this.played >= this.written && !this.held
    const scratching = this.held || this.glide !== 0
    const regular = ++this.blocks % 16 === 0
    if (done || regular || (scratching ? this.blocks % 2 === 0 : returning)) {
      const told = { session: this.session, played: this.played, oldest: this.oldest, written: this.written, capacity: this.ring[0]?.length, rate: this.rate, scratching, starved: filled < length && !done, done }
      this.port.postMessage(told)
      if (regular || done) this.feeder?.postMessage(told)
    }
    if (done) this.ending = false
    return true
  }
}
registerProcessor('reel', Reel)
