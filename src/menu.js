// What a person touches while looking at the shelf, for a hand on a mouse, a finger, a keyboard, a remote or a controller:
// which medium is on it, what plays, how it is seen and in what order. All the rest is one row further, in Settings. The
// sheet of a phone is pulled down to close it.
import { createDirectionRepeater, focusNext, watchControllers } from './controller-input.js'
import { orderSays, ordersFor } from './order.js'
import { choice, clock, controllerLabels, icon, isTouchOnly, make, mark, pct, say, setDisabled, sits, slider, steerParts, steerWithArrows } from './parts.js'
import { bindPull } from './pull.js'
import { VIEWS } from './views/index.js'

/**
 * How things are. `covers`: what was said of those of the series in the hand, null with none there; `cream`: whether manga and novels have such paper; `comics`: there can be some; `medium`: what the shelf shows; `collection`: the same, or null when there is nothing to choose; `tastes`: how a page is lit and how its paper sounds; `text`: how the letters of a book are; `lyrics`: whether they are shown, null where there are none; `sounds`: something sounds or is paused, and what it is; `place`: seconds of its track; `speaks`: whether the language is chosen here.
 * @typedef {{ playing: boolean, sounds: string, place: { at: number, of: number } | null, seeks: boolean, level: number, muted: boolean, video: { preset: string, values: import('./video.js').Values, picked: string | null, shape: boolean }, zoom?: number, zoomed: boolean, canZoomOut?: boolean, canZoomIn?: boolean, full: boolean, canFill: boolean, order: string, view?: string, guides: boolean, touches: boolean, touchLevel: number, lyrics: boolean | null, folders: boolean, comics?: boolean, covers?: import('./volume/soft.js').Cover | null, cream?: boolean, medium?: import('./order.js').Medium, collection?: string | null, tastes?: { light: number, sound: number }, text?: import('./reader/text-tastes.js').TextTastes, worn?: import('./uses.js').Worn, reports: boolean, guide?: boolean, language: string, speaks?: boolean, shuffle?: string | null, picks?: boolean, media?: string[], moves?: 'comics' | 'books' | null, unopened?: number, remote?: boolean }} Now
 * @typedef {'before' | 'play' | 'after' | 'locate' | 'mute' | 'closer' | 'farther' | 'normal' | 'full' | 'first' | 'groupBefore' | 'groupAfter' | 'last' | 'guides' | 'folders' | 'comicFolders' | 'touches' | 'lyrics' | 'report' | 'quit' | 'tutorial' | 'surprise' | 'move' | 'unopened'} Act
 * @typedef {{ act: Record<Act, () => void>, video: { choose: (preset: import('./video.js').Preset | 'auto') => void, set: (key: keyof import('./video.js').Values, value: string | number) => void }, changeView: (direction: number) => void, bind?: (cover: import('./volume/soft.js').Cover) => void, paper?: (cream: boolean) => void, lyricsFocus: (direction: number) => boolean, lyricsChoose: () => boolean, gamepad: (action: string) => void, camera: (x: number, y: number, dt: number) => void, seek: (at: number) => void, volume: (level: number) => void, touchVolume: (level: number) => void, order: (by: string) => void, shuffle?: (to: string) => void, view?: (id: string) => void, show?: (what: string) => void, taste?: (which: 'light' | 'sound', level: number) => void, text?: (change: Partial<import('./reader/text-tastes.js').TextTastes>) => void, skin?: (skin: string) => void, looks?: Record<'look_theme' | 'look_background', { now: () => string, set: (to: string) => void }>, wear?: (to: import('./uses.js').Worn) => void, reading?: () => boolean, idle?: () => boolean, did?: () => void, speak: (language: string) => void, onOpen?: () => void, onPadChange?: (labels: ReturnType<typeof controllerLabels> | null) => void, now: () => Now }} Page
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

  // --- The shelf -------------------------------------------------------------------------------------
  /** What the shelf shows, as last drawn: what is below follows it. @type {import('./order.js').Medium} */
  let medium = 'music'
  const surpriseBtn = button('surprise', 'row-action surprise-btn')
  const moveBtn = button('move', 'row-action move-btn')
  const refresh = make('button', 'row-action refresh-btn')
  refresh.addEventListener('click', () => /** @type {HTMLElement} */ (document.getElementById('fresh')).click())
  const shelfActs = make('section', 'surprise-block', refresh, surpriseBtn, moveBtn)
  const coversLabel = make('p', 'sec-label')
  const covers = choice(['soft', 'hard', 'auto'], (key) => { page.bind?.(/** @type {import('./volume/soft.js').Cover} */ (key)); draw() })
  covers.classList.add('cover-choice')
  const coversBlock = make('section', 'covers-block', coversLabel, covers)
  const viewLabel = make('p', 'sec-label')
  const views = choice(VIEWS.map(({ id }) => id), (id) => { page.view?.(id); draw() })
  views.classList.add('view-choice')
  const orderLabel = make('p', 'sec-label')
  const order = choice(['artist', 'album', 'author', 'year', 'recent'], (by) => { page.order(by); draw() })
  order.classList.add('order-choice')
  const jumpRow = make('div', 'jump-row', button('first', 'jump-btn'), button('groupBefore', 'jump-btn'), button('groupAfter', 'jump-btn'), button('last', 'jump-btn'))
  const content = make('div', 'menu-pages', playBlock, miniBlock, shelfActs, coversBlock, make('section', 'view-block', viewLabel, views), make('section', 'shelf-block', orderLabel, order, jumpRow))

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
  const foot = make('div', 'sheet-foot', settingsRow, button('quit', 'row-action quit-btn'))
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
    shelfActs.hidden = refresh.hidden && surpriseBtn.hidden && moveBtn.hidden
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
    for (const act of /** @type {const} */ (['first', 'groupBefore', 'groupAfter', 'last'])) {
      const own = (act === 'first' || act === 'last') && !music ? `_${medium}` : ''
      const label = word(`menu_${act}${own}`)
      shape(act, act, label, '')
      if (b(act).title !== label) b(act).title = label
    }
    shape('quit', 'quit', words.menu_quit, words.set_quit)
    b('quit').hidden = !(/** @type {{ shelfworn?: { quit?: () => void } }} */ (window).shelfworn?.quit)
    shape('surprise', 'surprise', word(`surprise_${medium}`))
    // The die on the shelf is the way to it. A controller and a television's remote cannot reach that one.
    surpriseBtn.hidden = now.picks === false || (padId === null && !now.remote)
    moveBtn.hidden = !now.moves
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
    shows.hidden = !now.collection
    // By when they were used there are no groups to jump between.
    b('groupBefore').hidden = b('groupAfter').hidden = now.order === 'recent'
    playBlock.hidden = !music
    accompanied ||= !music && panel.open && now.playing
    miniBlock.hidden = music || !(now.playing || (accompanied && Boolean(now.sounds)))
    b('lyrics').hidden = now.lyrics === null
    pressed(b('lyrics'), Boolean(now.lyrics))

    nowRow.hidden = !now.sounds
    say(nowTitle, now.sounds)
    say(nowJumpText, words.menu_locate)
    mark(nowRow, 'aria-label', `${now.sounds} · ${words.menu_locate}`)
    seek.hidden = !now.place || !now.seeks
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

  function open() {
    if (panel.open) return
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

  // Standard gamepad mapping: D-pad moves the focus, Cross activates, Circle goes back, and in Settings the shoulders change the section.
  let held = /** @type {boolean[]} */ ([])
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
      const [play, lyrics] = labels.extra.split(' ')
      const prevTrig = labels.left === 'L1' ? 'L2' : labels.left === 'LB' ? 'LT' : 'L trigger'
      const nextTrig = labels.right === 'R1' ? 'R2' : labels.right === 'RB' ? 'RT' : 'R trigger'
      const discHint = document.querySelector('#disc-pad-hint')
      if (discHint) say(discHint, words.menu_pad_disc.replace('{previous}', prevTrig).replace('{next}', nextTrig))
      const goes = words.menu_pad_hint.replace('{accept}', labels.accept).replace('{back}', labels.back)
      say(prompts, goes)
      settings.pad({
        goes: `${goes} · ${labels.left}/${labels.right}: ${words.set_pad_sections}`,
        all: words.help_pad_hint.replace('{menu}', labels.menu).replace('{left}', labels.left).replace('{right}', labels.right).replaceAll('{accept}', labels.accept).replace('{back}', labels.back).replace('{view}', labels.view).replace('{stickLeft}', labels.stickLeft).replace('{stickRight}', labels.stickRight).replace('{play}', play).replace('{lyrics}', lyrics).replace('{previous}', prevTrig).replace('{next}', nextTrig)
      })
    } else settings.pad(null)
    page.onPadChange?.(labels)
  }
  /** What the menu has depends on there being a controller. */
  const padChanged = () => {
    controllerHints()
    if (words && panel.open) draw()
  }
  addEventListener('gamepadconnected', (event) => { padId = event.gamepad.id; padChanged() })
  addEventListener('gamepaddisconnected', () => {
    padId = navigator.getGamepads?.().find((p) => p?.connected)?.id ?? null
    held = []
    directions.reset()
    padChanged()
  })
  function pollGamepad(/** @type {number} */ time) {
    const dt = Math.min(0.05, Math.max(0, (time - (lastPoll || time)) / 1000))
    lastPoll = time
    const pad = navigator.getGamepads?.().find((p) => p?.connected)
    if ((pad?.id ?? null) !== padId) { padId = pad?.id ?? null; held = []; directions.reset(); padChanged() }
    const pressed = pad ? pad.buttons.map((b) => b.pressed) : []
    const moved = directions.read(pressed, pad?.axes ?? [], time)
    const hit = (/** @type {number} */ i) => i >= 12 && i <= 15 ? moved.includes(i) : pressed[i] && !held[i]
    const stick = (/** @type {number} */ i) => Math.abs(pad?.axes?.[i] ?? 0) > 0.22
    if (moved.length || pressed.some((on, i) => on && !held[i]) || stick(2) || stick(3)) page.did?.()
    // The reader has the controller while it is there.
    if (page.reading?.()) return void (held = pressed)
    const dialog = [.../** @type {NodeListOf<HTMLDialogElement>} */ (document.querySelectorAll('dialog[open]'))].at(-1)
    if (dialog) {
      const own = dialog === panel ? { steer, scrolls: () => content, turn() {} } : dialog === settings.panel ? settings : null
      const focused = document.activeElement
      const along = focused instanceof HTMLInputElement && focused.type === 'range' ? focused : null
      const way = hit(12) ? 'up' : hit(13) ? 'down' : hit(14) ? 'left' : hit(15) ? 'right' : null
      const y = pad?.axes?.[3] ?? 0
      const scrolls = own?.scrolls() ?? (dialog.id === 'help' ? dialog : null)
      if (scrolls && Math.abs(y) > 0.22) scrolls.scrollTop += Math.sign(y) * (Math.abs(y) - 0.22) / 0.78 * 600 * dt
      if (hit(9) && own) dialog.close()
      else if (hit(1)) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
      } else if (hit(4) || hit(5)) own?.turn(hit(4) ? -1 : 1)
      else if (along && (way === 'left' || way === 'right')) adjust(along, way === 'right' ? 1 : -1)
      else if (way && dialog.id === 'help' && (way === 'up' || way === 'down')) dialog.scrollTop += (way === 'up' ? -0.4 : 0.4) * dialog.clientHeight
      else if (way && own) {
        if (!own.steer(way) && (way === 'up' || way === 'down')) own.scrolls().scrollTop += (way === 'up' ? -0.4 : 0.4) * own.scrolls().clientHeight
      } else if (way) focusNext(dialog, way)
      else if (hit(0) && !along && focused instanceof HTMLElement) focused.click()
    } else if (hit(9)) open()
    else {
      // On a line of the lyrics, the D-pad, Cross and Circle are for the lines until it is let go; View picks one.
      const line = document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('seek-line') ? document.activeElement : null
      if (hit(8)) { if (line) line.blur(); else page.lyricsFocus(0) }
      else if (hit(10)) page.act.farther()
      else if (hit(11)) page.act.closer()
      else if (hit(4) || hit(5)) page.changeView(hit(4) ? -1 : 1)
      else if (hit(12) || hit(13)) { if (line) page.lyricsFocus(hit(12) ? -1 : 1); else page.gamepad(hit(12) ? 'up' : 'down') }
      else if (hit(14) || hit(15)) page.gamepad(hit(14) ? 'left' : 'right')
      else if (hit(0)) { if (line) page.lyricsChoose(); else page.gamepad('choose') }
      else if (hit(1)) { if (line) line.blur(); else page.gamepad('back') }
      else if (hit(2)) page.gamepad('play')
      else if (hit(3)) page.gamepad('lyrics')
      else if (hit(6)) page.gamepad('previous')
      else if (hit(7)) page.gamepad('next')
      if (pad && dt) {
        const x = pad.axes?.[2] ?? 0
        const y = pad.axes?.[3] ?? 0
        const dead = (/** @type {number} */ v) => Math.abs(v) < 0.22 ? 0 : Math.sign(v) * (Math.abs(v) - 0.22) / 0.78
        const dx = dead(x), dy = dead(y)
        if (dx || dy) page.camera(dx, dy, dt)
      }
    }
    held = pressed
  }
  watchControllers(pollGamepad)

  // Outside it is its backdrop, which is the panel itself: that click closes it, and is for nothing else.
  panel.addEventListener('click', (e) => {
    const box = panel.getBoundingClientRect()
    if (e.target === panel && e.detail && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) panel.close()
  })
  panel.addEventListener('close', () => {
    stopTimer()
    waitUntil = 0
    accompanied = false
    freshObserver?.disconnect()
    seeking = false
    if (!opener.matches(':focus-visible')) opener.blur() // the next Space is for the disc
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
