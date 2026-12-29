// The way out to MusicBrainz and the Cover Art Archive: each is asked one question at a time, at the pace it asks
// for, and neither waits for the other. It says who asks. Only an artist, a title and how many tracks there are ever leave this PC.
import { readFileSync } from 'node:fs'
import { imageType } from '../images.mjs'

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
export const AGENT = `Shelfworn/${version} ( https://shelfworn.dev )`
const PACE = 1100 // at most one question a second, as MusicBrainz asks; the Cover Art Archive sets no limit, and gets the same
const MOST = 12 << 20 // bytes of an answer, be it a cover or words
const PATIENCE = 30000 // for all of an answer, not only its start
const MOVES = 5 // times an answer can be somewhere else
/** Where they send for an answer, and nowhere else. @param {URL} url */
const isTheirs = ({ protocol, host }) => protocol === 'https:' && /^(musicbrainz\.org|coverartarchive\.org|([\w-]+\.)*archive\.org)$/.test(host)
const BUSY = 6 // times it is asked again when they say they are busy
const ILL = 1 // and when what is ill is one server among the many that keep the pictures
/** What says that nobody could even be reached. The Android half says it so too. */
const NOBODY = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'ECONNREFUSED', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'])
const NON_DISC_COMMENT = /\b(?:matrix|runout|run-out|underside|data\s*side|playing\s*side|mirror\s*band|back\s*of\s*(?:disc|cd)|front\s*cover|back\s*cover|cover\s*art|booklet|sleeve|dvd|blu-?ray|bd|vinyl|lp|cassette|tape|side\s*[a-d])\b/i
const DISC_LABEL = /(?:^|[\s([\-–—.,:])(?:cd|dis[ck]|disco|medium|media|part|vol(?:ume)?\.?|book)\s*#?\s*(0*\d{1,2}|one|two|three|iii|ii|i)(?:\s*(?:of|\/)\s*\d+)?(?=$|[\s)\]\-–—.,:])/gi
const BARE_DISC = /^#?0*(\d{1,2})(?:\s*(?:of|\/)\s*\d+)?$/i
/** @type {Record<string, number>} */
const WORD_DISC = { one: 1, i: 1, two: 2, ii: 2, three: 3, iii: 3 }

/**
 * Which disc (1 or 2) a Cover Art Archive image comment names, 0 if it explicitly names another disc (3+), or null when unspecified or ambiguous.
 * @param {unknown} comment @param {string[]} [titles] @returns {0 | 1 | 2 | null}
 */
export function discNumberOf(comment, titles = []) {
  const text = typeof comment === 'string' ? comment.trim() : ''
  if (!text) return null
  /** @type {Set<number>} */
  const nums = new Set()
  for (const match of text.matchAll(DISC_LABEL)) {
    const token = match[1].toLowerCase()
    nums.add(WORD_DISC[token] ?? Number(token))
  }
  if (!nums.size) {
    const bare = BARE_DISC.exec(text)
    if (bare) nums.add(Number(bare[1]))
  }
  if (nums.size === 1) {
    const [n] = nums
    return n === 1 || n === 2 ? n : 0
  }
  if (nums.size > 1) return null
  if (titles.length >= 2) {
    const lower = text.toLowerCase()
    const [t1, t2] = [titles[0]?.trim().toLowerCase() ?? '', titles[1]?.trim().toLowerCase() ?? '']
    if (t1 && t2 && t1 !== t2) {
      if (lower === t1) return 1
      if (lower === t2) return 2
    }
  }
  return null
}

/**
 * Picks Cover Art Archive URLs for CD disc faces only, mapping disc 1 and disc 2 reliably for double albums.
 * Multi-disc editions require explicit disc identification (comments or MusicBrainz disc titles): visual inspection of
 * 15 real 2-CD releases with two unlabelled Medium images found 14 in order and 1 swapped (Outkast, f90abdc3), so
 * archive upload order cannot be assumed reliable. Unlabelled multi-disc images are left plain so another labelled
 * edition can supply art or the disc stays plain silver.
 * @param {unknown} images @param {number} [need] 1 or 2 @param {{ discs?: number, titles?: string[] }} [info]
 * @returns {(string | null)[]}
 */
export function pickMediumImages(images, need = 2, { discs = need, titles = [] } = {}) {
  /** @type {{ url: string, label: 0 | 1 | 2 | null }[]} */
  const clean = []
  for (const image of Array.isArray(images) ? images : []) {
    if (!Array.isArray(image?.types) || !image.types.includes('Medium')) continue
    if (image.types.some((/** @type {unknown} */ t) => typeof t === 'string' && ['matrix/runout', 'front', 'back'].includes(t.toLowerCase()))) continue
    const comment = typeof image.comment === 'string' ? image.comment : ''
    if (comment && NON_DISC_COMMENT.test(comment)) continue
    const url = URL.parse(image.image ?? '')
    if (!url) continue
    if (url.protocol === 'http:') url.protocol = 'https:'
    if (!isTheirs(url)) continue
    clean.push({ url: url.href, label: discNumberOf(comment, titles) })
  }
  if (!clean.length) return []
  if (need === 1) {
    const eligible = clean.filter((c) => c.label === 1 || c.label === null)
    const first = eligible.find((c) => c.label === 1)
    if (first) return [first.url]
    if (discs === 1) return eligible[0] ? [eligible[0].url] : []
    // On a multi-disc edition fallback for a single-disc album, require an explicit disc 1 label rather than trusting upload order.
    return []
  }
  if (discs < 2) return []
  const d1 = clean.find((c) => c.label === 1)?.url ?? null
  const d2 = clean.find((c) => c.label === 2)?.url ?? null
  return d1 || d2 ? [d1, d2] : []
}

/** @typedef {'musicbrainz' | 'archive' | 'lrclib'} Service */
/**
 * Nothing was learnt, and it is asked again later. With a `why` it is the whole service, and not only this answer:
 * `away`, nobody could be reached; `busy`, it asks to be left alone. Whatever it is, not before `after` milliseconds.
 */
export class Away extends Error {
  /** @param {string} message @param {{ service?: Service, why?: 'away' | 'busy', after?: number }} [about] */
  constructor(message, { service, why, after = 0 } = {}) {
    super(message)
    this.service = service
    this.why = why
    this.after = after
  }
}
/** What a question that failed on its way says. @param {unknown} error @param {Service} [service] when it had not answered yet: once it has, there is a connection */
export function lost(error, service) {
  if (error instanceof Away) return error
  const code = /** @type {{ cause?: { code?: string } }} */ (error)?.cause?.code
  return new Away(String(error), service && code && NOBODY.has(code) ? { service, why: 'away' } : {})
}
/** `Thu, 01 Jan 2026 00:03:00 GMT`, how a date is written there: Date.parse alone would find one in almost anything. */
const HTTP_DATE = /^[A-Z][a-z]{2}, \d\d [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d GMT$/
/**
 * Milliseconds a service asks to be left alone for, all of them: it says how many seconds, or until when. Two seconds when it says nothing that makes sense.
 * A date is counted from the one of its answer, as the clock of this PC can be wrong.
 * @param {Response} res @param {number} now
 */
function askedFor(res, now) {
  const said = res.headers.get('retry-after')?.trim() ?? ''
  const ms = HTTP_DATE.test(said) ? Date.parse(said) - (Date.parse(res.headers.get('date') ?? '') || now) : /^\d+$/.test(said) ? Number(said) * 1000 : 0
  return ms > 0 && Number.isFinite(ms) ? ms : 2000
}
/** Until it is asked again: what it asked for, longer each time, and a little more so that not everybody comes back at once. @param {Response} res @param {number} tries @param {number} now */
export function restOf(res, tries, now) {
  const ms = askedFor(res, now) * 1.6 ** (tries - 1)
  return ms + Math.random() * Math.min(ms * 0.3, 10000)
}
/** The longest rest that is waited in the line of a service, in milliseconds. In a longer one the question is given back, for what else there is to do to go on. */
export const HELD = 30000
/**
 * Until when each server asked to be left alone. It holds for whoever asks it next, whoever it was said to, and no timer waits for it.
 * @param {() => number} now
 */
export function createRests(now) {
  /** @type {Map<string, number>} */
  const until = new Map()
  return {
    left: (/** @type {string} */ host) => Math.max(0, (until.get(host) ?? 0) - now()),
    begin: (/** @type {string} */ host, /** @type {number} */ ms) => void until.set(host, now() + ms),
    end: (/** @type {string} */ host) => void until.delete(host)
  }
}

/**
 * Waits up to `ms`, rejecting with {@link Away} at once if `signal` aborts.
 * @param {(ms: number) => Promise<void>} wait @param {number} ms @param {AbortSignal} [signal]
 */
export async function waitUnless(wait, ms, signal) {
  if (signal?.aborted) throw new Away('cancelled')
  if (!signal) return wait(ms)
  let onAbort = () => {}
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(new Away('cancelled'))
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    await Promise.race([wait(ms), aborted])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

/** All of an answer, or null when it is too long: it is measured as it arrives, whatever it says of itself. @param {Response} res */
export async function upTo(res, most = MOST) {
  /** @type {Uint8Array[]} */
  const parts = []
  let size = 0
  try {
    if (Number(res.headers.get('content-length')) > most) {
      await res.body?.cancel()
      return null
    }
    for await (const part of /** @type {AsyncIterable<Uint8Array>} */ (/** @type {unknown} */ (res.body ?? []))) {
      if ((size += part.length) > most) return null // leaving here ends the rest too
      parts.push(part)
    }
  } catch (error) {
    throw new Away(String(error))
  }
  return Buffer.concat(parts)
}

/** One after another, whatever came of the one before. */
export function createLine() {
  let line = Promise.resolve()
  /** @template T @param {() => Promise<T>} go @returns {Promise<T>} */
  return (go) => {
    const mine = line.then(go)
    line = mine.then(() => {}, () => {})
    return mine
  }
}

/**
 * The addresses of one image, the likeliest to be enough first: 1200 pixels, 500, and only then the scan as it was sent, which can take ten times longer.
 * @param {unknown} images what the Cover Art Archive has of a release @param {string} url one that `pickMediumImages` chose
 */
export function sizesOf(images, url) {
  const secure = (/** @type {unknown} */ s) => {
    const at = URL.parse(typeof s === 'string' ? s : '')
    if (at?.protocol === 'http:') at.protocol = 'https:'
    return at && isTheirs(at) ? at.href : null
  }
  const small = (Array.isArray(images) ? images : []).find((i) => secure(i?.image) === url)?.thumbnails
  return [...new Set([secure(small?.['1200']), secure(small?.['500']), url])].filter((s) => s !== null)
}

/**
 * @param {{ get?: typeof fetch, wait?: (ms: number) => Promise<void>, now?: () => number }} [how]
 * @returns {{ ask: (path: string, signal?: AbortSignal, refused?: () => void) => Promise<any>, picture: (urls: string[], signal?: AbortSignal) => Promise<Buffer | null>, medium: (release: string, signal?: AbortSignal) => Promise<Buffer | null>, media: (release: string, most?: number, signal?: AbortSignal, info?: { discs?: number, titles?: string[] }) => Promise<(Buffer | null)[]> }}
 */
export function createOnline({ get = fetch, wait = (ms) => new Promise((resolve) => void setTimeout(resolve, ms).unref()), now = Date.now } = {}) {
  /** Each service at its own pace. @type {Record<'musicbrainz' | 'archive', { last: number, line: ReturnType<typeof createLine> }>} */
  const lanes = { musicbrainz: { last: -Infinity, line: createLine() }, archive: { last: -Infinity, line: createLine() } }
  const rests = createRests(now)
  /** The pictures that failed once. @type {Set<string>} */
  const slow = new Set()
  /** Goes where it is sent, as long as it is theirs; or else there is nothing. @param {string} url @param {RequestInit} how @param {Service} service @param {AbortSignal} [signal] @returns {Promise<{ res: Response, moves: number, host: string }>} `host`: who answered */
  async function follow(url, how, service, signal) {
    if (signal?.aborted) throw new Away('cancelled')
    const start = URL.parse(url)
    if (!start || !isTheirs(start)) return { res: new Response(null, { status: 404 }), moves: 0, host: '' }
    url = start.href
    for (let moves = 0; ; moves++) {
      if (signal?.aborted) throw new Away('cancelled')
      const { host } = new URL(url)
      const left = rests.left(host)
      if (left) throw new Away(`${host} is left alone`, { after: left })
      const combined = signal ? AbortSignal.any([AbortSignal.timeout(PATIENCE), signal]) : AbortSignal.timeout(PATIENCE)
      const res = await get(url, { ...how, redirect: 'manual', signal: combined }).catch((error) => { throw lost(error, moves ? undefined : service) })
      if (signal?.aborted) {
        await res.body?.cancel()
        throw new Away('cancelled')
      }
      const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!to) return { res, moves, host }
      await res.body?.cancel()
      const next = URL.parse(to, url)
      if (!next || !isTheirs(next) || moves === MOVES) return { res: new Response(null, { status: 404 }), moves, host }
      url = next.href
    }
  }
  /** All of an answer: the next question to that service goes out once this one is whole. @param {'musicbrainz' | 'archive'} service @param {string} url @param {string} accept @param {AbortSignal} [signal] @param {() => void} [refused] told each time it says that it is busy */
  const polite = (service, url, accept, signal, refused) => lanes[service].line(async () => {
    const lane = lanes[service]
    const first = new URL(url).host
    for (let tries = 1; ; tries++) {
      const left = rests.left(first)
      if (left > HELD) throw new Away(`${first} is left alone`, { service, why: 'busy', after: left })
      await waitUnless(wait, Math.max(left, lane.last + PACE - performance.now(), 0), signal)
      rests.end(first)
      lane.last = performance.now()
      const { res, moves, host } = await follow(url, { headers: { 'user-agent': AGENT, accept } }, service, signal)
      lane.last = performance.now()
      if (res.status !== 429 && res.status < 500) return { ok: res.ok, bytes: await upTo(res) }
      await res.body?.cancel()
      // A 429 is about who asks, whoever says it; a 503 from where it was sent is about that one server.
      const busy = res.status === 429 || (res.status === 503 && moves === 0)
      if (busy) refused?.()
      const rest = restOf(res, tries, now())
      const who = busy ? first : host
      rests.begin(who, rest)
      if (rest > HELD || tries > (busy ? BUSY : ILL)) throw new Away(`${res.status}`, { ...(busy ? { service, why: 'busy' } : {}), after: rest })
      await waitUnless(wait, rest, signal)
      rests.end(who)
    }
  })
  return {
    async ask(path, signal, refused) {
      const { ok, bytes } = await polite('musicbrainz', `https://musicbrainz.org/ws/2/${path}${path.includes('?') ? '&' : '?'}fmt=json`, 'application/json', signal, refused)
      if (!ok || !bytes) return {} // a question it does not understand, or something that is no longer there
      try {
        return JSON.parse(String(bytes))
      } catch (error) {
        throw lost(error)
      }
    },
    async medium(release, signal) {
      return (await this.media(release, 1, signal))[0] ?? null
    },
    /** The images of the discs themselves, filtered to CD faces and mapped to disc 1 (and disc 2 for doubles) only when certain. */
    async media(release, most = 2, signal, info) {
      if (signal?.aborted) throw new Away('cancelled')
      if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(release)) return []
      const { ok, bytes } = await polite('archive', `https://coverartarchive.org/release/${release}`, 'application/json', signal)
      if (!ok || !bytes) return []
      let images
      try { images = JSON.parse(String(bytes)).images } catch { return [] }
      const urls = pickMediumImages(images, most, info)
      if (!urls.length) return []
      /** @type {(Buffer | null)[]} */
      const found = []
      for (const url of urls) {
        /** @type {Buffer | null} */
        let picture = null
        /** @type {Away | null} */
        let failed = null
        for (const size of url ? sizesOf(images, url) : []) {
          if (failed && size === url) break // the largest is no answer to one that takes too long
          try {
            const { ok, bytes } = await polite('archive', size, 'image/*', signal)
            picture = ok && bytes && imageType(bytes) ? bytes : null
          } catch (error) {
            if (!(error instanceof Away) || error.why || signal?.aborted) throw error
            failed = error
            // The first time it is left for later, as it may be the service's bad moment; the second, a smaller one is better than none.
            if (!slow.has(size)) {
              slow.add(size)
              throw error
            }
          }
          if (picture) break
        }
        if (failed && !picture) throw failed
        found.push(picture)
      }
      return found.some(Boolean) ? found : []
    },
    /** The first of them that is a picture. One that fails gives way to the next, unless it is the whole service that does. */
    async picture(urls, signal) {
      /** @type {Away | null} */
      let failed = null
      for (const url of urls) {
        if (signal?.aborted) throw new Away('cancelled')
        const parsed = URL.parse(url)
        if (!parsed || !isTheirs(parsed)) continue
        try {
          const { ok, bytes } = await polite('archive', parsed.href, 'image/*', signal)
          if (ok && bytes && imageType(bytes)) return bytes
        } catch (error) {
          if (!(error instanceof Away) || error.why || signal?.aborted) throw error
          failed = error
        }
      }
      if (failed) throw failed
      return null
    }
  }
}
