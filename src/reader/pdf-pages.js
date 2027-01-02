// On-demand PDF rendering via pdfjs-dist (Apache-2.0) over Shelfworn's bounded range endpoint.
// Draws only requested pages near the current page, calls page.cleanup() after each render, and never executes PDF JavaScript.

/** @typedef {{ id: string, pages: number }} PdfVolume */

/** @type {Promise<any> | null} */
let pdfjsPromise = null

/** Lazily loads pdfjs-dist from `/vendor/pdfjs/` only when a PDF is actually rendered. */
async function loadPdfJs() {
  if (!pdfjsPromise) {
    // Dynamic URL keeps esbuild from bundling pdfjs-dist into src/main.js on Android or desktop.
    const url = '/vendor/pdfjs/build/pdf.min.mjs'
    pdfjsPromise = import(/* @vite-ignore */ url).then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = '/src/reader/pdf-worker.js'
      return mod
    }).catch((error) => {
      pdfjsPromise = null
      throw error
    })
  }
  return pdfjsPromise
}

/** Fetches `[from, from + length)` of a volume from `/api/comic-range/:id`. @param {string} id @param {number} from @param {number} length */
async function fetchRange(id, from, length) {
  const res = await fetch(`/api/comic-range/${id}?from=${from}&length=${length}`)
  if (!res.ok) throw new Error(`pdf range ${from}+${length}: ${res.status}`)
  const size = Number(res.headers.get('x-size') || '0')
  return { bytes: new Uint8Array(await res.arrayBuffer()), size }
}

/** Maximum bytes asked per `/api/comic-range/:id` request (within shelf.mjs and Android MusicFiles.read 2 MiB caps). */
export const MAX_PDF_RANGE = 1 << 20

/**
 * Fetches `[begin, min(end, total))` in sub-requests of at most `maxChunk` bytes and returns one contiguous `Uint8Array`.
 * Keeps large PDF streams (> 2 MiB) within the server/Android range cap while satisfying PDFDataRangeTransport's contract.
 * @param {(from: number, length: number) => Promise<{ bytes: Uint8Array }>} fetchSlice
 * @param {number} total @param {number} begin @param {number} end @param {number} [maxChunk]
 * @returns {Promise<Uint8Array>}
 */
export async function readChunkedRange(fetchSlice, total, begin, end, maxChunk = MAX_PDF_RANGE) {
  const stop = Math.min(end, total)
  const len = stop - begin
  if (len <= 0) return new Uint8Array(0)
  const out = new Uint8Array(len)
  let filled = 0
  while (filled < len) {
    const want = Math.min(maxChunk, len - filled)
    const { bytes } = await fetchSlice(begin + filled, want)
    // pdf.js waits for ever for what is missing of a part.
    if (bytes.length !== want) throw new Error(`pdf range ${begin + filled}+${want}: ${bytes.length} came`)
    out.set(bytes, filled)
    filled += bytes.length
  }
  return out
}

/** Parts of a file asked for at once. Of a file that lists its pages one after another pdf.js wants one for each, all together, and Android refuses those that come after a thousand. */
const AT_ONCE = 6

/** Up to this size a damaged file is looked through whole for its pages: it is all in memory for that. */
const MOST_MENDED = 200 << 20

/**
 * Where the file says its table of objects is, as `[from, to)`: the number after the last `startxref`.
 * @param {string} id @param {number} total @returns {Promise<[number, number]>}
 */
async function tableSaid(id, total) {
  const from = Math.max(0, total - 2048)
  const { bytes } = await fetchRange(id, from, total - from)
  const said = [...new TextDecoder('latin1').decode(bytes).matchAll(/startxref\s+(\d+)/g)].at(-1)
  if (!said) throw new Error('pdf without startxref')
  const end = from + said.index + said[0].length
  return [end - said[1].length, end]
}

/**
 * Opens a pdfjs loading task backed strictly by range requests (no full-file download, no PDF JS).
 * pdf.js cannot be told that a part of the file did not come, and whatever needed it would never end: `whole` gives what it
 * is given, or an error once a part is lost. The task is of no use from then on, which is when `spoilt` is called.
 * pdf.js looks for the objects by itself when there is no table where the file says, but not when the table is there and is
 * wrong about some: with `mend` it is told that the table is where there is none.
 * @param {string} id @param {() => void} [spoilt] @param {boolean} [mend] @param {AbortSignal} [gone] nobody wants it any more: what is not read yet is not read
 */
