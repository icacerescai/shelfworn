// The marks for a volume, and the map of marks that all the cases share, are prepared away from the drawing thread.
import { volumeWear, wearMap } from '../worn.js'

const here = /** @type {any} */ (self)
here.onmessage = (/** @type {MessageEvent<{ job: number, id: string, rtl: boolean, map?: number }>} */ { data }) => {
  try {
    if (data.map) {
      const map = wearMap(data.map)
      return here.postMessage({ job: data.job, map }, [map.data.buffer])
    }
    const pixels = volumeWear(data.id, 1, { width: 128, height: 192, rtl: data.rtl })
    here.postMessage({ job: data.job, pixels }, [pixels.data.buffer])
  } catch (error) {
    here.postMessage({ job: data.job, error: String(error) })
  }
}
