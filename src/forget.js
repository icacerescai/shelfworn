// Deleting what was counted of the person's use, src/uses.js: once asked, all at once, and for good. Chrome holds what it is
// told in localStorage for some seconds before it writes it, and an app that is closed meanwhile would have the old count back.
// So the moment it was deleted is written first where it lasts, and what is older goes again at the next start.

const KEY = 'uses-forgotten'

/**
 * @param {{ keep: { get: (key: string) => Promise<any>, put: (key: string, value: unknown) => Promise<unknown>, drop: (key: string) => Promise<unknown> }, forget: (until?: number) => number, empty: () => boolean, now?: () => number }} how
 *   `forget`: what was used up to a moment, or all, and says of how many; `empty`: whether nothing of it is kept
 */
export function createForget({ keep, forget, empty, now = Date.now }) {
  return {
    /** @returns {Promise<boolean>} whether it is gone */
    async all() {
      await keep.put(KEY, now()).catch(() => {})
      forget()
      return empty()
    },
    /** As the app starts. Once there was nothing old to forget, it was written, and there is no more to do. */
    async start() {
      const until = await keep.get(KEY).catch(() => null)
      if (typeof until === 'number' && !forget(until)) await keep.drop(KEY).catch(() => {})
    }
  }
}

/** @type {{ dialog: HTMLDialogElement, title: HTMLElement, detail: HTMLElement, failed: HTMLElement, yes: HTMLButtonElement, no: HTMLButtonElement } | null} */
let card = null
function made() {
  const make = (/** @type {string} */ tag, /** @type {object} */ props = {}, /** @type {Node[]} */ ...inside) => {
    const e = Object.assign(document.createElement(tag), props)
    e.append(...inside)
    return e
  }
  const title = make('h1', { id: 'forget-title' }), detail = make('p', { id: 'forget-detail' }), failed = make('p', { hidden: true })
  const yes = /** @type {HTMLButtonElement} */ (make('button', { type: 'button', className: 'solid' }))
  const no = /** @type {HTMLButtonElement} */ (make('button', { type: 'button', className: 'solid main' }))
  failed.setAttribute('role', 'alert')
  const dialog = /** @type {HTMLDialogElement} */ (make('dialog', { id: 'forget-uses' }, title, detail, failed, make('p', { className: 'row' }, yes, no)))
  dialog.setAttribute('aria-labelledby', title.id)
  dialog.setAttribute('aria-describedby', detail.id)
  document.body.append(dialog)
  no.addEventListener('click', () => dialog.close())
  return { dialog, title, detail, failed, yes, no }
}

/** Asks it once, and does it. @param {typeof import('./words.js').WORDS.en} words @param {() => Promise<boolean>} forget */
export function askForget(words, forget) {
  const { dialog, title, detail, failed, yes, no } = card ??= made()
  title.textContent = words.forget_uses_title
  detail.textContent = words.forget_uses_says
  failed.textContent = words.forget_uses_failed
  yes.textContent = words.forget_uses_yes
  no.textContent = words.forget_uses_no
  failed.hidden = true
  yes.onclick = async () => {
    yes.disabled = true
    const gone = await forget()
    yes.disabled = false
    if (gone) dialog.close()
    else failed.hidden = false
  }
  dialog.showModal()
  no.focus()
}
