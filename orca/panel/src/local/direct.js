// SPDX-License-Identifier: GPL-3.0-or-later
// Host-injected adaptation of src/players/direct.js for the Shelfworn Orca panel.
// Keeps core playback, 12 s lookahead, scratch hand, pause/resume/skip/seek,
// late-reel pause guard, and lazy AnalyserNode idle disconnect while:
// 1. Injecting createFeeder, localFetch and reelUrl instead of replacing globals.
// 2. Never publishing to navigator.mediaSession during local playback.
// 3. Omitting the unused ear()/listen.js path.
// 4. Releasing resources cleanly on dispose() (whenHidden: "close").

/** @typedef {{ id: string, title: string, seconds: number, codec?: string, trouble?: string | null, from?: number, to?: number }} Track */
/** @typedef {{ albumId: string, tracks: Track[], first: number, at: number, starts: { at: number, index: number, seconds: number }[], played: number, rate: number, scratching: boolean, sounding: boolean, paused: boolean, lost?: boolean }} Tape */

const FADE = 0.012 // so stopping and starting never click
const HEARD = { above: 2000, samples: 32768, least: 2048 } // how loud it is: above so many hertz, and over so many samples

/**
 * @param {import('../../../../src/players/player.js').Listener} listener
 * @param {{
 *   createFeeder: () => any,
 *   localFetch: (url: string, init?: any) => Promise<any>,
 *   reelUrl: string,
 *   doc?: { hidden?: boolean, addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null
 * }} host
 */
