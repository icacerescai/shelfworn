// The way out to LRCLIB (lrclib.net), a free and open lyrics database: one question at a time, at the pace
// it asks for, saying who asks. Only an artist, a title, an album and how long the track is ever leave this PC.
// Like online.mjs, and only used when the person turned the internet option on.
import { AGENT, Away, createLine, createRests, HELD, lost, restOf, upTo, waitUnless } from './online.mjs'

const HOST = 'lrclib.net'
const PACE = 700 // between questions: its docs ask for a pause of 200 to 500 ms and allow about 90 a minute to a client that says who it is; this is under 85
const MOST = 2 << 20 // bytes of an answer
const PATIENCE = 30000
const BUSY = 4 // times it is asked again when they say they are busy
const SHORTEST = 1
const LONGEST = 3600 // seconds: what it takes

/** What is asked about one track. @typedef {{ artist: string, title: string, album: string, seconds: number }} Track */
/** What it has: the words with their times ("[01:02.30] a line"), the words alone, or neither. @typedef {{ synced: string | null, plain: string | null }} Words */
/** What asks LRCLIB: null, it has nothing for the track; or else {@link Away} is thrown, and it is asked again later. @typedef {(track: Track, signal?: AbortSignal) => Promise<Words | null>} Source */

/** Whether a track can be asked about at all: with a title, an artist and a length it takes. @param {Track} t */
export const askable = (t) => Boolean(t.title && t.artist && Math.round(t.seconds) >= SHORTEST && Math.round(t.seconds) <= LONGEST)

/**
 * @param {{ get?: typeof fetch, wait?: (ms: number) => Promise<void>, now?: () => number }} [how]
 * @returns {Source}
 */
export function createLrclib({ get = fetch, wait = (ms) => new Promise((resolve) => void setTimeout(resolve, ms).unref()), now = Date.now } = {}) {
  let last = -Infinity
  const line = createLine()
  const rests = createRests(now)
  /** @param {Track} t @param {AbortSignal} [signal] @returns {Promise<Words | null>} */
  async function one(t, signal) {
    if (signal?.aborted) return null
    const query = new URLSearchParams({ track_name: t.title.slice(0, 300), artist_name: t.artist.slice(0, 300), ...(t.album ? { album_name: t.album.slice(0, 300) } : {}), duration: String(Math.round(t.seconds)) })
    for (let tries = 1; ; tries++) {
      const left = rests.left(HOST)
      if (left > HELD) throw new Away(`${HOST} is left alone`, { service: 'lrclib', why: 'busy', after: left })
      await waitUnless(wait, Math.max(left, last + PACE - performance.now(), 0), signal)
      rests.end(HOST)
      const combined = signal ? AbortSignal.any([AbortSignal.timeout(PATIENCE), signal]) : AbortSignal.timeout(PATIENCE)
      const res = await get(`https://${HOST}/api/get?${query}`, { headers: { 'user-agent': AGENT, accept: 'application/json' }, redirect: 'manual', signal: combined }).catch((error) => {
        throw lost(error, 'lrclib')
      })
      last = performance.now()
      if (signal?.aborted) {
        await res.body?.cancel()
        return null
      }
      if (res.status === 429 || res.status >= 500) {
        await res.body?.cancel()
        const busy = res.status === 429 || res.status === 503
        const rest = restOf(res, tries, now())
        rests.begin(HOST, rest)
        if (rest > HELD || tries > (busy ? BUSY : 1)) throw new Away(`${res.status}`, { ...(busy ? { service: 'lrclib', why: 'busy' } : {}), after: rest })
        await waitUnless(wait, rest, signal)
        rests.end(HOST)
        continue
      }
      if (res.status === 404 || res.status === 400) {
        await res.body?.cancel()
        return null
      }
      if (!res.ok) {
        await res.body?.cancel()
        throw new Away(`${res.status}`) // a move or something else it does not do: nothing is learnt
      }
      const bytes = await upTo(res, MOST)
      if (!bytes) return null
      /** @type {any} */
      let said
      try { said = JSON.parse(String(bytes)) } catch (error) { throw lost(error) }
      if (!said || said.instrumental === true) return null
      const text = (/** @type {unknown} */ s) => (typeof s === 'string' && s.trim() ? s : null)
      const words = { synced: text(said.syncedLyrics), plain: text(said.plainLyrics) }
      return words.synced || words.plain ? words : null
    }
  }
  return (t, signal) => {
    if (signal?.aborted) return Promise.resolve(null)
    return line(async () => (signal?.aborted ? null : one(t, signal)))
  }
}
