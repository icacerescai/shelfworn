// The tabs, and the words beside the two cases that are pages. What is open is always what the app has open:
// this only follows it, so a page found by browsing and one opened from its tab are the same thing.
import { drawing } from './drawings.js'
import { phone } from './engine/phone.js'
import { isLidPage, isPage } from './frame.js'
import { SAYS } from './words.js'

/** What works today, what comes next and what is further on, by name: moving one is moving its name. @typedef {Record<'today' | 'next' | 'further', string[]>} Goals */
/** @typedef {{ provider?: string, needsAccount?: boolean, amounts?: number[] }} Give */
/** @typedef {{ sponsors: string | null, give?: Give, goals: Goals, links: Record<'windows' | 'portable' | 'releases' | 'android' | 'source', string | null> & { issues?: string | null, sponsors?: string | null, fourthwall?: string | null } }} Support */
/** @typedef {import('./words.js').Language} Language */
/** @typedef {import('./thanks.js').ThanksEntry} ThanksEntry */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
/** @param {string} tag @param {Record<string, string>} [more] @param {(Node | string)[]} inside */
const make = (tag, more = {}, ...inside) => {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(more)) e.setAttribute(k, v)
  e.append(...inside)
  return e
}
/** What the page is for, as a button: a link once there is where to go, and until then the same one saying so. @param {string | null} to @param {string} text @param {string} soon */
const main = (to, text, soon) => (to ? make('a', { href: to, class: 'main' }, text) : make('p', { class: 'main soon' }, make('span', {}, text), ' ', make('b', {}, soon)))
const link = (/** @type {string} */ to, /** @type {string} */ text) => make('a', { href: to, class: 'act', target: '_blank', rel: 'noopener' }, text)

/** The version an address is of, or nothing when it is always that of the latest one. @param {string} address */
export const versionIn = (address) => /\/releases\/download\/v(\d+(?:\.\d+)+)/.exec(address)?.[1] ?? ''
/** Whether this is a telephone or a tablet with Android. One that asks for the pages of a computer says it is a Linux, but is touched. */
const onAndroid = () => /Android/i.test(navigator.userAgent) || (/Linux/i.test(navigator.userAgent) && phone)

/** A goal's drawing moves when it comes into sight, and then rests. */
const inSight = 'IntersectionObserver' in globalThis ? new IntersectionObserver((all) => all.forEach((e) => e.target.classList.toggle('seen', e.isIntersecting)), { threshold: 0.6 }) : null
/** A subtle inline chevron/arrow for interactive rows on Support. @param {string} d */
function freeIcon(d) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('free-cue')
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  p.setAttribute('d', d)
  svg.append(p)
  return svg
}
/** Copies text with a clean fallback when the Clipboard API is unavailable. @param {string} value */
async function copyAddress(value) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Fall back to a hidden selection below.
  }
  const input = document.createElement('textarea')
  input.value = value
  input.setAttribute('readonly', '')
  input.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  document.body.append(input)
  input.select()
  let copied = false
  try { copied = document.execCommand('copy') } catch { copied = false }
  input.remove()
  return copied
}
/** Remember download-prompt and immediate-thanks state across language switches during this visit. */
let downloaded = false
let downloadDismissed = false
let immediateThanks = false
/** @type {(() => void) | null} */
let supportHandler = null
/** @type {ThanksEntry[]} */
let latestThanks = []

/** Renders the Thank You / Gracias disc's keepsake tracklist strictly as plain text (never HTML). @param {Language} language @param {ThanksEntry[]} entries */
export function writeThanks(language, entries = latestThanks) {
  latestThanks = entries
  const says = SAYS[language]
  const list = document.getElementById('thanks-list')
  const welcome = document.getElementById('thanks-welcome')
  const licence = document.getElementById('thanks-licence')
  if (welcome) welcome.hidden = !immediateThanks
  if (licence) licence.textContent = says.music_from.replace('{licence}', 'CC0 1.0')
  if (!list) return
  /** @param {string} label @param {boolean} dedication */
  const row = (label, dedication) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'thanks-row'
    btn.textContent = label // strictly plain text, never HTML
    const li = document.createElement('li')
    li.className = dedication ? 'thanks-track thanks-dedication' : 'thanks-track'
    li.append(btn)
    return li
  }
  list.replaceChildren(
    row(says.thanks_first, true),
    ...entries.map((entry) => row(entry.name, false))
  )
}

