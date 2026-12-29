// What is only needed for a folder that is new here: its covers are hung as they are read, until there is a shelf to go to.
import { ask } from '../../android/web/calls.js'

/** The page this is for. @type {{ say: (text: string) => void, fill: (text: string, what: Record<string, string | number>) => string, words: typeof import('./says.js').MINE.en, call: (url: string, how?: object) => Promise<any>, wall: HTMLElement, bar: HTMLElement, over: AbortSignal, wait: (ms: number) => Promise<unknown>, mark: (name: string) => void }} */
let page
const TILES = 40
const SCREENFUL = 12 // things on the shelf: with these there is something to go in to
const LONG = 6000 // milliseconds of reading: a collection that takes more is gone in to with the discs there are
const SIDE = 180 // pixels
/** @type {Set<string>} */
const hung = new Set()
/** @type {(() => Promise<void>)[]} */
const toHang = []
let hands = 0
/** @param {Blob} blob */
async function hang(blob) {
  const image = await createImageBitmap(blob, { resizeWidth: SIDE, resizeQuality: 'medium' })
  const tile = document.createElement('canvas')
  ;[tile.width, tile.height] = [SIDE, Math.min(image.height, SIDE * 1.5)]
  tile.getContext('2d')?.drawImage(image, 0, 0)
  image.close()
  page.wall.append(tile)
}
async function hangNext() {
  if (hands >= 3) return
  hands++
  for (let next; (next = toHang.shift());) await next().catch(() => {})
  hands--
}
/** @param {string} id @param {string} url */
function cover(id, url) {
  if (hung.has(id) || hung.size >= TILES) return
  hung.add(id)
  toHang.push(async () => {
    const { status, body, type } = await ask(url, 'GET', '')
    if (status !== 200) return
    await hang(new Blob([body], { type }))
    if (performance.getEntriesByName('first cover').length) return
    requestAnimationFrame(() => page.mark('first cover'))
  })
  void hangNext()
}
/** The first covers, small, to be there at once the next time. */
async function keepCovers() {
  const tiles = [.../** @type {NodeListOf<HTMLCanvasElement>} */ (document.querySelectorAll('#wall canvas'))].slice(0, 40)
  return Promise.all(tiles.map((c) => new Promise((/** @type {(b: Blob) => void} */ done) => c.toBlob((b) => b && done(b), 'image/webp', 0.8))))
}

/**
 * Follows the reading, and tells when the shelf can be opened. The app puts by itself on its shelf the comics and books that come
 * later, but for discs it has a button that starts it again: so it waits for all the music, unless it is long, and not for the rest.
 * Covers go on being hung until `over`.
 * @param {typeof page} around
 * @returns {Promise<{ n: number, music: boolean, comics: boolean, why: 'none' | 'unread' | 'denied', covers: typeof keepCovers }>} `why`: with nothing, what happened
 */
export const follow = (around) => new Promise((done, failed) => {
  page = around
  const { say, fill, words, call, over, wait } = around
  const bar = /** @type {HTMLProgressElement} */ (around.bar)
  let [discs, volumes] = [-1, -1]
  const from = performance.now()
  bar.hidden = false
  const go = async () => {
    while (!over.aborted) {
      const [music, comics] = await Promise.all([call('/api/library'), call('/api/comics', { version: volumes })])
      if (music.version !== discs && music.discs) for (const a of await call('/api/albums')) if (a.hasCover) cover(a.id, `/api/cover/${a.id}`)
      for (const v of comics.shelf ?? []) cover(v.id, `/api/comic/${v.id}/0`)
      ;[discs, volumes] = [music.version, comics.version]
      const n = music.discs + comics.volumes
      const [read, total] = [music.read + comics.read, music.total + comics.total]
      const looking = music.phase === 'looking' || comics.phase === 'looking'
      if (total && !looking) Object.assign(bar, { max: total, value: read })
      else bar.removeAttribute('value')
      say(looking && !n ? fill(words.looking, { n: music.files }) : fill(words.reading, { n, read, total }))
      const ready = [music, comics].every((s) => s.phase === 'ready' || s.phase === 'new')
      // Whether there is music, and whether there are comics, is known once all the folder was looked through.
      const discsAreIn = music.phase === 'ready' || music.phase === 'new' || (music.discs > 0 && performance.now() - from > LONG)
      if (ready || (!looking && n >= SCREENFUL && discsAreIn)) {
        const shut = [...music.folders, ...comics.folders].some((f) => f.trouble === 'closed' || f.trouble === 'away')
        const some = music.total > 0 || comics.folders.some((/** @type {Record<string, number>} */ f) => f.broken || f.protected || f.tooLarge || f.cloud)
        done({ n, music: Boolean(music.discs || (!ready && music.total)), comics: Boolean(comics.volumes || (!ready && comics.total)), why: shut ? 'denied' : some ? 'unread' : 'none', covers: keepCovers })
      }
      if (ready) return page.mark('whole read')
      await wait(120)
    }
  }
  go().catch(failed)
})
