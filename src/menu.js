// Everything the keys do, for a hand on a mouse or a finger: a panel in the corner, in few groups.
// It knows what there is and how it looks; what each thing does, and how it is now, is the page's.
import { CHOICES, KEYS, NAMES } from './video.js'
import { KEYS as HELP_KEYS } from './words.js'
import { keyGroups } from './keys.js'
import { SKINS, getSkin, setSkin, onSkinChange } from './skin.js'
import { createDirectionRepeater, watchControllers } from './controller-input.js'
import { CREDIT, GITHUB, PRIVACY } from './links.js'

export const SECTIONS = ['music', 'appearance', 'video', 'help']
/** @param {number} index @param {number} delta */
export const nextSection = (index, delta) => (index + delta + SECTIONS.length) % SECTIONS.length
/** @param {string} id */
export function controllerLabels(id) {
  if (/054c/i.test(id)) return { left: 'L1', right: 'R1', accept: '✕', back: '○', extra: '□ △', menu: 'Options', view: 'Create', stickLeft: 'L3', stickRight: 'R3' }
  if (/045e/i.test(id)) return { left: 'LB', right: 'RB', accept: 'A', back: 'B', extra: 'X Y', menu: '≡', view: 'View', stickLeft: 'LS', stickRight: 'RS' }
  return { left: 'L', right: 'R', accept: '1', back: '2', extra: '3 4', menu: 'Menu', view: '9', stickLeft: 'L3', stickRight: 'R3' }
}

/**
 * How things are. `lyrics`: whether they are shown, null where there are none; `sounds`: something sounds or is paused, and what it is; `place`: seconds of its track.
 * @typedef {{ playing: boolean, sounds: string, place: { at: number, of: number } | null, seeks: boolean, level: number, muted: boolean, video: { preset: string, values: import('./video.js').Values, picked: string | null, shape: boolean }, zoomed: boolean, full: boolean, canFill: boolean, order: string, guides: boolean, touches: boolean, touchLevel: number, lyrics: boolean | null, folders: boolean, reports: boolean, language: string }} Now
 * @typedef {'before' | 'play' | 'after' | 'locate' | 'mute' | 'closer' | 'farther' | 'normal' | 'full' | 'first' | 'groupBefore' | 'groupAfter' | 'last' | 'guides' | 'folders' | 'keys' | 'touches' | 'lyrics' | 'report' | 'quit'} Act
 * @typedef {{ act: Record<Act, () => void>, video: { choose: (preset: import('./video.js').Preset | 'auto') => void, set: (key: keyof import('./video.js').Values, value: string | number) => void }, changeView: (direction: number) => void, lyricsFocus: (direction: number) => boolean, lyricsChoose: () => boolean, gamepad: (action: string) => void, camera: (x: number, y: number, dt: number) => void, seek: (at: number) => void, volume: (level: number) => void, touchVolume: (level: number) => void, order: (by: string) => void, speak: (language: string) => void, now: () => Now }} Page
 */
/** @typedef {typeof import('./words.js').WORDS.en} Words */