/** Writes every text of the page. @param {Language} language @param {Support | null} support @param {string[]} artists @param {ThanksEntry[]} [thanks] */
export function write(language, support, artists, thanks = latestThanks) {
  const says = SAYS[language]
  const named = new Intl.ListFormat(language).format(artists)
  for (const e of document.querySelectorAll('[data-say]')) {
    const key = /** @type {keyof typeof says} */ (/** @type {HTMLElement} */ (e).dataset.say)
    e.textContent = says[key].replace('{artists}', named)
  }
  $('other').setAttribute('lang', language === 'en' ? 'es' : 'en')
  // A person's own shelf has an address for each language, and here the language can change without going anywhere.
  for (const a of document.querySelectorAll('[data-say^="own_shelf"]')) a.setAttribute('href', language === 'en' ? '/mine/' : '/es/mine/')
  $('tabs').setAttribute('aria-label', says.tabs)
  writeThanks(language, thanks)
  if (!support) return
  const fourthwallUrl = support.links.fourthwall?.trim() || null
  const sponsorsUrl = support.links.sponsors?.trim() || support.sponsors?.trim() || null
  const primarySupportUrl = fourthwallUrl ?? sponsorsUrl
  const amounts = support.give?.amounts?.length ? support.give.amounts : [5, 15, 30]
  const text = (/** @type {string} */ key) => says[/** @type {keyof typeof says} */ (key)]
  for (const when of /** @type {const} */ (['today', 'next'])) $(when).replaceChildren(...support.goals[when].map((id) => {
    const li = make('li', {}, drawing(id, '0 0 96 96'), make('h4', {}, text(`goal_${id}`), ...(id === 'books' ? [' ', make('b', {}, says.fresh)] : [])), make('p', {}, text(`goal_${id}_is`)))
    inSight?.observe(li)
    return li
  }))
  $('further').replaceChildren(...support.goals.further.map((id) => make('li', {}, drawing(id, '0 0 64 68'), make('span', {}, text(`goal_${id}`)))))
  const extSupport = (/** @type {string} */ href, /** @type {string} */ label, /** @type {string} */ cls) => {
    const a = make('a', { href, class: cls, target: '_blank', rel: 'noopener' }, label)
    a.addEventListener('click', () => supportHandler?.())
    return a
  }
  const give = primarySupportUrl
    ? extSupport(primarySupportUrl, fourthwallUrl ? says.support_card_paypal : says.donate, 'main')
    : main(null, says.donate, says.soon)
  // Everything goes to Fourthwall; GitHub Sponsors is there for who prefers it.
  const alsoGithub = fourthwallUrl && sponsorsUrl ? extSupport(sponsorsUrl, says.support_github, 'act') : null
  const repo = support.links.source ? make('a', { href: support.links.source, class: 'main side', target: '_blank', rel: 'noopener' }, says.github) : null
  const discord = (/** @type {string} */ label, /** @type {string} */ cls) => make('a', { href: '/discord/', class: cls, target: '_blank', rel: 'noopener' }, label)
  const issuesUrl = support.links.issues ?? (support.links.source ? `${support.links.source}/issues/new` : null)
  const shareNote = make('span', { class: 'free-note', role: 'status' })
  /** @type {number} */
  let copyTimer = 0
  const shareButton = make(
    'button',
    { type: 'button', class: 'free-way free-action', 'data-share': 'true' },
    make('span', { class: 'free-text' }, make('span', { class: 'free-name' }, says.free_tell), make('span', { class: 'free-desc' }, says.free_tell_is)),
    make('span', { class: 'free-right' }, shareNote, freeIcon('M10 3.5h3v3M13 3.5l-5.5 5.5M6.5 4.5H4a1.5 1.5 0 0 0-1.5 1.5v6A1.5 1.5 0 0 0 4 13.5h6a1.5 1.5 0 0 0 1.5-1.5V9.5'))
  )
  shareButton.addEventListener('click', async () => {
    const address = language === 'es' ? 'https://shelfworn.dev/es/' : 'https://shelfworn.dev/'
    const payload = { title: 'Shelfworn', text: says.share_text, url: address }
    if (typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare(payload))) {
      try {
        await navigator.share(payload)
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
      }
    }
    if (await copyAddress(address)) {
      shareNote.textContent = says.free_copied
      clearTimeout(copyTimer)
      copyTimer = window.setTimeout(() => { shareNote.textContent = '' }, 4500)
    }
  })
  /** @param {string | null} href @param {string} title @param {string} desc */
  const freeLink = (href, title, desc) => {
    const text = make('span', { class: 'free-text' }, make('span', { class: 'free-name' }, title), make('span', { class: 'free-desc' }, desc))
    if (!href) return make('div', { class: 'free-way' }, text)
    return make('a', { href, class: 'free-way free-action', target: '_blank', rel: 'noopener' }, text, freeIcon('M5.5 3.5h7v7M12.5 3.5l-8.5 8.5'))
  }
  const freeWays = make(
    'div',
    { class: 'free-ways' },
    make('h3', {}, says.free_ways_title),
    shareButton,
    freeLink(support.links.source, says.free_star, says.free_star_is),
    freeLink(issuesUrl, says.free_fault, says.free_fault_is)
  )
  const givingAmounts = primarySupportUrl
    ? make(
        'div',
        { class: 'support-amounts' },
        make('span', { class: 'support-amounts-label' }, says.support_amounts),
        ...amounts.map((n) => extSupport(primarySupportUrl, `US$${n}`, 'after-chip side'))
      )
    : null
  const givingNote = fourthwallUrl ? says.support_note : primarySupportUrl ? says.hands : says.not_open
  $('giving').replaceChildren(
    make('div', { class: 'actions' }, give, discord(says.discord, 'main side'), ...(repo ? [repo] : [])),
    ...(givingAmounts ? [givingAmounts] : []),
    make('p', {}, givingNote, ...(alsoGithub ? [' ', alsoGithub, '.'] : [])),
    freeWays
  )
  const { windows, portable, android, releases, source } = support.links
  const policy = make('p', {}, says.signing, ' ', link('https://github.com/icacerescai/shelfworn/blob/main/docs/code-signing-policy.md', 'Code signing policy'))
  /** All of them, whoever comes: their own system first, and the installer before the portable. */
  const systems = [
    { to: windows, text: says.get_windows, tag: '', notes: [make('p', {}, says.unsigned_note), policy] },
    { to: portable, text: says.get_portable, tag: '', notes: [make('p', {}, says.portable_note), make('p', {}, says.portable_slow)] },
    { to: android, text: says.get_android, tag: says.fresh, notes: [make('p', {}, says.android_note)] }
  ]
  if (onAndroid()) systems.unshift(...systems.splice(-1))

  const dismissCard = () => {
    downloadDismissed = true
    downloaded = false
    afterDownload.hidden = true
  }
  const chip = (/** @type {string} */ label, /** @type {string} */ cls = 'after-chip side') => {
    const a = make('a', { href: primarySupportUrl ?? '', class: cls, target: '_blank', rel: 'noopener' }, label)
    a.addEventListener('click', () => {
      dismissCard()
      supportHandler?.()
    })
    return a
  }
  const dismiss = make('button', { type: 'button', class: 'after-dismiss' }, says.after_download_no)
  const afterControls = [
    make('div', { class: 'after-chips after-primary' }, chip(fourthwallUrl ? says.support_card_paypal : says.donate, 'after-chip after-main'), dismiss),
    make('div', { class: 'after-chips after-amounts' }, ...amounts.map((n) => chip(`US$${n}`)), chip(says.after_download_any))
  ]
  const afterDownload = make(
    'aside',
    { id: 'after-download', class: 'after-download', role: 'region', 'aria-live': 'polite', 'aria-label': says.after_download_title },
    make('p', { class: 'after-title' }, says.after_download_title),
    make('p', { class: 'after-body' }, says.after_download_body),
    ...afterControls,
    make('p', { class: 'after-note' }, fourthwallUrl ? says.support_note : says.after_download_external)
  )
  dismiss.addEventListener('click', () => {
    dismissCard()
    const first = document.querySelector('#get a.main')
    if (first instanceof HTMLElement) first.focus()
  })
  afterDownload.hidden = !downloaded || downloadDismissed || !primarySupportUrl

  $('get').replaceChildren(
    make('div', { class: 'actions' }, ...systems.map(({ to, text, tag }, i) => {
      const button = main(to, text, says.soon)
      if (!to) return button
      for (const [k, v] of [['target', '_blank'], ['rel', 'noopener']]) button.setAttribute(k, v) // what plays goes on
      button.classList.toggle('side', i > 0)
      if (tag) button.append(make('b', {}, tag))
      button.addEventListener('click', () => {
        if (downloadDismissed || !primarySupportUrl) return
        downloaded = true
        afterDownload.hidden = false
        afterDownload.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      })
      return button
    })),
    make('p', { class: 'get-discord' }, says.discord_before, discord('Discord', 'act'), '.'),
    afterDownload,
    ...systems.flatMap(({ to, notes }) => (to ? notes : []))
  )
  const footSupport = document.getElementById('foot-support')
  if (footSupport) {
    footSupport.hidden = !primarySupportUrl
    if (primarySupportUrl) {
      const footLink = make('a', { href: primarySupportUrl, class: 'act', target: '_blank', rel: 'noopener' }, says.foot_support_link)
      footLink.addEventListener('click', () => supportHandler?.())
      footSupport.replaceChildren(says.foot_support_before, footLink, '.')
    }
  }
  const pinned = versionIn(android ?? '')
  /** In the order of the lines on the disc. @type {[string, Node | string][]} */
  const ways = [
    [says.windows, says.windows_needs],
    [says.android, pinned ? `${says.android_needs} · ${pinned}` : says.android_needs],
    [says.source, source ? link(source, says.read) : says.closed],
    ...(releases ? [/** @type {[string, Node]} */ ([says.releases, link(releases, says.see_releases)])] : [])
  ]
  $('ways').replaceChildren(...ways.map(([name, what]) => make('li', {}, make('span', {}, name), typeof what === 'string' ? make('span', { class: 'how' }, what) : what)))
}

