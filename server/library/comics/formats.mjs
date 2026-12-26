// Common registry of reading formats. Every format registers here and opens through `openSource(path)`.
import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { fail, readHead } from './common.mjs'
import { looksEpub, openEpub } from './epub.mjs'
import { openFolder, openZip } from './pages.mjs'
import { looksPdf, openPdf } from './pdf.mjs'
import { looksRar, openRar } from './rar.mjs'
import { looksSevenZ, openSevenZ } from './sevenz.mjs'
import { looksTar, openTar } from './tar.mjs'

/** @typedef {import('./common.mjs').FormatHandler} FormatHandler */
/** @typedef {import('./common.mjs').BookSource} BookSource */
/** @typedef {import('./common.mjs').FormatId} FormatId */

/** @type {FormatHandler[]} */
const handlers = []

/** Formats recognized as reading files even when not supported (shown as skipped, never silently ignored). */
const KNOWN_OTHER = new Set(['.cbr', '.cb7', '.cbt', '.cba', '.rar', '.7z', '.pdf', '.epub', '.mobi', '.azw', '.azw3', '.kfx', '.djvu', '.fb2'])

/** Registers a reading format handler (idempotent by `id`). @param {FormatHandler} handler */
export function registerFormat(handler) {
  const index = handlers.findIndex((h) => h.id === handler.id)
  if (index >= 0) handlers[index] = handler
  else handlers.push(handler)
}

/** Returns all registered format handlers in priority order. */
export const registeredFormats = () => /** @type {readonly FormatHandler[]} */ (handlers)

/** Lowercased file extensions handled by at least one registered format. */
export function supportedExtensions() {
  /** @type {Set<string>} */
  const exts = new Set()
  for (const h of handlers) for (const ext of h.extensions) exts.add(ext.toLowerCase())
  return exts
}

/** Whether a file path has an extension handled by a registered format. @param {string} path */
export function isSupportedPath(path) {
  const ext = extname(path).toLowerCase()
  return Boolean(ext && supportedExtensions().has(ext))
}

/** Whether a file path is a known reading format that is not supported by any registered handler. @param {string} path */
export function isKnownOtherPath(path) {
  const ext = extname(path).toLowerCase()
  return Boolean(ext && KNOWN_OTHER.has(ext) && !supportedExtensions().has(ext))
}

/** Whether a file extension should be stripped when deriving series/title names from the filename. @param {string} ext */
export function isStrippableExtension(ext) {
  const low = ext.toLowerCase()
  return supportedExtensions().has(low) || KNOWN_OTHER.has(low)
}

/**
 * Finds the handler for `path` by directory check, magic bytes, and extension.
 * Magic-byte matches are checked before extension-only fallbacks so misnamed archives (e.g. a RAR named .cbz) still open.
 * @param {string} path
 * @returns {Promise<{ handler: FormatHandler | null, isDir: boolean, head: Buffer }>}
 */
export async function detectFormat(path) {
  const isDir = (await stat(path)).isDirectory()
  const ext = isDir ? '' : extname(path).toLowerCase()
  const head = isDir ? Buffer.alloc(0) : await readHead(path, 512)
  const ctx = { path, ext, isDir, head }
  const byMagic = handlers.find((h) => h.match({ ...ctx, ext: '' }))
  const handler = byMagic ?? handlers.find((h) => h.match(ctx)) ?? null
  return { handler, isDir, head }
}

/**
 * Opens any supported reading format through the common `BookSource` interface.
 * @param {string} path
 * @returns {Promise<BookSource>}
 */
export async function openSource(path) {
  const { handler } = await detectFormat(path)
  if (handler) return handler.open(path)
  fail('unsupported_format')
}

// --- Built-in formats -------------------------------------------------------------------------------------

/** @param {Buffer} head */
const looksZip = (head) => head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07)

registerFormat({
  id: 'folder',
  extensions: [],
  mode: 'pages',
  match: ({ isDir }) => isDir,
  async open(path) {
    const comic = await openFolder(path)
    return { format: 'folder', mode: 'pages', pages: comic.pages.length, strangers: comic.strangers, page: comic.page, metadata: comic.metadata }
  }
})

registerFormat({
  id: 'epub',
  extensions: ['.epub'],
  mode: 'text',
  match: ({ isDir, ext, head }) => !isDir && (looksEpub(head) || ext === '.epub'),
  open: openEpub
})

registerFormat({
  id: 'cbz',
  extensions: ['.cbz', '.zip'],
  mode: 'pages',
  match: ({ isDir, ext, head }) => !isDir && (looksZip(head) || ext === '.cbz' || ext === '.zip'),
  async open(path) {
    const comic = await openZip(path)
    return { format: 'cbz', mode: 'pages', pages: comic.pages.length, strangers: comic.strangers, page: comic.page, metadata: comic.metadata }
  }
})

registerFormat({
  id: 'cbr',
  extensions: ['.cbr', '.rar'],
  mode: 'pages',
  match: ({ isDir, ext, head }) => !isDir && (looksRar(head) || ext === '.cbr' || ext === '.rar'),
  open: openRar
})

registerFormat({
  id: 'cb7',
  extensions: ['.cb7', '.7z'],
  mode: 'pages',
  match: ({ isDir, ext, head }) => !isDir && (looksSevenZ(head) || ext === '.cb7' || ext === '.7z'),
  open: openSevenZ
})

registerFormat({
  id: 'cbt',
  extensions: ['.cbt'],
  mode: 'pages',
  match: ({ isDir, ext, head }) => !isDir && (looksTar(head) || ext === '.cbt'),
  open: openTar
})

registerFormat({
  id: 'pdf',
  extensions: ['.pdf'],
  mode: 'pdf',
  match: ({ isDir, ext, head }) => !isDir && (looksPdf(head) || ext === '.pdf'),
  open: openPdf
})
