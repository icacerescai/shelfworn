// A solid sheet for searching the names already on this device.
import { ordered, orderSays, ordersFor } from './order.js'
import { icon } from './parts.js'
import { search, searchIndex } from './search.js'

/** @typedef {import('./art.js').Album & { volume?: import('./comics.js').Item['volume'] }} Thing */
/** @typedef {import('./search.js').SearchMedium} Medium */
/** @typedef {import('./search.js').SearchEntry & { thing: Thing, title: string, kind: 'disc' | 'track' | 'comic' | 'book', cover: string }} Entry */
/** @typedef {typeof import('./words.js').WORDS.en} Words */

/** @param {HTMLButtonElement} opener @param {HTMLDialogElement} panel @param {{ words: () => Words, things: () => Promise<{ items: Thing[], failed: boolean }>, tracks: (id: string) => Promise<{ title: string }[]>, used: (id: string, by: import('./order.js').Order) => number, choose: (thing: Thing, medium: Medium) => void, away: boolean }} page */
export function createSearch(opener, panel, page) {
  const title = document.createElement('h1')
  title.id = 'search-title'
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'search-close'
  close.append(icon('close'))
  const head = document.createElement('div')
  head.className = 'search-head'
  head.append(title, close)
  const input = document.createElement('input')
  input.type = 'search'
  input.autocomplete = 'off'
  const filters = document.createElement('div')
  filters.className = 'search-filters'
  const medium = document.createElement('select')
  const order = document.createElement('select')
  filters.append(medium, order)
  const status = document.createElement('p')
  status.className = 'search-status'
  status.setAttribute('role', 'status')
  const results = document.createElement('div')
  results.className = 'search-results'
  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'solid search-more'
  panel.append(head, input, filters, status, results, more)
  opener.append(icon('search'))
  /** @type {Entry[]} */
  let entries = []
  let index = searchIndex(entries)
  /** @type {Thing[]} */
  let things = []
  /** @type {Map<string, Thing[]>} */
  const sorted = new Map()
  /** @type {Map<string, { title: string }[]>} */
  const tracksKept = new Map()
  let limit = 100
  let loading = false
  let failed = false
  let generation = 0
  const mediumNow = () => /** @type {Medium | 'all'} */ (medium.value)
  const orderNow = () => /** @type {import('./order.js').Order} */ (order.value)
  const words = () => page.words()
  const refreshOrders = () => {
    const old = order.value
    const m = mediumNow()
    order.replaceChildren(...ordersFor(m).map((by) => new Option(words()[/** @type {keyof Words} */ (orderSays(by, m))], by)))
    if ([...order.options].some((o) => o.value === old)) order.value = old
  }
  function translate() {
    const w = words()
    title.textContent = w.search_title
    close.setAttribute('aria-label', w.back)
    input.placeholder = w.search_placeholder
    input.setAttribute('aria-label', w.search_placeholder)
    medium.setAttribute('aria-label', w.menu_show)
    order.setAttribute('aria-label', w.search_order)
    const old = medium.value
    medium.replaceChildren(.../** @type {const} */ (['all', 'music', 'comics', 'books']).map((m) => new Option(w[`show_${m}`], m)))
    medium.value = old || 'all'
    refreshOrders()
    more.textContent = w.search_more
  }
  function draw() {
    const focused = document.activeElement instanceof HTMLElement && results.contains(document.activeElement) ? document.activeElement.dataset.entry : undefined
    const found = search(index, input.value, mediumNow()).filter((entry) => input.value.trim() || entry.kind !== 'track')
    const key = `${medium.value}:${order.value}`
    if (!sorted.has(key)) sorted.set(key, ordered(things, orderNow(), page.used))
    /** @type {Map<string, Entry[]>} */
    const grouped = new Map()
    for (const entry of found) {
      const group = grouped.get(entry.thing.id) ?? []
      group.push(entry)
      grouped.set(entry.thing.id, group)
    }
    const inOrder = /** @type {Thing[]} */ (sorted.get(key)).flatMap((thing) => grouped.get(thing.id) ?? [])
    const fragment = document.createDocumentFragment()
    for (const entry of inOrder.slice(0, limit)) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'search-result'
      button.dataset.id = entry.thing.id
      button.dataset.entry = entry.id
      const picture = document.createElement('img')
      picture.alt = ''
      picture.loading = 'lazy'
      picture.onerror = () => { picture.style.visibility = 'hidden' }
      if (entry.cover) picture.src = entry.cover
      const text = document.createElement('span')
      const name = document.createElement('strong')
      name.textContent = entry.title
      const kind = document.createElement('small')
      kind.textContent = `${words()[`search_${entry.kind}`]} · ${entry.thing.artist}`
      text.append(name, kind)
      button.append(picture, text)
      button.addEventListener('click', () => { panel.close(); page.choose(entry.thing, entry.medium) })
      fragment.append(button)
    }
    results.replaceChildren(fragment)
    if (focused) results.querySelector(/** @type {string} */ (`[data-entry="${CSS.escape(focused)}"]`))?.scrollIntoView({ block: 'nearest' })
    if (focused) /** @type {HTMLElement | null} */ (results.querySelector(`[data-entry="${CSS.escape(focused)}"]`))?.focus({ preventScroll: true })
    more.hidden = found.length <= limit
    status.textContent = loading ? words().search_loading : failed ? words().search_failed : found.length ? '' : words().search_empty
  }
  const update = () => { limit = 100; draw() }
  input.addEventListener('input', update)
  medium.addEventListener('change', () => { refreshOrders(); update() })
  order.addEventListener('change', update)
  more.addEventListener('click', () => { limit += 100; draw() })
  close.addEventListener('click', () => panel.close())
  panel.addEventListener('click', (event) => { if (event.target === panel) { const r = panel.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) panel.close() } })
  panel.addEventListener('close', () => { generation++; opener.focus() })
  /** @param {Thing} thing */
  function coverOf(thing) {
    return thing.hasCover ? `/api/cover/${encodeURIComponent(thing.id)}${page.away ? '?size=512' : ''}` : ''
  }
  async function open() {
    if (panel.open || document.querySelector('dialog[open]')) return
    const turn = ++generation
    entries = []
    things = []
    sorted.clear()
    index = searchIndex(entries)
    loading = true
    failed = false
    input.value = ''
    translate()
    draw()
    panel.showModal()
    input.focus()
    /** @type {{ items: Thing[], failed: boolean }} */
    let received
    try { received = await page.things() } catch { received = { items: [], failed: true } }
    if (turn !== generation) return
    things = received.items
    failed = received.failed
    sorted.clear()
    for (const thing of things) {
      const volume = thing.volume
      const m = volume ? volume.kind === 'book' || (!volume.kind && volume.book) ? 'books' : 'comics' : 'music'
      const cover = volume ? `/api/comic/${encodeURIComponent(volume.id)}/0` : coverOf(thing)
      entries.push({ id: thing.id, thing, medium: m, title: thing.title, kind: volume ? m === 'books' ? 'book' : 'comic' : 'disc', cover, names: [thing.title, thing.artist, volume?.series ?? '', volume?.title ?? '', volume?.author ?? '', String(volume?.number ?? '')] })
    }
    index = searchIndex(entries)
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
      /** @type {Entry[]} */
      const added = []
      for (const { thing, tracks } of batch) for (const track of tracks) added.push({ id: `${thing.id}:${added.length}`, thing, medium: 'music', title: track.title, kind: 'track', cover: coverOf(thing), names: [track.title] })
      entries.push(...added)
      index.push(...searchIndex(added))
      // Redraw periodically rather than for each disc.
      if (performance.now() - lastDraw >= 250 || i + 4 >= albums.length) { draw(); lastDraw = performance.now() }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    if (turn !== generation) return
    loading = false
    draw()
  }
  opener.addEventListener('click', () => void open())
  return { open, translate: () => { translate(); if (panel.open) draw() } }
}
