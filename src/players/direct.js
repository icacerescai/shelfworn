// The page makes the sound itself: a worker reads and decodes the album, the reel plays it, and here
// is what is known about it: what sounds, where it is, how loud.

import { createEar } from './ear.js'
import { levelsOf } from './even.js'

/** @typedef {{ id: string, title: string, seconds: number, codec?: string, trouble?: string | null, from?: number, to?: number, gain?: import('./even.js').Gain }} Track `trouble`: why it cannot sound */
/** @typedef {Track & { albumId: string }} Song a track, and the disc it is of: a line of them may go from disc to disc */
/**
 * Track starts and the needle are signed frame numbers relative to the selected song.
 * `at` is the requested time in seconds, while the first seek is still in flight.
 * `hz`: frames in a second of the tape, once it has any.
 * `lost`: its disk went and nothing more will come, so to go on it has to be read again.
 * @typedef {{ tracks: Song[], first: number, at: number, starts: { at: number, index: number, seconds: number }[], played: number, hz: number, rate: number, scratching: boolean, sounding: boolean, paused: boolean, lost?: boolean }} Tape
 */

const FADE = 0.012 // so stopping and starting never click
const HEARD = { above: 2000, samples: 32768, least: 2048 } // how loud it is: above so many hertz, and over so many samples