async function openPdfTask(id, spoilt = () => {}, mend = false, gone) {
  const pdfjs = await loadPdfJs()
  const probe = await fetchRange(id, 0, 65536)
  const total = probe.size
  if (!total) throw new Error('empty pdf')
  if (mend && total > MOST_MENDED) throw new Error('pdf too large to mend')
  const said = mend ? await tableSaid(id, total) : null
  gone?.throwIfAborted()
  /** @param {number} begin @param {Uint8Array} bytes */
  const given = (begin, bytes) => (said ? bytes.fill(48, Math.max(0, said[0] - begin), Math.max(0, said[1] - begin)) : bytes)

  /** @type {(error: Error) => void} */
  let lose
  const lost = /** @type {Promise<never>} */ (new Promise((_, reject) => { lose = reject }))
  lost.catch(spoilt)
  const whole = /** @template T @param {Promise<T>} what */ (what) => Promise.race([what, lost])

  /** Those whose turn has not come. @type {(() => Promise<void>)[]} */
  let waiting = []
  let busy = 0
  async function next() {
    if (busy >= AT_ONCE) return
    busy++
    for (let part = waiting.shift(); part; part = waiting.shift()) await part()
    busy--
  }

  class RangeTransport extends pdfjs.PDFDataRangeTransport {
    /** @param {number} length @param {Uint8Array} initialData */
    constructor(length, initialData) {
      super(length, initialData)
    }
    /** @param {number} begin @param {number} end */
    requestDataRange(begin, end) {
      waiting.push(() => readChunkedRange((from, length) => fetchRange(id, from, length), total, begin, end)
        .then((bytes) => this.onDataRange(begin, given(begin, bytes)))
        .catch((error) => {
          waiting = []
          lose(error)
        }))
      void next()
    }
  }

  gone?.addEventListener('abort', () => {
    waiting = []
    lose(new Error('pdf closed'))
  })
  const transport = new RangeTransport(total, given(0, probe.bytes))
  const task = pdfjs.getDocument({
    range: transport,
    length: total,
    rangeChunkSize: 65536,
    disableAutoFetch: true,
    disableStream: true,
    enableScripting: false,
    isEvalSupported: false,
    wasmUrl: '/vendor/pdfjs/wasm/',
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    // Which character each code is, in a Japanese PDF that only names its font: without them nothing of it is drawn.
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true
  })
  try {
    return { task, doc: await whole(task.promise), whole }
  } catch (error) {
    void task.destroy().catch(() => {})
    throw error
  }
}

/** A page goes to who draws it as a file that nobody keeps: what counts is how soon it is made, and as WebP it takes over ten times as long, more than drawing the page. */
const HANDED = { type: 'image/jpeg', quality: 0.95 }

/**
 * What a canvas has, as a file. On Android it may never come while nothing on the screen moves: the browser makes it between
 * two pictures of the screen, so until it is there they are asked for.
 * @template T @param {Promise<T>} file @returns {Promise<T>}
 */
async function pressed(file) {
  let waits = 'requestAnimationFrame' in globalThis
  const again = () => { if (waits) requestAnimationFrame(again) }
  again()
  try {
    return await file
  } finally {
    waits = false
  }
}

/** Renders a single PDF page onto a fresh canvas scaled to fit `maxSide` px, returning a JPEG Blob and pixel dimensions. @param {any} doc @param {number} pageNumber1Based @param {number} maxSide */
async function renderPageBlob(doc, pageNumber1Based, maxSide) {
  const page = await doc.getPage(pageNumber1Based)
  try {
    // In place of a first page that is not there pdf.js gives an empty one, which is of no object of the file.
    if (!page.ref && !(await page.getOperatorList()).fnArray.length) throw new Error('pdf page lost')
    const base = page.getViewport({ scale: 1 })
    const longest = Math.max(base.width, base.height, 1)
    const scale = Math.min(4, maxSide / longest)
    const vp = page.getViewport({ scale })
    const width = Math.max(1, Math.round(vp.width))
    const height = Math.max(1, Math.round(vp.height))
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(width, height)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('no 2d context')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      await page.render({ canvasContext: ctx, viewport: vp }).promise
      const blob = await pressed(canvas.convertToBlob(HANDED))
      return { data: blob, width, height }
    }
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('no 2d context')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    await page.render({ canvasContext: ctx, viewport: vp }).promise
    const blob = await pressed(new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), HANDED.type, HANDED.quality)))
    canvas.width = canvas.height = 0
    return { data: /** @type {Blob} */ (blob), width, height }
  } finally {
    page.cleanup()
  }
}

