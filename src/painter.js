// A worker: turns a cover into the disc's print and the spine's label away from the page's own
// thread, so a case coming into view never holds a frame back.
import { discLook } from './skin.js'
import { loadFaces } from './lettering.js'
import { laps } from './stages.js'
import { keeper, keepOnly, readKept, sumOf } from './kept.js'
import { blankCover, discArtPrint, discPrint, frontPrint, silverDisc, spineLabel, trackList } from './art.js'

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

addEventListener('message', async (/** @type {MessageEvent<{ job: number, kept: true } | { only: string[] } | { album: Album }>} */ { data }) => {
  if ('album' in data) return
  if ('only' in data) return keepOnly(data.only).catch(() => {})
  await readKept((id, kept) => postMessage({ job: data.job, more: true, id, kept }, { transfer: given(kept) })).catch(() => {})
  postMessage({ job: data.job })
})
/** `keeps`: whether it is one of those kept for another day; `sum`: what the one on the case adds up to, if it is from another day; `unseen`: it is only to be kept. */
addEventListener('message', async (/** @type {MessageEvent<{ job: number, album: Album, least: number, most: number, label: number, titles?: string[], quiet?: number[], wide?: number, small?: boolean, skin?: 'translucent' | 'classic', discs?: number[], keeps?: boolean, sum?: number, unseen?: boolean }>} */ { data }) => {
  if (!data.album) return
  const { job, album, least, most, label, titles, quiet, wide, small = false, skin = 'translucent', discs, keeps = false, sum, unseen = false } = data
  const { lap, took } = laps()
  await faces
  lap('faces')
  const { image, native, blind = false } = await cover(album, most, small, lap).catch(() => ({ image: blankCover(album), native: 4096, blind: false }))
  if (titles) {
    const { list, lengths, vivid } = trackList(image, album, titles, wide, quiet, discs)
    const ink = still(list)
    return postMessage({ job, ink, lengths, vivid }, { transfer: [ink.data.buffer] })
  }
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
    if (now === sum) return postMessage({ job, same: true, took })
    await keeper().then((keep) => keep(album.id, { ...made, skin, size: most, sum: now })).catch(() => {})
    lap('keep')
  }
  if (unseen) return postMessage({ job })
  postMessage({ job, ...made, blind, took }, { transfer: given(made) })
})