/** Drawn here, in a square of 24. @type {Record<string, string>} */
const ICONS = {
  menu: 'M4 7h16M4 12h16M4 17h16', close: 'M6 6l12 12M18 6L6 18',
  before: 'M18 6v12l-9-6zM6 6v12', after: 'M6 6v12l9-6zM18 6v12', play: 'M8 5.5v13l10.5-6.5z', pause: 'M8.5 5.5v13M15.5 5.5v13',
  locate: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 2v3M12 19v3M2 12h3M19 12h3',
  loud: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11', mute: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  closer: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3L20 20M7.5 10.5h6M10.5 7.5v6', farther: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3L20 20M7.5 10.5h6',
  normal: 'M5 8V5h3M16 5h3v3M19 16v3h-3M8 19H5v-3M9.5 9.5h5v5h-5z',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', small: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  groupBefore: 'M17 6l-6 6 6 6M10 6l-6 6 6 6', groupAfter: 'M7 6l6 6-6 6M14 6l6 6-6 6', quit: 'M9 4H5v16h4M15 8l4 4-4 4M19 12H9',
  first: 'M19 6l-7 6 7 6M12 12H20M6 5v14', last: 'M5 6l7 6-7 6M12 12H4M18 5v14',
  guides: 'M4 18l4.5-12L13 18M5.6 14h5.8M16 8h4M16 12h4M16 16h4',
  folders: 'M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z', keys: 'M3.5 7h17v10h-17zM7 10.5h.01M10.3 10.5h.01M13.7 10.5h.01M17 10.5h.01M8 14h8',
  touches: 'M9 20l-3-5.5a1.5 1.5 0 0 1 2.5-1.6L10 15V7.5a1.5 1.5 0 0 1 3 0V12l4.5 1a2 2 0 0 1 1.5 2v5M7.2 9.5a4.8 4.8 0 1 1 8.6 0', still: 'M9 20l-3-5.5a1.5 1.5 0 0 1 2.5-1.6L10 15V7.5a1.5 1.5 0 0 1 3 0V12l4.5 1a2 2 0 0 1 1.5 2v5M16 4l4 4M20 4l-4 4',
  lyrics: 'M4 6h16M4 10.7h11M4 15.4h14M4 20h7',
  report: 'M4 5.5h16v11h-9l-4 3.5v-3.5H4zM12 8.5v3M12 13.8h.01',
  video: 'M3.5 5h17v11h-17zM8.5 20h7M12 16v4', back: 'M15 5l-7 7 7 7'
}
const SOLID = ['play', 'before', 'after']
/** @param {string} name */
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'))
  path.setAttribute('d', ICONS[name])
  svg.classList.toggle('solid-icon', SOLID.includes(name))
  return svg
}
const clock = (/** @type {number} */ s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** @param {HTMLElement} opener the button that opens it @param {HTMLDialogElement} panel @param {Page} page */
export function createMenu(opener, panel, page) {
  /** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} [cls] @param {...Node} inside */
  const make = (tag, cls = '', ...inside) => {
    const e = document.createElement(tag)
    e.className = cls
    e.append(...inside)
    return e
  }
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
  const button = (act, cls = 'tile') => {
    const svg = icon(act === 'mute' ? 'loud' : act)
    const says = make('span')
    const e = make('button', cls, svg, says)
    e.addEventListener('click', () => {
      if (act === 'play' || act === 'before' || act === 'after') waitUntil = performance.now() + 5000
      page.act[act]()
      draw()
    })
    buttons.set(act, { e, svg, says, shape: '' })
    return e
  }
  const slider = (/** @type {number} */ max, /** @type {number} */ step) => Object.assign(make('input'), { type: 'range', min: '0', max: String(max), step: String(step) })
  const title = make('p', 'sounds')
  const [at, of] = [make('span', 'time'), make('span', 'time')]
  const place = slider(1, 0.001)
  const level = slider(1, 0.01)
  const touchLevel = slider(1, 0.01)
  touchLevel.addEventListener('input', () => { page.touchVolume(Number(touchLevel.value)); draw() })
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
  /** Whether a coarse touch screen is in use without a gamepad: avoid forcing focus rings on tap. */
  const isTouchOnly = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !document.body.classList.contains('controller-connected')
  /** One of a few. @param {string[]} keys @param {(key: string) => void} act */
  const choice = (keys, act) => {
    const row = make('div', 'choice', ...keys.map((key) => {
      const e = make('button', '', make('span'))
      e.dataset.key = key
      e.addEventListener('click', (event) => {
        if (!isTouchOnly() || event.detail === 0) e.focus({ preventScroll: true })
        else e.blur()
        act(key)
        draw()
      })
      return e
    }))
    row.setAttribute('role', 'group')
    return row
  }
  const order = choice(['artist', 'album', 'year'], page.order)
  const orderLabel = make('p', 'order-label')
  const [main, appearance, video, help] = ['main', 'appearance', 'video', 'menu-help'].map((name) => make('div', name))
  const pages = [main, appearance, video, help]
  const content = make('div', 'menu-pages', ...pages)
  let section = 0
  const tabs = make('nav', 'sections')
  const previous = make('button', 'section-arrow')
  const next = make('button', 'section-arrow')
  previous.textContent = '←'
  next.textContent = '→'
  const tabButtons = SECTIONS.map((name, index) => {
    const tab = make('button', 'section-tab', make('span'))
    tab.addEventListener('click', (event) => select(index, !isTouchOnly() || event.detail === 0))
    return tab
  })
  tabs.append(previous, ...tabButtons, next)
  /** @param {number} index @param {boolean} [focus] */
  function select(index, focus = false) {
    section = (index + pages.length) % pages.length
    pages.forEach((p, i) => { p.hidden = i !== section })
    tabButtons.forEach((tab, i) => tab.setAttribute('aria-current', i === section ? 'page' : 'false'))
    if (focus) tabButtons[section].focus()
    else if (isTouchOnly() && document.activeElement instanceof HTMLElement && tabs.contains(document.activeElement)) document.activeElement.blur()
    content.scrollTop = 0
    if (panel.open) draw()
  }
  previous.addEventListener('click', () => select(nextSection(section, -1), true))
  next.addEventListener('click', () => select(nextSection(section, 1), true))
  const skins = choice([...SKINS], (key) => setSkin(key))
  appearance.append(skins)
  onSkinChange(() => draw())
  const helpIntro = make('p', 'help-intro')
  const helpController = make('p', 'help-intro')
  const helpViews = make('p', 'help-intro')
  const helpKeys = make('div', 'menu-keys')
  const about = make('p', 'help-intro')
  /** A page outside, in the browser. @param {string} href @param {string} text */
  const outside = (href, text = '') => Object.assign(make('a'), { href, target: '_blank', rel: 'noopener noreferrer', textContent: text })
  const github = outside(GITHUB, 'GitHub')
  const privacy = outside(PRIVACY)
  const credit = make('p', 'help-intro')
  const creditLink = outside(CREDIT, 'yi.xiang')
  help.append(about, credit, helpIntro, helpController, helpViews, helpKeys)
  select(0)
  const presets = choice(['auto', ...NAMES], (key) => page.video.choose(/** @type {any} */ (key)))
  presets.dataset.setting = 'preset'
  /** @type {Map<string, HTMLElement>} */
  const settings = new Map()
  const pretty = {
    scale: (/** @type {string | number} */ v) => `${Math.round(Number(v) * 100)}%`,
    aa: (/** @type {string | number} */ v) => (Number(v) ? `${v}×` : words.video_off),
    detail: (/** @type {string | number} */ v) => (Number(v) ? String(v) : words.video_all),
    cap: (/** @type {string | number} */ v) => (Number(v) ? String(v) : words.video_screen)
  }
  const saying = (/** @type {string} */ key, /** @type {string | number} */ v) => /** @type {(v: string | number) => string} */ (pretty[/** @type {'scale'} */ (key)] ?? ((x) => words[/** @type {'video_off'} */ (`video_${x}`)]))(v)
  const says = make('p', 'sounds says')
  for (const key of KEYS) {
    const row = make('div', 'setting', make('span', 'name'), make('span', 'hint'), choice(CHOICES[key].map(String), (value) => page.video.set(key, typeof CHOICES[key][0] === 'number' ? Number(value) : /** @type {any} */ (value))))
    row.dataset.setting = key
    settings.set(key, row)
    video.append(row)
  }
  video.prepend(presets, says)
  // One line says what the setting under the hand or the keyboard is for, instead of seven that are always there.
  const videoHint = make('p', 'video-hint')
  let described = ''
  video.append(videoHint)
  const describe = (/** @type {Event} */ event) => {
    const row = event.target instanceof Element ? event.target.closest('.setting') : null
    const text = row?.querySelector('.hint')?.textContent
    if (row instanceof HTMLElement) described = row.dataset.setting ?? ''
    if (text && videoHint.textContent !== text) videoHint.textContent = text
  }
  video.addEventListener('focusin', describe)
  video.addEventListener('mouseover', describe)
  const language = choice(['en', 'es'], page.speak)
  language.classList.add('language')
  const touchSays = make('span', 'time')
  appearance.append(make('div', 'line', button('touches', 'wide'), touchLevel, touchSays))
  help.prepend(make('section', 'help-actions', button('report', 'wide'), language))
  const seek = make('div', 'line', at, place, of)
  const refresh = make('button', 'wide')
  refresh.addEventListener('click', () => /** @type {HTMLElement} */ (document.getElementById('fresh')).click())
  main.append(
    make('section', '', title, seek, make('div', 'tiles', button('before'), button('play'), button('after'), button('locate')), make('div', 'line', button('mute', 'round'), level), button('lyrics', 'wide')),
    make('section', '', make('div', 'tiles', button('closer'), button('farther'), button('normal'), button('full'))),
    make('section', '', make('div', 'tiles', button('first'), button('groupBefore'), button('groupAfter'), button('last')), button('guides', 'wide'), orderLabel, order),
    make('section', 'ends', refresh, button('folders', 'wide'), button('quit', 'wide'))
  )
  const prompts = make('p', 'menu-prompts')
  prompts.hidden = true
  helpController.hidden = true
  panel.append(tabs, content, prompts)
  opener.append(icon('menu'))
  const viewBar = document.querySelector('#views')
  const viewLeft = make('span', 'view-pad-hint view-pad-left')
  const viewRight = make('span', 'view-pad-hint view-pad-right')
  const menuHint = make('span', 'menu-pad-hint')
  for (const hint of [viewLeft, viewRight, menuHint]) { hint.hidden = true; hint.setAttribute('aria-hidden', 'true') }
  viewBar?.prepend(viewLeft)
  viewBar?.append(viewRight)
  opener.append(menuHint)

  const shape = (/** @type {string} */ act, /** @type {string} */ name, /** @type {string} */ says) => {
    const b = /** @type {NonNullable<ReturnType<typeof buttons.get>>} */ (buttons.get(act))
    if (b.shape !== name) {
      const svg = icon(name)
      b.svg.replaceWith(svg)
      Object.assign(b, { svg, shape: name })
    }
    if (b.says.textContent !== says) b.says.textContent = says
    b.e.setAttribute('aria-label', says)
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
    const active = panel.open && !document.hidden && (
      (section === 0 && (now.playing || performance.now() < waitUntil)) ||
      (section === 2 && now.video.preset === 'auto' && !now.video.picked && now.video.shape)
    )
    if (active && !timer) timer = window.setInterval(draw, 250)
    else if (!active) stopTimer()
  }
  /** Mirrors the shelf's new-discs button into the menu. */
  function syncFresh() {
    const fresh = /** @type {HTMLButtonElement | null} */ (document.getElementById('fresh'))
    if (!fresh) return
    refresh.hidden = fresh.hidden
    refresh.disabled = fresh.disabled
    refresh.textContent = fresh.textContent
  }
  /** Shows how things are now. */
  function draw() {
    const now = page.now()
    syncFresh()
    syncTimer(now)
    const b = (/** @type {string} */ act) => /** @type {NonNullable<ReturnType<typeof buttons.get>>} */ (buttons.get(act)).e
    const say = (/** @type {Element} */ e, /** @type {string} */ text) => { const target = e.matches('.choice button, .section-tab') ? e.firstElementChild ?? e : e; if (target.textContent !== text) target.textContent = text }
    const pressed = (/** @type {Element} */ e, /** @type {boolean} */ on) => { const value = String(on); if (e.getAttribute('aria-pressed') !== value) e.setAttribute('aria-pressed', value) }
    for (const act of /** @type {const} */ (['before', 'after', 'locate', 'closer', 'farther', 'normal', 'first', 'groupBefore', 'groupAfter', 'last', 'guides', 'folders', 'lyrics', 'report', 'quit'])) shape(act, act, words[/** @type {'menu_before'} */ (`menu_${act}`)])
    shape('play', now.playing ? 'pause' : 'play', now.playing ? words.pause : words.play)
    shape('mute', now.muted || !now.level ? 'mute' : 'loud', now.muted ? words.menu_unmute : words.menu_mute)
    shape('full', now.full ? 'small' : 'full', now.full ? words.menu_small : words.menu_full)
    shape('touches', now.touches ? 'touches' : 'still', words.menu_touches)
    for (const act of ['before', 'after', 'locate']) b(act).toggleAttribute('disabled', !now.sounds)
    for (const act of ['farther', 'normal']) b(act).toggleAttribute('disabled', !now.zoomed)
    b('full').hidden = !now.canFill
    b('folders').hidden = !now.folders
    b('quit').hidden = !(/** @type {{ shelfworn?: { quit?: () => void } }} */ (window).shelfworn?.quit)
    b('report').hidden = !now.reports
    b('lyrics').hidden = now.lyrics === null
    pressed(b('lyrics'), Boolean(now.lyrics))
    pressed(b('guides'), now.guides)
    pressed(b('touches'), now.touches)
    title.textContent = now.sounds
    title.hidden = !now.sounds
    seek.hidden = !now.place || !now.seeks
    if (now.place && !seeking) {
      place.value = String(now.place.of ? now.place.at / now.place.of : 0)
      at.textContent = clock(now.place.at)
      of.textContent = clock(now.place.of)
    }
    if (now.place) place.style.setProperty('--part', `${Number(place.value) * 100}%`)
    if (document.activeElement !== level || !level.matches(':active')) level.value = String(now.muted ? 0 : now.level)
    level.style.setProperty('--part', `${Number(level.value) * 100}%`)
    if (document.activeElement !== touchLevel || !touchLevel.matches(':active')) touchLevel.value = String(now.touchLevel)
    touchLevel.style.setProperty('--part', `${Number(touchLevel.value) * 100}%`)
    // From silence to the sounds as loud as they go.
    const touchText = `${Math.round(Number(touchLevel.value) * 100)}%`
    if (touchSays.textContent !== touchText) touchSays.textContent = touchText
    touchLevel.setAttribute('aria-valuetext', touchText)
    for (const e of order.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, words[/** @type {'artist'} */ (key)])
      pressed(e, key === now.order)
    }
    orderLabel.textContent = words.menu_order
    tabs.setAttribute('aria-label', words.menu_sections)
    previous.setAttribute('aria-label', words.menu_previous_section)
    next.setAttribute('aria-label', words.menu_next_section)
    controllerHints()
    tabButtons.forEach((tab, i) => say(tab, words[/** @type {'section_music'} */ (`section_${SECTIONS[i]}`)]))
    for (const e of skins.children) {
      const key = /** @type {HTMLElement} */ (e).dataset.key
      say(e, words[/** @type {'skin_classic'} */ (`skin_${key}`)])
      pressed(e, key === getSkin())
    }
    helpIntro.textContent = words.help_how
    const info = /** @type {{shelfworn?: {version?: string, build?: string | null}}} */ (window).shelfworn
    const aboutText = `${words.menu_about} · Shelfworn${info?.version ? ` ${info.version}` : ''}${info?.build ? ` (${words.menu_test_build} ${info.build})` : ''} · `
    if (about.firstChild?.textContent !== aboutText || privacy.textContent !== words.menu_privacy) about.replaceChildren(aboutText, github, ' · ', Object.assign(privacy, { textContent: words.menu_privacy }))
    helpViews.textContent = words.help_view_descriptions
    if (credit.firstChild?.textContent !== `${words.menu_credit} `) credit.replaceChildren(`${words.menu_credit} `, creditLink, '.')
    for (const e of presets.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, words[/** @type {'video_auto'} */ (`video_${key}`)])
      pressed(e, key === now.video.preset)
    }
    for (const [key, row] of settings) {
      const [name, hint, options] = /** @type {[HTMLElement, HTMLElement, HTMLElement]} */ ([...row.children])
      name.textContent = words[/** @type {'video_scale'} */ (`video_${key}`)]
      hint.textContent = words[/** @type {'video_scale_hint'} */ (`video_${key}_hint`)]
      row.hidden = !now.video.shape && ['scale', 'aa', 'glass'].includes(key)
      for (const o of options.children) {
        const { key: value } = /** @type {HTMLElement} */ (o).dataset
        say(o, saying(key, /** @type {string} */ (value)))
        pressed(o, String(/** @type {Record<string, unknown>} */ (now.video.values)[key]) === value)
      }
    }
    videoHint.textContent = described ? settings.get(described)?.querySelector('.hint')?.textContent ?? '' : ''
    says.textContent = now.video.preset === 'custom' ? words.video_custom : now.video.preset === 'auto' ? (now.video.picked ? words.video_picked.replace('{preset}', words[/** @type {'video_low'} */ (`video_${now.video.picked}`)]) : words.video_waiting) : ''
    says.hidden = !says.textContent || !now.video.shape
    says.classList.toggle('tag', now.video.preset === 'custom')
    for (const e of language.children) {
      const { key } = /** @type {HTMLElement} */ (e).dataset
      say(e, key === 'en' ? 'English' : 'Español')
      pressed(e, key === now.language)
    }
  }

  const freshObserver = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (panel.open && !document.hidden) syncFresh() }) : null
  document.addEventListener('visibilitychange', () => {
    if (!panel.open) return
    if (document.hidden) stopTimer()
    else draw()
  })
  document.addEventListener('fullscreenchange', () => {
    if (panel.open && !document.hidden) draw()
  })
  /** Open, with the section that was left in front. */
  function open() {
    opener.click()
    tabButtons[section].focus()
  }
  opener.addEventListener('click', () => {
    draw()
    panel.showModal()
    const fresh = document.getElementById('fresh')
    if (fresh) freshObserver?.observe(fresh, { attributes: true, attributeFilter: ['hidden', 'disabled'], childList: true, characterData: true, subtree: true })
    syncTimer(page.now())
  })
  panel.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const key = event.key.toLowerCase()
    if ((key === 'arrowleft' || key === 'arrowright') && event.target instanceof HTMLInputElement) return
    if (['arrowleft', 'q', 'arrowright', 'e'].includes(key)) {
      event.preventDefault()
      select(nextSection(section, key === 'arrowleft' || key === 'q' ? -1 : 1), true)
    }
  })
  // Standard gamepad mapping: shoulders switch sections, D-pad moves focus, Cross activates, Circle goes back.
  let held = /** @type {boolean[]} */ ([])
  const directions = createDirectionRepeater()
  let padId = /** @type {string | null} */ (null)
  let lastPoll = 0
  /** @param {HTMLElement} root @param {'up' | 'down' | 'left' | 'right'} direction */
  function focusNext(root, direction) {
    const items = [...root.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], select:not([disabled])')]
      .filter((e) => e instanceof HTMLElement && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')
    if (!items.length) return
    const current = document.activeElement
    if (!(current instanceof HTMLElement) || !items.includes(current)) return void /** @type {HTMLElement} */ (items[0]).focus()
    const box = current.getBoundingClientRect()
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2]
    const vertical = direction === 'up' || direction === 'down'
    const sign = direction === 'up' || direction === 'left' ? -1 : 1
    const candidates = items.filter((e) => e !== current).map((e) => {
      const r = e.getBoundingClientRect()
      const dx = r.left + r.width / 2 - cx
      const dy = r.top + r.height / 2 - cy
      const along = (vertical ? dy : dx) * sign
      const overlap = vertical ? Math.max(0, Math.max(box.left - r.right, r.left - box.right)) : Math.max(0, Math.max(box.top - r.bottom, r.top - box.bottom))
      const across = Math.abs(vertical ? dx : dy)
      return { e, along, across, overlap }
    }).filter(({ along }) => along > 3)
    candidates.sort((a, b) => (a.overlap - b.overlap) || (a.along + a.across * 0.2) - (b.along + b.across * 0.2))
    const next = /** @type {HTMLElement | undefined} */ (candidates[0]?.e)
    next?.focus()
  }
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
    previous.textContent = labels ? `${labels.left} ←` : '←'
    next.textContent = labels ? `→ ${labels.right}` : '→'
    prompts.hidden = helpController.hidden = !labels
    viewLeft.hidden = viewRight.hidden = menuHint.hidden = !labels
    if (labels && words) {
      viewLeft.textContent = labels.left
      viewRight.textContent = labels.right
      menuHint.textContent = `${labels.menu}: ${words.menu}`
      prompts.textContent = words.menu_pad_hint.replace('{accept}', labels.accept).replace('{back}', labels.back)
      const [play, lyrics] = labels.extra.split(' ')
      const previous = labels.left === 'L1' ? 'L2' : labels.left === 'LB' ? 'LT' : 'L trigger'
      const next = labels.right === 'R1' ? 'R2' : labels.right === 'RB' ? 'RT' : 'R trigger'
      const discHint = document.querySelector('#disc-pad-hint')
      if (discHint) discHint.textContent = words.menu_pad_disc.replace('{previous}', previous).replace('{next}', next)
      helpController.textContent = words.help_pad_hint.replace('{menu}', labels.menu).replace('{left}', labels.left).replace('{right}', labels.right).replaceAll('{accept}', labels.accept).replace('{back}', labels.back).replace('{view}', labels.view).replace('{stickLeft}', labels.stickLeft).replace('{stickRight}', labels.stickRight).replace('{play}', play).replace('{lyrics}', lyrics).replace('{previous}', previous).replace('{next}', next)
    }
  }
  addEventListener('gamepadconnected', (event) => { padId = event.gamepad.id; controllerHints() })
  addEventListener('gamepaddisconnected', () => {
    padId = navigator.getGamepads?.().find((p) => p?.connected)?.id ?? null
    held = []
    directions.reset()
    controllerHints()
  })
  function pollGamepad(/** @type {number} */ time) {
    const dt = Math.min(0.05, Math.max(0, (time - (lastPoll || time)) / 1000))
    lastPoll = time
    const pad = navigator.getGamepads?.().find((p) => p?.connected)
    if ((pad?.id ?? null) !== padId) { padId = pad?.id ?? null; held = []; directions.reset(); controllerHints() }
    const pressed = pad ? pad.buttons.map((b) => b.pressed) : []
    const moved = directions.read(pressed, pad?.axes ?? [], time)
    const hit = (/** @type {number} */ i) => i >= 12 && i <= 15 ? moved.includes(i) : pressed[i] && !held[i]
    if (hit(9) && panel.open) panel.close()
    else if (hit(9) && !document.querySelector('dialog[open]')) open()
    else if (panel.open) {
      const y = pad?.axes?.[3] ?? 0
      if (Math.abs(y) > 0.22) content.scrollTop += Math.sign(y) * (Math.abs(y) - 0.22) / 0.78 * 600 * dt
      if (hit(1)) panel.close()
      else if (hit(4) || hit(5)) select(nextSection(section, hit(4) ? -1 : 1), true)
      else if ((hit(14) || hit(15)) && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range') adjust(document.activeElement, hit(15) ? 1 : -1)
      else if (hit(12) || hit(13) || hit(14) || hit(15)) focusNext(pages[section], hit(12) ? 'up' : hit(13) ? 'down' : hit(14) ? 'left' : 'right')
      else if (hit(0) && document.activeElement instanceof HTMLElement && !(document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range')) document.activeElement.click()
    } else {
      const dialog = /** @type {HTMLDialogElement | null} */ (document.querySelector('dialog[open]'))
      // On a line of the lyrics, the D-pad, Cross and Circle are for the lines until it is let go; View picks one.
      const line = document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('seek-line') ? document.activeElement : null
      if (!dialog && hit(8)) { if (line) line.blur(); else page.lyricsFocus(0) }
      else if (!dialog && hit(10)) page.act.farther()
      else if (!dialog && hit(11)) page.act.closer()
      else if (!dialog && (hit(4) || hit(5))) page.changeView(hit(4) ? -1 : 1)
      else if (!dialog && (hit(12) || hit(13))) { if (line) page.lyricsFocus(hit(12) ? -1 : 1); else page.gamepad(hit(12) ? 'up' : 'down') }
      else if (!dialog && (hit(14) || hit(15))) page.gamepad(hit(14) ? 'left' : 'right')
      else if (!dialog && hit(0)) { if (line) page.lyricsChoose(); else page.gamepad('choose') }
      else if (!dialog && hit(1)) { if (line) line.blur(); else page.gamepad('back') }
      else if (!dialog && hit(2)) page.gamepad('play')
      else if (!dialog && hit(3)) page.gamepad('lyrics')
      else if (!dialog && hit(6)) page.gamepad('previous')
      else if (!dialog && hit(7)) page.gamepad('next')
      else if (dialog && hit(1)) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
      } else if (dialog && (hit(14) || hit(15)) && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range') {
        adjust(document.activeElement, hit(15) ? 1 : -1)
      } else if (dialog && (hit(12) || hit(13) || hit(14) || hit(15))) {
        focusNext(dialog, hit(12) ? 'up' : hit(13) ? 'down' : hit(14) ? 'left' : 'right')
      } else if (dialog && hit(0) && document.activeElement instanceof HTMLElement) document.activeElement.click()
      if (!dialog && pad && dt) {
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
    freshObserver?.disconnect()
    seeking = false
    select(0)
    if (!opener.matches(':focus-visible')) opener.blur() // the next Space is for the disc
  })
  return {
    open,
    close: () => panel.close(),
    /** @param {Words} to */
    speak(to) {
      words = to
      helpKeys.replaceChildren(...keyGroups(HELP_KEYS, words))
      place.setAttribute('aria-label', to.menu_place)
      level.setAttribute('aria-label', to.menu_volume)
      touchLevel.setAttribute('aria-label', to.menu_touch_volume)
      order.setAttribute('aria-label', to.menu_order)
      language.setAttribute('aria-label', to.language)
      draw()
    }
  }
}
