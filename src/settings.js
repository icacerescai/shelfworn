// The window of Settings: its sections in a list, and beside it the one that is chosen. Where there is no room for both, as on
// a telephone, it takes the whole screen: first the list, then each section, and going back goes one step. What there is to
// set is in src/settings-list.js; this draws it.
import { choice, icon, isTouchOnly, make, mark, say, sayButtons, setDisabled, sits, slider, steerParts, steerWithArrows } from './parts.js'
import { focusNext } from './controller-input.js'
import { GESTURES, gestureList } from './gestures.js'
import { keyGroups, padGroup } from './keys.js'
import { SECTIONS, settingsShown } from './settings-list.js'
import { createUpdates } from './updates.js'
import { KEYS as HELP_KEYS } from './words.js'

/**
 * @typedef {import('./settings-list.js').At} At
 * @typedef {import('./settings-list.js').Row} Row
 * @typedef {import('./settings-list.js').Group} Group
 * @typedef {{ e: HTMLElement, draw: (at: At) => void }} Drawn
 * @typedef {{ id: string, e: HTMLElement, name: (at: At) => string, from: string | null, opener: HTMLElement, draw: (at: At) => void }} Place a section, or what is further in one; `from`: the one it is in
 * @typedef {ReturnType<typeof createSettings>} Settings
 */

/** Without room for two columns. */
const NARROW = '(max-width: 719px), (max-height: 459px)'
let names = 0

