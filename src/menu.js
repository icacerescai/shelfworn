// What a person touches while looking at the shelf, for a hand on a mouse, a finger, a keyboard, a remote or a controller:
// which medium is on it, what plays, how it is seen and in what order. All the rest is one row further, in Settings. The
// sheet of a phone is pulled down to close it.
import { createDirectionRepeater, createPresses, createRightStick, focusNext, watchControllers } from './controller-input.js'
import { orderSays, ordersFor } from './order.js'
import { choice, clock, controllerLabels, icon, isTouchOnly, make, mark, pct, say, sayButtons, setDisabled, sits, slider, steerParts, steerWithArrows, turnedOver } from './parts.js'
import { bindPull } from './pull.js'
import { usage } from './usage-here.js'
import { VIEWS } from './views/index.js'

/**
 * How things are. `zoomViews`: whether the views are brought closer too; `vibration`: how strong, or nothing where there is none; `covers`: what was said of those of the series in the hand, null with none there; `comics`: there can be some; `medium`: what the shelf shows; `collection`: the same, or null when there is nothing to choose; `tastes`: how a page is lit and how its paper sounds; `text`: how the letters of a book are; `lyrics`: whether they are shown, null where there are none; `sounds`: something sounds or is paused, and what it is; `place`: seconds of its track; `speaks`: whether the language is chosen here; `chapters`: whether what is being read has any to choose from.
 * @typedef {{ playing: boolean, sounds: string, chapters?: boolean, place: { at: number, of: number } | null, seeks: boolean, level: number, muted: boolean, video: { preset: string, values: import('./video.js').Values, picked: string | null, shape: boolean }, full: boolean, canFill: boolean, order: string, view?: string, guides: boolean, shelfRows?: number, zoomViews?: boolean, touches: boolean, opening?: boolean, awake?: boolean, touchLevel: number, vibration?: number, lyrics: boolean | null, folders: boolean, comics?: boolean, covers?: import('./volume/soft.js').Cover | null, medium?: import('./order.js').Medium, collection?: string | null, tastes?: { light: number, sound: number }, text?: import('./reader/text-tastes.js').TextTastes, worn?: import('./uses.js').Worn, side?: import('./reading-side.js').Side, reports: boolean, guide?: boolean, language: string, speaks?: boolean, shuffle?: string | null, picks?: boolean, media?: string[], moves?: 'comics' | 'books' | null, unopened?: number, remote?: boolean, light?: boolean }} Now
 * @typedef {'before' | 'play' | 'after' | 'locate' | 'mute' | 'full' | 'guides' | 'folders' | 'touches' | 'lyrics' | 'chapters' | 'report' | 'forgetUses' | 'quit' | 'tutorial' | 'surprise' | 'move' | 'look' | 'help'} Act
 * @typedef {{ act: Record<Act, () => void>, shelfRows?: (rows: number) => void, video: { choose: (preset: import('./video.js').Preset | 'auto') => void, set: (key: keyof import('./video.js').Values, value: string | number) => void }, changeView: (direction: number) => void, bind?: (cover: import('./volume/soft.js').Cover) => void, side?: (to: import('./reading-side.js').Side) => void, lyricsFocus: (direction: number) => boolean, lyricsChoose: () => boolean, gamepad: (action: string) => void, camera: (x: number, y: number, dt: number) => void, inHand?: () => boolean, zooms?: () => boolean, search?: (controller: string) => void, searchPad?: (controller: string, hit: (button: number) => boolean, way: 'up' | 'down' | 'left' | 'right' | null) => void, changeMedium?: (by: number) => void, volumeBy?: (by: number) => void, seek: (at: number) => void, volume: (level: number) => void, touchVolume: (level: number) => void, vibration?: (level: number) => void, zoomViews?: (on: boolean) => void, openingSound?: (on: boolean) => void, awake?: (on: boolean) => void, left?: () => import('./comics-folders.js').Left[], order: (by: string) => void, shuffle?: (to: string) => void, view?: (id: string) => void, show?: (what: string) => void, taste?: (which: 'light' | 'sound', level: number) => void, text?: (change: Partial<import('./reader/text-tastes.js').TextTastes>) => void, skin?: (skin: string) => void, looks?: Record<'look_theme', { now: () => string, set: (to: string) => void }>, wear?: (to: import('./uses.js').Worn) => void, reading?: () => boolean, barred?: () => boolean, placed?: (at: { id: string | null, top: number } | null) => void, idle?: () => boolean, did?: () => void, usage?: Pick<ReturnType<typeof import('./usage.js').createUsage>, 'on' | 'turn' | 'last'>, speak: (language: string) => void, onOpen?: () => void, onPadChange?: (labels: ReturnType<typeof controllerLabels> | null) => void, now: () => Now }} Page
 */
