// A TV's remote has arrows, OK and Back, and sometimes a menu key: no finger, no Tab, no letters. What those alone cannot
// reach is reached here, ahead of what the page does with its keys.
import { focusNext } from '../../src/controller-input.js'
import { listen } from './native.js'

const WAYS = /** @type {const} */ ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' })
/** @returns {{ state: { chosen: { opening?: boolean } | null } } | undefined} what the page lets be seen of it, once it is made */
const pageNow = () => /** @type {any} */ (window).cds
/** @param {Event} e */
const taken = (e) => {
  e.preventDefault()
  e.stopImmediatePropagation()
}

/** The menu, open or shut. Android says when: its key never reaches the page, and nor does how long OK was held. */
function menu() {
  const open = /** @type {HTMLDialogElement | null} */ (document.querySelector('#settings[open], #menu[open]'))
  if (open) return open.close()
  if (!pageNow() || document.querySelector('dialog[open], .reader')) return
  // What had the focus gets it back when the menu closes: nothing, or OK would open it again.
  ;/** @type {HTMLElement | null} */ (document.activeElement)?.blur()
  // Its menu key can be the first thing heard of it: the menu has to know that there is no finger to reach the shelf with.
  document.body.classList.add('by-remote')
  document.getElementById('more')?.click()
}
listen((told) => told.event === 'menu' && menu())

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
  const at = document.activeElement
  const dialog = /** @type {HTMLDialogElement | undefined} */ ([...document.querySelectorAll('dialog[open]')].at(-1))
  if (dialog) {
    // These two go about with the arrows by themselves.
    if (dialog.id === 'menu' || dialog.id === 'settings') return
    const way = WAYS[/** @type {keyof typeof WAYS} */ (e.key)]
    if (way) {
      // A slider is moved along by its own arrows, and a line of text has its cursor.
      if (at instanceof HTMLInputElement && (at.type === 'range' || at.type === 'text') && (way === 'left' || way === 'right')) return
      // Where there is nothing that way, the arrow goes on to scroll.
      if (focusNext(dialog, way)) taken(e)
    } else if (e.key === 'Enter' && at instanceof HTMLInputElement && at.type === 'checkbox') {
      // OK ticks no box by itself. The list is drawn again when one of its boxes is: the new one gets the focus.
      taken(e)
      const boxes = () => /** @type {HTMLInputElement[]} */ ([...dialog.querySelectorAll('input[type="checkbox"]')])
      const i = boxes().indexOf(at)
      at.click()
      boxes()[i]?.focus()
    }
    return
  }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && pageNow()?.state.chosen?.opening && !at?.classList.contains('seek-line')) {
    // With the case open, up and down go along its tracks, as they do on a gamepad: the page knows that as Tab.
    taken(e)
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: e.key === 'ArrowUp' }))
  }
}, true)
