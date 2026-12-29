// Shared limits, errors, path safety, ordering, and range-reading primitives for every reading format.
import { open } from 'node:fs/promises'

/** Bytes, except for `entries`, `ratio` and `depth`. A bigger or stranger file than this is refused. */
export const LIMITS = Object.freeze({
  entries: 10000,
  directory: 8 << 20,
  page: 64 << 20,
  ratio: 200,
  depth: 24,
  xml: 256 << 10,
  textChapter: 8 << 20,
  /** All that is unpacked of a volume that has to be unpacked whole. */
  unpacked: 512 << 20,
  /** Up to here a volume is unpacked again for each page, and past it once for all of them. */
  inline: 16 << 20,
  /** Maximum whole-archive bytes read into WASM memory for solid/7z formats (phone vs desktop). */
  solidPhone: 64 << 20,
  solidDesktop: 192 << 20
})

/** `code` says what is wrong, and is what to look at. */
export class ComicError extends Error {
  constructor(/** @type {string} */ code) {
    super(code)
    this.name = 'ComicError'
    this.code = code
  }
}

/** @returns {never} */
export const fail = (/** @type {string} */ code) => {
  throw new ComicError(code)
}

export const PICTURE = /\.(?:jpe?g|png|webp|gif|avif)$/i
export const isInfo = (/** @type {string} */ name) => /(?:^|\/)comicinfo\.xml$/i.test(name)
/** Hidden files, what macOS and Windows leave behind, and thumbnails. */
export const skipped = (/** @type {string} */ name) => name.split('/').some((part) => (part.startsWith('.') && part !== '.') || /^(?:__macosx|thumbs?|thumbnails?)(?:\.\w+)?$/i.test(part))
/** Whether an archive entry name stays strictly relative and free of null bytes or drive letters. */
export const isSafePath = (/** @type {string} */ name) => !/^\/|^[a-z]:|(?:^|\/)\.\.(?:\/|$)|\0/i.test(name)

const collator = new Intl.Collator('en', { numeric: true })
/** Natural order, folder by folder: 2 before 10. @param {{ name: string }} a @param {{ name: string }} b */
export function ordered(a, b) {
  const x = a.name.split('/'), y = b.name.split('/')
  for (let i = 0; i < x.length && i < y.length; i++) {
    const by = collator.compare(x[i], y[i])
    if (by) return by
  }
  return x.length - y.length || (a.name < b.name ? -1 : 1)
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
/** node:zlib has one, but not the telephone. @param {Uint8Array} bytes */
export function crc32(bytes) {
  let c = -1
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

/** @param {import('node:fs/promises').FileHandle} file @param {number} from @param {number} length */
export async function range(file, from, length) {
  const bytes = Buffer.alloc(length)
  for (let done = 0; done < length;) {
    const { bytesRead } = await file.read(bytes, done, length - done, from + done)
    if (!bytesRead) fail('truncated')
    done += bytesRead
  }
  return bytes
}

/** Reads up to `length` bytes from the start of a file without failing on short files. @param {string} path @param {number} [length] */
export async function readHead(path, length = 64) {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const want = Math.min(size, length)
    if (!want) return Buffer.alloc(0)
    const buf = Buffer.alloc(want)
    const { bytesRead } = await file.read(buf, 0, want, 0)
    return buf.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

/**
 * Decodes an archive entry name: UTF-8 when declared or valid, then CP932 (Japanese Windows), then byte-for-byte Latin-1.
 * @param {Buffer} raw @param {boolean} [utf8]
 */
export function decodeName(raw, utf8 = false) {
  if (utf8) return raw.toString('utf8')
  for (const encoding of ['utf-8', 'shift_jis']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(raw)
    } catch {
      // not in this encoding
    }
  }
  return raw.toString('latin1')
}

/** Whether a ComicError represents DRM or password protection (never decrypted). @param {unknown} error */
export const isProtectedError = (error) => error instanceof ComicError && (error.code === 'encrypted' || error.code === 'drm')

/**
 * @typedef {'cbz' | 'folder' | 'cbt' | 'cbr' | 'cb7' | 'pdf' | 'epub' | 'mobi' | 'azw3' | 'fb2'} FormatId
 * @typedef {'pages' | 'pdf' | 'text'} BookMode
 * @typedef {'comic' | 'book'} VolumeKind
 * @typedef {{
 *   series?: string | null,
 *   number?: number | null,
 *   title?: string | null,
 *   rtl?: boolean | null,
 *   author?: string | null,
 *   year?: number | null,
 *   book?: boolean,
 *   kind?: VolumeKind,
 *   language?: string | null
 * }} BookMetadata
 * @typedef {{ id: string, title: string, href?: string, hash?: string, chapter: number }} TocEntry
 * @typedef {{ index: number, title: string, html: string, base?: string }} BookChapter
 * @typedef {{
 *   format: FormatId,
 *   mode: BookMode,
 *   kind?: VolumeKind,
 *   book?: boolean,
 *   pages: number,
 *   chapters?: number,
 *   strangers: number,
 *   page?: (number: number) => Promise<Buffer>,
 *   cover?: () => Promise<Buffer | null>,
 *   metadata?: () => Promise<Buffer | null>,
 *   deferredMetadata?: () => Promise<Buffer | null>,
 *   info?: () => Promise<BookMetadata | null>,
 *   toc?: () => Promise<TocEntry[]>,
 *   chapter?: (index: number) => Promise<BookChapter>,
 *   resource?: (href: string) => Promise<{ bytes: Buffer, type: string } | null>,
 *   close?: () => Promise<void> | void
 * }} BookSource
 * @typedef {{
 *   id: FormatId,
 *   extensions: readonly string[],
 *   mode: BookMode,
 *   match: (ctx: { path: string, ext: string, isDir: boolean, head: Buffer }) => boolean,
 *   open: (path: string) => Promise<BookSource>
 * }} FormatHandler
 */