/** @typedef {typeof import('./words.js').WORDS.en} Words */

/** @param {HTMLElement} opener the button that opens it @param {HTMLDialogElement} panel @param {Page} page @param {import('./settings.js').Settings} settings */
export function createMenu(opener, panel, page, settings) {
  /** @type {Map<string, { e: HTMLButtonElement, svg: SVGElement, says: HTMLElement, shape: string }>} */
  const buttons = new Map()
  /** @type {Words} */
  let words
  let timer = 0
  /** Until when to keep checking after an async play/pause/skip button press in the menu. */
  let waitUntil = 0
  let wasPlaying = false
  /** The place is being chosen: it does not follow the music until it is let go. */
  let seeking = false

  /** @param {Act} act @param {string} [cls] */
  const button = (act, cls = 'tbtn') => {
    const svg = icon(act === 'mute' ? 'loud' : act)
    const says = make('span')
    const e = make('button', cls, svg, says)
    e.dataset.act = act
    e.addEventListener('click', () => {
      if (act === 'play' || act === 'before' || act === 'after') waitUntil = performance.now() + 5000
      page.act[act]()
      draw()
    })
    buttons.set(act, { e, svg, says, shape: '' })
    return e
  }
  const [at, of] = [make('span', 'time'), make('span', 'time')]
  const place = slider(1, 0.001)
  const level = slider(1, 0.01)
  const volSays = make('span', 'time')
  place.addEventListener('input', () => {
    seeking = true
    at.textContent = clock(Number(place.value) * (page.now().place?.of ?? 0))
  })
  place.addEventListener('change', () => {
    seeking = false
    const { place: was } = page.now()
    if (was) page.seek(Number(place.value) * was.of)
  })
  level.addEventListener('input', () => {
    page.volume(Number(level.value))
    draw()
  })

  // --- What plays ------------------------------------------------------------------------------------
  const nowTitle = make('span', 'now-title')
  const nowJumpText = make('span')
  const nowJump = make('span', 'now-jump', icon('locate'), nowJumpText)
  const nowRow = make('button', 'now-row', nowTitle, nowJump)
  nowRow.dataset.act = 'locate'
  nowRow.addEventListener('click', () => {
    page.act.locate()
    draw()
  })
  const seek = make('div', 'line seek-line-row', at, place, of)
  const transportRow = make('div', 'transport-row', make('div', 'transport-btns', button('before', 'tbtn'), button('play', 'tbtn main-play'), button('after', 'tbtn')), button('lyrics', 'chip wide'))
  const volRow = make('div', 'line vol-row', button('mute', 'round'), level, volSays)
  turnedOver(volRow, (by) => {
    page.volume(page.now().level + by)
    draw()
  })
  const shuffleLabel = make('p', 'sec-label')
  const shuffle = choice(['off', 'disc', 'all'], (key) => { page.shuffle?.(key); draw() })
  const shuffleRow = make('div', 'shuffle-row', shuffleLabel, shuffle)
  const playBlock = make('section', 'play-block', nowRow, seek, transportRow, shuffleRow, volRow)

  // With no discs on the shelf, what sounds is one line: what it is, and whether it goes on.
  const miniTitle = make('span', 'now-title')
  const miniPlay = make('button', 'tbtn main-play', icon('pause'))
  miniPlay.dataset.act = 'play'
  miniPlay.addEventListener('click', () => {
    waitUntil = performance.now() + 5000
    page.act.play()
    draw()
  })
  let miniShape = 'pause'
  /** It was playing while the menu was open: the line stays for it to be taken up again. */
  let accompanied = false
  const miniBlock = make('section', 'mini-block', make('div', 'mini-row', miniTitle, miniPlay))

  // Of what is being read, where it has any: the first thing there, as it is what is in front of them.
  const chaptersRow = button('chapters', 'row-action chapters-btn')
  chaptersRow.append(icon('chevR'))

  // --- The shelf -------------------------------------------------------------------------------------
  /** What the shelf shows, as last drawn: what is below follows it. @type {import('./order.js').Medium} */
  let medium = 'music'
  const surpriseBtn = button('surprise', 'row-action surprise-btn')
  const moveBtn = button('move', 'row-action move-btn')
  const refresh = make('button', 'row-action refresh-btn')
  refresh.addEventListener('click', () => /** @type {HTMLElement} */ (document.getElementById('fresh')).click())
  // The magnifying glass on the shelf is the way to the search. A controller and a television's remote cannot reach it.
  const lupa = /** @type {HTMLButtonElement | null} */ (document.getElementById('search-button'))
  const searchSays = make('span')
  const searchBtn = make('button', 'row-action search-btn', icon('search'), searchSays)
  searchBtn.addEventListener('click', () => {
    panel.close()
    // With the controller's own button, its keyboard comes with it.
    if (byPad) page.search?.(padId ?? '')
    else lupa?.click()
  })
  let byPad = false
  const shelfActs = make('section', 'surprise-block', refresh, surpriseBtn, moveBtn, searchBtn)
  const coversLabel = make('p', 'sec-label')
  const covers = choice(['soft', 'hard', 'auto'], (key) => { page.bind?.(/** @type {import('./volume/soft.js').Cover} */ (key)); draw() })
  covers.classList.add('cover-choice')
  const coversBlock = make('section', 'covers-block', coversLabel, covers)
  const viewLabel = make('p', 'sec-label')
  const views = choice(VIEWS.map(({ id }) => id), (id) => { page.view?.(id); draw() })
  views.classList.add('view-choice')
  // The views are chosen on the pill at the foot of the shelf. A television's remote reaches no pill: for it they are here too.
  const viewBlock = make('section', 'view-block', viewLabel, views)
  const orderLabel = make('p', 'sec-label')
  const order = choice(['artist', 'album', 'author', 'year', 'recent', 'most'], (by) => { page.order(by); draw() })
  order.classList.add('order-choice')
  const content = make('div', 'menu-pages', chaptersRow, playBlock, miniBlock, shelfActs, coversBlock, viewBlock, make('section', 'shelf-block', orderLabel, order))

  // --- The head, with the bar it is pulled by, and the foot, which is always in sight ------------------
  const shows = choice(['all', 'music', 'comics', 'books'], (key) => { page.show?.(key); draw() })
  shows.classList.add('shows')
  const bar = make('div', 'sheet-bar')
  bar.setAttribute('aria-hidden', 'true')
  const head = make('div', 'sheet-head', bar, shows)
  const [settingsName, settingsSub] = [make('span', 'row-title'), make('span', 'row-sub')]
  const settingsRow = make('button', 'row-action settings-row', icon('sliders'), make('span', 'row-text', settingsName, settingsSub), icon('chevR'))
  settingsRow.addEventListener('click', () => {
    panel.close()
    settings.open()
  })
  // Where telemetry starts off, whoever had Shelfworn before is asked here, once.
  const count = make('input')
  count.type = 'checkbox'
  count.addEventListener('change', () => void usage.turn(count.checked))
  const [countName, countSub, countMore] = [make('span', 'row-title'), make('span', 'row-sub'), make('button', 'count-more')]
  countMore.addEventListener('click', () => {
    panel.close()
    settings.open('usageSent')
  })
  const countRow = make('div', 'count-row', make('label', '', count, make('span', 'row-text', countName, countSub)), countMore)
  countRow.hidden = true
  const foot = make('div', 'sheet-foot', countRow, button('look', 'row-action look-btn'), button('help', 'row-action help-btn'), settingsRow, button('quit', 'row-action quit-btn'))
  const prompts = make('p', 'menu-prompts')
  prompts.hidden = true
  panel.append(head, content, foot, prompts)
  bindPull(panel, { bar, content, still: () => matchMedia('(prefers-reduced-motion: reduce)').matches })

  opener.append(icon('menu'))
  const viewBar = document.querySelector('#views')
  const viewLeft = make('span', 'view-pad-hint view-pad-left')
  const viewRight = make('span', 'view-pad-hint view-pad-right')
  const menuHint = make('span', 'menu-pad-hint')
  for (const hint of [viewLeft, viewRight, menuHint]) { hint.hidden = true; hint.setAttribute('aria-hidden', 'true') }
  viewBar?.prepend(viewLeft)
  viewBar?.append(viewRight)
  opener.append(menuHint)

  const shape = (/** @type {string} */ act, /** @type {string} */ name, /** @type {string} */ label, /** @type {string} */ visible = label) => {
    const b = /** @type {NonNullable<ReturnType<typeof buttons.get>>} */ (buttons.get(act))
    if (b.shape !== name) {
      const svg = icon(name)
      b.svg.replaceWith(svg)
      Object.assign(b, { svg, shape: name })
    }
    say(b.says, visible)
    mark(b.e, 'aria-label', label)
  }

  function stopTimer() {
    if (!timer) return
    clearInterval(timer)
    timer = 0
  }
  /** Only tick while the menu is visible and showing something that moves on its own. @param {Now} now */
  function syncTimer(now) {
    if (now.playing !== wasPlaying) waitUntil = 0
    wasPlaying = now.playing
    const active = panel.open && !document.hidden && (now.playing || performance.now() < waitUntil)
    if (active && !timer) timer = window.setInterval(draw, 250)
    else if (!active) stopTimer()
  }
  /** Mirrors the shelf's new-discs button into the menu. */
  function syncFresh() {
    const fresh = /** @type {HTMLButtonElement | null} */ (document.getElementById('fresh'))
    if (!fresh) return
    refresh.hidden = fresh.hidden || medium !== 'music'
    refresh.disabled = fresh.disabled
    say(refresh, fresh.textContent ?? '')
    shelfActs.hidden = searchBtn.hidden && refresh.hidden && surpriseBtn.hidden && moveBtn.hidden
  }

  /** Shows how things are now. */
  function draw() {
    const now = page.now()
    if (medium !== (now.medium ?? 'music')) {
      medium = now.medium ?? 'music'
      content.scrollTop = 0
      accompanied = false
    }
    const music = medium === 'music'
    // With a controller the player of the discs comes over the rest too: skipping and the lyrics are nowhere else.
    const plays = music || (padId !== null && (medium === 'all' || Boolean(now.sounds)))
    syncTimer(now)
    const b = (/** @type {string} */ act) => /** @type {NonNullable<ReturnType<typeof buttons.get>>} */ (buttons.get(act)).e
    const pressed = (/** @type {Element} */ e, /** @type {boolean} */ on) => mark(e, 'aria-pressed', String(on))
    /** @param {HTMLElement} row @param {(key: string) => string} says @param {(key: string) => boolean} on */
    const chosen = (row, says, on) => {
      for (const e of /** @type {Iterable<HTMLElement>} */ (row.children)) {
        const key = String(e.dataset.key)
        say(e, says(key))
        pressed(e, on(key))
      }
    }
    const word = (/** @type {string} */ key) => /** @type {Record<string, string>} */ (/** @type {unknown} */ (words))[key]

    shape('before', 'before', words.menu_before, '')
    shape('play', now.playing ? 'pause' : 'play', now.playing ? words.pause : words.play, '')
    shape('after', 'after', words.menu_after, '')
    shape('mute', now.muted || !now.level ? 'mute' : 'loud', now.muted ? words.menu_unmute : words.menu_mute, '')
    shape('lyrics', 'lyrics', words.menu_lyrics)
    shape('chapters', 'chapters', words.menu_chapters)
    chaptersRow.hidden = !now.chapters
    shape('quit', 'quit', words.menu_quit, words.set_quit)
    // It says what a press gives, not what there is. Where the theme is not chosen, there is none.
    b('look').hidden = now.light === undefined
    shape('look', now.light ? 'moon' : 'sun', now.light ? words.menu_dark : words.menu_light)
    b('help').hidden = !now.guide
    shape('help', 'help', words.set_controls)
    b('quit').hidden = !(/** @type {{ shelfworn?: { quit?: () => void } }} */ (window).shelfworn?.quit)
    shape('surprise', 'surprise', word(`surprise_${medium}`))
    // The die on the shelf is the way to it. A controller and a television's remote cannot reach that one.
    surpriseBtn.hidden = now.picks === false || (padId === null && !now.remote)
    moveBtn.hidden = !now.moves
    searchBtn.hidden = !lupa || lupa.hidden || (padId === null && !now.remote)
    say(searchSays, words.search_title)
    shape('move', 'move', word(`move_to_${now.moves ?? 'books'}`))
    syncFresh()
    coversBlock.hidden = !now.covers
    say(coversLabel, words.menu_covers)
    mark(covers, 'aria-label', words.menu_covers)
    chosen(covers, (key) => word(`covers_${key}`), (key) => key === now.covers)

    shuffleRow.hidden = !now.shuffle
    say(shuffleLabel, words.menu_shuffle)
    mark(shuffle, 'aria-label', words.menu_shuffle)
    chosen(shuffle, (key) => word(`shuffle_${key}`), (key) => key === now.shuffle)
    setDisabled(b('before'), !now.sounds)
    setDisabled(b('after'), !now.sounds)
    const remote = now.remote || document.body.classList.contains('by-remote')
    viewBlock.hidden = !remote
    shows.hidden = !now.collection
    playBlock.hidden = !plays
    accompanied ||= !plays && panel.open && now.playing
    miniBlock.hidden = plays || !(now.playing || (accompanied && Boolean(now.sounds)))
    b('lyrics').hidden = now.lyrics === null
    pressed(b('lyrics'), Boolean(now.lyrics))

    // What sounds may end while a finger is on its way to what is under it: until the menu is closed its lines keep their room.
    const line = (/** @type {HTMLElement} */ e, /** @type {boolean} */ on) => {
      e.hidden = !on && (e.hidden || !panel.open)
      e.classList.toggle('spent', !on)
    }
    line(nowRow, Boolean(now.sounds))
    if (now.sounds) say(nowTitle, now.sounds)
    say(nowJumpText, words.menu_locate)
    mark(nowRow, 'aria-label', `${now.sounds} · ${words.menu_locate}`)
    line(seek, Boolean(now.place && now.seeks))
    if (now.place && !seeking) {
      place.value = String(now.place.of ? now.place.at / now.place.of : 0)
      say(at, clock(now.place.at))
      say(of, clock(now.place.of))
    }
    if (now.place) place.style.setProperty('--part', `${Number(place.value) * 100}%`)
    const volume = now.muted ? 0 : now.level
    sits(level, volSays, volume, pct(volume, now.language))

    const orders = /** @type {string[]} */ (ordersFor(medium))
    say(orderLabel, words.menu_order)
    chosen(order, (by) => word(orderSays(/** @type {import('./order.js').Order} */ (by), medium)), (by) => by === now.order)
    for (const e of /** @type {Iterable<HTMLElement>} */ (order.children)) e.hidden = !orders.includes(String(e.dataset.key))
    say(viewLabel, words.views)
    chosen(views, word, (key) => key === now.view)
    chosen(shows, (key) => word(`show_${key}`), (key) => key === now.collection)
    for (const e of /** @type {Iterable<HTMLElement>} */ (shows.children)) e.hidden = !now.media?.includes(String(e.dataset.key))

    say(miniTitle, now.sounds)
    const mini = now.playing ? 'pause' : 'play'
    if (miniShape !== mini) miniPlay.replaceChildren(icon(miniShape = mini))
    mark(miniPlay, 'aria-label', words[mini])

    say(settingsName, words.settings)
    say(countName, words.usage_ask)
    say(countSub, words.usage_says)
    say(countMore, words.usage_see)
    // What could not be opened is said here and in Settings, once, and never over the shelf.
    say(settingsSub, !now.unopened ? '' : now.unopened === 1 ? words.unopened_one : words.unopened.replace('{n}', String(now.unopened)))
    settingsSub.hidden = !now.unopened
    controllerHints()
  }

  const freshObserver = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (panel.open && !document.hidden) syncFresh() }) : null
  document.addEventListener('visibilitychange', () => {
    if (!panel.open) return
    if (document.hidden) stopTimer()
    else draw()
  })

  /** Whether the button that opened it had the focus of the keys: then it has it again. */
  let byKeys = false
  /** What had the focus: Settings, opened from here, has its own by the time this is closed. @type {Element | null} */
  let had = null
  function open() {
    if (panel.open) return
    had = document.activeElement
    byKeys = had?.matches?.(':focus-visible') ?? false
    // It stays until it is closed, also once it was answered.
    countRow.hidden = !usage.asks()
    count.checked = false
    draw()
    content.scrollTop = 0
    panel.showModal()
    const fresh = document.getElementById('fresh')
    if (fresh) freshObserver?.observe(fresh, { attributes: true, attributeFilter: ['hidden', 'disabled'], childList: true, characterData: true, subtree: true })
    syncTimer(page.now())
    page.onOpen?.()
    if (!isTouchOnly()) focusFirst()
  }
  /** On the medium of now; without a choice of media, on the first thing there is. */
  function focusFirst() {
    const first = shows.hidden ? null : /** @type {HTMLElement[]} */ ([...shows.children]).find((e) => e.getAttribute('aria-pressed') === 'true')
    if (first) first.focus({ preventScroll: true })
    else if (!focusNext(content, 'down')) settingsRow.focus()
  }
  opener.addEventListener('click', open)

  /** @param {'up' | 'down' | 'left' | 'right'} way */
  const steer = (way) => steerParts([head, content, foot], way)
  steerWithArrows(panel, steer)

  // Standard gamepad mapping, the same everywhere: the left stick and the D-pad move, Cross chooses, Circle goes back, Options is
  // the menu, the shoulders change the view (in Settings, the section), the triggers what the shelf shows, Square plays or
  // pauses, and the right stick is the volume, or looks around what is in the hand. The rest is in the menu.
  const presses = createPresses()
  const rightStick = createRightStick()
  const directions = createDirectionRepeater()
  let padId = /** @type {string | null} */ (null)
  let lastPoll = 0
  /** @param {HTMLInputElement} input @param {number} direction */
  function adjust(input, direction) {
    if (input === place) {
      const duration = page.now().place?.of ?? 0
      const amount = duration > 0 ? Math.max(0.001, Math.round(5000 / duration) / 1000) : 0.02
      input.value = String(Math.max(0, Math.min(1, Number(input.value) + direction * amount)))
    } else input.stepUp(direction)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  function controllerHints() {
    const labels = padId === null ? null : controllerLabels(padId)
    document.body.classList.toggle('controller-connected', Boolean(labels))
    if (labels && document.activeElement?.id === 'choose') /** @type {HTMLElement} */ (document.getElementById('browse')).focus()
    prompts.hidden = !labels
    viewLeft.hidden = viewRight.hidden = menuHint.hidden = !labels
    if (labels && words) {
      say(viewLeft, labels.left)
      say(viewRight, labels.right)
      say(menuHint, `${labels.menu}: ${words.menu}`)
      const discHint = document.querySelector('#disc-pad-hint')
      if (discHint) say(discHint, words.menu_pad_disc.replace('{left}', labels.left).replace('{right}', labels.right))
      sayButtons(prompts, words.menu_pad_hint, labels)
      settings.pad({
        goes: `${words.menu_pad_hint} · ${labels.left}/${labels.right}: ${words.set_pad_sections}`,
        buttons: labels
      })
    } else settings.pad(null)
    page.onPadChange?.(labels)
  }
  /** What the menu has depends on there being a controller. */
  const padChanged = () => {
    controllerHints()
    if (words && panel.open) draw()
  }
  /** The one that is listened to: the first there is, also when another one comes. */
  const listened = () => navigator.getGamepads?.().find((p) => p?.connected)
  addEventListener('gamepadconnected', (event) => { padId = listened()?.id ?? event.gamepad.id; padChanged() })
  addEventListener('gamepaddisconnected', () => {
    padId = listened()?.id ?? null
    directions.reset()
    padChanged()
  })
  function pollGamepad(/** @type {number} */ time) {
    const dt = Math.min(0.05, Math.max(0, (time - (lastPoll || time)) / 1000))
    lastPoll = time
    const pad = listened()
    if ((pad?.id ?? null) !== padId) { padId = pad?.id ?? null; directions.reset(); padChanged() }
    const { down, hit: went } = presses.read(pad)
    const moved = directions.read(down, pad?.axes ?? [], time)
    const hit = (/** @type {number} */ i) => i >= 12 && i <= 15 ? moved.includes(i) : went(i)
    const reading = page.reading?.()
    const dialog = [.../** @type {NodeListOf<HTMLDialogElement>} */ (document.querySelectorAll('dialog[open]'))].at(-1)
    // Of a pad that says it is not the standard one, the fourth axis may be a trigger that rests at one end.
    const right = rightStick.read(pad?.axes?.[2] ?? 0, pad?.mapping === '' ? 0 : pad?.axes?.[3] ?? 0, time, !reading && !dialog && Boolean(page.inHand?.()), !reading && !dialog && Boolean(page.zooms?.()))
    if (moved.length || down.some((_, i) => went(i)) || right.x || right.y || right.volume) {
      page.did?.()
      usage.note('by', 'controller')
    }
    // Here and only here, over the reader too: a push of the stick is one step.
    if (right.volume) {
      page.volumeBy?.(right.volume)
      if (panel.open) draw()
    }
    // The reader has the rest of the controller while it is there. Its bar comes with the button of the menu, and that button again is the menu.
    if (reading && !dialog) {
      if (hit(9) && page.barred?.()) open()
      return
    }
    if (dialog?.id === 'search-panel') page.searchPad?.(pad?.id ?? '', hit, hit(12) ? 'up' : hit(13) ? 'down' : hit(14) ? 'left' : hit(15) ? 'right' : null)
    else if (dialog) {
      const views = (/** @type {number} */ by) => { page.changeView(by); draw() }
      const own = dialog === panel ? { steer, scrolls: () => content, turn: views } : dialog === settings.panel ? settings : null
      const focused = document.activeElement
      const along = focused instanceof HTMLInputElement && focused.type === 'range' ? focused : null
      const way = hit(12) ? 'up' : hit(13) ? 'down' : hit(14) ? 'left' : hit(15) ? 'right' : null
      if (hit(9) && own) dialog.close()
      else if (hit(3) && dialog === panel) {
        panel.close()
        page.search?.(pad?.id ?? '')
      }
      else if (hit(1)) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
      } else if (hit(4) || hit(5)) own?.turn(hit(4) ? -1 : 1)
      else if (hit(2)) {
        page.gamepad('play')
        if (panel.open) draw()
      }
      else if ((hit(6) || hit(7)) && dialog === panel) {
        page.changeMedium?.(hit(6) ? -1 : 1)
        draw()
      }
      else if (along && (way === 'left' || way === 'right')) adjust(along, way === 'right' ? 1 : -1)
      else if (way && own) {
        if (!own.steer(way) && (way === 'up' || way === 'down')) own.scrolls().scrollTop += (way === 'up' ? -0.4 : 0.4) * own.scrolls().clientHeight
      } else if (way) focusNext(dialog, way)
      else if (hit(0) && !along && focused instanceof HTMLElement) {
        byPad = true
        focused.click()
        byPad = false
      }
    } else if (hit(9)) open()
    else if (hit(3)) page.search?.(pad?.id ?? '')
    else {
      // On a line of the lyrics, up, down, Cross and Circle are for the lines until it is let go.
      const line = document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('seek-line') ? document.activeElement : null
      if (hit(4) || hit(5)) page.changeView(hit(4) ? -1 : 1)
      else if (hit(6) || hit(7)) page.changeMedium?.(hit(6) ? -1 : 1)
      else if (hit(12) || hit(13)) { if (line) page.lyricsFocus(hit(12) ? -1 : 1); else page.gamepad(hit(12) ? 'up' : 'down') }
      else if (hit(14) || hit(15)) page.gamepad(hit(14) ? 'left' : 'right')
      else if (hit(0)) { if (line) page.lyricsChoose(); else page.gamepad('choose') }
      else if (hit(1)) { if (line) line.blur(); else page.gamepad('back') }
      else if (hit(2)) page.gamepad('play')
      if ((right.x || right.y) && dt) page.camera(right.x, right.y, dt)
    }
  }
  watchControllers(pollGamepad)

  // Outside it is its backdrop, which is the panel itself: that click closes it, and is for nothing else.
  panel.addEventListener('click', (e) => {
    const box = panel.getBoundingClientRect()
    if (e.target === panel && e.detail && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) panel.close()
  })
  panel.addEventListener('close', () => {
    stopTimer()
    // Left as it is, the box is a no.
    if (!countRow.hidden && usage.asks()) void usage.turn(false)
    waitUntil = 0
    accompanied = false
    freshObserver?.disconnect()
    seeking = false
    const from = document.activeElement
    if (!byKeys && from === had && from?.tagName === 'BUTTON') /** @type {HTMLElement} */ (from).blur() // the next Space is for the disc, and it goes as the rest does, also when Escape closed what a click opened
  })

  return {
    open,
    draw,
    close: () => panel.close(),
    padLabels: () => (padId === null ? null : controllerLabels(padId)),
    /** @param {Words} to */
    speak(to) {
      words = to
      place.setAttribute('aria-label', to.menu_place)
      level.setAttribute('aria-label', to.menu_volume)
      order.setAttribute('aria-label', to.menu_order)
      views.setAttribute('aria-label', to.views)
      shows.setAttribute('aria-label', to.menu_show)
      draw()
    }
  }
}