/** @param {import('./player.js').Listener} listener @param {import('./player.js').Where & { doc?: { hidden?: boolean, addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null }} [where] @returns {import('./player.js').Player & { output: () => { context: AudioContext, node: AudioNode, loud: GainNode } | null }} */
export function directPlayer({ changed, trouble }, { far = false, doc = typeof document === 'undefined' ? null : document } = {}) {
  /** Each order to play leaves the ones before behind. */
  let turn = 0
  const feeder = new Worker('/src/players/feeder.js', { type: 'module' })
  const ask = (/** @type {import('./feeder.js').Ask} */ what, /** @type {Transferable[]} */ ...give) => feeder.postMessage(what, give)
  /** @type {Float32Array<ArrayBuffer> | null} */
  let samples = null
  /** @type {{ context: AudioContext, node: AudioWorkletNode, gain: GainNode, loud: GainNode, filter: BiquadFilterNode | null, meter: AnalyserNode | null, connected: boolean, connectedAt: number } | null} */
  let out = null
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
    changed({ playing, albumId: track?.albumId ?? null, trackId: track?.id ?? null })
    // The remote player has its own headset integration. On PC publish each
    // transition directly, including a previous title reached while reversing.
    if (!far && navigator.mediaSession) {
      navigator.mediaSession.metadata = track ? new MediaMetadata({ title: track.title }) : null
      navigator.mediaSession.playbackState = playing ? 'playing' : tape ? 'paused' : 'none'
    }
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
  doc?.addEventListener?.('visibilitychange', () => {
    if (doc.hidden) restMeter()
    else wakeMeter()
  })

  /** The output that is being opened: one at a time, or two would close the same one. @type {Promise<void>} */
  let opening = Promise.resolve()
  /** @param {number} rate @param {number} run what it is for: once another is asked for, it does not begin */
  function outputFor(rate, run) {
    const opened = opening.then(() => (run === session && out?.context.sampleRate !== rate ? outputAt(rate) : undefined))
    opening = opened.catch(() => {})
    return opened
  }

  /** An output that runs at the music's own rate, so nothing is resampled here. @param {number} rate */
  async function outputAt(rate) {
    restMeter()
    const before = out
    // There is none until the next is ready, and the worker must not begin on one that is closing.
    out = null
    ask({ reel: null })
    await before?.context.close()
    const context = new AudioContext({ sampleRate: rate, latencyHint: 'interactive' })
    // Its device went or its renderer failed: the browser stops it and nothing starts it again. It is left paused,
    // not started anew: what was in somebody's headphones must not come out of the speakers by itself.
    Object.assign(context, {
      onerror() {
        if (out?.context !== context || !tape || tape.paused) return
        void pause()
        trouble('sound_lost')
      }
    })
    await context.audioWorklet.addModule('/src/players/reel.js')
    const node = new AudioWorkletNode(context, 'reel', { numberOfInputs: 0, outputChannelCount: [2] })
    const gain = new GainNode(context, { gain: 0 })
    const loud = new GainNode(context, { gain: loudness() })
    node.connect(gain).connect(loud).connect(context.destination)
    node.port.onmessage = ({ data }) => {
      if (data.session !== session || !tape) return
      const before = current(tape).index
      tape.played = data.played
      // Once paused, how the disc moves is what pause() leaves it at. A report the reel sent before it heard of that
      // can be read after, and the disc would be in a hand, going backwards, until the next one.
      if (!tape.paused) Object.assign(tape, { rate: data.rate, scratching: data.scratching })
      const sounding = !data.done && !data.starved
      if (data.done) tape = null
      if (!tape || sounding !== tape.sounding || current(tape).index !== before) {
        if (tape) tape.sounding = sounding
        tell()
      }
    }
    out = { context, node, gain, loud, filter: null, meter: null, connected: false, connectedAt: 0 }
    // Paused while it opened: a new one runs by itself, and the music would go on unheard.
    if (tape?.paused) void context.suspend()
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

  feeder.addEventListener('message', async (/** @type {MessageEvent<import('./feeder.js').Told>} */ { data }) => {
    if (data.session !== session || !tape) return
    if (data.rate) return outputFor(data.rate, data.session)
    if (data.redo) void run(tape.tracks, current(tape).index, position()?.at, tape.paused)
    if (data.start) {
      const before = current(tape).index
      tape.starts.push(data.start)
      tape.starts.sort((a, b) => a.at - b.at)
      if (current(tape).index !== before) tell()
    }
    if (data.begin !== undefined) {
      Object.assign(tape, { starts: [], played: data.begin, hz: out?.context.sampleRate ?? 0, scratching: false, rate: 1 })
      held = false
      if (tape.paused) return
      await out?.context.resume()
      if (data.session === session && !tape?.paused) void fade(1)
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

  /** Whether songs are made as loud as each other. */
  let evened = true
  /** What the worker needs of each, and how loud it is to make it. @param {Song[]} tracks @param {number} now where the music is in them */
  const wanted = (tracks, now) => {
    const level = levelsOf(tracks, now)
    return tracks.map((song) => ({ id: song.id, from: song.from, to: song.to, level: evened ? level(song) : 1 }))
  }

  /** @param {Song[]} tracks @param {number} first @param {number} [at] seconds into the first @param {boolean} [paused] */
  async function run(tracks, first, at = 0, paused = false) {
    const mine = ++session
    ask({ quit: true })
    // Within one album the disc keeps turning over the jump.
    held = false
    const goesOn = Boolean(tape && tape.tracks[current(tape).index].albumId === tracks[first].albumId && tape.sounding && !tape.paused)
    tape = { tracks, first, at, starts: [], played: 0, hz: 0, rate: 1, scratching: false, sounding: goesOn, paused }
    tell()
    await fade(0)
    if (mine === session) ask({ run: mine, tracks: wanted(tracks, first), first, at, ahead: far ? 30 : 12 })
  }

  /** A disc's songs, or null when they cannot be asked for. @param {string} albumId @returns {Promise<Song[] | null>} */
  async function songs(albumId) {
    const res = await fetch(`/api/tracks/${albumId}`)
    if (!res.ok) return null
    return (await res.json()).map((/** @type {Track} */ t) => ({ ...t, albumId }))
  }

  function position() {
    if (!tape) return null
    const now = current(tape)
    const began = tape.starts.length > 0
    return {
      at: began ? (tape.played - now.at) / tape.hz : tape.at,
      of: now.seconds, rate: tape.paused ? 0 : tape.rate, scratching: tape.scratching,
      tapeAt: began ? tape.played / tape.hz : tape.at, session
    }
  }

  let held = false
  function release(still = false, /** @type {number} */ rate = NaN) {
    if (held) out?.node.port.postMessage({ session, release: true, still, rate })
    held = false
  }

  async function pause() {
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
    songs,
    async play(albumId, trackId, order, at) {
      const mine = ++turn
      const all = await songs(albumId)
      if (!all) return trouble('no_tracks')
      const tracks = all.filter((t) => !t.trouble)
      const asked = all.find((t) => t.id === trackId)
      const not = asked?.trouble ? asked : tracks.length ? null : all[0]
      if (not?.trouble) return trouble(not.trouble, not.title, not.codec)
      if (!all.length) return trouble('no_tracks')
      const index = tracks.findIndex((t) => t.id === trackId)
      const line = order ? await order(tracks, tracks[index] ?? null) : { songs: tracks, index: Math.max(0, index) }
      if (mine === turn) void run(line.songs, line.index, line.songs[line.index]?.id === trackId ? at : 0)
    },
    line: () => tape && { songs: tape.tracks, index: current(tape).index },
    follow(line, index) {
      if (!tape) return
      const now = current(tape).index
      if (tape.tracks[now].id !== line[index]?.id) return
      // What is behind stays as it was: the worker goes on, and only what comes is another.
      if (!tape.lost && index === now && line.slice(0, now).every((song, i) => song.id === tape?.tracks[i].id)) {
        tape.tracks = line
        ask({ session, follow: wanted(line, now), after: now })
      } else void run(line, index, position()?.at, tape.paused)
    },
    pause,
    async resume() {
      if (!tape?.paused) return
      if (tape.lost) return run(tape.tracks, current(tape).index, position()?.at)
      tape.paused = false
      await out?.context.resume()
      wakeMeter()
      void fade(1)
      tell()
    },
    async skip(by) {
      if (!tape) return
      const { tracks, played } = tape
      const now = current(tape)
      // Back goes to the start of this track first, as on any player.
      const restart = by < 0 && played - now.at > 3 * tape.hz
      const next = Math.max(0, restart ? now.index : now.index + by)
      if (next < tracks.length) void run(tracks, next)
    },
    even(on) {
      if (on === evened) return
      evened = on
      // What is decoded ahead was made the other way: it is read again, from where the music is.
      if (tape && !tape.lost && tape.tracks.some((song) => song.gain)) void run(tape.tracks, current(tape).index, position()?.at, tape.paused)
    },
    volume(to) {
      level = to
      if (out) out.loud.gain.setTargetAtTime(loudness(), out.context.currentTime, 0.02)
    },
    position,
    async seek(at) {
      if (tape) void run(tape.tracks, current(tape).index, at, tape.paused)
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
    ear: (n) => out && createEar(out.context, out.gain, n),
    output: () => out
  }
}
