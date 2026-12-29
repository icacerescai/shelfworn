// A worker: turns a cover into the disc's print and the spine's label away from the page's own
// thread, so a case coming into view never holds a frame back.
import { hueOf, inksOf } from './inks.js'
import { discLook } from './skin.js'
import { lettersFor, loadFaces } from './lettering.js'
import { laps } from './stages.js'
import { glimpsesOf, keepGlimpse, keeper, keepOnly, readGlimpse, readKept, sumOf } from './kept.js'
import { blankCover, discArtPrint, discPrint, frontPrint, glimpseOf, silverDisc, spineLabel, trackList } from './art.js'

/** @typedef {import('./art.js').Album} Album */

/** @param {Album} album @param {number} size its shorter side, at most @param {boolean} reduced whether to ask for one already made small @param {(what: string) => void} lap @returns {Promise<{ image: ImageBitmap | OffscreenCanvas, native: number, blind?: boolean }>} `blind`: it has a cover that cannot be seen now */
async function cover(album, size, reduced, lap) {
  const res = album.hasCover ? await fetch(`/api/cover/${album.id}${reduced ? `?size=${size > 512 ? 1024 : 512}` : ''}`) : null
  if (!res?.ok) return { image: blankCover(album), native: 4096, blind: album.hasCover } // drawn here, so never coarse
  const blob = await res.blob()
  lap('read')
  const image = await createImageBitmap(blob)
  lap('decode')
  const native = Math.min(image.width, image.height)
  const k = size / native
  if (k >= 1) return { image, native }
  const small = await createImageBitmap(image, { resizeWidth: Math.round(image.width * k), resizeHeight: Math.round(image.height * k), resizeQuality: 'high' })
  image.close()
  lap('shrink')
  return { image: small, native }
}

/**
 * A disc's own art, when there is one: the Cover Art Archive's "Medium" image, kept by the server. Null for a disc without, whatever the reason.
 * @param {Album} album @param {number} number which CD of the case, from 1 @param {number} size @param {boolean} reduced @returns {Promise<ImageBitmap | null>}
 */
async function discArt(album, number, size, reduced) {
  try {
    const res = await fetch(`/api/disc-art/${album.id}?disc=${number}${reduced ? `&size=${size > 512 ? 1024 : 512}` : ''}`)
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) return null
    return await createImageBitmap(await res.blob())
  } catch {
    return null
  }
}

/** The colour of the disc that is in the case, or of the cover when the disc is plain silver. @param {CanvasImageSource} cover @param {Album} album @param {import('./skin.js').Skin} skin @param {boolean} small whether there are smaller ones to ask for */
async function colourOf(cover, album, skin, small) {
  const art = skin === 'classic' ? await discArt(album, 1, 512, small) : null
  const c = new OffscreenCanvas(64, 64)
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }))
  g.drawImage(art ?? cover, 0, 0, 64, 64)
  art?.close()
  return hueOf(g.getImageData(0, 0, 64, 64).data)
}

/** A picture as plain numbers, with its alpha apart from its colour: it goes to the card as it is, and in parts. @typedef {{ data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number }} Pixels */
/** @param {OffscreenCanvas} c @returns {Pixels} */
function still(c) {
  const { data, width, height } = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d')).getImageData(0, 0, c.width, c.height)
  return { data, width, height }
}

/** @type {Album} */
const NOBODY = { id: '', title: 'A', artist: 'a', year: null, tracks: 0, hasCover: false }
// A worker's first picture with lettering waits for the page's own thread, which is soon busy with the shelf. Now it is not.
const faces = loadFaces().then(() => void spineLabel(blankCover(NOBODY), NOBODY, 32))

/** Lets go of each picture as it is sent: they are not copied. @param {import('./kept.js').Prints} prints */
const given = ({ print, print2, front, spine }) => [print, print2, front, spine].flatMap((p) => (p ? [p.data.buffer] : []))

