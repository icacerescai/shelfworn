// The marks for a volume, what it wears outside, and the map of marks that all the cases share, are prepared away from the drawing thread.
import { volumeWear, wearMap } from '../worn.js'

/**
 * `picture`: its first page, or `name` when it has none that can be seen; `size`: what `metricsOf` says of it; `across`: the pixels of its cover.
 * @typedef {{ volume: import('./metrics.js').Volume, size: import('./metrics.js').VolumeMetrics, across: number, picture: ImageBitmap | null, name?: { series: string, title: string } }} Dressing
 * @typedef {{ front: import('./dress.js').Pixels, spine: import('./dress.js').Pixels, back: import('./dress.js').Pixels, paper: import('./dress.js').Pixels, inks: Parameters<typeof import('./dress.js').spineAgain>[1] }} Dressed
 * @typedef {Parameters<typeof import('./dress.js').spineAgain>} Again what its spine is drawn from once more, with other pixels
 */

/** What draws them, with the volumes' only face: the app waits for the map as it opens, and that needs none of it. */
const brought = async () => {
  const [draws, { loadFaces, lettersFor }] = await Promise.all([import('./dress.js'), import('../lettering.js')])
  await loadFaces(['Schibsted Grotesk'])
  return { ...draws, lettersFor }
}
/** @type {ReturnType<typeof brought> | null} */
let drawing = null
/** @param {Dressing} what @returns {Promise<Dressed>} */
async function dress({ volume, size, across, picture, name }) {
  const { nameCover, outsideOf, risen, lettersFor } = await (drawing ??= brought())
  await lettersFor([volume.series, volume.title, name?.series, name?.title].join(' '))
  const outside = outsideOf(volume, picture ?? nameCover(name ?? volume, across), size, across)
  picture?.close()
  return { front: risen(outside.front), spine: risen(outside.spine), back: risen(outside.back), paper: risen(outside.paper), inks: outside.inks }
}

const here = /** @type {any} */ (self)
here.onmessage = async (/** @type {MessageEvent<{ job: number, id: string, rtl: boolean, map?: number, dress?: Dressing, again?: Again }>} */ { data }) => {
  try {
    if (data.map) {
      const map = wearMap(data.map)
      return here.postMessage({ job: data.job, map }, [map.data.buffer])
    }
    if (data.dress) {
      const made = await dress(data.dress)
      return here.postMessage({ job: data.job, made }, [made.front, made.spine, made.back, made.paper].map((p) => p.data.buffer))
    }
    if (data.again) {
      const { spineAgain, lettersFor } = await (drawing ??= brought())
      await lettersFor(`${data.again[0].series} ${data.again[0].title}`)
      const made = spineAgain(...data.again)
      return here.postMessage({ job: data.job, made }, [made.data.buffer])
    }
    const pixels = volumeWear(data.id, 1, { width: 128, height: 192, rtl: data.rtl })
    here.postMessage({ job: data.job, made: pixels }, [pixels.data.buffer])
  } catch (error) {
    here.postMessage({ job: data.job, error: String(error) })
  }
}
