// What is only needed for a folder that is new here: its covers are hung as they are read, until there is a shelf to go to.
import { ask } from '../../android/web/calls.js'

/** The page this is for. @type {{ say: (text: string) => void, fill: (text: string, what: Record<string, string | number>) => string, words: typeof import('./says.js').MINE.en, call: (url: string, how?: object) => Promise<any>, wall: HTMLElement, bar: HTMLProgressElement, main: HTMLElement, go: () => void, enough: AbortSignal, wait: (ms: number) => Promise<unknown>, mark: (name: string) => void }} */
let page
const TILES = 80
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
 * Follows the reading until there is a shelf to go to, or whoever waits has seen enough.
 * @param {typeof page} around
 */
export async function follow(around) {
  page = around
  const { say, fill, words, call, bar, main, enough, wait } = around
  let [discs, volumes] = [-1, -1]
  bar.hidden = false
  for (;;) {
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
    if (n) {
      main.textContent = words.enter
      main.hidden = false
      main.onclick = page.go
    }
    if (ready || enough.aborted) {
      bar.hidden = true
      return { n, discs: music.discs, volumes: comics.volumes, ready, covers: keepCovers }
    }
    await wait(120)
  }
}
