// The page makes the sound itself: a worker reads and decodes the album, the reel plays it, and here
// is what is known about it: what sounds, where it is, how loud.

import { createEar } from './ear.js'

/** @typedef {{ id: string, title: string, seconds: number, codec?: string, trouble?: string | null, from?: number, to?: number }} Track `trouble`: why it cannot sound */
/**
 * Track starts and the needle are signed frame numbers relative to the selected song.
 * `at` is the requested time in seconds, while the first seek is still in flight.
 * `lost`: its disk went and nothing more will come, so to go on it has to be read again.
 * @typedef {{ albumId: string, tracks: Track[], first: number, at: number, starts: { at: number, index: number, seconds: number }[], played: number, rate: number, scratching: boolean, sounding: boolean, paused: boolean, lost?: boolean }} Tape
 */

const FADE = 0.012 // so stopping and starting never click
const HEARD = { above: 2000, samples: 32768 } // how loud it is: above so many hertz, and over so many samples

/** @param {import('./player.js').Listener} listener @param {import('./player.js').Where & { rest?: number, doc?: { hidden?: boolean, addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null, events?: { addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null }} where @returns {import('./player.js').Player & { output: () => { context: AudioContext, node: AudioNode, loud: GainNode } | null }} */
export function directPlayer({ changed, trouble }, { far = false, rest = 15000, doc = typeof document === 'undefined' ? null : document, events = typeof window === 'undefined' ? null : window } = {}) {
  const feeder = new Worker('/src/players/feeder.js', { type: 'module' })
  const ask = (/** @type {import('./feeder.js').Ask} */ what, /** @type {Transferable[]} */ ...give) => feeder.postMessage(what, give)
  /** @type {Float32Array<ArrayBuffer> | null} */
  let samples = null
  /** @type {{ context: AudioContext, node: AudioWorkletNode, gain: GainNode, loud: GainNode, filter: BiquadFilterNode | null, meter: AnalyserNode | null, connected: boolean, readyAt: number } | null} */
  let out = null
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let meterSleep
  let level = 1
  const loudness = () => level ** 3 // the ear hears ratios, not amounts
  let session = 0
  /** @type {Tape | null} */
  let tape = null
  /** Where the track that sounds starts on the tape, and which one it is. @param {Tape} t */
  const current = (t) => t.starts.findLast((s) => s.at <= t.played) ?? { at: 0, index: t.first, seconds: t.tracks[t.first].seconds }
  const tell = () => {
    const track = tape && tape.tracks[current(tape).index]
    const playing = Boolean(tape?.sounding && !tape.paused)
    changed({ playing, albumId: tape?.albumId ?? null, trackId: track?.id ?? null })
    // The remote player has its own headset integration. On PC publish each
    // transition directly, including a previous title reached while reversing.
    if (!far && navigator.mediaSession) {
      navigator.mediaSession.metadata = track ? new MediaMetadata({ title: track.title }) : null
      navigator.mediaSession.playbackState = playing ? 'playing' : tape ? 'paused' : 'none'
    }
  }

  function restMeter() {
    clearTimeout(meterSleep)
    meterSleep = undefined
    if (!out?.connected || !out.filter) return
    try { out.loud.disconnect(out.filter) } catch { /* already disconnected */ }
    out.connected = false
  }
  function wakeMeter() {
    if (!out || doc?.hidden || out.context.state === 'closed') return
    if (!out.filter || !out.meter) {
      out.filter = new BiquadFilterNode(out.context, { type: 'highpass', frequency: HEARD.above })
      out.meter = new AnalyserNode(out.context, { fftSize: HEARD.samples })
      out.filter.connect(out.meter)
    }
    if (!out.connected) {
      out.loud.connect(out.filter)
      out.connected = true
      out.readyAt = out.context.currentTime + HEARD.samples / out.context.sampleRate
    }
    clearTimeout(meterSleep)
    meterSleep = setTimeout(restMeter, rest)
  }
  doc?.addEventListener?.('visibilitychange', () => { if (doc.hidden) restMeter() })
  for (const what of ['pointerdown', 'keydown']) events?.addEventListener?.(what, wakeMeter)

  /** An output that runs at the music's own rate, so nothing is resampled here. @param {number} rate */
  async function outputAt(rate) {
    restMeter()
    await out?.context.close()
    const context = new AudioContext({ sampleRate: rate, latencyHint: 'interactive' })
    await context.audioWorklet.addModule('/src/players/reel.js')
    const node = new AudioWorkletNode(context, 'reel', { numberOfInputs: 0, outputChannelCount: [2] })
    const gain = new GainNode(context, { gain: 0 })
    const loud = new GainNode(context, { gain: loudness() })
    node.connect(gain).connect(loud).connect(context.destination)
    node.port.onmessage = ({ data }) => {
      if (data.session !== session || !tape) return
      const before = current(tape).index
      tape.played = data.played
      tape.rate = data.rate
      tape.scratching = data.scratching
      const sounding = !data.done && !data.starved
      if (data.done) tape = null
      if (!tape || sounding !== tape.sounding || current(tape).index !== before) {
        if (tape) tape.sounding = sounding
        tell()
      }
    }
    out = { context, node, gain, loud, filter: null, meter: null, connected: false, readyAt: 0 }
    const { port1, port2 } = new MessageChannel()
    node.port.postMessage({ feeder: port1 }, [port1])
    ask({ reel: port2, rate }, port2)
  }
  const fade = async (/** @type {number} */ to) => {
    if (!out) return
    const { context, gain } = out
    gain.gain.cancelScheduledValues(context.currentTime)
    gain.gain.setTargetAtTime(to, context.currentTime, FADE / 3)
    if (to === 0 && context.state === 'running') await new Promise((resolve) => setTimeout(resolve, FADE * 1000 + 30))
  }

  feeder.addEventListener('message', async (/** @type {MessageEvent<import('./feeder.js').Told>} */ { data }) => {
    if (data.session !== session || !tape) return
    if (data.rate) await outputAt(data.rate)
    if (data.start) {
      const before = current(tape).index
      tape.starts.push(data.start)
      tape.starts.sort((a, b) => a.at - b.at)
      if (current(tape).index !== before) tell()
    }
    if (data.begin !== undefined) {
      Object.assign(tape, { starts: [], played: data.begin, scratching: false, rate: 1 })
      held = false
      if (tape.paused) return
      await out?.context.resume()
      void fade(1)
    }
    if (data.broken) trouble(data.broken, tape.tracks[data.index ?? 0].title, tape.tracks[data.index ?? 0].codec)
    if (data.waits) trouble('away_wait', tape.tracks[current(tape).index].title)
    if (data.lost) {
      release()
      Object.assign(tape, { lost: true, paused: true })
      tell()
    }
    if (data.over) {
      tape = null
      tell()
    }
  })

  /** @param {string} albumId @param {Track[]} tracks @param {number} first @param {number} [at] seconds into the first @param {boolean} [paused] */
  async function run(albumId, tracks, first, at = 0, paused = false) {
    const mine = ++session
    ask({ quit: true })
    // Within one album the disc keeps turning over the jump.
    held = false
    tape = { albumId, tracks, first, at, starts: [], played: 0, rate: 1, scratching: false, sounding: tape?.albumId === albumId && tape.sounding && !tape.paused, paused }
    tell()
    await fade(0)
    if (mine === session) ask({ run: mine, tracks: tracks.map(({ id, from, to }) => ({ id, from, to })), first, at, ahead: far ? 30 : 12 })
  }

  function position() {
    if (!tape) return null
    const now = current(tape)
    const began = tape.starts.length > 0 && out
    return {
      at: began ? (tape.played - now.at) / began.context.sampleRate : tape.at,
      of: now.seconds, rate: tape.paused ? 0 : tape.rate, scratching: tape.scratching,
      tapeAt: began ? tape.played / began.context.sampleRate : tape.at, session
    }
  }

  let held = false
  function release(still = false) {
    if (held) out?.node.port.postMessage({ session, release: true, still })
    held = false
  }

  return {
    grab() {
      if (!out || !tape?.sounding || tape.paused || !tape.starts.length || held) return false
      out.node.port.postMessage({ session, grab: true })
      held = true
      return true
    },
    turn(deltaSeconds, atMilliseconds) {
      if (held && Number.isFinite(deltaSeconds) && Number.isFinite(atMilliseconds)) out?.node.port.postMessage({ session, deltaSeconds, atMilliseconds })
    },
    release,
    async play(albumId, trackId) {
      const res = await fetch(`/api/tracks/${albumId}`)
      if (!res.ok) return trouble('no_tracks')
      /** @type {Track[]} */
      const all = await res.json()
      const tracks = all.filter((t) => !t.trouble)
      const asked = all.find((t) => t.id === trackId)
      const not = asked?.trouble ? asked : tracks.length ? null : all[0]
      if (not?.trouble) return trouble(not.trouble, not.title, not.codec)
      if (!all.length) return trouble('no_tracks')
      void run(albumId, tracks, Math.max(0, tracks.findIndex((t) => t.id === trackId)))
    },
    async pause() {
      if (!tape || tape.paused) return
      const mine = session
      const touched = held || tape.scratching
      // The hand stays where it is until nothing is heard: a disc that was let go would speed up meanwhile.
      held = false
      tape.paused = true
      tell()
      await fade(0)
      const stays = Boolean(tape?.paused)
      if (touched && tape && mine === session) {
        out?.node.port.postMessage({ session, ...(stays ? { settle: true } : { release: true, still: true }) })
        if (stays) Object.assign(tape, { scratching: false, rate: 1 })
      }
      if (stays) {
        restMeter()
        await out?.context.suspend()
      }
    },
    async resume() {
      if (!tape?.paused) return
      if (tape.lost) return run(tape.albumId, tape.tracks, current(tape).index, position()?.at)
      tape.paused = false
      await out?.context.resume()
      void fade(1)
      tell()
    },
    async skip(by) {
      if (!tape || !out) return
      const { albumId, tracks, played } = tape
      const now = current(tape)
      // Back goes to the start of this track first, as on any player.
      const restart = by < 0 && played - now.at > 3 * out.context.sampleRate
      const next = Math.max(0, restart ? now.index : now.index + by)
      if (next < tracks.length) void run(albumId, tracks, next)
    },
    volume(to) {
      level = to
      if (out) out.loud.gain.setTargetAtTime(loudness(), out.context.currentTime, 0.02)
    },
    position,
    async seek(at) {
      if (tape) void run(tape.albumId, tape.tracks, current(tape).index, at, tape.paused)
    },
    loudness() {
      if (!out || doc?.hidden) return null
      wakeMeter()
      if (!out.connected || !out.meter || out.context.currentTime < out.readyAt) return null
      samples ??= new Float32Array(HEARD.samples)
      out.meter.getFloatTimeDomainData(samples)
      return 10 * Math.log10(samples.reduce((sum, x) => sum + x * x, 0) / samples.length + 1e-12)
    },
    ear: (n) => out && createEar(out.context, out.gain, n),
    output: () => out
  }
}
