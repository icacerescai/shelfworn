// What is only needed for a folder that is new here: its covers are hung as they are read, until there is a shelf to go to.
import { ask } from '../../android/web/calls.js'
import { shelfOf } from '../../src/media.js'
import { createWall } from '../../src/wall.js'

/** The page this is for. @type {{ say: (text: string) => void, fill: (text: string, what: Record<string, string | number>) => string, words: typeof import('./says.js').MINE.en, call: (url: string, how?: object) => Promise<any>, wall: HTMLElement, bar: HTMLElement, over: AbortSignal, wait: (ms: number) => Promise<unknown>, mark: (name: string) => void }} */
let page
const SCREENFUL = 12 // things on the shelf: with these there is something to go in to
const LONG = 6000 // milliseconds of reading: a collection that takes more is gone in to with the discs there are
/** @param {string} url */
async function read(url) {
  const { status, body, type } = await ask(url, 'GET', '')
  return status === 200 ? new Blob([body], { type }) : null
}

/**
 * Follows the reading, and tells when the shelf can be opened. The app puts by itself on its shelf the comics and books that come
 * later, but for discs it has a button that starts it again: so it waits for all the music, unless it is long, and not for the rest.
 * Covers go on being hung until `over`.
 * @param {typeof page} around
 * @returns {Promise<{ n: number, music: boolean, comics: boolean, why: 'none' | 'unread' | 'denied', covers: () => Promise<Blob[]> }>} `why`: with nothing, what happened
 */
export const follow = (around) => new Promise((done, failed) => {
  page = around
  const { say, fill, words, call, over, wait } = around
  const bar = /** @type {HTMLProgressElement} */ (around.bar)
  const { cover, kept } = createWall(around.wall, read, () => requestAnimationFrame(() => page.mark('first cover')))
  let [discs, volumes] = [-1, -1]
  const from = performance.now()
  // What has answered so far, ahead of what the library has counted (files.js).
  let answered = 0
  const hears = new BroadcastChannel('looked')
  hears.onmessage = ({ data }) => { answered = data }
  const go = async () => {
    while (!over.aborted) {
      const [music, comics] = await Promise.all([call('/api/library'), call('/api/comics', { version: volumes })])
      if (music.version !== discs && music.discs) for (const a of await call('/api/albums')) if (a.hasCover) cover(a.id, `/api/cover/${a.id}`)
      for (const v of comics.shelf ?? []) cover(v.id, `/api/comic/${v.id}/0`, shelfOf(v))
      ;[discs, volumes] = [music.version, comics.version]
      const n = music.discs + comics.volumes
      const [read, total] = [music.read + comics.read, music.total + comics.total]
      const looking = music.phase === 'looking' || comics.phase === 'looking'
      // A bar that does not move looks stuck: there is none until there is a total, nor once it is full.
      bar.hidden = looking || read >= total
      if (!bar.hidden) Object.assign(bar, { max: total, value: read })
      say(looking && !n ? fill(words.looking, { n: Math.max(music.files, answered) }) : fill(words.reading, { n, read, total }))
      const ready = [music, comics].every((s) => s.phase === 'ready' || s.phase === 'new')
      // Whether there is music, and whether there are comics, is known once all the folder was looked through.
      const discsAreIn = music.phase === 'ready' || music.phase === 'new' || (music.discs > 0 && performance.now() - from > LONG)
      if (ready || (!looking && n >= SCREENFUL && discsAreIn)) {
        const shut = [...music.folders, ...comics.folders].some((f) => f.trouble === 'closed' || f.trouble === 'away')
        const some = music.total > 0 || comics.folders.some((/** @type {Record<string, number>} */ f) => f.broken || f.protected || f.tooLarge || f.cloud)
        done({ n, music: Boolean(music.discs || (!ready && music.total)), comics: Boolean(comics.volumes || (!ready && comics.total)), why: shut ? 'denied' : some ? 'unread' : 'none', covers: kept })
      }
      if (ready) {
        if (n) say(words.opening)
        hears.close()
        return page.mark('whole read')
      }
      await wait(120)
    }
  }
  go().catch(failed)
})
