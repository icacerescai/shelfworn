// Pure-JS range-based PDF 1.0-2.0 inspector (Node 24 and Android WebView worker).
// Reads only trailer/xref/catalog/Pages/Info by ranges (supports classic xref tables AND compressed /XRef + /ObjStm streams),
// detects /Encrypt (never decrypts), and hands rendering off to pdfjs-dist in the page/reader.
import { open } from 'node:fs/promises'
import { fail, LIMITS, range } from './common.mjs'

const PDF_SIG = Buffer.from('%PDF-')
const MAX_XREF_CHAIN = 16
const MAX_OBJ_READ = 256 << 10
const MAX_STREAM = 8 << 20

/** Whether `head` contains a `%PDF-` header within its first 1024 bytes. @param {Buffer} head */
export const looksPdf = (head) => head.indexOf(PDF_SIG) >= 0 && head.indexOf(PDF_SIG) < 1024

/** Inflates a zlib/FlateDecode PDF stream using standard Web Streams (`DecompressionStream`), bounded to `limit`. @param {Buffer} packed @param {number} limit */
async function flate(packed, limit) {
  let at = 0
  const source = new ReadableStream({
    pull(ctrl) {
      if (at >= packed.length) return ctrl.close()
      ctrl.enqueue(packed.subarray(at, (at += 16 << 10)))
    }
  })
  const reader = source.pipeThrough(new DecompressionStream('deflate')).getReader()
  /** @type {Uint8Array[]} */
  const parts = []
  let total = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.length
      if (total > limit) {
        void reader.cancel().catch(() => {})
        fail('invalid_pdf')
      }
      parts.push(value)
    }
  } catch {
    fail('invalid_pdf')
  }
  return Buffer.concat(parts)
}

/** Reverses PNG Up/Sub/Average/Paeth row predictors used in PDF 1.5+ /XRef streams. @param {Buffer} raw @param {number} columns */
function unpng(raw, columns) {
  const rowSize = columns + 1
  if (columns <= 0 || raw.length % rowSize !== 0) return raw
  const rows = raw.length / rowSize
  const out = Buffer.alloc(rows * columns)
  for (let r = 0; r < rows; r++) {
    const filter = raw[r * rowSize]
    const src = r * rowSize + 1
    const dst = r * columns
    for (let c = 0; c < columns; c++) {
      const x = raw[src + c]
      const a = c > 0 ? out[dst + c - 1] : 0
      const b = r > 0 ? out[dst - columns + c] : 0
      const d = r > 0 && c > 0 ? out[dst - columns + c - 1] : 0
      let v = x
      if (filter === 1) v = (x + a) & 0xff
      else if (filter === 2) v = (x + b) & 0xff
      else if (filter === 3) v = (x + ((a + b) >> 1)) & 0xff
      else if (filter === 4) {
        const p = a + b - d
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - d)
        v = (x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : d)) & 0xff
      }
      out[dst + c] = v
    }
  }
  return out
}

/** Reads an unsigned big-endian integer of `width` bytes (0 means 0). @param {Buffer} b @param {number} off @param {number} width */
function readBE(b, off, width) {
  let v = 0
  for (let i = 0; i < width; i++) v = v * 256 + b[off + i]
  return v
}

