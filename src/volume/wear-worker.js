// The marks for a volume are prepared away from the drawing thread before its cover is shown.
import { volumeWear } from '../worn.js'

const here = /** @type {any} */ (self)
here.onmessage = (/** @type {MessageEvent<{ job: number, id: string, rtl: boolean }>} */ { data }) => {
  try {
    const pixels = volumeWear(data.id, 1, { width: 128, height: 192, rtl: data.rtl })
    here.postMessage({ job: data.job, pixels }, [pixels.data.buffer])
  } catch (error) {
    here.postMessage({ job: data.job, error: String(error) })
  }
}
