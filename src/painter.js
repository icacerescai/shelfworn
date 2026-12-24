// A worker: turns a cover into the disc's print and the spine's label away from the page's own
// thread, so a case coming into view never holds a frame back.
import { discLook } from './skin.js'
import { blankCover, discArtPrint, discPrint, frontPrint, silverDisc, spineLabel, trackList } from './art.js'

/** @typedef {import('./art.js').Album} Album */

/** @param {Album} album @param {number} size its shorter side, at most @param {boolean} reduced whether to ask for one already made small @returns {Promise<{ image: ImageBitmap | OffscreenCanvas, native: number, blind?: boolean }>} `blind`: it has a cover that cannot be seen now */
async function cover(album, size, reduced) {
  const res = album.hasCover ? await fetch(`/api/cover/${album.id}${reduced ? `?size=${size > 512 ? 1024 : 512}` : ''}`) : null
  if (!res?.ok) return { image: blankCover(album), native: 4096, blind: album.hasCover } // drawn here, so never coarse
  const image = await createImageBitmap(await res.blob())
  const native = Math.min(image.width, image.height)
  const k = Math.min(size / native, 4096 / Math.max(image.width, image.height))
  if (k >= 1) return { image, native }
  try {
    const small = await createImageBitmap(image, { resizeWidth: Math.max(1, Math.round(image.width * k)), resizeHeight: Math.max(1, Math.round(image.height * k)), resizeQuality: 'high' })
    return { image: small, native }
  } finally { image.close() }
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

/** A picture as plain numbers, with its alpha apart from its colour: it goes to the card as it is, and in parts. @typedef {{ data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number }} Pixels */
/** @param {OffscreenCanvas} c @returns {Pixels} */
function still(c) {
  const { data, width, height } = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d')).getImageData(0, 0, c.width, c.height)
  return { data, width, height }
}

addEventListener('message', async (/** @type {MessageEvent<{ job: number, album: Album, least: number, most: number, label: number, titles?: string[], quiet?: number[], wide?: number, small?: boolean, skin?: 'translucent' | 'classic', discs?: number[] }>} */ { data }) => {
  const { job, album, least, most, label, titles, quiet, wide, small = false, skin = 'translucent', discs } = data
  /** @type {ImageBitmap | OffscreenCanvas | undefined} */
  let image
  try {
  const result = await cover(album, most, small).catch(() => ({ image: blankCover(album), native: 4096, blind: false }))
  image = result.image
  const { native, blind = false } = result
  if (titles) {
    const { list, lengths, vivid } = trackList(image, album, titles, wide, quiet, discs)
    const ink = still(list)
    return postMessage({ job, ink, lengths, vivid }, { transfer: [ink.data.buffer] })
  }
  const size = Math.max(least, Math.min(most, image.width, image.height))
  // A double case holds two discs, each with its own print: one of a single disc has one.
  const numbers = album.discs === 2 ? [1, 2] : [0]
  const spine = label ? still(spineLabel(image, album, label)) : null
  /** @type {Pixels | null} */
  let front = null
  /** @type {Pixels[]} */
  const prints = []
  if (skin === 'classic') {
    front = still(frontPrint(image, size))
    for (const number of numbers) {
      // The disc's own art, or else plain silver with its title: never the cover again.
      const art = await discArt(album, number || 1, size, small)
      try { prints.push(still(discLook(skin, art !== null) === 'art' && art ? discArtPrint(art, Math.max(least, Math.min(most, art.width, art.height))) : silverDisc(album, size, number))) }
      finally { art?.close() }
    }
  } else {
    for (const number of numbers) prints.push(still(discPrint(image, album, size, 1, number ? { number, tracks: album.discTracks?.[number - 1] ?? album.tracks } : undefined)))
  }
  const [print, print2 = null] = prints
  postMessage({ job, print, print2, front, spine, native, blind }, { transfer: [...prints, front, spine].flatMap((p) => (p ? [p.data.buffer] : [])) })
  } catch (error) {
    postMessage({ job, error: String(error) })
  } finally {
    if (image && 'close' in image) image.close()
  }
})
