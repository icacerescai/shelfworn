// What a telephone does and a PC does not: the Back button, and pages outside, which go to the browser.
import './remote.js' // before the page: its keys are heard first
import './hello.js'
import { listen, tell } from './native.js'

const leave = () => void tell('leave').catch(() => {})
function back() {
  const dialog = [.../** @type {NodeListOf<HTMLDialogElement>} */ (document.querySelectorAll('dialog[open]'))].at(-1)
  if (dialog) {
    // With no disc to go back to, the panel of the folders does not let itself be closed.
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
    else leave()
  } else if (!pageNow()?.stepBack()) leave()
}
listen((told) => told.event === 'back' && back())

/** @returns {{ stepBack: () => boolean } | undefined} what the page lets be seen of it, once it is made */
const pageNow = () => /** @type {any} */ (window).cds

const outside = (/** @type {string} */ url) => void tell('open', { url }).catch(() => {})
window.open = (url) => {
  if (url) outside(String(url))
  return null
}
addEventListener('click', (e) => {
  const link = e.target instanceof Element ? e.target.closest('a') : null
  if (link?.protocol !== 'https:' || link.origin === location.origin) return
  e.preventDefault()
  outside(link.href)
})