/**
 * Renders one PDF page (e.g. cover = 0) and immediately destroys the PDF session so no memory is retained on the shelf.
 * @param {string} id @param {number} pageIndex0Based @param {number} [maxSide]
 * @returns {Promise<{ data: Blob, width: number, height: number }>}
 */
export async function renderSinglePdfPage(id, pageIndex0Based, maxSide = 1280) {
  const { task, doc, whole } = await openPdfTask(id)
  try {
    return await whole(renderPageBlob(doc, pageIndex0Based + 1, maxSide))
  } finally {
    await task.destroy().catch(() => {})
  }
}

/** @typedef {{ title: string, page: number }} Chapter `page`: from 0 */
const MOST = 500 // of them that are listed: a file can say that it has any number

/** The chapters of a PDF with those inside each one after it, in the order of its list. @param {any} doc @returns {Promise<Chapter[]>} */
export async function chaptersOf(doc) {
  /** @type {Chapter[]} */
  const out = []
  const left = [...(await doc.getOutline() ?? [])]
  for (let seen = 0; left.length && seen < MOST; seen++) {
    const { title, dest, items } = left.shift()
    left.unshift(...(items ?? []))
    const text = String(title ?? '').replace(/\s+/g, ' ').trim()
    // One that leads nowhere is no reason to be without the rest.
    const page = text ? await pageOf(doc, dest).catch(() => -1) : -1
    if (Number.isInteger(page) && page >= 0 && page < doc.numPages) out.push({ title: text, page })
  }
  return out
}
/** @param {any} doc @param {string | unknown[] | null} dest its name, or itself @returns {Promise<number>} */
async function pageOf(doc, dest) {
  const at = (typeof dest === 'string' ? await doc.getDestination(dest) : dest)?.[0]
  return typeof at === 'number' ? at : at ? doc.getPageIndex(at) : -1
}

/** Pages whose picture a session keeps, pressed: the ones the volume opens at are asked for again by its reader, and its cover. */
const KEPT = 3

/**
 * Opens one PDF session for a volume that is out of the shelf, for its cover, the pages it opens at and its reader: pdf.js
 * looks at every page of some files before it gives any, so a large one is opened once. It renders only the pages requested,
 * one at a time, calling `page.cleanup()` after every page, and destroys the worker when closed.
 * @param {PdfVolume} volume @param {boolean} handheld
 */
export function createPdfSession(volume, handheld) {
  const maxSide = handheld ? 1600 : 2400
  /** @type {ReturnType<typeof openPdfTask> | null} */
  let opened = null
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve()
  /** The person went back, and it is put away. */
  const closed = new AbortController()
  /** The last ones asked for, the oldest first. @type {Map<number, Promise<{ data: Blob, width: number, height: number }>>} */
  const kept = new Map()
  /** Whether its table of objects is not to be believed, and whether that was tried. */
  let [mend, tried] = [false, false]

  function get() {
    if (opened) return opened
    // Once it is of no use, the next page opens another.
    const mine = opened = openPdfTask(volume.id, () => { if (opened === mine) void leave() }, mend, closed.signal)
    mine.catch(() => { if (opened === mine) opened = null })
    return mine
  }
  async function leave() {
    const it = opened
    opened = null
    await (await it?.catch(() => null))?.task.destroy().catch(() => {})
  }

  async function draw(/** @type {number} */ n) {
    if (closed.signal.aborted) throw new Error('pdf closed')
    const { doc, whole } = await get()
    return whole(renderPageBlob(doc, n + 1, maxSide))
  }

  return {
    /** @param {number} n 0-based page index */
    picture(n) {
      const was = kept.get(n)
      if (was) return was
      const job = queue.then(() => draw(n).catch(async (error) => {
        // That is how the worker of pdf.js says that what the file has there makes no sense. A table that is wrong about one
        // object also hides the pages that come after it.
        if (tried || error?.name !== 'UnknownErrorException') throw error
        mend = tried = true
        await leave()
        await get().catch(() => { mend = false })
        return draw(n)
      }))
      queue = job.catch(() => { if (kept.get(n) === job) kept.delete(n) })
      kept.set(n, job)
      if (kept.size > KEPT) kept.delete(/** @type {number} */ (kept.keys().next().value))
      return job
    },
    /** Its chapters, as the file lists them, those that say which page they begin at. One that lists none, or cannot be asked, has none. @returns {Promise<Chapter[]>} */
    async chapters() {
      try {
        const { doc, whole } = await get()
        return await whole(chaptersOf(doc))
      } catch {
        return []
      }
    },
    async close() {
      closed.abort()
      kept.clear()
      await leave()
    }
  }
}
