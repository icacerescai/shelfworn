// A worker: reads the album's files a piece at a time, decodes them ahead and hands them to the reel
// as one tape. Away from the page's own thread, so the music goes on when the picture does not.
import { openSound } from '../sounds/open.js'
import { blocks, convert, lengthOf } from './decode.js'
import { capacity, CHUNK, HISTORY } from './window.js'

/**
 * What the page asks for, and what it is told. `rate`: an output at this rate is needed, and comes
 * back as `reel`, which is null while there is none; `ahead`: seconds kept decoded; `start`: a track's first sample is on the tape; `over`: nothing could be played.
 * @typedef {{ id: string, from?: number, to?: number }} Wanted a track; `from` and `to` are its part of a file that has more
 * `follow`: the line of the run is another past the track `after`; `repeat`: what comes round again is another. To either,
 * `redo`: what is past the track that sounds was read already, so it has to start again.
 * @typedef {import('../shuffle.js').Repeat} Repeat
 * @typedef {{ run: number, tracks: Wanted[], first: number, at: number, ahead: number, repeat: Repeat } | { session: number, follow: Wanted[], after: number } | { session: number, repeat: Repeat } | { quit: true } | { reel: MessagePort, rate: number } | { reel: null }} Ask
 * `waits`: the disk went, and it will go on if it comes back soon; `lost`: it did not.
 * @typedef {{ session: number, rate?: number, begin?: number, start?: { at: number, index: number, seconds: number }, broken?: string, index?: number, waits?: true, lost?: true, over?: true, redo?: true }} Told
 */

const PIECE = 1 << 17 // bytes asked for at a time
const PATIENCE = 15 // times a piece is asked for again when the connection fails, a minute and a half in all
const CUT = 4 // times it is when it comes cut short: a damaged disk does that always
const DISK = 60000 // how long a disk that went is waited for: later, music that starts by itself is a fright

let session = 0
let ahead = 12
/** @type {{ port: MessagePort, rate: number } | null} */
let reel = null
let played = 0
/** @type {Repeat} */
let repeat = 'off'
let scratched = false
/** Woken each time something arrives. @type {Set<() => void>} */
const waiting = new Set()
const beat = () => /** @type {Promise<void>} */ (new Promise((resolve) => waiting.add(resolve)))
const wake = () => {
  for (const w of waiting) w()
  waiting.clear()
}
const tell = (/** @type {Told} */ told) => postMessage(told)

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** What the server said was wrong. @param {Uint8Array} body @returns {string} */
const wrong = (body) => {
  try {
    return JSON.parse(new TextDecoder().decode(body)).error
  } catch {
    return 'unreadable'
  }
}

/**
 * Asks until somebody answers: a telephone loses its connection in a lift, and an external disk its
 * cable, and that is no reason to leave a track.
 * @param {string} url @param {RequestInit} how
 */
async function ask(url, how) {
  const mine = session
  let gone = 0
  for (let [tries, cut] = [0, 0]; ; tries++) {
    const res = await fetch(url, how).catch(() => null)
    const body = await res?.arrayBuffer().then((b) => new Uint8Array(b), () => null)
    if (mine !== session) throw new Error('unreadable')
    if (res && res.status < 502 && body) {
      if (res.status < 400 || res.status === 416) return { status: res.status, headers: res.headers, body }
      const error = wrong(body)
      if (error !== 'away') throw new Error(error)
      if (!gone) tell({ session: mine, waits: true })
      gone ||= performance.now()
      if (performance.now() - gone > DISK) throw new Error('away')
      tries = cut = 0
      await wait(1000)
      continue
    }
    if (tries >= PATIENCE || (res && ++cut > CUT)) throw new Error('unreadable')
    await wait(Math.min(8000, 250 * 2 ** tries))
  }
}

/** A track's file, read a piece at a time; what came first is kept. @param {string} id @returns {Promise<import('../sounds/bytes.js').Bytes>} */
async function openFile(id) {
  let total = Infinity
  const read = async (/** @type {number} */ from, size = PIECE) => {
    const { status, headers, body } = await ask(`/api/audio/${id}`, { headers: { range: `bytes=${from}-${from + size - 1}` } })
    if (status === 416) return new Uint8Array(0)
    total = Number(headers.get('content-range')?.split('/')[1])
    return body
  }
  const head = await read(0)
  if (!head.length) throw new Error('empty_file')
  return { total, read: async (from, size = PIECE) => (from < head.length ? head.slice(from, from + size) : read(from, size)) }
}

