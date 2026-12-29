// MusicBrainz, the Cover Art Archive and LRCLIB, made up and in memory: what a lookup asks them, it asks `get`, as `fetch`.
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { flacFile, JPEG } from '../../tools/made.mjs'

/** An id as theirs, always the same for a name. @param {string} name */
export const idOf = (name) => createHash('md5').update(name).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
/** A picture that can be told from the others. @param {string} name */
export const pictureOf = (name) => Buffer.concat([JPEG, Buffer.from(name)])

/** @typedef {{ artist: string, title: string, discs?: number, full?: boolean, songs?: number }} Made `songs`: of each disc, four when missing; `full`: its files say all there is to say, and have a cover */

const songsOf = (/** @type {Made} */ { songs = 4 }) => Array.from({ length: songs }, (_, i) => ['Dawn', 'Noon', 'Dusk', 'Night'][i] ?? `Song ${i + 1}`)
const seconds = (/** @type {Made} */ m, /** @type {number} */ disc, /** @type {number} */ i) => 100 + ((m.title.length * 13 + disc * 31 + i * 47) % 200)

/** Puts its files in a folder. @param {string} music @param {Made} m */
export async function rip(music, m) {
  for (let disc = 1; disc <= (m.discs ?? 1); disc++) {
    const at = join(music, m.artist, m.title, ...(m.discs ? [`CD ${disc}`] : []))
    await mkdir(at, { recursive: true })
    for (const [i, title] of songsOf(m).entries()) {
      await writeFile(join(at, `${String(i + 1).padStart(2, '0')}.flac`), flacFile({ artist: m.artist, album: m.title, title, number: i + 1, disc, ...(m.full === false ? {} : { year: 1975, picture: JPEG }) }, { seconds: seconds(m, disc, i) }))
    }
  }
}

/** @param {Made[]} made what they know; more can be put in `all` */
export function createServices(made) {
  const all = [...made]
  /** What each was asked, in order. @type {string[]} */
  const asked = []
  const now = {
    connected: true,
    /** What never ends, of the addresses that match. @type {RegExp | null} */
    stuck: null,
    /** Not there. @type {RegExp | null} */
    missing: null,
    /** What is answered with a 503, of the addresses that match. @type {RegExp | null} */
    refused: null,
    /** What that 503 asks for in its `Retry-After`. */
    after: '1',
    /** How many are being answered at each service, and the most there ever were. @type {Record<string, { open: number, most: number }>} */
    open: {},
    /** @type {() => Promise<void>} */
    delay: async () => {}
  }
  const release = (/** @type {Made} */ m) => ({
    id: idOf(m.title), title: m.title, 'artist-credit': [{ name: m.artist }], 'track-count': songsOf(m).length * (m.discs ?? 1), 'cover-art-archive': { artwork: true, count: 3, front: true, back: false },
    'release-group': { id: idOf(`g ${m.title}`), title: m.title, 'first-release-date': '1975', 'artist-credit': [{ name: m.artist }] },
    media: Array.from({ length: m.discs ?? 1 }, (_, d) => ({ format: 'CD', 'track-count': songsOf(m).length, tracks: songsOf(m).map((title, i) => ({ title, length: seconds(m, d + 1, i) * 1000 })) }))
  })
  const ART = 'https://coverartarchive.org/release'
  /** @param {string} url @returns {Response} */
  function answer(url) {
    const { host, pathname, searchParams } = new URL(url)
    const none = () => new Response(null, { status: 404 })
    if (host === 'lrclib.net') return Response.json({ syncedLyrics: `[00:01.00]${searchParams.get('track_name')} of ${searchParams.get('album_name')}`, plainLyrics: null })
    if (host === 'musicbrainz.org') {
      const [, one] = /release\/([\da-f-]{36})$/.exec(pathname) ?? []
      if (one) return Response.json(release(/** @type {Made} */ (all.find((m) => idOf(m.title) === one))))
      const group = searchParams.get('release-group')
      const query = searchParams.get('query') ?? ''
      const some = all.filter((m) => (group ? idOf(`g ${m.title}`) === group : query.includes(`"${m.title}"`)))
      return Response.json(pathname.includes('release-group') ? { 'release-groups': some.map((m) => release(m)['release-group']) } : { releases: some.map(release) })
    }
    const m = all.find((x) => pathname.includes(idOf(x.title)) || pathname.includes(idOf(`g ${x.title}`)))
    if (!m) return none()
    const index = `${ART}/${idOf(m.title)}`
    if (url === index) {
      return Response.json({ images: Array.from({ length: m.discs ?? 1 }, (_, d) => ({
        types: ['Medium'], comment: m.discs ? `Disc ${d + 1}` : '', image: `${index}/${d + 1}.jpg`.replace('https', 'http'),
        thumbnails: Object.fromEntries([250, 500, 1200].map((n) => [n, `${index}/${d + 1}-${n}.jpg`.replace('https', 'http')]))
      })) })
    }
    return new Response(new Uint8Array(pictureOf(pathname.split('/').pop() ?? '')), { headers: { 'content-type': 'image/jpeg' } })
  }
  /** @type {typeof fetch} */
  const get = async (input) => {
    const url = String(input)
    asked.push(url)
    if (!now.connected) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })
    const { host } = new URL(url)
    const here = (now.open[host] ??= { open: 0, most: 0 })
    here.most = Math.max(here.most, ++here.open)
    try {
      await now.delay()
      if (now.stuck?.test(url)) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
      if (now.refused?.test(url)) return new Response(null, { status: 503, headers: { 'retry-after': now.after } })
      return now.missing?.test(url) ? new Response(null, { status: 404 }) : answer(url)
    } finally {
      here.open--
    }
  }
  return { all, get, asked, now, of: (/** @type {string} */ host) => asked.filter((url) => new URL(url).host === host) }
}
