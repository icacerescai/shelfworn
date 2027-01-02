// A volume as the reader takes it: what its format metadata or ComicInfo.xml says, and if not, what its names say.
import { basename, dirname, extname } from 'node:path'
import { ComicError, fail } from './common.mjs'
import { isStrippableExtension, openSource } from './formats.mjs'
import { pictureInfo } from './picture.mjs'

const MARK = '(?:v|vol|volume|volumen|tomo|ch|chapter|cap|cap[ií]tulo)\\.?\\s*#?|#'
const [AT_END, BEFORE_TITLE, MARKED] = [
  new RegExp(`^(.*?)(?:[\\s-]+|^)(?:(?:${MARK})\\s*)?(\\d+(?:\\.\\d+)?)$`, 'i'),
  // `Series 2 - Its title`. Not a number alone, that may be a song's, nor what may be a year.
  new RegExp(`^(?:(?:${MARK})\\s*|(.+?)[\\s-]+(?:(?:${MARK})\\s*)?)((?!(?:19|20)\\d\\d)\\d+(?:\\.\\d+)?)\\s+-\\s+\\D.*$`, 'i'),
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${MARK})\\s*(\\d+(?:\\.\\d+)?)`, 'giu')
]
const KANJI = '〇一二三四五六七八九'
/** 12, １２ and 十二. @param {string} text */
const figures = (text) => Number(text.normalize('NFKC').replace(/^([〇一二三四五六七八九])?十([〇一二三四五六七八九])?$/, (_, tens, ones) => `${tens ? KANJI.indexOf(tens) : 1}${ones ? KANJI.indexOf(ones) : 0}`).replace(/[〇一二三四五六七八九]/g, (c) => String(KANJI.indexOf(c))))
// 第1巻, 1巻, （1） and a name of Japanese letters with 01 behind it. Not 第1-3巻 nor 全3巻, which are several, nor the year behind a name.
const IN_JAPAN = new RegExp([
  '第\\s*([\\d０-９]+|[〇一二三四五六七八九十]{1,3})\\s*[巻話集号冊部章](?:\\s.*|[(（].*)?$',
  '(?<![\\d０-９第全~〜～-])([\\d０-９]+)\\s*[巻話集号冊](?:\\s.*|[(（].*)?$',
  '（([\\d０-９]+)）$',
  '(?<=[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー])([\\d０-９]{2,3})$'
].join('|'), 'u')
/** @param {string} name @returns {{ series: string, number: number } | null} */
function inJapan(name) {
  const found = IN_JAPAN.exec(name)
  return found && { series: name.slice(0, found.index).replace(/[\s,-]+$/, ''), number: figures(found.slice(1).find((n) => n !== undefined) ?? '') }
}
/** The name of a file without what is not of the volume. @param {string} path */
function bareName(path) {
  const file = basename(path).normalize('NFC'), ext = extname(file)
  const whole = isStrippableExtension(ext) ? file.slice(0, -ext.length) : file
  // What follows in brackets says who scanned it and when.
  const name = whole.replaceAll('_', ' ').replace(/(?:\s*[([][^()[\]]*[)\]])+\s*$/, '').trim() || whole
  // `Vol. 1 - Chapters 1 - 10` is volume 1, and `2 of 12` is the second.
  return name.replace(/((?:v|vol|volume|volumen|tomo)\.?\s*#?\s*\d+)[\s,-]+(?:ch|chapters?|caps?|cap[ií]tulos?)\.?\s*[\d.]+\s*-\s*[\d.]+$/i, '$1').replace(/(\d)\s+of\s+\d+$/i, '$1')
}

/**
 * Series and number out of `Series v01.cbz`, `Series 012.cbz`, `Series 2 - Its title.cbz` or `Series/Volume 3.cbz`.
 * @param {string} path @param {boolean} [titled] whether what follows a number may be left out: of a book it is its name
 */
export function namesOf(path, titled = true) {
  const name = bareName(path)
  const there = inJapan(name)
  if (there) return { ...there, series: there.series || basename(dirname(path)).normalize('NFC') }
  const found = AT_END.exec(name) ?? (titled ? BEFORE_TITLE.exec(name) : null)
  if (!found) return { series: name, number: null }
  return { series: (found[1] ?? '').replace(/[\s,-]+$/, '') || basename(dirname(path)), number: Number(found[2]) }
}

/** The number in the name of a file that does say its series: the last that is said to be one, or else the first that is no year. @param {string} path @returns {number | null} */
function numberIn(path) {
  const name = bareName(path)
  const there = inJapan(name)
  if (there) return there.number
  const found = [...name.matchAll(MARKED)].at(-1)?.[1] ?? /(?<!\d)(?!(?:19|20)\d\d(?!\d))\d+(?:\.\d+)?/.exec(name)?.[0]
  return found === undefined ? null : Number(found)
}

/**
 * Which way a volume is read by the folder it is in, the nearest one that says: Manga, マンガ or コミック, right to left; Comics or Cómics, left to right.
 * One that names both, such as "Comic Manga", holds both: neither it nor any above it says anything.
 * @param {string} path @returns {boolean | null} null when none of them says
 */
export function folderSays(path) {
  for (let at = dirname(path); ; at = dirname(at)) {
    const name = basename(at).normalize('NFC').trim()
    if (/^(?:mangas?|マンガ|まんが|漫画|コミックス?)$/i.test(name)) return true
    if (/^c[oó]mics?$/iu.test(name)) return false
    if ((/\bmangas?\b/i.test(name) && /(?<!\p{L})c[oó]mics?(?!\p{L})/iu.test(name)) || dirname(at) === at) return null
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
/** The five entities of XML and characters by their number. No other can be, as nothing may declare one. */
const decode = (/** @type {string} */ text) => text.replace(/&([^&;]{0,10});?/g, (all, name) => {
  const code = /^#\d+$/.test(name) ? Number(name.slice(1)) : /^#x[\da-f]+$/i.test(name) ? Number(`0${name.slice(1)}`) : -1
  if (all.endsWith(';') && code >= 0 && code <= 0x10ffff) return String.fromCodePoint(code)
  if (all.endsWith(';') && Object.hasOwn(NAMED, name)) return NAMED[/** @type {keyof typeof NAMED} */ (name)]
  throw new ComicError('xml_entities')
})

// A comment, plain text in CDATA, the declaration, a tag, or what is between tags. Each begins in its own way, and none is looked for twice.
const COMMENT = /<!--/y, CDATA = /<!\[CDATA\[/y, ASKS = /<\?/y
const TAG = /<(\/?)([^\s<>/"'=!?]+)(?:\s+[^\s<>/"'=]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*(\/?)>/y
const TEXT = /[^<]+/y

/** `YesAndRightToLeft` and `No` say which way it is read. `Yes` alone, `Unknown` or nothing do not. */
const DIRECTION = new Map([['YesAndRightToLeft', true], ['No', false]])

/** The six things wanted of ComicInfo.xml, read in one pass and nothing evaluated. `rtl` is null when it does not say. @param {Uint8Array} bytes */
export function comicInfo(bytes) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  const bad = () => new ComicError('invalid_xml')
  let text
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw bad()
  }
  /** @type {string[]} the elements not yet closed */
  const open = []
  /** @type {Map<string, string>} the text of each child of the root */
  const fields = new Map()
  let at = 0, roots = 0
  const take = (/** @type {RegExp} */ what) => {
    what.lastIndex = at
    const found = what.exec(text)
    if (found) at = what.lastIndex
    return found
  }
  const past = (/** @type {string} */ end) => {
    const found = text.indexOf(end, at)
    if (found < 0) throw bad()
    const inside = text.slice(at, found)
    at = found + end.length
    return inside
  }
  const say = (/** @type {string} */ more) => {
    if (open.length === 2) fields.set(open[1], fields.get(open[1]) + more)
    else if (!open.length && more.trim()) throw bad()
  }
  while (at < text.length) {
    let found
    if (take(COMMENT)) past('-->')
    else if (take(CDATA)) say(past(']]>'))
    else if (take(ASKS)) past('?>')
    else if (text.startsWith('<!', at)) throw new ComicError('xml_entities')
    else if ((found = take(TAG))) {
      const [, closes, name, alone] = found
      if (closes) {
        if (alone || open.pop() !== name) throw bad()
        continue
      }
      if (!open.length && (name !== 'ComicInfo' || roots++)) throw bad()
      if (open.length === 1) {
        if (fields.has(name)) throw bad()
        fields.set(name, '')
      }
      if (!alone) open.push(name)
    } else if ((found = take(TEXT))) say(decode(found[0]))
    else throw bad()
  }
  if (open.length || !roots) throw bad()
  const read = (/** @type {string} */ name) => fields.get(name)?.trim().slice(0, 300) || null
  const number = read('Number') ?? ''
  // "Annual 1" or "½" is no number to put in order: the names are asked then.
  const year = read('Year') ?? ''
  return { series: read('Series'), number: /^\d+(\.\d+)?$/.test(number) ? Number(number) : null, title: read('Title'), rtl: DIRECTION.get(read('Manga') ?? '') ?? null, author: read('Writer'), year: /^[12]\d{3}$/.test(year) ? Number(year) : null }
}

/** @typedef {{ id: string, series: string, number: number | null, title: string, pages: number, rtl: boolean | null, at: number, kind: import('./common.mjs').VolumeKind, author?: string, year?: number, format?: import('./common.mjs').FormatId, mode?: import('./common.mjs').BookMode, book?: boolean }} Volume `kind`: `'comic'` or `'book'`; `rtl`: right to left; null when neither the file nor its folders say, and the person has to; `author` and `year` are there when the file says them */

const COMIC_FOLDER = /(?:^|[\\/])(?:comics?|manga|manhwa|manhua|historietas?|bd|bande\s+dessin[eé]e?)(?:[\\/]|$)/i

/** Resolves the default volume kind (`'comic'` or `'book'`) from format, mode, metadata, and folder cues. @param {import('./common.mjs').BookSource} source @param {import('./common.mjs').BookMetadata | null} info @param {string} path @returns {import('./common.mjs').VolumeKind} */
function defaultKindOf(source, info, path) {
  if (source.format === 'cbz' || source.format === 'cbr' || source.format === 'cb7' || source.format === 'cbt' || source.format === 'folder') return 'comic'
  if (source.format === 'epub' && source.mode === 'text') return 'book'
  const hinted = source.kind ?? info?.kind ?? (source.book || info?.book ? 'book' : 'comic')
  if (hinted === 'book' && (source.format === 'pdf' || source.format === 'epub') && COMIC_FOLDER.test(path)) return 'comic'
  return hinted
}

/**
 * Opens any supported reading file through the common format layer. `id`, and `at`, the page where the person left off, are the caller's to keep.
 * Metadata that cannot be trusted does not keep anyone from reading: the names are used, and `trouble` says why.
 * @param {string} path @param {string} id @param {number} [at]
 */
export async function openBook(path, id, at = 0) {
  const source = await openSource(path)
  /** @type {import('./common.mjs').BookMetadata | null} */
  let info = null
  /** @type {string | null} */
  let trouble = null
  try {
    if (source.info) info = await source.info()
    else if (source.metadata) {
      const xml = await source.metadata()
      if (xml) info = comicInfo(xml)
    }
  } catch (error) {
    if (!(error instanceof ComicError)) throw error
    trouble = error.code
  }
  const pages = source.pages
  const kind = defaultKindOf(source, info, path)
  const isBook = kind === 'book'
  const names = namesOf(path, !isBook)
  const series = info?.series ?? (isBook ? (info?.title || names.series) : names.series)
  const number = isBook ? (info?.number ?? null) : (info?.number ?? names.number ?? (info?.series ? numberIn(path) : null))
  const title = info?.title ?? ''
  const rtl = info?.rtl !== undefined && info?.rtl !== null ? info.rtl : (isBook ? false : folderSays(path))
  /** @type {Volume} */
  const volume = {
    id, series, number, title, pages, rtl, kind,
    at: Math.max(0, Math.min(Math.trunc(at) || 0, Math.max(0, pages - 1))),
    ...(info?.author ? { author: info.author } : {}),
    ...(info?.year ? { year: info.year } : {}),
    ...(source.mode !== 'pages' ? { mode: source.mode } : {}),
    ...(isBook ? { book: true } : {})
  }
  let metaDeferred = Boolean(source.deferredMetadata)
  const language = info?.language ?? null

  return {
    volume,
    format: source.format,
    mode: source.mode,
    kind,
    book: isBook,
    language,
    chapters: source.chapters ?? 0,
    trouble,
    /** How many files it has besides pages: a ZIP of anything at all is not a comic. */
    strangers: source.strangers,
    /** Fills in deferred ComicInfo.xml details once a large solid archive has finished unpacking into cache. */
    async refreshMeta() {
      if (!metaDeferred || !source.deferredMetadata) return false
      const xml = await source.deferredMetadata()
      if (!xml) return false
      metaDeferred = false
      try {
        const late = comicInfo(xml)
        if (late.series) volume.series = late.series
        if (late.number !== null && late.number !== undefined) volume.number = late.number
        if (late.title) volume.title = late.title
        if (late.rtl !== null && late.rtl !== undefined) volume.rtl = late.rtl
        if (late.author) volume.author = late.author
        if (late.year) volume.year = late.year
        return true
      } catch {
        return false
      }
    },
    /** @param {number} number from 0 */
    async page(number) {
      if (!source.page) fail('unsupported_format')
      const bytes = await source.page(number)
      return { bytes, ...pictureInfo(bytes) }
    },
    /** Cover picture bytes, if the format carries one separately from page 0. */
    async cover() {
      const bytes = source.cover ? await source.cover() : source.page ? await source.page(0) : null
      return bytes ? { bytes, ...pictureInfo(bytes) } : null
    },
    toc: source.toc,
    chapter: source.chapter,
    /** @param {string} href */
    async resource(href) {
      const image = await source.resource?.(href)
      return image ? { bytes: image.bytes, type: pictureInfo(image.bytes).type } : null
    },
    close: source.close
  }
}

/** Alias kept so existing callers keep working unchanged. */
export const openVolume = openBook