/** Makes an album's glimpse and keeps it. @param {ImageBitmap | OffscreenCanvas} image @param {Album} album @param {string} of @param {import('./skin.js').Skin} look @returns {Promise<import('./glimpses.js').Glimpse>} */
async function glimpse(image, album, of, look) {
  const made = glimpseOf(image, album)
  const pack = async (/** @type {OffscreenCanvas} */ c) => (await c.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer()
  const [disc, front, spine] = await Promise.all([made.disc, made.front, made.spine].map(pack))
  await keepGlimpse(album.id, { of, disc, front, spine }).catch(() => {})
  return { cover: still(look === 'classic' ? made.front : made.disc), spine: still(made.spine) }
}
/** @param {ArrayBuffer} packed @returns {Promise<Pixels>} */
async function unpacked(packed) {
  const image = await createImageBitmap(new Blob([packed]))
  const c = new OffscreenCanvas(image.width, image.height)
  c.getContext('2d', { willReadFrequently: true })?.drawImage(image, 0, 0)
  image.close()
  return still(c)
}
/** @param {{ cover: Pixels, spine: Pixels }} made */
const both = ({ cover, spine }) => [cover.data.buffer, spine.data.buffer]

addEventListener('message', async (/** @type {MessageEvent<{ job: number, kept: true } | { only: string[] } | { album: Album } | { job: number, glimpsesOf: string[] } | { job: number, glimpses: { id: string, of: string }[], look: import('./skin.js').Skin }>} */ { data }) => {
  if ('album' in data) return
  if ('glimpsesOf' in data) return postMessage({ job: data.job, ids: await glimpsesOf(data.glimpsesOf).catch(() => []) })
  if ('glimpses' in data) {
    await Promise.all(data.glimpses.map(async ({ id, of }) => {
      const packed = await readGlimpse(id)
      if (packed?.of !== of) return
      const [cover, spine] = await Promise.all([data.look === 'classic' ? packed.front : packed.disc, packed.spine].map(unpacked))
      postMessage({ job: data.job, more: true, id, glimpse: { cover, spine } }, { transfer: both({ cover, spine }) })
    }).map((one) => one.catch(() => {})))
    return postMessage({ job: data.job })
  }
  if ('only' in data) return keepOnly(data.only).catch(() => {})
  await readKept((id, kept) => postMessage({ job: data.job, more: true, id, kept }, { transfer: given(kept) })).catch(() => {})
  postMessage({ job: data.job })
})
/** `touch`: its track list is for a finger; `keeps`: whether it is one of those kept for another day; `sum`: what the one on the case adds up to, if it is from another day; `unseen`: it is only to be kept; `of`: its glimpse is to be made too, once the print is on its way, of that; `glimpse`: and nothing else is. */
addEventListener('message', async (/** @type {MessageEvent<{ job: number, album: Album, least: number, most: number, label: number, titles?: string[], quiet?: number[], wide?: number, small?: boolean, skin?: 'translucent' | 'classic', discs?: number[], touch?: boolean, keeps?: boolean, sum?: number, unseen?: boolean, of?: string, glimpse?: boolean }>} */ { data }) => {
  if (!data.album) return
  const { job, album, least, most, label, titles, quiet, wide, touch, small = false, skin = 'translucent', discs, keeps = false, sum, unseen = false, of } = data
  const { lap, took } = laps()
  await faces
  await lettersFor([album.title, album.artist, ...(titles ?? [])].join(' '))
  lap('faces')
  const { image, native, blind = false } = await cover(album, most, small, lap).catch(() => ({ image: blankCover(album), native: 4096, blind: false }))
  if (titles) {
    const { list, ...rest } = trackList(album, titles, wide, quiet, discs, touch)
    const ink = still(list)
    return postMessage({ job, ink, inks: inksOf(await colourOf(image, album, skin, small)), ...rest }, { transfer: [ink.data.buffer] })
  }
  /** The last word of this job. */
  const lastly = async () => {
    const made = blind || of === undefined ? null : await glimpse(image, album, of, skin).catch(() => null)
    postMessage({ job, glimpse: made }, { transfer: made ? both(made) : [] })
  }
  if (data.glimpse) return lastly()
  const size = Math.max(least, Math.min(most, image.width, image.height))
  // A double case holds two discs, each with its own print: one of a single disc has one.
  const numbers = album.discs === 2 ? [1, 2] : [0]
  const spine = label ? still(spineLabel(image, album, label)) : null
  lap('spine')
  /** @type {Pixels | null} */
  let front = null
  /** @type {Pixels[]} */
  const prints = []
  if (skin === 'classic') {
    front = still(frontPrint(image, size))
    for (const number of numbers) {
      // The disc's own art, or else plain silver with its title: never the cover again.
      const art = await discArt(album, number || 1, size, small)
      prints.push(still(discLook(skin, art !== null) === 'art' && art ? discArtPrint(art, Math.max(least, Math.min(most, art.width, art.height))) : silverDisc(album, size, number)))
      art?.close()
    }
  } else {
    for (const number of numbers) prints.push(still(discPrint(image, album, size, number ? { number, tracks: album.discTracks?.[number - 1] ?? album.tracks } : undefined)))
  }
  lap('prints')
  const [print, print2 = null] = prints
  const made = { print, print2, front, spine, native }
  if (keeps && !blind) {
    const now = sumOf(made)
    if (now === sum) {
      postMessage({ job, same: true, took, more: of !== undefined })
      return of === undefined ? undefined : lastly()
    }
    await keeper().then((keep) => keep(album.id, { ...made, skin, size: most, sum: now })).catch(() => {})
    lap('keep')
  }
  if (unseen) return postMessage({ job })
  postMessage({ job, ...made, blind, took, more: of !== undefined }, { transfer: given(made) })
  if (of !== undefined) await lastly()
})
