// Whose turn it is among all that is still to be looked up, and what has to wait. Pure: node --test checks it.

/** @typedef {import('./online.mjs').Service} Service */
/** `names`: which disc it is; `art`: what is printed on the disc; `lyrics`: the words of all its songs. @typedef {'names' | 'cover' | 'art' | 'lyrics'} Kind */
/** What a disc still lacks and can be asked for now. @typedef {{ id: string, kinds: Kind[] }} Owed */
/** @typedef {{ id: string, kind: Kind }} Job */

/** Who has to answer for each, and its place in the queue. @type {Record<Kind, { asks: Service[], place: number }>} */
const KINDS = {
  names: { asks: ['musicbrainz'], place: 0 },
  cover: { asks: ['archive'], place: 0 },
  art: { asks: ['musicbrainz', 'archive'], place: 1 },
  lyrics: { asks: ['lrclib'], place: 2 }
}
/** What goes on at the same time: each service has its own pace, so while one brings a picture another is asked. @type {Kind[][]} */
export const SIDE_BY_SIDE = [['names', 'cover', 'art'], ['names', 'cover', 'art'], ['lyrics']]

const growing = (/** @type {number} */ first, /** @type {number} */ longest, /** @type {number} */ times) => Math.min(longest, first * 2 ** (times - 1))
/** Milliseconds one that failed is left alone, a service nobody could reach, and one that asked for it. */
const LATER = (/** @type {number} */ times) => growing(30000, 30 * 60000, times)
const REST = { away: (/** @type {number} */ times) => growing(5000, 60000, times), busy: (/** @type {number} */ times) => growing(30000, 5 * 60000, times) }
const FRONT = 64 // discs somebody can be looking at
const REFUSED = 30000 // milliseconds a service that said no is taken to be busy

/** @param {() => number} [now] milliseconds */
export function createTurns(now = Date.now) {
  /** What failed, by its job. @type {Map<string, { times: number, until: number }>} */
  const failed = new Map()
  /** The services that do not answer to anything. @type {Map<Service, { why: 'away' | 'busy', times: number, until: number }>} */
  const resting = new Map()
  /** Until when each one is taken to be busy, by the last time it said no. @type {Map<Service, number>} */
  const refusing = new Map()
  /** The discs on screen, or playing, from the first. @type {Map<string, number>} */
  let front = new Map()
  const keyOf = (/** @type {Job} */ { id, kind }) => `${kind} ${id}`
  const jobsOf = (/** @type {Owed[]} */ owed) => owed.flatMap(({ id, kinds }) => kinds.map((kind) => ({ id, kind })))
  /** When it can be asked for. @param {Job} job */
  const from = (job) => Math.max(failed.get(keyOf(job))?.until ?? 0, ...KINDS[job.kind].asks.map((s) => resting.get(s)?.until ?? 0))

  return {
    /**
     * The next one among these kinds: what somebody is looking at, then what has not failed, then by kind, and then in the order given.
     * @param {Owed[]} owed @param {Kind[]} kinds @param {(job: Job) => boolean} busy @returns {Job | null}
     */
    next(owed, kinds, busy) {
      /** @type {Job | null} */
      let best = null
      let least = [Infinity]
      const at = now()
      for (const job of jobsOf(owed)) {
        if (!kinds.includes(job.kind) || from(job) > at || busy(job)) continue
        const rank = [front.get(job.id) ?? FRONT, failed.get(keyOf(job))?.times ?? 0, KINDS[job.kind].place]
        const i = rank.findIndex((n, k) => n !== least[k])
        if (i < 0 || rank[i] > least[i]) continue
        ;[best, least] = [job, rank]
      }
      return best
    },
    /** Milliseconds until one of them can be asked for again. @param {Owed[]} owed @param {(job: Job) => boolean} busy */
    soonest: (owed, busy) => Math.max(0, Math.min(Infinity, ...jobsOf(owed).filter((job) => !busy(job)).map(from)) - now()),
    /** It ended well: its services answer. @param {Job} job */
    came(job) {
      failed.delete(keyOf(job))
      for (const service of KINDS[job.kind].asks) resting.delete(service)
    },
    /** It did not come. Only when it is the whole service that fails do the others wait too. @param {Job} job @param {{ service?: Service, why?: 'away' | 'busy', after?: number }} [error] */
    lost(job, { service, why, after = 0 } = {}) {
      const times = (failed.get(keyOf(job))?.times ?? 0) + 1
      if (!service || !why) return void failed.set(keyOf(job), { times, until: now() + Math.max(after, LATER(times)) })
      const again = (resting.get(service)?.times ?? 0) + 1
      const until = now() + Math.max(after, REST[why](again))
      resting.set(service, { why, times: again, until })
      failed.set(keyOf(job), { times, until })
    },
    /** It said no to one question, which is asked again. @param {Service} service */
    refused: (service) => void refusing.set(service, now() + REFUSED),
    /** There is a connection again, or somebody asks for it: nothing waits any more. */
    again() {
      resting.clear()
      for (const one of failed.values()) one.until = 0
    },
    /** The discs somebody is looking at, the first ones first. @param {string[]} ids @returns {boolean} whether it changes anything */
    look(ids) {
      const some = ids.slice(0, FRONT)
      if (some.length === front.size && some.every((id, i) => front.get(id) === i)) return false
      front = new Map(some.map((id, i) => [id, i]))
      return true
    },
    /** One more that somebody looks at. @param {string} id */
    glance: (id) => void (front.has(id) || front.size >= FRONT || front.set(id, front.size)),
    /**
     * How it goes: `waiting`, nobody can be reached for any of it; `busy`, MusicBrainz says no to what it is asked for; `later`, all of it was asked for, failed, and is left for a while.
     * @param {Owed[]} owed @returns {'going' | 'waiting' | 'busy' | 'later'}
     */
    state(owed) {
      const jobs = jobsOf(owed)
      if (!jobs.length) return 'going'
      if (jobs.every(({ kind }) => KINDS[kind].asks.some((s) => resting.get(s)?.why === 'away'))) return 'waiting'
      const rest = resting.get('musicbrainz')
      const busy = Math.max(refusing.get('musicbrainz') ?? 0, rest?.why === 'busy' ? rest.until : 0) > now()
      if (busy && jobs.some(({ kind }) => KINDS[kind].asks.includes('musicbrainz'))) return 'busy'
      return jobs.every((job) => failed.has(keyOf(job))) ? 'later' : 'going'
    }
  }
}
