// The worker that opens the picked files: asked for a file, it says what volume it is; asked for a page, it gives it.
import { openVolume } from '../../../server/library/comics/volume.mjs'
import { put } from './picked.js'

/** @type {Map<string, Awaited<ReturnType<typeof openVolume>>>} */
const volumes = new Map()
const here = /** @type {any} */ (self)
here.onmessage = async (/** @type {MessageEvent<{ job: number, file?: File, id: string, n: number }>} */ { data: { job, file, id, n } }) => {
  try {
    if (file) {
      const opened = await openVolume(put(file), id)
      volumes.set(id, opened)
      return here.postMessage({ job, volume: opened.volume })
    }
    const { bytes, type, width, height } = await /** @type {Awaited<ReturnType<typeof openVolume>>} */ (volumes.get(id)).page(n)
    here.postMessage({ job, blob: new Blob([/** @type {any} */ (bytes)], { type }), width, height })
  } catch (error) {
    here.postMessage({ job, error: String(/** @type {any} */ (error).code ?? error) })
  }
}