/** @param {HTMLDialogElement} panel @param {import('./menu.js').Page & { onSettings?: (open: 'all' | 'some' | null) => void }} page `onSettings`: whether it is there, and covers all of the shelf or some */
export function createSettings(panel, page) {
  /** @type {import('./menu.js').Words} */
  let words
  /** What the buttons of a controller do, here and everywhere. @type {{ goes: string, buttons: import('./keys.js').Buttons } | null} */
  let pad = null
  const updates = createUpdates({ busy() {
    if (page.now().playing) return 'music'
    if (page.reading?.()) return 'book'
    // Another question, the menu, the tutorial, the drawing of the start, a case in the hand.
    return document.querySelector('dialog[open], #tutorial:not([hidden]), #signature') || !page.idle?.() ? 'other' : null
  } })
  const [gestures, buttons, keys, files, sent] = [make('div'), make('div', 'keys'), make('div'), make('div'), make('div')]
  /** A telephone does not say that it has a keyboard: it has one once a key is pressed that no remote has. */
  let typed = false
  /** What was said of the files last, so that a list that is being read is not made again. */
  let saidLeft = /** @type {[object | null, string]} */ ([null, ''])
  /** The files that could not be opened: why, and which they are. */
  function drawLeft() {
    const all = page.left?.() ?? []
    const says = JSON.stringify(all)
    if (words === saidLeft[0] && says === saidLeft[1]) return
    saidLeft = [words, says]
    files.replaceChildren(...all.map(({ why, names, more }) => {
      const lines = names.map((name) => {
        const cut = name.lastIndexOf('/')
        const [file, where] = [make('span', 'row-title'), make('span', 'row-sub')]
        say(file, name.slice(cut + 1))
        say(where, name.slice(0, Math.max(0, cut)).replaceAll('/', ' / '))
        return make('li', 'set-row', make('span', 'row-text', file, ...(cut > 0 ? [where] : [])))
      })
      const [title, rest] = [make('h3', 'set-title'), make('li', 'set-says')]
      say(title, words[`left_${why}`])
      say(rest, (names.length ? words.and_more : words.left_files).replace('{n}', String(more)))
      return make('section', '', title, make('ul', 'set-group', ...lines, ...(more ? [rest] : [])))
    }))
  }
  /** What was told of its use the last time, word for word. */
  function drawSent() {
    const [title, none] = [make('h3', 'set-title'), make('li', 'set-says')]
    say(title, words.usage_last)
    say(none, words.usage_none)
    const all = (page.usage?.last() ?? []).map(({ name, value, ...rest }) => {
      const [fact, where] = [make('span', 'row-title'), make('span', 'row-sub')]
      say(fact, `${name}: ${value}`)
      say(where, Object.values(rest).join(' · '))
      return make('li', 'set-row', make('span', 'row-text', fact, where))
    })
    sent.replaceChildren(title, make('ul', 'set-group', ...(all.length ? all : [none])))
  }
  /** What the gamepad's buttons were made from last, so that they are not made again under whoever looks at them. */
  let madeOf = /** @type {[object | null, { goes: string, buttons: import('./keys.js').Buttons } | null]} */ ([null, null])
  function drawPad() {
    if (words === madeOf[0] && pad === madeOf[1]) return
    madeOf = [words, pad]
    buttons.replaceChildren(...(pad ? [padGroup(pad.buttons, words)] : []))
  }
  /** What draws itself. @type {Record<string, { nodes: HTMLElement[], draw?: () => void }>} */
  const own = { gestures: { nodes: [gestures] }, pad: { nodes: [buttons], draw: drawPad }, keys: { nodes: [keys] }, left: { nodes: [files], draw: drawLeft }, sent: { nodes: [sent], draw: drawSent }, updates: { nodes: updates.rows, draw: updates.draw } }

  const mouse = matchMedia('(pointer: fine)')
  /** @returns {At} */
  const at = () => ({ now: page.now(), words, page, pad: Boolean(pad), updates: updates.rows.some((e) => !e.hidden), fingers: !mouse.matches, keyboard: mouse.matches || typed })
  const narrow = matchMedia(NARROW)
  /** The place that is seen; null is the list alone. @type {string | null} */
  let here = null
  /** @type {Map<string, Place>} */
  const places = new Map()

  // --- The rows ----------------------------------------------------------------------------------------
  /** Its name, and under it what it says of itself. @param {Exclude<Row, { kind: 'own' }>} row */
  function named(row) {
    const [name, hint] = [make('span', 'row-title'), make('span', 'row-sub')]
    name.id = `set-name-${++names}`
    hint.id = `set-hint-${names}`
    return { name, hint, e: make('span', 'row-text', name, ...(row.hint ? [hint] : [])), draw(/** @type {At} */ at) {
      say(name, row.name(at))
      if (!row.hint) return
      const says = row.hint(at)
      // One that has no more to say leaves its room as it is: what a finger is on does not move from under it.
      if (!says && hint.textContent && panel.open) hint.style.minHeight = `${hint.offsetHeight}px`
      say(hint, says)
      hint.hidden = !says && !hint.style.minHeight
    } }
  }
  /** What it does is for the page, and all of it is drawn again. @param {(at: At) => void} how */
  const ask = (how) => {
    how(at())
    draw()
  }
  /** @param {Row} row @param {string} section @returns {Drawn} */
  function drawn(row, section) {
    if (row.kind === 'own') return { e: make('div', `set-own ${row.id}`, ...own[row.id].nodes), draw: () => own[row.id].draw?.() }
    const text = named(row)
    /** @param {HTMLElement} e */
    const tells = (e) => {
      e.setAttribute('aria-labelledby', text.name.id)
      if (row.hint) e.setAttribute('aria-describedby', text.hint.id)
      return e
    }
    switch (row.kind) {
      case 'choice': {
        const options = choice(row.options, (option) => ask((at) => { if (option !== row.value(at)) row.set(at, option) }))
        tells(options)
        return { e: make('div', 'set-row has-choice', text.e, options), draw(at) {
          text.draw(at)
          const value = row.value(at)
          for (const e of /** @type {Iterable<HTMLElement>} */ (options.children)) {
            const option = String(e.dataset.key)
            say(e, row.says(at, option))
            mark(e, 'aria-pressed', String(option === value))
          }
        } }
      }
      case 'switch': {
        const e = make('button', 'set-row set-switch', text.e, make('span', 'switch'))
        tells(e)
        e.setAttribute('role', 'switch')
        e.addEventListener('click', () => ask((at) => row.set(at, !row.value(at))))
        return { e, draw(at) {
          text.draw(at)
          setDisabled(e, Boolean(row.off?.(at)))
          mark(e, 'aria-checked', String(row.value(at)))
        } }
      }
      case 'slider': {
        const [input, says] = [slider(1, row.step), make('span', 'time')]
        tells(input)
        input.addEventListener('input', () => ask((at) => row.set(at, Number(input.value))))
        return { e: make('div', 'set-row has-slider', text.e, input, says), draw(at) {
          text.draw(at)
          setDisabled(input, Boolean(row.off?.(at)))
          sits(input, says, row.value(at), row.says(at))
        } }
      }
      case 'steps': {
        const says = make('span', 'step-value')
        const step = (/** @type {string} */ name, /** @type {(at: At) => void} */ how) => {
          const e = make('button', `step ${name}`, icon(name))
          e.addEventListener('click', () => ask(how))
          return e
        }
        const [less, more] = [step('farther', row.less), step('closer', row.more)]
        const reset = row.reset ? step('normal', row.reset) : null
        const all = [less, more, ...(reset ? [reset] : [])]
        const group = tells(make('div', 'steps', ...(reset ? [reset] : []), less, says, more))
        group.setAttribute('role', 'group')
        return { e: make('div', 'set-row has-steps', text.e, group), draw(at) {
          text.draw(at)
          say(says, row.says(at))
          for (const [e, name, can] of /** @type {const} */ ([[less, row.lessSays, row.canLess], [more, row.moreSays, row.canMore], [reset, row.resetSays, row.canReset]])) {
            if (!e || !name || !can) continue
            mark(e, 'aria-label', name(at))
            e.title = name(at)
            setDisabled(e, !can(at))
          }
          // One with nothing left to do hands the focus on: a remote or a gamepad is not left on nothing.
          if (all.some((e) => e.disabled && e === document.activeElement)) all.find((e) => !e.disabled)?.focus()
        } }
      }
      case 'action': {
        const e = make('button', 'set-row', text.e, icon('chevR'))
        e.addEventListener('click', () => ask(row.act))
        return { e, draw: text.draw }
      }
      // Its page is a panel that others draw, and they say when it is ready: `hold`.
      case 'held': {
        const e = make('button', 'set-row', text.e, icon('chevR'))
        e.addEventListener('click', () => ask(row.act))
        place(row.id, [], row.name, section, e)
        return { e, draw: text.draw }
      }
      case 'link': {
        const e = Object.assign(make('a', 'set-row', text.e, icon('outside')), { target: '_blank', rel: 'noopener noreferrer' })
        return { e, draw(at) {
          text.draw(at)
          e.href = row.href(at)
        } }
      }
      case 'page': {
        const e = make('button', 'set-row', text.e, icon('chevR'))
        e.addEventListener('click', () => go(row.id, 'in'))
        place(row.id, [{ rows: row.rows }], row.title ?? row.name, section, e)
        return { e, draw: text.draw }
      }
      case 'text': return { e: make('p', 'set-says', text.e), draw: text.draw }
      case 'fact': {
        const says = make('span', 'fact')
        return { e: make('div', 'set-row', text.e, says), draw(at) {
          text.draw(at)
          say(says, row.says(at))
        } }
      }
    }
  }
  /** @param {string} id @param {Group[]} groups @param {(at: At) => string} name @param {string | null} from @param {HTMLElement} opener */
  function place(id, groups, name, from, opener) {
    const all = groups.map(({ title, rows }) => {
      const [says, box] = [make('h3', 'set-title'), make('div', 'set-group')]
      const lines = rows.map((row) => {
        const line = drawn(row, id)
        line.e.dataset.set = row.id
        box.append(line.e)
        return { row, ...line }
      })
      return { title, says, lines, e: make('section', '', ...(title ? [says] : []), box) }
    })
    const e = make('div', 'set-place', ...all.map((group) => group.e))
    e.dataset.place = id
    e.hidden = true
    pages.append(e)
    places.set(id, { id, e, name, from, opener, draw(at) {
      for (const { title, says, lines, e } of all) {
        if (title) say(says, title(at))
        for (const { row, e, draw } of lines) {
          e.hidden = Boolean(row.shown && !row.shown(at))
          if (!e.hidden) draw(at)
        }
        e.hidden = lines.every((line) => line.e.hidden)
      }
    } })
  }

  // --- The window --------------------------------------------------------------------------------------
  const pages = make('div', 'set-pages')
  const [listName, title, backName] = [make('h1'), make('h2'), make('span')]
  const back = make('button', 'set-back', icon('chevL'), backName)
  const close = make('button', 'set-close', icon('close'))
  const list = make('nav', 'set-list', listName)
  const head = make('header', 'set-head', back, title)
  const main = make('div', 'set-main', head, pages)
  const prompts = make('p', 'menu-prompts')
  const items = SECTIONS.map((section) => {
    const [name, hint] = [make('span', 'row-title'), make('span', 'row-sub')]
    const e = make('button', 'set-item', icon(section.icon), name, hint, icon('chevR'))
    e.dataset.section = section.id
    e.addEventListener('click', () => go(section.id, 'in'))
    // With two columns the one beside follows, as the arrows go along the list.
    e.addEventListener('focus', () => { if (!narrow.matches && here !== section.id) go(section.id, null) })
    list.append(e)
    place(section.id, section.groups, ({ words }) => /** @type {Record<string, string>} */ (words)[`set_${section.id}`], null, e)
    return { id: section.id, e, name, hint }
  })
  panel.append(list, main, close, prompts)

  /** Where it begins: the first there is, or the list alone. */
  const first = () => (narrow.matches ? null : settingsShown(at())[0].id)
  /** Shows how things are now. */
  function draw() {
    if (!panel.open || !words) return
    const now = at()
    const shown = settingsShown(now).map(({ id }) => id)
    let of = here
    while (of && places.get(of)?.from) of = /** @type {Place} */ (places.get(of)).from
    for (const { id, e, name, hint } of items) {
      e.hidden = !shown.includes(id)
      say(name, now.words[`set_${id}`])
      say(hint, id === 'general' && now.now.unopened ? String(now.now.unopened) : '')
      hint.classList.toggle('count', id === 'general' && Boolean(now.now.unopened))
      mark(e, 'aria-current', id === of ? 'page' : 'false')
      // One stop of Tab for the list beside; alone, each of its rows is one.
      e.tabIndex = narrow.matches || id === of ? 0 : -1
    }
    say(listName, words.settings)
    mark(close, 'aria-label', words.set_close)
    close.title = words.set_close
    prompts.hidden = !pad
    sayButtons(prompts, pad?.goes ?? '', pad?.buttons ?? {})
    const seen = here === null ? null : places.get(here)
    if (!seen) return
    say(title, seen.name(now))
    back.hidden = !seen.from && !narrow.matches
    say(backName, seen.from ? /** @type {Place} */ (places.get(seen.from)).name(now) : words.settings)
    seen.draw(now)
  }
  /** Where each was left, for going back to it. @type {Map<string | null, number>} */
  const left = new Map()
  /** Whether Settings was only opened for the panel it holds. */
  let alone = false
  /** @param {string | null} id */
  const letGo = (id) => /** @type {HTMLDialogElement | null | undefined} */ (places.get(String(id))?.e.querySelector('dialog[open]'))?.close()
  /** @param {string | null} to @param {'in' | 'out' | null} way for the eye to follow, and the focus; null leaves both */
  function go(to, way) {
    left.set(here, here === null ? list.scrollTop : pages.scrollTop)
    const from = here
    here = to
    if (from !== to) letGo(from)
    panel.classList.toggle('narrow', narrow.matches)
    panel.classList.toggle('listed', to === null)
    for (const [id, { e }] of places) e.hidden = id !== to
    for (const hint of /** @type {NodeListOf<HTMLElement>} */ (pages.querySelectorAll('.row-sub[style]'))) hint.style.minHeight = ''
    draw()
    if (to === null) list.scrollTop = left.get(null) ?? 0
    else pages.scrollTop = way === 'out' ? left.get(to) ?? 0 : 0
    placed()
    const deeper = narrow.matches || Boolean((to && places.get(to)?.from) || (from && places.get(from)?.from))
    panel.classList.remove('goes-in', 'goes-out')
    if (!way || !deeper) return
    void panel.offsetWidth // the same step twice is seen twice
    panel.classList.add(`goes-${way}`)
    if (isTouchOnly()) return
    if (way === 'in') back.focus({ preventScroll: true })
    else places.get(String(from))?.opener.focus({ preventScroll: true })
  }
  const placed = () => { if (panel.open) page.placed?.({ id: here, top: Math.round((here === null ? list : pages).scrollTop) }) }
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let rolling
  for (const e of [list, pages]) e.addEventListener('scroll', () => {
    clearTimeout(rolling)
    rolling = setTimeout(placed, 200)
  }, { passive: true })
  /** One step back. @returns {boolean} whether there was one inside */
  function goBack() {
    const from = here === null ? null : places.get(here)?.from ?? null
    if (here === null || (!from && !narrow.matches)) return false
    go(from, 'out')
    return true
  }
  back.addEventListener('click', goBack)
  close.addEventListener('click', () => panel.close())
  panel.addEventListener('cancel', (event) => {
    if (goBack()) event.preventDefault()
  })
  panel.addEventListener('click', (e) => {
    const box = panel.getBoundingClientRect()
    if (e.target === panel && e.detail && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) panel.close()
  })
  // The browser says it a moment after it shut: by then it may be open again, with what it holds.
  panel.addEventListener('close', () => {
    if (panel.open) return
    letGo(here)
    page.placed?.(null)
    page.onSettings?.(null)
  })
  narrow.addEventListener('change', () => {
    if (!panel.open) return
    go(here ?? first(), null)
    page.onSettings?.(narrow.matches ? 'all' : 'some')
  })
  mouse.addEventListener('change', draw)
  document.addEventListener('keydown', function first(event) {
    // Letters in a box may come from the keyboard on the screen.
    if (!event.isTrusted || event.key.length !== 1 || (event.target instanceof HTMLElement && event.target.matches('input:not([type="range"]), textarea'))) return
    typed = true
    document.removeEventListener('keydown', first, true)
    draw()
  }, true)
  document.addEventListener('fullscreenchange', draw)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw() })

  /** The section after this one, or before, of those there are. @param {number} by */
  function turn(by) {
    const there = items.filter(({ e }) => !e.hidden)
    const now = there.findIndex(({ e }) => e.getAttribute('aria-current') === 'page')
    const to = there[now < 0 ? 0 : (now + by + there.length) % there.length]
    go(to.id, null)
    ;(narrow.matches ? back : to.e).focus({ preventScroll: true })
  }
  /** @param {1 | -1} by @returns {boolean} whether there was more of it that way */
  const roll = (by) => {
    const was = pages.scrollTop
    pages.scrollTop += by * pages.clientHeight * 0.4
    return pages.scrollTop !== was
  }
  /** @param {'up' | 'down' | 'left' | 'right'} way @returns {boolean} whether there was anything that way */
  function steer(way) {
    const focused = document.activeElement
    if (here === null) return focusNext(list, way)
    if (list.contains(focused)) return way === 'left' ? false : way === 'right' ? focusNext(pages, 'down') : focusNext(list, way)
    if (pages.contains(focused)) {
      const held = /** @type {Element} */ (focused).closest('dialog')
      if (held && held !== panel && focusNext(held, way)) return true
      // What is only read scrolls by before the focus leaves it behind.
      const [box, seen] = [/** @type {Element} */ (focused).getBoundingClientRect(), pages.getBoundingClientRect()]
      if (way === 'up' && box.bottom <= seen.top) return false
      // Left and right stay in the row; up and down go from one to the next, none passed by.
      const rows = /** @type {HTMLElement[]} */ ([...pages.querySelectorAll('[data-set]')]).filter((e) => e.matches('button:not([disabled]), a') || e.querySelector('button:not([disabled]), input:not([disabled])'))
      if (steerParts(rows, way)) return true
      if (way === 'left' && !narrow.matches) return /** @type {{ e: HTMLElement }} */ (items.find(({ e }) => e.getAttribute('aria-current') === 'page')).e.focus(), true
      if (way !== 'up' || pages.scrollTop > 0) return false
      ;(back.hidden ? close : back).focus()
      return true
    }
    // From what is over them, down goes to the rows, and to the two of the top between them. A page that is only read rolls.
    if (way === 'down') return focusNext(pages, 'down') || roll(1)
    if (way === 'up' && roll(-1)) return true
    const top = [back, close].filter((e) => !e.hidden && e !== focused)
    if (way === 'up' || !top.length) return false
    top[0].focus()
    return true
  }
  steerWithArrows(panel, steer)

  return {
    panel,
    /** At one of its sections, or at its beginning. @param {string} [section] @param {number} [top] how far it is rolled */
    open(section, top = 0) {
      if (panel.open) return
      left.clear()
      panel.showModal()
      go(section && places.has(section) ? section : first(), null)
      if (top) this.scrolls().scrollTop = top
      page.onSettings?.(narrow.matches ? 'all' : 'some')
      if (isTouchOnly()) return void (/** @type {HTMLElement | null} */ (document.activeElement))?.blur()
      const to = here !== null && narrow.matches ? back : items.find(({ id, e }) => (here === null ? !e.hidden : id === here))?.e
      to?.focus({ preventScroll: true })
    },
    /** Shows a panel of others as the page `id`. Once it closes, that page is left. @param {string} id @param {HTMLDialogElement} held */
    hold(id, held) {
      const { e, from } = /** @type {Place} */ (places.get(id))
      alone = !panel.open
      this.open(from ?? undefined)
      if (held.parentElement !== e) {
        e.append(held)
        held.setAttribute('closedby', 'closerequest') // one that is not modal hears no Escape otherwise, and nor does Settings around it
        held.addEventListener('close', () => {
          if (held.open || here !== id || !panel.open) return
          if (alone) panel.close()
          else go(from, 'out')
        })
      }
      go(id, 'in')
      held.show()
    },
    draw, steer, turn,
    scrolls: () => (here === null ? list : pages),
    close: () => panel.close(),
    /** The place that is seen, while it is open. */
    at: () => (panel.open ? here : null),
    /** @param {{ goes: string, buttons: import('./keys.js').Buttons } | null} to */
    pad(to) {
      if (JSON.stringify(pad) === JSON.stringify(to)) return
      pad = to
      draw()
    },
    /** @param {import('./menu.js').Words} to */
    speak(to) {
      words = to
      gestures.replaceChildren(...gestureList(GESTURES, words))
      keys.replaceChildren(...keyGroups(HELP_KEYS, words))
      mark(list, 'aria-label', to.settings)
      draw()
    }
  }
}