/** Registers the handler invoked whenever the visitor clicks any support link (3D or flat mode). @param {(() => void) | null} fn */
export function onSupport(fn) {
  supportHandler = fn
}

/** @param {any} cds */
export function createPages(cds) {
  const { state } = cds
  /** @type {string | null} */
  let here = null
  let opening = 0
  let autoOpenThanks = false
  let thanksOpenNow = false
  let lastThanksPlaying = false
  /** Whose the music of the open case is, one touch away. */
  function credit() {
    const { licence, page } = state.chosen?.album ?? {}
    const says = SAYS[document.documentElement.lang === 'es' ? 'es' : 'en']
    const a = $('licence')
    a.hidden = !page
    if (!page) return
    a.setAttribute('href', page)
    a.textContent = licence ? says.music_from.replace('{licence}', licence.replace('Public Domain Mark 1.0', 'PDM 1.0')) : says.music_many
  }

  /** The tab asked for while a case was on its way: the last one wins. @type {string | null} */
  let next = null
  /** Once nothing is on its way, what was asked for meanwhile. */
  function settle() {
    if (!next || state.then || cds.comics?.holds()) return
    const tab = next
    next = null
    go(tab)
  }

  /** Keeps #thanks-words visibility and play button synced with the real 3D lid and playback state. */
  function syncThanks() {
    const open = state.chosen?.album.id === 'thanks' && state.chosen.open > 0.5
    if (open !== thanksOpenNow) {
      thanksOpenNow = open
      document.body.classList.toggle('thanks-open', open)
      const panel = document.getElementById('thanks-words')
      if (panel) {
        panel.toggleAttribute('inert', !open)
        if (open) panel.scrollTop = 0
      }
    }
    const playing = Boolean(cds.now?.playing && cds.now?.albumId === 'thanks')
    if (playing !== lastThanksPlaying) {
      lastThanksPlaying = playing
      const btn = document.getElementById('thanks-play')
      if (btn) {
        const says = SAYS[document.documentElement.lang === 'es' ? 'es' : 'en']
        btn.textContent = playing ? says.thanks_pause : says.thanks_play
        btn.setAttribute('aria-pressed', String(playing))
      }
      for (const row of document.querySelectorAll('#thanks-list .thanks-track')) row.classList.toggle('playing', playing && row.classList.contains('picked'))
    }
  }

  /** Toggles playback of the Thank You lofi disc. @param {Element | null} [pickedRow] */
  function toggleThanksPlay(pickedRow = null) {
    const playing = Boolean(cds.now?.playing && cds.now?.albumId === 'thanks')
    if (pickedRow) {
      for (const row of document.querySelectorAll('#thanks-list .thanks-track')) row.classList.remove('picked', 'playing')
      pickedRow.classList.add('picked')
    }
    if (playing) {
      void cds.player.pause()
    } else {
      if (!document.querySelector('#thanks-list .thanks-track.picked')) {
        document.querySelector('#thanks-list .thanks-dedication')?.classList.add('picked')
      }
      void cds.player.play('thanks')
    }
  }

  /** Follows what the app has close up. */
  function follow() {
    const id = state.chosen?.album.id ?? null
    if (id === here) return
    const prev = here
    here = id
    if (prev === 'thanks' && here !== 'thanks') {
      immediateThanks = false
      const welcome = document.getElementById('thanks-welcome')
      if (welcome) welcome.hidden = true
    }
    const page = isPage(here ?? undefined) ? here : null
    const lidPage = isLidPage(here ?? undefined) ? here : null
    credit()
    for (const words of document.querySelectorAll('.page')) words.scrollTop = 0
    document.body.dataset.page = lidPage ?? (here ? 'disc' : 'collection')
    for (const tab of document.querySelectorAll('#tabs [data-tab]')) {
      const mine = /** @type {HTMLElement} */ (tab).dataset.tab === (page ?? 'collection')
      if (mine) tab.setAttribute('aria-current', 'page')
      else tab.removeAttribute('aria-current')
    }
    for (const words of document.querySelectorAll('.page')) {
      // #thanks-words opens only once the user opens its lid (so its lofi cover shows unobstructed while closed).
      const show = words.id === 'thanks-words' ? (here === 'thanks' && state.chosen?.open > 0.5) : words.id === `${page}-words`
      words.toggleAttribute('inert', !show)
    }
    thanksOpenNow = here === 'thanks' && state.chosen?.open > 0.5
    document.body.classList.toggle('thanks-open', thanksOpenNow)
    clearTimeout(opening)
    if (page || (here === 'thanks' && autoOpenThanks)) {
      const shouldAuto = here === 'thanks'
      autoOpenThanks = false
      opening = window.setTimeout(() => state.chosen?.album.id === (shouldAuto ? 'thanks' : page) && !state.chosen.opening && cds.toggleLid(), shouldAuto ? 420 : 620)
    }
    if (here) history[history.state?.out ? 'replaceState' : 'pushState']({ out: true }, '', page ? `#${page}` : location.pathname + location.search)
    else setTimeout(() => !state.chosen && !state.then && history.state?.out && history.back(), 80)
  }
  // The telephone's own way back puts the case in its place.
  addEventListener('popstate', () => !history.state?.out && state.chosen && cds.leave())
  // A line touched in the lid of one of these cases is shown among the words.
  addEventListener('asked', (e) => {
    const line = document.querySelectorAll('.page:not([inert]) li')[Number(String(/** @type {CustomEvent} */ (e).detail).split('-').at(-1)) - 1]
    line?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    line?.classList.add('asked')
    setTimeout(() => line?.classList.remove('asked'), 900)
  })

  /** Takes a page's case out, or puts back whatever is out. @param {string} tab */
  function go(tab) {
    if (state.then) return void (next = tab)
    if (cds.comics?.holds()) {
      cds.stepBack()
      if (tab !== 'collection') next = tab
      return
    }
    if (tab === 'collection') return cds.leave()
    if (state.chosen?.album.id === tab) {
      if (tab === 'thanks' && autoOpenThanks && !state.chosen.opening) {
        autoOpenThanks = false
        cds.toggleLid()
      }
      return
    }
    const at = cds.rows.placeOf(tab)
    if (at < 0) return cds.showCollection('all', tab, true)
    const n = cds.rows.row().length
    const from = Math.round(state.goal)
    const ahead = (((at - from) % n) + n) % n
    cds.choose(from + (ahead > n / 2 ? ahead - n : ahead))
  }

  /** Immediate honest thank-you when someone clicks to support Shelfworn: opens and plays the lofi disc right away. */
  function thankNow() {
    immediateThanks = true
    const welcome = document.getElementById('thanks-welcome')
    if (welcome) welcome.hidden = false
    autoOpenThanks = true
    go('thanks')
    // Start the tender lofi track right inside the click gesture (unless muted) so the visitor hears the thanks at once.
    if (!cds.sound?.muted && !(cds.now?.playing && cds.now?.albumId === 'thanks')) {
      document.querySelector('#thanks-list .thanks-dedication')?.classList.add('picked')
      void cds.player.play('thanks')
    }
  }
  onSupport(thankNow)

  $('tabs').addEventListener('click', (e) => {
    const tab = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-tab]'))?.dataset.tab
    if (tab) go(tab)
  })
  document.getElementById('thanks-play')?.addEventListener('click', () => toggleThanksPlay())
  document.getElementById('thanks-close')?.addEventListener('click', () => cds.leave())
  document.getElementById('thanks-list')?.addEventListener('click', (e) => {
    const row = e.target instanceof Element ? e.target.closest('.thanks-track') : null
    if (row) toggleThanksPlay(row)
  })
  // In a page's words the keys are the browser's, not the app's.
  addEventListener('keydown', (e) => {
    const inWords = e.target instanceof Element && e.target.closest('#tabs, .page')
    if ((inWords && ['Enter', ' ', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) || (e.key === 'Tab' && isLidPage(here ?? undefined))) e.stopImmediatePropagation()
  }, true)
  const stage = $('stage')
  const activePage = () => {
    if (!isLidPage(here ?? undefined) || !state.chosen || state.chosen.open <= 0.5 || document.querySelector('dialog[open]')) return null
    const el = document.getElementById(`${here}-words`)
    return el && !el.hasAttribute('inert') ? el : null
  }
  let flingRaf = 0
  const stopFling = () => {
    if (flingRaf) cancelAnimationFrame(flingRaf)
    flingRaf = 0
  }
  /** @type {{ id: number, page: HTMLElement, lastY: number, time: number, vy: number, moved: boolean } | null} */
  let touch = null
  // A swipe that starts on the disc or spine half of an open page case scrolls its text too, so the page never feels stuck.
  stage.addEventListener('pointerdown', (e) => {
    const page = activePage()
    if (!page || e.pointerType !== 'touch' || !e.isPrimary) return
    stopFling()
    touch = { id: e.pointerId, page, lastY: e.clientY, time: e.timeStamp || performance.now(), vy: 0, moved: false }
    try { stage.setPointerCapture(e.pointerId) } catch { /* synthetic */ }
    e.stopImmediatePropagation()
  }, true)
  stage.addEventListener('pointermove', (e) => {
    if (!touch || e.pointerId !== touch.id) return
    e.stopImmediatePropagation()
    const now = e.timeStamp || performance.now()
    const dy = e.clientY - touch.lastY
    const dt = Math.max(1, now - touch.time)
    if (Math.abs(dy) >= 0.5) {
      touch.moved = true
      touch.page.scrollTop -= dy
      const v = dy / dt
      touch.vy = touch.vy * 0.45 + v * 0.55
      touch.lastY = e.clientY
      touch.time = now
      cds.wake()
    }
  }, true)
  for (const ev of /** @type {const} */ (['pointerup', 'pointercancel'])) {
    stage.addEventListener(ev, (e) => {
      if (!touch || e.pointerId !== touch.id) return
      e.stopImmediatePropagation()
      const ended = touch
      touch = null
      const now = e.timeStamp || performance.now()
      if (ev === 'pointerup' && ended.moved && !matchMedia('(prefers-reduced-motion: reduce)').matches && now - ended.time < 90 && Math.abs(ended.vy) > 0.12) {
        let vy = Math.max(-3.5, Math.min(3.5, ended.vy))
        let prev = performance.now()
        const step = (/** @type {number} */ t) => {
          const dt = Math.min(32, Math.max(1, t - prev))
          prev = t
          if (activePage() !== ended.page) return
          const before = ended.page.scrollTop
          ended.page.scrollTop -= vy * dt
          vy *= Math.exp(-dt / 325)
          if (Math.abs(vy) > 0.02 && ended.page.scrollTop !== before) flingRaf = requestAnimationFrame(step)
        }
        flingRaf = requestAnimationFrame(step)
      }
    }, true)
  }
  stage.addEventListener('wheel', (e) => {
    const page = activePage()
    if (!page || e.ctrlKey) return
    e.preventDefault()
    e.stopImmediatePropagation()
    const scale = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? page.clientHeight : 1
    page.scrollTop += e.deltaY * scale
    cds.wake()
  }, { capture: true, passive: false })
  for (const words of document.querySelectorAll('.page')) {
    words.addEventListener('pointerdown', stopFling, { passive: true })
    words.addEventListener('scroll', () => cds.wake(), { passive: true })
  }
  return { follow, settle, go, credit, syncThanks, thankNow }
}
