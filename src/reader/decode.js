// Works for the reader away from the page, in a worker. It opens the pictures of the pages: as large as they are seen, and very small, for when they go past.
// opener.js gives it one at a time: open, a page takes four bytes a pixel, and a few large ones together are more than a telephone gives.

/** @typedef {{ job: number, data: Blob | ArrayBuffer, one: [number, number] | null, double: [number, number] | null, small: [number, number] | null, keep: boolean, cover?: number }} Job `cover`: instead of all that, only a file with the front of the volume so many pixels wide; `one` and `double`: the room a page has, and a drawing over two; `keep`: give the small one back as a file too */
/** @typedef {{ job: number, error?: string, width: number, height: number, sharp?: ImageBitmap, small?: ImageBitmap, file?: Blob, more?: boolean }} Done `more`: the rest is still to come: of a cover its picture is given first, for whoever waits to see it, and then its file */

/** Pixels from which a JPEG is opened smaller to begin with, if it is not wanted whole: its format can do that, and it takes a quarter of the memory. */
const LARGE = 12e6
/** What a JPEG says of its own size, from the start of its file, or null. @param {ArrayBuffer} data */
function jpegSize(data) {
  const b = new DataView(data)
  if (b.byteLength < 4 || b.getUint16(0) !== 0xffd8) return null
  for (let at = 2; at + 9 < b.byteLength && b.getUint8(at) === 0xff; at += 2 + b.getUint16(at + 2)) {
    const kind = b.getUint8(at + 1)
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { height: b.getUint16(at + 5), width: b.getUint16(at + 7) }
  }
  return null
}
/** The picture, and how large it really is: a very large one comes smaller, but no smaller than it is wanted. @param {Job} job @returns {Promise<{ whole: ImageBitmap, width: number, height: number }>} */
async function opened({ data, one, double, cover }) {
  const size = data instanceof Blob ? null : jpegSize(data)
  if (size && size.width * size.height > LARGE && 'ImageDecoder' in globalThis) {
    const { width, height } = size
    const room = width > height ? double : one
    const part = Math.min(1, cover ? cover / (width > height ? width / 2 : width) : room ? Math.min(room[0] / width, room[1] / height) : 0.1)
    const decoder = new ImageDecoder({ data: /** @type {ArrayBuffer} */ (data), type: 'image/jpeg', desiredWidth: Math.max(1, Math.round(width * part)), desiredHeight: Math.max(1, Math.round(height * part)) })
    try {
      const { image } = await decoder.decode()
      const whole = await createImageBitmap(image)
      image.close()
      // One that says it is turned has its sides changed over here, as anywhere else it is shown.
      const turned = (whole.width > whole.height) !== (width > height)
      return { whole, width: turned ? height : width, height: turned ? width : height }
    } catch {
      // As any other, then.
    } finally {
      decoder.close()
    }
  }
  const whole = await createImageBitmap(data instanceof Blob ? data : new Blob([data]))
  return { whole, width: whole.width, height: whole.height }
}

/** @param {Job} what @param {(done: Done) => void} soon given what is ready before the rest @returns {Promise<Done>} */
async function open(what, soon) {
  const { job, one, double, small, keep, cover } = what
  const { whole, width, height } = await opened(what)
  /** @type {Done} */
  const done = { job, width, height }
  if (cover) {
    // Of a jacket that is drawn whole, the front is about half.
    const part = Math.min(1, cover / (width > height ? width / 2 : width))
    const paper = new OffscreenCanvas(Math.max(1, Math.round(width * part)), Math.max(1, Math.round(height * part)))
    const at = await createImageBitmap(whole, { resizeWidth: paper.width, resizeHeight: paper.height, resizeQuality: 'high' })
    paper.getContext('2d', { willReadFrequently: true })?.drawImage(at, 0, 0) // not on the card: it is only packed
    whole.close()
    soon({ ...done, small: at })
    return { ...done, file: await paper.convertToBlob({ type: 'image/webp', quality: 0.85 }) }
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
    if (Math.round(width * part) === whole.width) done.sharp = whole
    else {
      done.sharp = await createImageBitmap(whole, { resizeWidth: Math.round(width * part), resizeHeight: Math.round(height * part), resizeQuality: 'high' })
      whole.close()
    }
  }
  return done
}

const here = /** @type {any} */ (self)
here.onmessage = async (/** @type {MessageEvent<Job>} */ { data }) => {
  const soon = (/** @type {Done} */ done) => here.postMessage({ ...done, more: true }, [done.small])
  const done = await open(data, soon).catch((error) => /** @type {Done} */ ({ job: data.job, error: String(error), width: 0, height: 0 }))
  here.postMessage(done, [done.sharp, done.small].filter(Boolean))
}
