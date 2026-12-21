// The way out to MusicBrainz and the Cover Art Archive: one question at a time, at the pace they ask
// for, saying who asks. Only an artist, a title and how many tracks there are ever leave this PC.
import { readFileSync } from 'node:fs'
import { imageType } from '../images.mjs'

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
export const AGENT = `Shelfworn/${version} ( https://shelfworn.dev )`
const PACE = 1100 // at most one question a second, as MusicBrainz asks
const MOST = 12 << 20 // bytes of an answer, be it a cover or words
const PATIENCE = 30000 // for all of an answer, not only its start
const MOVES = 5 // times an answer can be somewhere else
/** Where they send for an answer, and nowhere else. @param {URL} url */
const isTheirs = ({ protocol, host }) => protocol === 'https:' && /^(musicbrainz\.org|coverartarchive\.org|([\w-]+\.)*archive\.org)$/.test(host)
const BUSY = 6 // times it is asked again when they say they are busy

/** The service does not answer, or there is no internet: nothing was learnt, and it is asked again later. */
export class Away extends Error {}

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

/**
 * @param {{ get?: typeof fetch, wait?: (ms: number) => Promise<void> }} [how]
 * @returns {{ ask: (path: string, signal?: AbortSignal) => Promise<any>, picture: (urls: string[], signal?: AbortSignal) => Promise<Buffer | null>, medium: (release: string, signal?: AbortSignal) => Promise<Buffer | null>, media: (release: string, most?: number, signal?: AbortSignal) => Promise<Buffer[]> }}
 */
export function createOnline({ get = fetch, wait = (ms) => new Promise((resolve) => void setTimeout(resolve, ms).unref()) } = {}) {
  let last = -Infinity
  /** Goes where it is sent, as long as it is theirs; or else there is nothing. @param {string} url @param {RequestInit} how @param {AbortSignal} [signal] */
  async function follow(url, how, signal) {
    if (signal?.aborted) throw new Away('cancelled')
    const start = URL.parse(url)
    if (!start || !isTheirs(start)) return new Response(null, { status: 404 })
    url = start.href
    for (let moves = 0; ; moves++) {
      if (signal?.aborted) throw new Away('cancelled')
      const combined = signal ? AbortSignal.any([AbortSignal.timeout(PATIENCE), signal]) : AbortSignal.timeout(PATIENCE)
      const res = await get(url, { ...how, redirect: 'manual', signal: combined })
      if (signal?.aborted) {
        await res.body?.cancel()
        throw new Away('cancelled')
      }
      const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!to) return res
      await res.body?.cancel()
      const next = URL.parse(to, url)
      if (!next || !isTheirs(next) || moves === MOVES) return new Response(null, { status: 404 })
      url = next.href
    }
  }
  /** @param {string} url @param {string} accept @param {AbortSignal} [signal] */
  async function polite(url, accept, signal) {
    for (let tries = 1; ; tries++) {
      await waitUnless(wait, Math.max(0, last + PACE - performance.now()), signal)
      last = performance.now()
      const res = await follow(url, { headers: { 'user-agent': AGENT, accept } }, signal).catch((error) => {
        throw error instanceof Away ? error : new Away(String(error))
      })
      last = performance.now()
      if (res.status !== 429 && res.status < 500) return res
      await res.body?.cancel()
      if (tries > BUSY) throw new Away(`${res.status}`)
      await waitUnless(wait, Math.min(60, Number(res.headers.get('retry-after')) || 2) * 1000 * 1.6 ** (tries - 1), signal)
    }
  }
  return {
    async ask(path, signal) {
      const res = await polite(`https://musicbrainz.org/ws/2/${path}${path.includes('?') ? '&' : '?'}fmt=json`, 'application/json', signal)
      const bytes = await upTo(res)
      if (!res.ok || !bytes) return {} // a question it does not understand, or something that is no longer there
      try {
        return JSON.parse(String(bytes))
      } catch (error) {
        throw new Away(String(error))
      }
    },
    async medium(release, signal) {
      return (await this.media(release, 1, signal))[0] ?? null
    },
    /** The images of the discs themselves, as many as there are up to `most`, in the order the archive lists them: a case of two discs shows each its own. */
    async media(release, most = 2, signal) {
      if (signal?.aborted) throw new Away('cancelled')
      if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(release)) return []
      const res = await polite(`https://coverartarchive.org/release/${release}`, 'application/json', signal)
      const bytes = await upTo(res)
      if (!res.ok || !bytes) return []
      let images
      try { images = JSON.parse(String(bytes)).images } catch { return [] }
      /** @type {Buffer[]} */
      const found = []
      for (const image of Array.isArray(images) ? images : []) {
        if (signal?.aborted) throw new Away('cancelled')
        if (found.length >= most) break
        if (!Array.isArray(image.types) || !image.types.includes('Medium')) continue
        const url = URL.parse(image.image ?? '')
        if (!url) continue
        if (url.protocol === 'http:') url.protocol = 'https:'
        if (!isTheirs(url)) continue
        const result = await polite(url.href, 'image/*', signal)
        const data = await upTo(result)
        if (result.ok && data && imageType(data)) found.push(data)
      }
      return found
    },
    /** The first of them that is a picture. */
    async picture(urls, signal) {
      for (const url of urls) {
        if (signal?.aborted) throw new Away('cancelled')
        const parsed = URL.parse(url)
        if (!parsed || !isTheirs(parsed)) continue
        const res = await polite(parsed.href, 'image/*', signal)
        const bytes = await upTo(res)
        if (res.ok && bytes && imageType(bytes)) return bytes
      }
      return null
    }
  }
}
