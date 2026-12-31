// A solid sheet for searching the names already on this device.
import { ordered, orderSays, ordersFor } from './order.js'
import { choice, icon, make, mark, say } from './parts.js'
import { search, searchIndex } from './search.js'

/** @typedef {import('./art.js').Album & { volume?: import('./comics.js').Item['volume'] }} Thing */
/** @typedef {import('./search.js').SearchMedium} Medium */
/** @typedef {import('./search.js').SearchEntry & { thing: Thing, title: string, kind: 'disc' | 'track' | 'comic' | 'book', cover: string }} Entry */
/** @typedef {typeof import('./words.js').WORDS.en} Words */

const MEDIA = /** @type {const} */ (['all', 'music', 'comics', 'books'])
const THUMB = 96 // pixels across a volume's cover in a result

/** @param {HTMLButtonElement} opener @param {HTMLDialogElement} panel @param {{ words: () => Words, things: () => Promise<{ items: Thing[], failed: boolean }>, tracks: (id: string) => Promise<{ title: string }[]>, used: (id: string, by: import('./order.js').Order) => number, cover: (volume: NonNullable<Thing['volume']>) => Promise<ImageBitmap>, choose: (thing: Thing, medium: Medium) => void, away: boolean }} page */
export function createSearch(opener, panel, page) {
  const title = make('h1')
  title.id = 'search-title'
  // Back, at the left, as in the bar: the only cross is the one that clears what was typed.
  const close = make('button', 'search-close', icon('back'))
  close.type = 'button'
  const head = make('div', 'search-head', close, title)
  const input = make('input')
  input.type = 'search'
  input.autocomplete = 'off'
  const clear = make('button', 'search-clear', icon('close'))
  clear.type = 'button'
  const field = make('div', 'search-field', input, clear)
  /** @type {Medium | 'all'} */
  let medium = 'all'
  /** @type {import('./order.js').Order} */
  let order = 'artist'
  // The pieces of the menu: what is shown and in what order are asked in the same way everywhere.
  const shows = choice([...MEDIA], (key) => { medium = /** @type {Medium | 'all'} */ (key); translateChoices(); update() })
  shows.classList.add('shows')
  const orderLabel = make('p', 'sec-label')
  const orders = choice(['artist', 'album', 'author', 'year', 'recent', 'most'], (by) => { order = /** @type {import('./order.js').Order} */ (by); index = null; translateChoices(); update() })
  orders.classList.add('order-choice')
  const status = make('p', 'search-status')
  status.setAttribute('role', 'status')
  const results = make('div', 'search-results')
  const more = make('button', 'solid search-more')
  more.type = 'button'
  panel.append(head, field, shows, orderLabel, orders, status, results, more)
  opener.append(icon('search'))
  /** @type {Thing[]} */
  let things = []
  /** What can be found of each thing: itself, and then its songs. @type {Map<string, ReturnType<typeof searchIndex<Entry>>>} */
  const found = new Map()
  /** All of it in the order of the shelf that is chosen. @type {ReturnType<typeof searchIndex<Entry>> | null} */
  let index = null
  /** @type {Map<string, { title: string }[]>} */
  const tracksKept = new Map()
  /** A result is made once, and keeps its picture while what is typed changes. @type {Map<string, HTMLButtonElement>} */
  const rows = new Map()
  /** The small pictures of the volumes, by volume and print. @type {Map<string, string>} */
  const thumbs = new Map()
  /** One cover at a time: the shelf makes them too. */
  let painting = Promise.resolve()
  let limit = 30
  let loading = false
  let failed = false
  let chosen = false
  let generation = 0
  const words = () => page.words()
  const word = (/** @type {string} */ key) => /** @type {Record<string, string>} */ (/** @type {unknown} */ (words()))[key]
  function translateChoices() {
    const there = new Set([...found.values()].map((own) => own[0].entry.medium))
    shows.hidden = there.size < 2
    for (const e of /** @type {Iterable<HTMLElement>} */ (shows.children)) {
      const key = /** @type {Medium | 'all'} */ (e.dataset.key)
      say(e, word(`show_${key}`))
      mark(e, 'aria-pressed', String(key === medium))
      e.hidden = key !== 'all' && !there.has(key)
    }
    const offered = /** @type {string[]} */ (ordersFor(medium))
    if (!offered.includes(order)) { order = /** @type {import('./order.js').Order} */ (offered[0]); index = null }
    for (const e of /** @type {Iterable<HTMLElement>} */ (orders.children)) {
      const by = /** @type {import('./order.js').Order} */ (e.dataset.key)
      e.hidden = !offered.includes(by)
      if (!e.hidden) say(e, word(orderSays(by, medium)))
      mark(e, 'aria-pressed', String(by === order))
    }
  }
  function translate() {
    const w = words()
    title.textContent = w.search_title
    close.setAttribute('aria-label', w.back)
    clear.setAttribute('aria-label', w.search_clear)
    input.placeholder = w.search_placeholder
    input.setAttribute('aria-label', w.search_placeholder)
    shows.setAttribute('aria-label', w.menu_show)
    orderLabel.textContent = w.menu_order
    orders.setAttribute('aria-label', w.menu_order)
    more.textContent = w.search_more
    rows.clear()
    index = null
    translateChoices()
  }
  /** @param {Entry} entry */
  function row(entry) {
    const kept = rows.get(entry.id)
    if (kept) return kept
    const picture = make('img')
    picture.alt = ''
    picture.loading = 'lazy'
    picture.decoding = 'async'
    picture.onerror = () => { picture.style.visibility = 'hidden' }
    const [name, kind] = [make('strong'), make('small')]
    name.textContent = entry.title
    kind.textContent = `${words()[`search_${entry.kind}`]} · ${entry.thing.artist}`
    const button = make('button', 'search-result', picture, make('span', '', name, kind))
    button.type = 'button'
    button.dataset.id = entry.thing.id
    button.dataset.entry = entry.id
    button.addEventListener('click', () => { chosen = true; panel.close(); page.choose(entry.thing, entry.medium) })
    rows.set(entry.id, button)
    const { volume } = entry.thing
    if (volume) paint(picture, volume)
    else if (entry.cover) picture.src = entry.cover
    return button
  }
  /** A volume wears the cover the shelf made for it: its first page is no picture in every format. @param {HTMLImageElement} picture @param {NonNullable<Thing['volume']>} volume */
  function paint(picture, volume) {
    const stamp = `${volume.id}:${volume.mark}`
    const made = thumbs.get(stamp)
    if (made) { picture.src = made; return }
    const turn = generation
    painting = painting.then(async () => {
      if (turn !== generation) return
      const bitmap = await page.cover(volume)
      const canvas = make('canvas')
      canvas.width = canvas.height = THUMB
      const side = Math.min(bitmap.width, bitmap.height)
      canvas.getContext('2d')?.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, THUMB, THUMB)
      bitmap.close()
      const url = canvas.toDataURL('image/jpeg', 0.85)
      thumbs.set(stamp, url)
      picture.src = url
    }).catch(() => { picture.style.visibility = 'hidden' })
  }
  function draw() {
    const focused = document.activeElement instanceof HTMLElement && results.contains(document.activeElement) ? document.activeElement : null
    index ??= ordered(things, order, page.used).flatMap((thing) => found.get(thing.id) ?? [])
    const typed = input.value.trim()
    const matches = search(index, typed, medium).filter((entry) => typed || !entry.song)
    const shown = matches.slice(0, limit).map(row)
    // What stays where it is, is not taken out and put back: it would be painted again.
    if (shown.length !== results.children.length || shown.some((button, i) => results.children[i] !== button)) results.replaceChildren(...shown)
    if (focused?.isConnected) focused.focus({ preventScroll: true })
    clear.hidden = !input.value
    more.hidden = matches.length <= limit
    status.textContent = loading ? words().search_loading : failed ? words().search_failed : matches.length ? '' : words().search_empty
  }
  const update = () => { limit = 30; draw() }
  input.addEventListener('input', update)
  clear.addEventListener('click', () => { input.value = ''; update(); input.focus() })
  more.addEventListener('click', () => { limit += 30; draw() })
  close.addEventListener('click', () => panel.close())
  panel.addEventListener('click', (event) => { if (event.target === panel) { const r = panel.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) panel.close() } })
  // Back where it was opened from; with something taken out, the next press is for that and not for the search again.
  panel.addEventListener('close', () => { generation++; if (chosen) opener.blur(); else opener.focus() })
  /** @param {Thing} thing */
  function coverOf(thing) {
    return thing.hasCover ? `/api/cover/${encodeURIComponent(thing.id)}${page.away ? '?size=512' : ''}` : ''
  }
  async function open() {
    if (panel.open || document.querySelector('dialog[open]')) return
    const turn = ++generation
    things = []
    found.clear()
    medium = 'all'
    loading = true
    failed = false
    chosen = false
    limit = 30
    input.value = ''
    translate()
    draw()
    fits()
    panel.showModal()
    input.focus()
    /** @type {{ items: Thing[], failed: boolean }} */
    let received
    try { received = await page.things() } catch { received = { items: [], failed: true } }
    if (turn !== generation) return
    things = received.items
    failed = received.failed
    for (const thing of things) {
      const volume = thing.volume
      const of = volume ? volume.kind === 'book' || (!volume.kind && volume.book) ? 'books' : 'comics' : 'music'
      found.set(thing.id, searchIndex([{ id: thing.id, thing, medium: of, title: thing.title, kind: volume ? of === 'books' ? 'book' : 'comic' : 'disc', cover: volume ? '' : coverOf(thing), names: [thing.title, thing.artist, volume?.series ?? '', volume?.title ?? '', volume?.author ?? '', String(volume?.number ?? '')] }]))
    }
    index = null
    translateChoices()
    draw()
    const albums = things.filter((thing) => !thing.volume)
    let lastDraw = performance.now()
    // Limit concurrent requests and yield between batches so the shelf and typing stay responsive.
    for (let i = 0; i < albums.length && turn === generation; i += 4) {
      const batch = await Promise.all(albums.slice(i, i + 4).map(async (thing) => {
        try {
          const tracks = tracksKept.get(thing.id) ?? await page.tracks(thing.id)
          tracksKept.set(thing.id, tracks)
          return { thing, tracks }
        } catch { if (turn === generation) failed = true; return { thing, tracks: [] } }
      }))
      if (turn !== generation) return
      for (const { thing, tracks } of batch) {
        const cover = coverOf(thing)
        found.get(thing.id)?.push(...searchIndex(tracks.map((track, n) => /** @type {Entry} */ ({ id: `${thing.id}:${n}`, thing, medium: 'music', song: true, title: track.title, kind: 'track', cover, names: [track.title] }))))
      }
      // Redraw periodically rather than for each disc; typing takes in what has come since.
      index = null
      if (performance.now() - lastDraw >= 250 || i + 4 >= albums.length) { draw(); lastDraw = performance.now() }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    if (turn !== generation) return
    loading = false
    draw()
  }
  // A telephone's keyboard lies over the page: the sheet ends where what is seen ends.
  const fits = () => panel.style.setProperty('--seen', `${window.visualViewport?.height ?? window.innerHeight}px`)
  window.visualViewport?.addEventListener('resize', fits)
  opener.addEventListener('click', () => void open())
  return { open, translate: () => { translate(); if (panel.open) draw() } }
}
