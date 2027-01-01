// What is counted of a shelf in use (measure.js), by looking at it now and then: the app is not told that anybody
// looks, and nothing of it changes. Only kinds and words of a list leave here, never what a thing is called.
import { bucket, minutes, tell } from './measure.js'

/** @typedef {{ id: string, kind: string, mode?: string }} Volume */

/** @param {Volume | undefined} v */
const kindOf = (v) => (v?.mode === 'pdf' ? 'pdf' : v?.kind === 'book' ? 'book' : 'comic')

/** Downloads, donations and the two places outside: by where a link goes. @param {Record<string, string | undefined>} links */
export function watchLinks(links) {
  addEventListener('click', (e) => {
    const href = e.target instanceof Element ? e.target.closest('a[href]')?.getAttribute('href') : null
    if (!href) return
    for (const system of /** @type {const} */ (['windows', 'portable', 'android'])) if (href === links[system]) return tell('download', { system })
    if (href === links.fourthwall || href === links.sponsors) return tell('donate')
    if (href === '/discord/' || href.startsWith('https://discord.')) return tell('went_to', { to: 'discord' })
    if (href.startsWith('https://github.com/')) return tell('went_to', { to: 'github' })
  }, true)
}

/** @param {any} cds @param {() => Promise<Volume[]>} volumes what there is besides the discs */
export function watch(cds, volumes) {
  let first = true
  let [disc, volume, track] = ['', '', '']
  let [view, theme, language] = [cds.state.view, document.documentElement.dataset.theme, document.documentElement.lang]
  let [page, turned] = ['', '']
  /** @type {Volume[] | null} */
  let list = null
  const open = (/** @type {string} */ kind) => {
    tell(first ? 'first_open' : 'open', { kind })
    first = false
  }
  async function look() {
    const chosen = cds.state.chosen?.album.id ?? ''
    if (chosen !== disc) {
      disc = chosen
      if (chosen === 'support') tell('support_seen')
      else if (chosen && chosen !== 'download' && chosen !== 'thanks') open('disc')
    }
    const comics = cds.comics?.state()
    const reading = comics?.reader && comics.out ? String(comics.out.id) : ''
    if (reading !== volume) {
      volume = reading
      page = ''
      if (reading) {
        list ??= await volumes().catch(() => null)
        open(kindOf(list?.find((v) => v.id === reading)))
      }
    }
    if (reading) {
      const at = `${comics.reader.page} ${comics.reader.at}`
      if (page && at !== page && turned !== reading) {
        turned = reading
        tell('page_turned', { kind: kindOf(list?.find((v) => v.id === reading)) })
      }
      page = at
    }
    if (cds.now.playing && cds.now.trackId !== track) {
      track = cds.now.trackId
      tell('song')
    }
    if (cds.state.view !== view) tell('view', { view: (view = cds.state.view) })
    if (document.documentElement.dataset.theme !== theme) tell('theme', { theme: (theme = document.documentElement.dataset.theme) })
    if (document.documentElement.lang !== language) tell('language', { to: (language = document.documentElement.lang) })
  }
  let busy = false
  setInterval(() => {
    if (busy) return
    busy = true
    void look().catch(() => {}).finally(() => (busy = false))
  }, 700)
  // How long it was in sight, told once, the first time it is left.
  let [seen, since, said] = [0, performance.now(), false]
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return void (since = performance.now())
    seen += performance.now() - since
    if (!said) tell('time_on_shelf', { minutes: minutes(seen / 60000) })
    said = true
  })
}

/** How much a folder brought, in ranges. @param {number} discs @param {{ kind: string }[] | null} shelf the volumes, if the library said which */
export function holds(discs, shelf, volumes = shelf?.length ?? 0) {
  const of = (/** @type {string} */ kind) => (shelf ? bucket(shelf.filter((v) => (kind === 'book' ? v.kind === 'book' : v.kind !== 'book')).length) : undefined)
  tell('folder_holds', { discs: bucket(discs), volumes: bucket(volumes), comics: of('comic'), books: of('book') })
}
