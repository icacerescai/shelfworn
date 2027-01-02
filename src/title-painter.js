// A worker: the words of a few spines, on a plain paper of the colour that is said. Of a disc as src/art.js prints them, and of
// a volume as src/volume/dress.js does, so that nothing moves when the real one takes its place.
import { spineLabel } from './art.js'
import { lettersFor, loadFaces } from './lettering.js'
import { plainSpine } from './volume/dress.js'

/** @typedef {{ colour: [number, number, number] } & ({ album: import('./art.js').Album, wide: number } | { volume: import('./volume/metrics.js').Volume, size: import('./volume/metrics.js').VolumeMetrics, high: number })} Words `colour`: from 0 to 255; `wide`, `high`: how large, in pixels */

const faces = loadFaces()
const plain = new OffscreenCanvas(8, 8)
const g = /** @type {OffscreenCanvasRenderingContext2D} */ (plain.getContext('2d', { willReadFrequently: true }))

addEventListener('message', async (/** @type {MessageEvent<{ job: number, some: Words[] }>} */ { data: { job, some } }) => {
  await faces
  await lettersFor(some.map((one) => ('album' in one ? `${one.album.title} ${one.album.artist}` : `${one.volume.series} ${one.volume.title}`)).join(' '))
  const drawn = some.map((one) => {
    try {
      if ('volume' in one) return plainSpine(one.volume, one.colour, one.size, one.high)
      g.fillStyle = `rgb(${one.colour.join(' ')})`
      g.fillRect(0, 0, 8, 8)
      const c = spineLabel(plain, one.album, one.wide)
      const { data, width, height } = /** @type {OffscreenCanvasRenderingContext2D} */ (/** @type {any} */ (c).getContext('2d')).getImageData(0, 0, c.width, c.height)
      c.width = c.height = 0 // it gives its memory back now
      return { data, width, height }
    } catch (error) {
      console.warn(String(error))
      return null
    }
  })
  postMessage({ job, drawn }, { transfer: drawn.flatMap((d) => (d ? [d.data.buffer] : [])) })
})
