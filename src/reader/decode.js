// Works for the reader away from the page, in a worker. It opens the pictures of the pages: as large as they are seen, and very small, for when they go past.
// And it works out the sound of paper, once.
import { makePaper } from './paper.js'

/** @typedef {{ job: number, blob: Blob, one: [number, number] | null, double: [number, number] | null, small: [number, number] | null, keep: boolean, cover?: number }} Job `cover`: instead of all that, only a file with the front of the volume so many pixels wide; `one` and `double`: the room a page has, and a drawing over two; `keep`: give the small one back as a file too */
/** @typedef {{ job: number, error?: string, width: number, height: number, sharp?: ImageBitmap, small?: ImageBitmap, file?: Blob }} Done */

/** @param {Job} job @returns {Promise<Done>} */
async function open({ job, blob, one, double, small, keep, cover }) {
  const whole = await createImageBitmap(blob)
  const { width, height } = whole
  /** @type {Done} */
  const done = { job, width, height }
  if (cover) {
    // Of a jacket that is drawn whole, the front is about half.
    const part = Math.min(1, cover / (width > height ? width / 2 : width))
    const paper = new OffscreenCanvas(Math.max(1, Math.round(width * part)), Math.max(1, Math.round(height * part)))
    const at = await createImageBitmap(whole, { resizeWidth: paper.width, resizeHeight: paper.height, resizeQuality: 'high' })
    paper.getContext('2d')?.drawImage(at, 0, 0)
    whole.close()
    return { ...done, small: at, file: await paper.convertToBlob({ type: 'image/webp', quality: 0.85 }) }
  }
  if (small) {
    done.small = await createImageBitmap(whole, { resizeWidth: small[0], resizeHeight: small[1], resizeQuality: 'medium' })
    if (keep) {
      const paper = new OffscreenCanvas(small[0], small[1])
      paper.getContext('2d')?.drawImage(done.small, 0, 0)
      done.file = await paper.convertToBlob({ type: 'image/webp', quality: 0.7 })
    }
  }
  const room = width > height ? double : one
  if (!room) whole.close()
  else {
    const part = Math.min(1, room[0] / width, room[1] / height)
    if (part === 1) done.sharp = whole
    else {
      done.sharp = await createImageBitmap(whole, { resizeWidth: Math.round(width * part), resizeHeight: Math.round(height * part), resizeQuality: 'high' })
      whole.close()
    }
  }
  return done
}

const here = /** @type {any} */ (self)
here.onmessage = async (/** @type {MessageEvent<Job | { rate: number }>} */ { data }) => {
  if ('rate' in data) {
    const pieces = makePaper(data.rate)
    return here.postMessage(pieces, Object.values(pieces).flat().map((d) => d.buffer))
  }
  const done = await open(data).catch((error) => /** @type {Done} */ ({ job: data.job, error: String(error), width: 0, height: 0 }))
  here.postMessage(done, [done.sharp, done.small].filter(Boolean))
}