/** Decodes a PDF string token (`(...)` or `<hex>`), handling UTF-16BE BOM and escapes. @param {string} text @param {number} at */
function decodePdfString(text, at) {
  while (at < text.length && /\s/.test(text[at])) at++
  if (text[at] === '<' && text[at + 1] !== '<') {
    const end = text.indexOf('>', at + 1)
    if (end < 0) return null
    const hex = text.slice(at + 1, end).replace(/\s+/g, '')
    const bytes = Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex')
    return bytesToText(bytes)
  }
  if (text[at] === '(') {
    /** @type {number[]} */
    const out = []
    let depth = 1, i = at + 1
    while (i < text.length && depth > 0) {
      const ch = text[i++]
      if (ch === '\\' && i < text.length) {
        const next = text[i++]
        if (next === 'n') out.push(10)
        else if (next === 'r') out.push(13)
        else if (next === 't') out.push(9)
        else if (next === 'b') out.push(8)
        else if (next === 'f') out.push(12)
        else if (next === '\r') { if (text[i] === '\n') i++ }
        else if (next === '\n') { /* line continuation */ }
        else if (/[0-7]/.test(next)) {
          let oct = next
          if (/[0-7]/.test(text[i] ?? '')) oct += text[i++]
          if (/[0-7]/.test(text[i] ?? '')) oct += text[i++]
          out.push(parseInt(oct, 8) & 0xff)
        } else out.push(next.charCodeAt(0) & 0xff)
      } else if (ch === '(') { depth++; out.push(40) }
      else if (ch === ')') { if (--depth > 0) out.push(41) }
      else out.push(ch.charCodeAt(0) & 0xff)
    }
    return bytesToText(Buffer.from(out))
  }
  return null
}

/** Converts PDF string bytes (UTF-16BE with BOM, UTF-8, or Latin-1) into trimmed text. @param {Buffer} bytes */
function bytesToText(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const raw = Buffer.from(bytes.subarray(2, bytes.length - ((bytes.length - 2) & 1)))
    return raw.swap16().toString('utf16le').replace(/\0/g, '').trim().slice(0, 300)
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return bytes.subarray(3).toString('utf8').replace(/\0/g, '').trim().slice(0, 300)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\0/g, '').trim().slice(0, 300)
  } catch {
    return bytes.toString('latin1').replace(/\0/g, '').trim().slice(0, 300)
  }
}

/** Extracts the balanced top-level `<< ... >>` dictionary starting at or after `from`. @param {string} text @param {number} [from] */
function extractDict(text, from = 0) {
  const start = text.indexOf('<<', from)
  if (start < 0) return ''
  let depth = 0, inStr = 0
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inStr) {
      if (c === '\\') { i++; continue }
      if (c === '(') inStr++
      else if (c === ')') inStr--
      continue
    }
    if (c === '(') { inStr = 1; continue }
    if (c === '<' && text[i + 1] === '<') { depth++; i++; continue }
    if (c === '>' && text[i + 1] === '>') {
      depth--; i++
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return text.slice(start)
}

/** Finds an indirect reference (`N G R`) for a `/Key` inside a PDF dictionary string. @param {string} dict @param {string} key */
function dictRef(dict, key) {
  const m = new RegExp(`/${key}\\s+(\\d+)\\s+(\\d+)\\s+R\\b`).exec(dict)
  return m ? Number(m[1]) : null
}

/** Finds an integer value for `/Key` inside a PDF dictionary string. @param {string} dict @param {string} key */
function dictInt(dict, key) {
  const m = new RegExp(`/${key}\\s+(\\d+)\\b(?!\\s+\\d+\\s+R)`).exec(dict)
  return m ? Number(m[1]) : null
}

/** Finds an array of integers `/Key [a b ...]` inside a PDF dictionary string. @param {string} dict @param {string} key */
function dictIntArray(dict, key) {
  const m = new RegExp(`/${key}\\s*\\[([^\\]]+)\\]`).exec(dict)
  return m ? m[1].trim().split(/\s+/).map(Number).filter(Number.isFinite) : null
}

/** Parses `D:YYYY...` or 4-digit year from a PDF date string. @param {string | null} s */
function pdfYear(s) {
  if (!s) return null
  const m = /(?:^D:)?([12]\d{3})/.exec(s.trim())
  return m ? Number(m[1]) : null
}

/**
 * Inspects a PDF strictly by ranges to extract page count, metadata, reading direction, and encryption status.
 * @param {string} path
 * @returns {Promise<import('./common.mjs').BookSource>}
 */
