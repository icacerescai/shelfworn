// Timing example: one line in the search screen.
// Searching the names already on this device. The circle of the magnifying glass stretches into the field; what is found
// is read on something solid under it; and with a controller there is a keyboard of the same glass at the foot.
import { ordered, orderSays, ordersFor } from './order.js'
import { choice, controllerLabels, icon, make, mark, padGlyph, say } from './parts.js'
import { search, searchIndex } from './search.js'
import { usage } from './usage-here.js'

/** @typedef {import('./art.js').Album & { volume?: import('./comics.js').Item['volume'] }} Thing */
/** @typedef {import('./search.js').SearchMedium} Medium */
/** @typedef {import('./search.js').SearchEntry & { thing: Thing, title: string, track?: string, kind: 'disc' | 'track' | 'comic' | 'book' }} Entry `track`: of a song, its own id */
/** @typedef {typeof import('./words.js').WORDS.en} Words */

const MEDIA = /** @type {const} */ (['all', 'music', 'comics', 'books'])
const THUMB = 96 // pixels across a volume's cover in a result
/** The letters in the order of the alphabet: with a stick they are found, not typed. */
const LAYOUT = ['1234567890', 'abcdefghij', 'klmnopqrst', 'uvwxyz']
/** Milliseconds the circle takes to stretch, and to come back. */
const [STRETCH, SHRINK] = [260, 180]
const CURVE = 'cubic-bezier(0.32, 0.72, 0, 1)'

