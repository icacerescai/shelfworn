// Finding the tags of a book's text, each letter looked at a fixed number of times. A pattern such as
// /<a\b[^>]*>[\s\S]*?<\/a>/g finds the same, but where the end is missing it goes through all the rest again
// from each beginning: a book of a few kilobytes, made for it, would hold up the app for minutes.
// Here, once there is no end for one there is none for those after it, and the search is over.

/** @typedef {{ start: number, end: number, attrs: string }} Tag `end`: after its `>` */
/** @typedef {{ start: number, end: number, attrs: string, inner: string }} Element from its tag to the end of the one that closes it */

/** The patterns of the names that are looked for, made once each. @type {Map<string, RegExp>} */
const patterns = new Map()
/** Where a pattern is next, from a place on. @param {string} source @param {string} text @param {number} from */
export function find(source, text, from) {
  const pattern = patterns.get(source) ?? new RegExp(source, 'gi')
  patterns.set(source, pattern)
  pattern.lastIndex = from
  const m = pattern.exec(text)
  return m && { start: m.index, end: m.index + m[0].length }
}
/** A name that can have another before it, as in `dc:title`. @param {string} name */
export const anySpace = (name) => `(?:[a-z0-9_-]+:)?${name}`

/** The first tag of a name, from a place on. @param {string} text @param {string} name as a pattern @param {number} [from] @returns {Tag | null} */
export function tagIn(text, name, from = 0) {
  const open = find(`<${name}\\b`, text, from)
  const close = open ? text.indexOf('>', open.end) : -1
  return open && close >= 0 ? { start: open.start, end: close + 1, attrs: text.slice(open.end, close) } : null
}
/** Every tag of a name. @param {string} text @param {string} name as a pattern @returns {Generator<Tag>} */
export function* tagsIn(text, name) {
  for (let tag = tagIn(text, name); tag; tag = tagIn(text, name, tag.end)) yield tag
}
/** The first element of a name, up to the first tag that closes one. @param {string} text @param {string} name as a pattern @param {number} [from] @returns {Element | null} */
export function elementIn(text, name, from = 0) {
  const tag = tagIn(text, name, from)
  const close = tag && find(`<\\/${name}>`, text, tag.end)
  return tag && close ? { start: tag.start, end: close.end, attrs: tag.attrs, inner: text.slice(tag.end, close.start) } : null
}
/** Every element of a name; those inside another of the same name are part of it. @param {string} text @param {string} name as a pattern @returns {Generator<Element>} */
export function* elementsIn(text, name) {
  for (let one = elementIn(text, name); one; one = elementIn(text, name, one.end)) yield one
}
/** The text with something else in the place of each of these. @template {{ start: number, end: number }} T @param {string} text @param {Iterable<T>} parts in their order @param {(part: T) => string} [how] nothing, when it is not said */
export function without(text, parts, how = () => '') {
  let out = ''
  let at = 0
  for (const part of parts) {
    out += text.slice(at, part.start) + how(part)
    at = part.end
  }
  return at ? out + text.slice(at) : text
}
/** What goes from one mark to another, as a comment does. @param {string} text @param {string} open @param {string} close @returns {Generator<{ start: number, end: number }>} */
export function* between(text, open, close) {
  for (let at = 0; ;) {
    const start = text.indexOf(open, at)
    const end = start < 0 ? -1 : text.indexOf(close, start + open.length)
    if (end < 0) return
    at = end + close.length
    yield { start, end: at }
  }
}
/** Changes the tags in a text with a pattern that ends at the first `>`: past the last one there is none to look for. @param {string} text @param {(text: string) => string} how */
export function upToLastTag(text, how) {
  const end = text.lastIndexOf('>') + 1
  return how(text.slice(0, end)) + text.slice(end)
}
/** What is written, without its tags. @param {string} text */
export const bare = (text) => upToLastTag(text, (some) => some.replace(/<[^>]+>/g, ''))

/** What an attribute says each time that it is there, between marks of either kind. @param {string} text @param {string} name as a pattern @returns {Generator<{ start: number, value: string }>} */
export function* saidOf(text, name) {
  for (let at = 0; ;) {
    const open = find(`${name}\\s*=\\s*["']`, text, at)
    const close = open && find('["\']', text, open.end)
    if (!open || !close) return
    yield { start: open.start, value: text.slice(open.end, close.start) }
    at = open.end
  }
}
