// The way out to LRCLIB (lrclib.net), a free and open lyrics database: one question at a time, at the pace
// it asks for, saying who asks. Only an artist, a title, an album and how long the track is ever leave this PC.
// Like online.mjs, and only used when the person turned the internet option on.
import { AGENT, Away, upTo, waitUnless } from './online.mjs'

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
 * @param {{ get?: typeof fetch, wait?: (ms: number) => Promise<void> }} [how]
 * @returns {Source}
 */
export function createLrclib({ get = fetch, wait = (ms) => new Promise((resolve) => void setTimeout(resolve, ms).unref()) } = {}) {
  let last = -Infinity
  let line = Promise.resolve()
  /** @param {Track} t @param {AbortSignal} [signal] @returns {Promise<Words | null>} */
  async function one(t, signal) {
    if (signal?.aborted) return null
    const query = new URLSearchParams({ track_name: t.title.slice(0, 300), artist_name: t.artist.slice(0, 300), ...(t.album ? { album_name: t.album.slice(0, 300) } : {}), duration: String(Math.round(t.seconds)) })
    for (let tries = 1; ; tries++) {
      await waitUnless(wait, Math.max(0, last + PACE - performance.now()), signal)
      const combined = signal ? AbortSignal.any([AbortSignal.timeout(PATIENCE), signal]) : AbortSignal.timeout(PATIENCE)
      const res = await get(`https://lrclib.net/api/get?${query}`, { headers: { 'user-agent': AGENT, accept: 'application/json' }, redirect: 'manual', signal: combined }).catch((error) => {
        throw new Away(String(error))
      })
      last = performance.now()
      if (signal?.aborted) {
        await res.body?.cancel()
        return null
      }
      if (res.status === 429 || res.status >= 500) {
        await res.body?.cancel()
        if (tries > BUSY) throw new Away(`${res.status}`)
        // Their Retry-After, and a little more so that nobody asks in step with others.
        await waitUnless(wait, Math.min(60, Number(res.headers.get('retry-after')) || 2) * 1000 * (1 + Math.random() * 0.3) * 1.6 ** (tries - 1), signal)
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
      try { said = JSON.parse(String(bytes)) } catch (error) { throw new Away(String(error)) }
      if (!said || said.instrumental === true) return null
      const text = (/** @type {unknown} */ s) => (typeof s === 'string' && s.trim() ? s : null)
      const words = { synced: text(said.syncedLyrics), plain: text(said.plainLyrics) }
      return words.synced || words.plain ? words : null
    }
  }
  return (t, signal) => {
    if (signal?.aborted) return Promise.resolve(null)
    const mine = line.then(() => (signal?.aborted ? null : one(t, signal)))
    line = mine.then(() => {}, () => {}) // the next one goes after this one, whatever came of it
    return mine
  }
}