export async function openPdf(path) {
  const fh = await open(path, 'r')
  /** @type {number} */
  let numPages = 0
  /** @type {import('./common.mjs').BookMetadata} */
  const meta = { kind: 'book', book: true }
  let comicSignals = ''
  try {
    const { size } = await fh.stat()
    if (size < 16) fail('invalid_pdf')
    const head = await range(fh, 0, Math.min(size, 1024))
    const pdfStart = head.indexOf(PDF_SIG)
    if (pdfStart < 0) fail('invalid_pdf')

    const tailLen = Math.min(size, 65536)
    const tail = await range(fh, size - tailLen, tailLen)
    const tailText = tail.toString('latin1')
    const sxMatches = [...tailText.matchAll(/startxref\s+(\d+)/g)]
    if (!sxMatches.length) fail('invalid_pdf')
    let xrefOffset = pdfStart + Number(sxMatches[sxMatches.length - 1][1])

    /** @type {Map<number, { type: 1, offset: number } | { type: 2, stmObj: number, index: number }>} */
    const xref = new Map()
    /** @type {number | null} */
    let rootRef = null
    /** @type {number | null} */
    let infoRef = null
    let encrypted = false
    /** Whether what is read is the last revision: what an earlier one says of its lock does not count, as pdf.js has it. */
    let newest = true
    const seenXref = new Set()

    /** Reads raw bytes of an object starting at `offset` (up to `MAX_OBJ_READ`). @param {number} offset @param {number} [len] */
    const readChunk = async (offset, len = MAX_OBJ_READ) => {
      if (offset < 0 || offset >= size) fail('truncated')
      return range(fh, offset, Math.min(len, size - offset))
    }

    /** Parses a PDF 1.5+ /XRef stream at `offset`. @param {number} offset */
    const parseXrefStream = async (offset) => {
      const probe = await readChunk(offset, 65536)
      const pText = probe.toString('latin1')
      const dict = extractDict(pText)
      if (!/\/Type\s*\/XRef\b/.test(dict)) fail('invalid_pdf')
      if (newest && /\/Encrypt\b/.test(dict)) encrypted = true
      rootRef ??= dictRef(dict, 'Root')
      infoRef ??= dictRef(dict, 'Info')
      const prev = dictInt(dict, 'Prev')
      const w = dictIntArray(dict, 'W')
      const streamLen = dictInt(dict, 'Length')
      if (!w || w.length !== 3 || streamLen === null || streamLen > MAX_STREAM) fail('invalid_pdf')
      const stmIdx = pText.indexOf('stream')
      if (stmIdx < 0) fail('invalid_pdf')
      let dataOff = stmIdx + 6
      if (probe[dataOff] === 13 && probe[dataOff + 1] === 10) dataOff += 2
      else if (probe[dataOff] === 10 || probe[dataOff] === 13) dataOff += 1
      const rawStm = await readChunk(offset + dataOff, streamLen)
      /** @type {Buffer} */
      let decoded = /\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(dict) ? await flate(rawStm, MAX_STREAM) : rawStm
      const predictor = dictInt(dict, 'Predictor') ?? 1
      const columns = dictInt(dict, 'Columns') ?? (w[0] + w[1] + w[2])
      if (predictor >= 10) decoded = unpng(decoded, columns)
      const stride = w[0] + w[1] + w[2]
      if (stride <= 0) fail('invalid_pdf')
      const indexArr = dictIntArray(dict, 'Index') ?? [0, dictInt(dict, 'Size') ?? Math.floor(decoded.length / stride)]
      let pos = 0
      for (let i = 0; i + 1 < indexArr.length; i += 2) {
        const first = indexArr[i], count = indexArr[i + 1]
        for (let k = 0; k < count && pos + stride <= decoded.length; k++) {
          const type = w[0] ? readBE(decoded, pos, w[0]) : 1
          const f2 = readBE(decoded, pos + w[0], w[1])
          const f3 = readBE(decoded, pos + w[0] + w[1], w[2])
          const objNum = first + k
          if (!xref.has(objNum)) {
            if (type === 1) xref.set(objNum, { type: 1, offset: pdfStart + f2 })
            else if (type === 2) xref.set(objNum, { type: 2, stmObj: f2, index: f3 })
          }
          pos += stride
        }
      }
      return prev
    }

    /** Parses a classic ASCII xref table at `offset`. @param {number} offset */
    const parseClassicXref = async (offset) => {
      // Read enough to reach `trailer <<...>>` (capped at 4 MiB for giant classic xrefs).
      let len = Math.min(size - offset, 128 << 10)
      let text = ''
      let trailerIdx = -1
      while (len <= Math.min(size - offset, 4 << 20)) {
        text = (await readChunk(offset, len)).toString('latin1')
        trailerIdx = text.indexOf('trailer')
        if (trailerIdx >= 0 && text.indexOf('>>', trailerIdx) >= 0) break
        if (len === size - offset) break
        len = Math.min(size - offset, len * 2)
      }
      if (trailerIdx < 0) fail('invalid_pdf')
      // A line may end in a carriage return alone, and in one file some do and others do not.
      const table = text.slice(4, trailerIdx).trim().split(/\r\n?|\n/)
      let curObj = 0, left = 0
      for (const rawLine of table) {
        const line = rawLine.trim()
        if (!line) continue
        if (left === 0) {
          const h = /^(\d+)\s+(\d+)$/.exec(line)
          if (h) { curObj = Number(h[1]); left = Number(h[2]) }
          continue
        }
        const entry = /^(\d{10})\s+(\d{5})\s+([nf])/.exec(line)
        if (entry && entry[3] === 'n' && !xref.has(curObj)) {
          xref.set(curObj, { type: 1, offset: pdfStart + Number(entry[1]) })
        }
        curObj++
        left--
      }
      const dict = extractDict(text, trailerIdx)
      if (newest && /\/Encrypt\b/.test(dict)) encrypted = true
      rootRef ??= dictRef(dict, 'Root')
      infoRef ??= dictRef(dict, 'Info')
      const xrefStm = dictInt(dict, 'XRefStm')
      if (xrefStm !== null && !seenXref.has(pdfStart + xrefStm)) {
        seenXref.add(pdfStart + xrefStm)
        await parseXrefStream(pdfStart + xrefStm).catch(() => {})
      }
      return dictInt(dict, 'Prev')
    }

    for (let step = 0; step < MAX_XREF_CHAIN && xrefOffset >= 0 && xrefOffset < size; step++) {
      if (seenXref.has(xrefOffset)) break
      seenXref.add(xrefOffset)
      const peek = (await readChunk(xrefOffset, 32)).toString('latin1').trimStart()
      const prev = peek.startsWith('xref') ? await parseClassicXref(xrefOffset) : await parseXrefStream(xrefOffset)
      if (encrypted) fail('encrypted')
      newest = false
      if (prev === null) break
      xrefOffset = pdfStart + prev
    }

    if (encrypted) fail('encrypted')
    if (rootRef === null) fail('invalid_pdf')

    /** Cache of decompressed /ObjStm object streams. @type {Map<number, Map<number, string>>} */
    const objStreams = new Map()

    /** Resolves an indirect object `objNum` as Latin-1 text (from direct offset or compressed /ObjStm). @param {number} objNum @returns {Promise<string>} */
    const readObject = async (objNum) => {
      const loc = xref.get(objNum)
      if (!loc) return ''
      if (loc.type === 1) {
        const chunk = (await readChunk(loc.offset, 32 << 10)).toString('latin1')
        const end = chunk.indexOf('endobj')
        return end >= 0 ? chunk.slice(0, end) : chunk
      }
      let stm = objStreams.get(loc.stmObj)
      if (!stm) {
        stm = new Map()
        const stmLoc = xref.get(loc.stmObj)
        if (stmLoc?.type === 1) {
          const probe = await readChunk(stmLoc.offset, 65536)
          const pText = probe.toString('latin1')
          const dict = extractDict(pText)
          const n = dictInt(dict, 'N') ?? 0
          const first = dictInt(dict, 'First') ?? 0
          let streamLen = dictInt(dict, 'Length')
          if (streamLen === null) {
            const lenRef = dictRef(dict, 'Length')
            if (lenRef !== null) {
              const lenObj = await readObject(lenRef)
              const m = /obj\s+(\d+)/.exec(lenObj)
              if (m) streamLen = Number(m[1])
            }
          }
          const stmIdx = pText.indexOf('stream')
          if (stmIdx >= 0 && streamLen !== null && streamLen <= MAX_STREAM) {
            let dataOff = stmIdx + 6
            if (probe[dataOff] === 13 && probe[dataOff + 1] === 10) dataOff += 2
            else if (probe[dataOff] === 10 || probe[dataOff] === 13) dataOff += 1
            const rawStm = await readChunk(stmLoc.offset + dataOff, streamLen)
            const decoded = (/\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(dict) ? await flate(rawStm, MAX_STREAM) : rawStm).toString('latin1')
            const headerNums = decoded.slice(0, first).trim().split(/\s+/).map(Number)
            for (let i = 0; i < n && i * 2 + 1 < headerNums.length; i++) {
              const id = headerNums[i * 2]
              const relStart = first + headerNums[i * 2 + 1]
              const relEnd = i + 1 < n && (i + 1) * 2 + 1 < headerNums.length ? first + headerNums[(i + 1) * 2 + 1] : decoded.length
              stm.set(id, decoded.slice(relStart, relEnd))
            }
          }
        }
        objStreams.set(loc.stmObj, stm)
      }
      return stm.get(objNum) ?? ''
    }

    const catalogObj = await readObject(rootRef)
    const catalogDict = extractDict(catalogObj)
    const pagesRef = dictRef(catalogDict, 'Pages')
    if (pagesRef === null) fail('invalid_pdf')
    const pagesDict = extractDict(await readObject(pagesRef))
    const count = dictInt(pagesDict, 'Count')
    if (count === null || count <= 0) fail('no_pages')
    if (count > LIMITS.entries) fail('too_many_entries')
    numPages = count

    // Reading direction from /ViewerPreferences /Direction (/R2L or /L2R)
    let vpDict = ''
    const vpRef = dictRef(catalogDict, 'ViewerPreferences')
    if (vpRef !== null) vpDict = extractDict(await readObject(vpRef))
    else {
      const vpPos = catalogDict.indexOf('/ViewerPreferences')
      if (vpPos >= 0) vpDict = extractDict(catalogDict, vpPos)
    }
    if (/\/Direction\s*\/R2L\b/.test(vpDict)) meta.rtl = true
    else if (/\/Direction\s*\/L2R\b/.test(vpDict)) meta.rtl = false

    // Metadata from /Info dictionary
    if (infoRef !== null) {
      const infoDict = extractDict(await readObject(infoRef))
      /** @param {string} key */
      const readField = async (key) => {
        const ref = dictRef(infoDict, key)
        if (ref !== null) {
          const obj = await readObject(ref)
          const body = obj.replace(/^\s*\d+\s+\d+\s+obj\b/, '')
          return decodePdfString(body, 0)
        }
        const m = new RegExp(`/${key}(?![A-Za-z0-9])`).exec(infoDict)
        return m ? decodePdfString(infoDict, m.index + m[0].length) : null
      }
      const title = await readField('Title')
      const author = await readField('Author')
      const created = await readField('CreationDate')
      const subject = await readField('Subject')
      const keywords = await readField('Keywords')
      const creator = await readField('Creator')
      const producer = await readField('Producer')
      if (title) meta.title = title
      if (author) meta.author = author
      const yr = pdfYear(created)
      if (yr) meta.year = yr
      comicSignals = [title, subject, keywords, creator, producer].filter(Boolean).join(' ')
    }
  } finally {
    await fh.close()
  }

  const isComicPdf = meta.rtl === true || /\b(?:manga|comics?|cbz|cbr|kcc|kindle\s*comic|hakuneko|tachiyomi|graphic\s+novel|bande\s+dessin|historieta|manhwa|manhua)\b/i.test(comicSignals)
  /** @type {import('./common.mjs').VolumeKind} */
  const kind = isComicPdf ? 'comic' : 'book'
  meta.kind = kind
  meta.book = kind === 'book'

  return {
    format: 'pdf',
    mode: 'pdf',
    kind,
    book: kind === 'book',
    pages: numPages,
    strangers: 0,
    info: async () => meta
  }
}
