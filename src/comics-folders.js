// What is said of each folder of the collection: how much it has, how its reading goes, and what was left out and why.
import { fill } from './library.js'

/** @typedef {typeof import('./words.js').WORDS.en} Words */
/** @typedef {import('../server/library/comics/shelf.mjs').Status} Status */
/** @typedef {Status & { shelf?: import('../server/library/comics/shelf.mjs').Shelved[] }} Told what the server says of the comics: `shelf`, the volumes, when they are not those of the version asked about */

/** @param {string} what @param {object} [body] @param {AbortSignal} [signal] @returns {Promise<any>} */
async function ask(what, body = {}, signal) {
  const res = await fetch(what, { method: 'POST', body: JSON.stringify(body), signal })
  if (!res.ok) throw new Error(`${what}: ${res.status}`)
  return res.json()
}
/** @param {number} [version] the one already known @param {AbortSignal} [signal] @returns {Promise<Told>} */
export const comicsNow = (version, signal) => ask('/api/comics', { version }, signal)

/** Sentences one after another: in Japanese there is no space between them. @param {string[]} all */
const sentences = (all) => all.filter(Boolean).join(' ').replaceAll('。 ', '。')

/** What there is to say of a folder: what of it was left out. @param {Words} words @param {Status['folders'][number]} folder */
export function folderSays(words, { closed = 0, others, broken, cloud, protected: locked = 0, tooLarge = 0, left = [] }) {
  /** Which they are, inside the sentence that counts them. @param {string} text @param {number} n @param {NonNullable<Status['folders'][number]['left']>[number]['why']} why */
  const which = (text, n, why) => {
    const names = left.filter((one) => one.why === why).map(({ name }) => name).join(words.comma)
    const more = n - left.filter((one) => one.why === why).length
    return names ? text.replace(/[.。]$/, (stop) => ` (${names}${more > 0 ? ` ${fill(words.and_more, { n: more })}` : ''})${stop}`) : text
  }
  return sentences([
    closed ? fill(words.folders_closed, { n: closed }) : '',
    others ? which(others === 1 ? words.comics_other : fill(words.comics_others, { n: others }), others, 'others') : '',
    locked ? which(fill(words.comics_protected, { n: locked }), locked, 'protected') : '',
    tooLarge ? which(fill(words.comics_too_large, { n: tooLarge }), tooLarge, 'tooLarge') : '',
    broken ? which(fill(words.comics_broken, { n: broken }), broken, 'broken') : '',
    cloud ? which(fill(words.comics_cloud, { n: cloud }), cloud, 'cloud') : ''
  ])
}

/** @typedef {{ why: 'broken' | 'others' | 'protected' | 'tooLarge' | 'cloud', names: string[], more: number }} Left files that could not be opened, by why: those that are named, and how many more there are */
/** What could not be opened of all the folders together. @param {Status['folders']} folders @returns {Left[]} */
export const leftOut = (folders) => /** @type {const} */ (['broken', 'others', 'protected', 'tooLarge', 'cloud']).map((why) => {
  const names = folders.flatMap(({ left = [] }) => left.filter((one) => one.why === why).map(({ name }) => name))
  return { why, names, more: Math.max(0, folders.reduce((n, folder) => n + (folder[why] ?? 0), 0) - names.length) }
}).filter(({ names, more }) => names.length + more > 0)

/** @param {Words} words @param {{ discs?: number, comics?: number, books?: number }} n what there is none of is not said */
export const countsSay = (words, { discs = 0, comics = 0, books = 0 }) =>
  /** @type {const} */ ([[discs, 'one_disc', 'discs'], [comics, 'one_comic', 'n_comics'], [books, 'one_book', 'n_books']])
    .filter(([n]) => n).map(([n, one, many]) => (n === 1 ? words[one] : fill(words[many], { n }))).join(' · ')

const same = (/** @type {string} */ a, /** @type {string} */ b) => a.toLowerCase() === b.toLowerCase()
/**
 * One folder of the collection, by what is looked for in it.
 * @param {Words} words @param {import('./places.js').Place} place @param {{ music: import('./library.js').Status, comics: Status | null }} told
 * @returns {{ says: string, wrong: boolean, lost: boolean }} `lost`: nobody can go into it now
 */
export function placeSays(words, place, { music, comics }) {
  const songs = place.music ? music.folders.find((f) => same(f.path, place.path)) : undefined
  const reads = place.comics || place.books
  const volumes = reads ? comics?.folders.find((f) => same(f.path, place.path)) : undefined
  // One given to a kind, inside another that is read: how much it has is told apart.
  const within = reads && !volumes ? Object.entries(comics?.inside ?? {}).find(([path]) => same(path, place.path))?.[1] : undefined
  const trouble = [songs?.trouble, volumes?.trouble].find((t) => t === 'away' || t === 'closed')
  if (trouble) return { says: words[/** @type {const} */ (`folder_${trouble}`)], wrong: true, lost: true }
  const going = [songs?.reading, volumes?.reading].flatMap((r) => r ?? [])
  if (going.length) return { says: fill(words.comics_reading, { read: going.reduce((n, r) => n + r.read, 0), total: going.reduce((n, r) => n + r.total, 0) }), wrong: false, lost: false }
  const books = volumes?.books ?? within?.books ?? 0
  const all = countsSay(words, { discs: songs?.discs ?? 0, comics: (volumes?.volumes ?? within?.volumes ?? 0) - books, books })
  const looking = [songs && music.phase, reads && comics?.phase].some((phase) => phase === 'looking' || phase === 'reading')
  if (!all && looking) return { says: words.comics_looking, wrong: false, lost: false }
  const links = (songs?.skipped ?? []).map((link) => fill(words.folder_link_skipped, { path: link }))
  const shut = Math.max(songs?.closed ?? 0, volumes?.closed ?? 0)
  const left = volumes ? folderSays(words, { ...volumes, closed: shut }) : shut ? fill(words.folders_closed, { n: shut }) : ''
  const more = sentences([left, ...links])
  // For one of them alone, it says which: there may be others in it.
  const none = !reads ? words.folder_empty : !place.music ? words.comics_empty : words.nothing_there
  return { says: [all || (more ? '' : none), more].filter(Boolean).join(words.stop), wrong: Boolean(more), lost: false }
}