/** Changes what is past a track of the run of now, or says that it is too late for that. @type {((line: Wanted[], after: number) => void) | null} */
let change = null
/** The same for a change of repeat: says so when it is too late for it. @type {(() => void) | null} */
let again = null

/** @typedef {{ index: number, at: number, end: number, first: number, last: number, rate: number }} Span
 * at/end are on the reel. first/last are in the original file, excluding cue neighbours. */

/** @param {Wanted[]} tracks @param {number} first @param {number} at @param {number} mine @param {Set<number>} [bad] the tracks that could not be read */
async function run(tracks, first, at, mine, bad = new Set()) {
  const active = () => mine === session
  // Keep only nearby file readers, including their packet indexes and cached headers.
  /** @type {Map<number, import('../sounds/bytes.js').Sound>} */
  const cache = new Map()
  async function source(/** @type {number} */ i) {
    let sound = cache.get(i)
    if (!sound) {
      sound = await openSound(await openFile(tracks[i].id))
      if (cache.size === 3) cache.delete(/** @type {number} */ (cache.keys().next().value))
    }
    cache.delete(i)
    cache.set(i, sound)
    return sound
  }

  // Discover neighbours only as the window reaches them. A skipped file has no length.
  let hz = 0
  /** The furthest track that was looked at: past it, the line can still be another. */
  let looked = first
  /** Where on the tape the last track that was looked for, going on, was to begin. */
  let reached = 0
  /** What is past the track that sounds was looked for. */
  const taken = () => reached > (spans.findLast((s) => s.at <= played)?.at ?? 0)
  /** The track next to this one on the tape. One that cannot be read is not repeated. @param {number} from @param {1 | -1} direction */
  const step = (from, direction) => {
    if (repeat === 'song' && !bad.has(from)) return from
    return repeat === 'disc' ? (from + direction + tracks.length) % tracks.length : from + direction
  }
  /** @param {number} index @param {number} boundary @param {1 | -1} direction */
  async function neighbour(index, boundary, direction) {
    if (direction === 1) reached = Math.max(reached, boundary)
    // No more tries than there are tracks: a disc that comes round and has none to be read ends.
    for (let i = index, tries = tracks.length; active() && i >= 0 && i < tracks.length && tries > 0; i = step(i, direction), tries--) {
      if (repeat !== 'off' && bad.has(i)) continue
      looked = Math.max(looked, i)
      try {
        const sound = await source(i)
        const { rate } = sound
        const first = Math.round((tracks[i].from ?? 0) * rate)
        const last = Math.min(await lengthOf(sound, active), Math.round((tracks[i].to ?? Infinity) * rate))
        if (!(last > first)) throw new Error('empty_file')
        hz ||= rate
        const length = Math.round((last - first) * hz / rate)
        const at = direction === 1 ? boundary : boundary - length
        return { index: i, at, end: at + length, first, last, rate }
      } catch (error) {
        if (!(error instanceof Error) || error.message === 'away') throw error
        bad.add(i)
        if (active()) tell({ session: mine, broken: error.message, index: i })
      }
    }
    return null
  }

  const anchor = await neighbour(first, 0, 1)
  if (!active()) return
  if (!anchor) return tell({ session: mine, over: true })
  if (reel?.rate !== hz) {
    tell({ session: mine, rate: hz })
    while (active() && reel?.rate !== hz) await beat()
  }
  if (!active() || !reel) return
  const { port } = reel
  const size = capacity(ahead, hz)
  const chunk = CHUNK * hz
  played = Math.min(anchor.end - 1, Math.max(0, Math.round(at * hz)))
  let low = played
  let high = played
  port.postMessage({ start: mine, ahead, at: played })
  tell({ session: mine, begin: played })
  const spans = [anchor]
  /** @param {Span} span */
  const mark = (span) => tell({ session: mine, start: { at: span.at, index: span.index, seconds: (span.end - span.at) / hz } })
  mark(anchor)
  let beginning = false
  let ending = false
  change = (line, after) => {
    if (ending || looked > after || taken()) return tell({ session: mine, redo: true })
    tracks.splice(after + 1, tracks.length, ...line.slice(after + 1))
  }
  again = () => {
    if (ending || taken()) tell({ session: mine, redo: true })
  }
  /** @type {ReturnType<typeof blocks> | null} */
  let stream = null
  try {
    while (active()) {
      const left = played - low
      const right = high - played
      const needPast = !beginning && left < HISTORY * hz
      const needFuture = !ending && right < ahead * hz
      if (!needPast && !needFuture) {
        await beat()
        continue
      }
      // First make sound. Then fill the shorter side, so the first grab after a
      // seek gets some history long before the entire lookahead has been decoded.
      const waitingForRate = !scratched && spans.some((s) => s.at === high && s.rate !== hz)
      const back = needPast && (!needFuture || left < right || waitingForRate)
      const frame = back ? low - 1 : high
      let span = spans.find((s) => s.at <= frame && frame < s.end)
      if (!span) {
        const edge = back ? spans[0] : spans[spans.length - 1]
        const next = await neighbour(step(edge.index, back ? -1 : 1), back ? low : high, back ? -1 : 1)
        if (!active()) return
        if (!next) {
          if (back) beginning = true
          else {
            ending = true
            port.postMessage({ session: mine, end: true })
          }
          continue
        }
        if (back) spans.unshift(next)
        else spans.push(next)
        mark(next)
        span = next
      }
      // Preserve native, exact playback across a format change unless the user
      // has put a hand on this reel. A scratch must keep its one continuous clock.
      if (!back && span.rate !== hz && !scratched) {
        if (needPast) continue
        while (active() && !scratched && played < high) await beat()
        if (!active()) return
        if (!scratched) return run(tracks, span.index, 0, mine, bad)
      }

      const start = back ? Math.max(span.at, low - chunk) : high
      const end = back ? low : Math.min(span.end, high + chunk)
      let sound
      try {
        const file = await source(span.index)
        if (span.rate !== hz) {
          sound = await convert(file, span.first, span.last, start - span.at, end - span.at, hz, active)
        } else if (back) {
          for await (const block of blocks(file, span.first + start - span.at, span.first + end - span.at, active)) {
            sound = block
            break
          }
        } else {
          stream ??= blocks(file, span.first + high - span.at, span.last, active)
          sound = (await stream.next()).value
          if (end === span.end) {
            await stream.return()
            stream = null
          }
        }
        if (!sound || sound[0].length !== end - start) throw new Error('unreadable')
      } catch (error) {
        if (!active()) return
        if (!(error instanceof Error) || error.message === 'away') throw error
        tell({ session: mine, broken: error.message, index: span.index })
        if (back) beginning = true
        else {
          await stream?.return()
          stream = null
          span.end = high
          bad.add(span.index)
        }
        continue
      }
      if (!active()) return
      // A read that has become obsolete must never evict the needle on a reversal.
      if (back && start + size <= played) continue
      if (!back && end - size > played) {
        await stream?.return()
        stream = null
        continue
      }
      port.postMessage({ session: mine, at: start, sound }, sound.map((p) => p.buffer))
      if (back) {
        low = start
        if (high > low + size) {
          high = low + size
          ending = false
          await stream?.return()
          stream = null
        }
      } else {
        high = end
        if (low < high - size) {
          low = high - size
          beginning = false
        }
      }
    }
  } finally {
    await stream?.return()
  }
}

addEventListener('message', (/** @type {MessageEvent<Ask>} */ { data }) => {
  if ('reel' in data) {
    reel = data.reel && { port: data.reel, rate: data.rate }
    const dataPort = data.reel
    if (dataPort) dataPort.onmessage = ({ data }) => {
      if (data.session === session && reel?.port === dataPort) {
        played = data.played
        scratched ||= data.scratching
        if (data.done) session = -1
      }
      wake()
    }
  } else if ('follow' in data) {
    // Before it has anything on the tape there is nothing to change: it is asked to start again.
    if (data.session === session) change ? change(data.follow, data.after) : tell({ session, redo: true })
  } else if ('run' in data) {
    change = again = null
    repeat = data.repeat
    session = data.run
    ahead = data.ahead
    scratched = false
    void run(data.tracks, data.first, data.at, session).catch((error) => {
      if (session === data.run) {
        if (error.message === 'away') tell({ session, lost: true })
        else {
          tell({ session, broken: error.message, index: data.first })
          tell({ session, over: true })
        }
      }
    })
  } else if ('repeat' in data) {
    repeat = data.repeat
    if (data.session === session) again ? again() : tell({ session, redo: true })
  } else session = -1
  wake()
})