export function localDirectPlayer({ changed, trouble }, {
  createFeeder,
  localFetch,
  reelUrl,
  doc = typeof document === 'undefined' ? null : document
} = /** @type {any} */ ({})) {
  if (typeof createFeeder !== 'function') throw new Error('createFeeder is required')
  if (typeof localFetch !== 'function') throw new Error('localFetch is required')
  if (typeof reelUrl !== 'string' || !reelUrl) throw new Error('reelUrl is required')
  const feeder = createFeeder()
  const ask = (/** @type {import('../../../../src/players/feeder.js').Ask} */ what, /** @type {Transferable[]} */ ...give) => feeder.postMessage(what, give)
  /** @type {Float32Array<ArrayBuffer> | null} */
  let samples = null
  /** @type {{ context: AudioContext, node: AudioWorkletNode, gain: GainNode, loud: GainNode, filter: BiquadFilterNode | null, meter: AnalyserNode | null, connected: boolean, connectedAt: number } | null} */
  let out = null
  let level = 0.8
  const loudness = () => level ** 3 // the ear hears ratios, not amounts
  let session = 0
  let disposed = false
  /** @type {Tape | null} */
  let tape = null
  /** Where the track that sounds starts on the tape, and which one it is. @param {Tape} t */
  const current = (t) => t.starts.findLast((s) => s.at <= t.played) ?? { at: 0, index: t.first, seconds: t.tracks[t.first].seconds }
  const tell = () => {
    const track = tape && tape.tracks[current(tape).index]
    const playing = Boolean(tape?.sounding && !tape.paused)
    changed({ playing, albumId: tape?.albumId ?? null, trackId: track?.id ?? null })
    // Local playback never publishes to navigator.mediaSession or Windows SMTC.
  }

  function restMeter() {
    if (!out?.connected || !out.filter) return
    try { out.loud.disconnect(out.filter) } catch { /* already disconnected */ }
    out.connected = false
  }

  function wakeMeter() {
    if (!out || doc?.hidden || tape?.paused || out.context.state === 'closed') return
    if (!out.filter || !out.meter) {
      out.filter = new BiquadFilterNode(out.context, { type: 'highpass', frequency: HEARD.above })
      out.meter = new AnalyserNode(out.context, { fftSize: HEARD.samples })
      out.filter.connect(out.meter)
    }
    if (!out.connected) {
      out.loud.connect(out.filter)
      out.connected = true
      out.connectedAt = out.context.currentTime
    }
  }

  const onVisibility = () => {
    if (doc?.hidden) restMeter()
    else wakeMeter()
  }
  doc?.addEventListener?.('visibilitychange', onVisibility)

  /** An output that runs at the music's own rate, so nothing is resampled here. @param {number} rate */
  async function outputAt(rate) {
    restMeter()
    await out?.context.close()
    if (disposed) return
    const context = new AudioContext({ sampleRate: rate, latencyHint: 'interactive' })
    await context.audioWorklet.addModule(reelUrl)
    if (disposed) {
      await context.close().catch(() => {})
      return
    }
    const node = new AudioWorkletNode(context, 'reel', { numberOfInputs: 0, outputChannelCount: [2] })
    const gain = new GainNode(context, { gain: 0 })
    const loud = new GainNode(context, { gain: loudness() })
    node.connect(gain).connect(loud).connect(context.destination)
    node.port.onmessage = ({ data }) => {
      if (data.session !== session || !tape) return
      const before = current(tape).index
      tape.played = data.played
      // Guard late reel reports after pause() so a paused disc never jumps back into a scratch hand.
      if (!tape.paused) Object.assign(tape, { rate: data.rate, scratching: data.scratching })
      const sounding = !data.done && !data.starved
      if (data.done) tape = null
      if (!tape || sounding !== tape.sounding || current(tape).index !== before) {
        if (tape) tape.sounding = sounding
        tell()
      }
    }
    out = { context, node, gain, loud, filter: null, meter: null, connected: false, connectedAt: 0 }
    wakeMeter()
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

  feeder.addEventListener('message', async (/** @type {MessageEvent<import('../../../../src/players/feeder.js').Told>} */ { data }) => {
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
      wakeMeter()
      void fade(1)
    }
    if (data.broken) trouble(data.broken, tape.tracks[data.index ?? 0].title, tape.tracks[data.index ?? 0].codec)
    if (data.waits) trouble('away_wait', tape.tracks[current(tape).index].title)
    if (data.lost) {
      release()
      Object.assign(tape, { lost: true, paused: true })
      restMeter()
      tell()
    }
    if (data.over) {
      tape = null
      restMeter()
      tell()
    }
  })

  /** @param {string} albumId @param {Track[]} tracks @param {number} first @param {number} [at] @param {boolean} [paused] */
  async function run(albumId, tracks, first, at = 0, paused = false) {
    if (disposed) return
    const mine = ++session
    ask({ quit: true })
    held = false
    tape = { albumId, tracks, first, at, starts: [], played: 0, rate: 1, scratching: false, sounding: tape?.albumId === albumId && tape.sounding && !tape.paused, paused }
    tell()
    await fade(0)
    if (mine === session && !disposed) {
      ask({ run: mine, tracks: tracks.map(({ id, from, to }) => ({ id, from, to })), first, at, ahead: 12 })
    }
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
    /** @param {number} deltaSeconds @param {number} atMilliseconds */
    turn(deltaSeconds, atMilliseconds) {
      if (held && Number.isFinite(deltaSeconds) && Number.isFinite(atMilliseconds)) out?.node.port.postMessage({ session, deltaSeconds, atMilliseconds })
    },
    release,
    /** @param {string} albumId @param {string} [trackId] */
    async play(albumId, trackId) {
      if (disposed) return
      const res = await localFetch(`/api/tracks/${albumId}`)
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
      wakeMeter()
      void fade(1)
      tell()
    },
    /** @param {number} by */
    async skip(by) {
      if (!tape || !out) return
      const { albumId, tracks, played } = tape
      const now = current(tape)
      const restart = by < 0 && played - now.at > 3 * out.context.sampleRate
      const next = Math.max(0, restart ? now.index : now.index + by)
      if (next < tracks.length) void run(albumId, tracks, next)
    },
    /** @param {number} to */
    volume(to) {
      level = Math.max(0, Math.min(1, Number(to) || 0))
      if (out) out.loud.gain.setTargetAtTime(loudness(), out.context.currentTime, 0.02)
    },
    position,
    /** @param {number} at */
    async seek(at) {
      if (tape) void run(tape.albumId, tape.tracks, current(tape).index, Math.max(0, at), tape.paused)
    },
    loudness() {
      if (!out || doc?.hidden) return null
      wakeMeter()
      if (!out.connected || !out.meter) return null
      samples ??= new Float32Array(HEARD.samples)
      const filled = Math.min(samples.length, Math.floor((out.context.currentTime - out.connectedAt) * out.context.sampleRate))
      if (filled < HEARD.least) return null
      out.meter.getFloatTimeDomainData(samples)
      let sum = 0
      for (let i = samples.length - filled; i < samples.length; i++) sum += samples[i] * samples[i]
      return 10 * Math.log10(sum / filled + 1e-12)
    },
    output: () => out,
    async stop() {
      if (disposed || (!tape && !held)) return
      const heldNow = held
      held = false
      if (heldNow) out?.node.port.postMessage({ session, release: true, still: true })
      const mine = ++session
      ask({ quit: true })
      tape = null
      restMeter()
      tell()
      await fade(0)
      if (mine === session && !tape && out?.context.state === 'running') await out.context.suspend().catch(() => {})
    },
    async dispose() {
      if (disposed) return
      disposed = true
      doc?.removeEventListener?.('visibilitychange', onVisibility)
      restMeter()
      const heldNow = held
      held = false
      if (heldNow) out?.node.port.postMessage({ session, release: true, still: true })
      session++
      tape = null
      const context = out?.context
      out = null
      feeder.terminate?.()
      if (context && context.state !== 'closed') await context.close().catch(() => {})
    }
  }
}