/** @param {HTMLButtonElement} opener @param {HTMLDialogElement} panel @param {{ words: () => Words, things: () => Promise<{ items: Thing[], failed: boolean }>, tracks: (id: string) => Promise<{ id: string, title: string }[]>, used: (id: string, by: import('./order.js').Order) => number, cover: (volume: NonNullable<Thing['volume']>) => Promise<ImageBitmap>, disc: (album: Thing) => Promise<Blob | null>, choose: (thing: Thing, medium: Medium, track?: string) => void }} page `cover`: of a volume, as the shelf has it; `disc`: of an album, small */
export function createSearch(opener, panel, page) {
  const title = make('h1')
  title.id = 'search-title'
  // Back, at the left, as in the bar: the only cross is the one that clears what was typed.
  const close = make('button', 'search-close', icon('back'))
  close.type = 'button'
  /** The magnifying glass, while the field is still a circle. */
  const lens = make('span', 'search-lens', icon('search'))
  lens.setAttribute('aria-hidden', 'true')
  const input = make('input')
  input.type = 'search'
  input.autocomplete = 'off'
  const clear = make('button', 'search-clear', icon('close'))
  clear.type = 'button'
  const field = make('div', 'search-field', close, input, clear, lens)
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
  const how = make('div', 'search-how', shows, orderLabel, orders)
  const status = make('p', 'search-status')
  status.setAttribute('role', 'status')
  const results = make('div', 'search-results')
  const more = make('button', 'solid search-more')
  more.type = 'button'
  const card = make('div', 'search-card', how, results)
  const keys = make('div', 'search-keys')
  panel.append(title, field, card, keys)
  opener.append(icon('search'))
  /** @type {Thing[]} */
  let things = []
  /** What can be found of each thing: itself, and then its songs. @type {Map<string, ReturnType<typeof searchIndex<Entry>>>} */
  const found = new Map()
  /** All of it in the order of the shelf that is chosen. @type {ReturnType<typeof searchIndex<Entry>> | null} */
  let index = null
  /** @type {Map<string, { id: string, title: string }[]>} */
  const tracksKept = new Map()
  /** A result is made once, and keeps its picture while what is typed changes. @type {Map<string, HTMLButtonElement>} */
  const rows = new Map()
  /** The small pictures, by what they are of: `blob:` addresses, as inside the Android app no server answers an `<img>`. One that could not be made is empty until the next search. @type {Map<string, string>} */
  const thumbs = new Map()
  /** The results that have only the drawing of their kind for now. @type {Map<Element, { picture: HTMLElement, thing: Thing }>} */
  const bare = new Map()
  /** Which pictures are being made: one of a volume and one of a disc at most, as the shelf makes them too. @type {Set<boolean>} */
  const making = new Set()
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
    keys.setAttribute('aria-label', w.search_keys)
    more.textContent = w.search_more
    rows.clear()
    bare.clear()
    index = null
    translateChoices()
  }
  /** @param {Entry} entry */
  function row(entry) {
    const kept = rows.get(entry.id)
    if (kept) return kept
    // Under the cover, the drawing of its kind: what has none, or has not come yet, is never a hole.
    const picture = make('span', 'search-picture', icon(entry.kind === 'track' ? 'disc' : entry.kind))
    const [name, kind] = [make('strong'), make('small')]
    name.textContent = entry.title
    kind.textContent = `${words()[`search_${entry.kind}`]} · ${entry.thing.artist}`
    const button = make('button', 'search-result', picture, make('span', '', name, kind))
    button.type = 'button'
    button.dataset.id = entry.thing.id
    button.dataset.entry = entry.id
    button.addEventListener('click', () => { chosen = true; panel.close(); page.choose(entry.thing, entry.medium, entry.track) })
    rows.set(entry.id, button)
    const made = thumbs.get(stampOf(entry.thing))
    if (made) wear(picture, made)
    else bare.set(button, { picture, thing: entry.thing })
    return button
  }
  /** @param {HTMLElement} picture @param {string} from */
  function wear(picture, from) {
    const image = make('img')
    image.alt = ''
    image.decoding = 'async'
    image.onerror = () => image.remove()
    image.src = from
    picture.append(image)
  }
  const stampOf = (/** @type {Thing} */ { id, volume }) => volume ? `${volume.id}:${volume.mark}` : id
  /** A volume wears the cover the shelf made for it: its first page is no picture in every format. @param {NonNullable<Thing['volume']>} volume @returns {Promise<Blob | null>} */
  async function smallOf(volume) {
    const bitmap = await page.cover(volume)
    const canvas = make('canvas')
    canvas.width = canvas.height = THUMB
    const side = Math.min(bitmap.width, bitmap.height)
    canvas.getContext('2d')?.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, THUMB, THUMB)
    bitmap.close()
    return new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
  }
  /** Dresses what is listed, in its order. What was passed over while typing is not made, and a comic that is slow to open holds up no disc. @param {boolean} volumes those, or the discs */
  async function dressSome(volumes) {
    if (making.has(volumes)) return
    making.add(volumes)
    const next = () => {
      for (const row of results.children) {
        const it = bare.get(row)
        if (it && Boolean(it.thing.volume) === volumes && (volumes || it.thing.hasCover)) return bare.delete(row) && it
      }
    }
    for (let it; panel.open && (it = next());) {
      const { picture, thing } = it
      const stamp = stampOf(thing)
      if (!thumbs.has(stamp)) {
        const small = await (thing.volume ? smallOf(thing.volume) : page.disc(thing)).catch(() => null)
        thumbs.set(stamp, small ? URL.createObjectURL(small) : '')
      }
      const url = thumbs.get(stamp)
      if (url) wear(picture, url)
    }
    making.delete(volumes)
  }
  const dress = () => { for (const volumes of [false, true]) void dressSome(volumes) }
  function draw() {
    const focused = document.activeElement instanceof HTMLElement && results.contains(document.activeElement) ? document.activeElement : null
    index ??= ordered(things, order, page.used).flatMap((thing) => found.get(thing.id) ?? [])
    const typed = input.value.trim()
    const matches = search(index, typed, medium).filter((entry) => typed || !entry.song)
    // After what is found, and sliding with it: what is said (songs come at the end, so nothing that is read moves when
    // it comes or goes) and the way to more, which under the list would take the room of one of what is found.
    const shown = [...matches.slice(0, limit).map(row), status, ...(matches.length > limit ? [more] : [])]
    // What stays where it is, is not taken out and put back: it would be painted again.
    if (shown.length !== results.children.length || shown.some((button, i) => results.children[i] !== button)) results.replaceChildren(...shown)
    if (focused?.isConnected) focused.focus({ preventScroll: true })
    clear.hidden = !input.value
    status.textContent = loading ? words().search_loading : failed ? words().search_failed : matches.length ? '' : words().search_empty
    goesOn()
    dress()
    whole()
  }
  /** The orders are one line on a telephone: at an edge they go on past, they fade into it. */
  function goesOn() {
    orders.classList.toggle('more-before', orders.scrollLeft > 1)
    orders.classList.toggle('more-after', orders.scrollLeft + orders.clientWidth < orders.scrollWidth - 1)
  }
  orders.addEventListener('scroll', goesOn, { passive: true })
  new ResizeObserver(goesOn).observe(orders)
  /** With the keyboard at the foot the sheet ends with a whole line of what is found: from a sofa none is read by halves. */
  function whole() {
    const at = results.scrollTop
    results.style.maxHeight = ''
    if (!panel.open || !panel.classList.contains('with-keys')) return
    const room = results.clientHeight
    const ends = [...results.children].map((e) => e instanceof HTMLElement ? e.offsetTop + e.offsetHeight : 0).filter((end) => end <= room)
    if (ends.length && results.scrollHeight > room) results.style.maxHeight = `${Math.max(...ends)}px`
    results.scrollTop = at
  }
  window.addEventListener('resize', whole)
  const update = () => { limit = 30; draw() }
  input.addEventListener('input', update)
  clear.addEventListener('click', () => { input.value = ''; update(); input.focus() })
  more.addEventListener('click', () => {
    const [had, first] = [document.activeElement === more, limit]
    limit += 30
    draw()
    // It has moved to the new end: who was on it goes on with the first of the new ones.
    if (had) /** @type {HTMLElement | undefined} */ (results.children[first])?.focus()
  })
  close.addEventListener('click', () => shut())
  // Escape and the phone's way back fold it as the arrow does.
  panel.addEventListener('cancel', (event) => { event.preventDefault(); shut() })
  panel.addEventListener('click', (event) => {
    if (event.target !== panel) return
    // The menu is where it was: a press on it is for the menu.
    const menu = document.getElementById('more')
    const box = menu?.getBoundingClientRect()
    const onMenu = box && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
    if (onMenu) { panel.close(); menu?.click() } else shut()
  })

  // --- The circle that is the field ------------------------------------------------------------------
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  /** The field as the circle it comes from and goes back to; null where there is none to be seen. */
  function circle() {
    const from = opener.getBoundingClientRect()
    const to = field.getBoundingClientRect()
    if (still.matches || !from.width || !to.width) return null
    return [{ width: `${from.width}px`, transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top - to.top}px)` }, { width: `${to.width}px`, transform: 'none' }]
  }
  function stretch() {
    const frames = circle()
    if (!frames) return
    field.animate(frames, { id: 'stretch', duration: STRETCH, easing: CURVE })
    lens.animate([{ opacity: 1 }, { opacity: 0 }], { duration: STRETCH * 0.6 })
    for (const e of [close, input]) e.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: STRETCH })
  }
  function shut() {
    if (!panel.open || panel.classList.contains('closing')) return
    const frames = circle()
    if (!frames) return panel.close()
    panel.classList.add('closing')
    lens.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: SHRINK, fill: 'forwards' })
    for (const e of [close, input, clear]) e.animate([{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], { duration: SHRINK, fill: 'forwards' })
    void field.animate(frames.toReversed(), { id: 'stretch', duration: SHRINK, easing: CURVE, fill: 'forwards' }).finished.then(() => panel.close(), () => {})
  }

  // --- The keyboard of a controller ------------------------------------------------------------------
  /** @param {string} name @param {() => void} act */
  function key(name, act) {
    const button = make('button', `key ${name}`)
    button.type = 'button'
    button.addEventListener('click', act)
    return button
  }
  const type = (/** @type {string} */ text) => { input.value += text; update() }
  const erase = () => { input.value = input.value.slice(0, -1); update() }
  const firstResult = () => /** @type {HTMLElement | null} */ (results.firstElementChild)
  const firstKey = () => /** @type {HTMLElement} */ (keys.children[1].firstElementChild)
  const toResults = () => firstResult()?.focus()
  const toKeys = () => firstKey().focus()
  for (const line of LAYOUT) {
    keys.append(make('div', 'key-row', ...[...line].map((letter) => {
      const button = key('letter', () => type(letter))
      button.textContent = letter
      return button
    })))
  }
  /** What has a button of its own on the controller, with that button drawn on it. */
  const acts = /** @type {const} */ ([['erase', erase, 'play'], ['space', () => type(' '), 'top'], ['found', toResults, 'right']]).map(([name, act, button]) => {
    const [glyph, says] = [make('kbd'), make('span')]
    const e = key(`wide ${name}`, act)
    e.append(glyph, says)
    return { e, glyph, says, name, button }
  })
  keys.append(make('div', 'key-row', ...acts.map((a) => a.e)))
  /** @param {string} id the controller's own, for what its buttons are called */
  function showKeys(id) {
    const labels = controllerLabels(id)
    for (const { glyph, says, name, button } of acts) {
      if (glyph.textContent !== labels[button]) glyph.replaceChildren(padGlyph(labels[button]))
      says.textContent = word(name === 'erase' ? 'search_clear' : name === 'space' ? 'search_space' : 'search_results')
    }
    if (panel.classList.contains('with-keys')) return
    panel.classList.add('with-keys')
    // No keyboard of the system over this one.
    input.readOnly = true
    whole()
    toKeys()
  }
  function hideKeys() {
    if (!panel.classList.contains('with-keys')) return
    panel.classList.remove('with-keys')
    input.readOnly = false
    whole()
  }
  // With a keyboard of its own, or a finger elsewhere, this one is in the way.
  panel.addEventListener('keydown', (event) => { if (event.isTrusted && event.key.length === 1 && panel.classList.contains('with-keys')) { hideKeys(); input.focus() } })
  panel.addEventListener('pointerdown', (event) => { if (event.pointerType === 'touch' && !(event.target instanceof Node && keys.contains(event.target))) hideKeys() })
  /** The nearest that way, in what is on the screen. @param {'up' | 'down' | 'left' | 'right'} way */
  function steer(way) {
    const at = document.activeElement
    const seen = card.getBoundingClientRect()
    /** What has slid out of sight under the card lies behind the keys: it is only reached from another of what was found. */
    const hidden = (/** @type {Element} */ e) => results.contains(e) && !results.contains(at) && e.getBoundingClientRect().bottom > seen.bottom + 1
    const all = [...panel.querySelectorAll('button')].filter((e) => e !== close && e !== clear && e.getClientRects().length && !hidden(e))
    if (!(at instanceof HTMLButtonElement) || !all.includes(at)) return toKeys()
    const middle = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, half: r.width / 2 } }
    const from = middle(at)
    const [along, across] = way === 'left' || way === 'right' ? /** @type {const} */ (['x', 'y']) : /** @type {const} */ (['y', 'x'])
    const sign = way === 'right' || way === 'down' ? 1 : -1
    const others = all.filter((e) => e !== at).map((e) => ({ e, ...middle(e) }))
    let there = others.map((o) => ({ ...o, far: (o[along] - from[along]) * sign })).filter((o) => o.far > 4)
    // Among what was found the next one is taken before a key that lies nearer.
    if (results.contains(at) && there.some((o) => results.contains(o.e))) there = there.filter((o) => results.contains(o.e))
    if (along === 'x') {
      there = there.filter((o) => Math.abs(o.y - from.y) < 8)
      // Past the end of a row of letters is its other end.
      if (!there.length && at.closest('.key-row')) there = others.filter((o) => o.e.parentElement === at.parentElement).map((o) => ({ ...o, far: (o.x - from.x) * sign }))
      there.sort((a, b) => a.far - b.far)
    } else {
      const next = Math.min(...there.map((o) => o.far))
      there = there.filter((o) => o.far < next + 10)
      // Under a wide key several are as near: the one that is most over its middle.
      there.sort((a, b) => Math.max(0, Math.abs(a[across] - from[across]) - a.half) - Math.max(0, Math.abs(b[across] - from[across]) - b.half) || Math.abs(a[across] - from[across]) - Math.abs(b[across] - from[across]))
    }
    there[0]?.e.focus()
    there[0]?.e.scrollIntoView({ block: 'nearest' })
  }
  /** What a controller does here. @param {string} id @param {(button: number) => boolean} hit just pressed @param {'up' | 'down' | 'left' | 'right' | null} way */
  function pad(id, hit, way) {
    const asked = way !== null || [0, 2, 3, 4, 5, 6, 7].some(hit)
    if (hit(1)) {
      if (results.contains(document.activeElement)) toKeys()
      else shut()
      return
    }
    if (!asked) return
    // The first press, on a search that was opened without the controller, only brings the keyboard.
    if (!panel.classList.contains('with-keys')) return showKeys(id)
    if (hit(2)) erase()
    else if (hit(3)) type(' ')
    else if (hit(5)) toResults()
    else if (hit(4)) toKeys()
    else if (hit(6) || hit(7)) {
      const there = /** @type {HTMLElement[]} */ ([...shows.children]).filter((e) => !e.hidden)
      there[(there.findIndex((e) => e.dataset.key === medium) + (hit(6) ? -1 : 1) + there.length) % there.length]?.click()
    } else if (way) steer(way)
    else if (hit(0) && document.activeElement instanceof HTMLButtonElement) document.activeElement.click()
  }
  // Back where it was opened from; with something taken out, the next press is for that and not for the search again.
  // It is heard at the browser's next picture: one that was opened again by then is a new search, and goes on.
  panel.addEventListener('close', () => { if (panel.open) return; generation++; if (chosen) opener.blur(); else opener.focus() })
  /** @param {string} [controller] the id of the controller that asked for it */
  async function open(controller) {
    if (panel.open || document.querySelector('dialog[open]')) return
    usage.note('feature', 'search')
    const turn = ++generation
    things = []
    found.clear()
    for (const [stamp, url] of thumbs) if (!url) thumbs.delete(stamp)
    medium = 'all'
    loading = true
    failed = false
    chosen = false
    limit = 30
    input.value = ''
    translate()
    panel.classList.remove('closing', 'with-keys')
    input.readOnly = false
    for (const e of [close, input, clear, lens, field]) for (const a of e.getAnimations()) a.cancel()
    draw()
    fits()
    // As high as the circle it comes from.
    const high = opener.getBoundingClientRect().height
    if (high) panel.style.setProperty('--pill-h', `${high}px`)
    panel.showModal()
    goesOn()
    if (controller === undefined) input.focus()
    else showKeys(controller)
    stretch()
    /** @type {{ items: Thing[], failed: boolean }} */
    let received
    try { received = await page.things() } catch { received = { items: [], failed: true } }
    if (turn !== generation) return
    things = received.items
    failed = received.failed
    for (const thing of things) {
      const volume = thing.volume
      const of = volume ? volume.kind === 'book' || (!volume.kind && volume.book) ? 'books' : 'comics' : 'music'
      found.set(thing.id, searchIndex([{ id: thing.id, thing, medium: of, title: thing.title, kind: volume ? of === 'books' ? 'book' : 'comic' : 'disc', names: [thing.title, thing.artist, volume?.series ?? '', volume?.title ?? '', volume?.author ?? '', String(volume?.number ?? '')] }]))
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
        found.get(thing.id)?.push(...searchIndex(tracks.map((track, n) => /** @type {Entry} */ ({ id: `${thing.id}:${n}`, thing, medium: 'music', song: true, title: track.title, track: track.id, kind: 'track', names: [track.title, thing.artist, thing.title] }))))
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
  /** A disc may have other songs now, or the same ones better named, or another cover: they are asked for again the next time. */
  function forget() {
    tracksKept.clear()
    for (const { thing } of [...found.values()].map(([own]) => own.entry)) if (!thing.volume) thumbs.delete(thing.id)
  }
  return { open, pad, dress, forget, translate: () => { translate(); if (panel.open) draw() } }
}
