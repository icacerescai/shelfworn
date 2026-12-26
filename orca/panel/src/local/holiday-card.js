// SPDX-License-Identifier: GPL-3.0-or-later
// Standalone, one-time holiday greeting card overlay for the Shelfworn Local panel.
// Self-contained (injects and removes its own scoped <style>) so it can be reverted cleanly.

export const HOLIDAY_STORAGE_KEY = 'shelfworn.orca.holidayCardUnwrapped'
export const HOLIDAY_STYLE_ID = 'sw-holiday-card-style'
export const HOLIDAY_GREETING = 'Merry Xmas from Wabull'

// Bundled 64x64 public GitHub avatar (zero runtime network requests).
export const HOLIDAY_AVATAR_DATA_URL =
  'data:image/png;base64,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'

const SCOPED_CSS = `
.sw-holiday-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(12, 11, 10, 0.56);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  opacity: 1;
  transition: opacity 220ms ease;
}
.sw-holiday-backdrop[data-state="closing"] {
  opacity: 0;
  pointer-events: none;
}
.sw-holiday-card {
  position: relative;
  width: min(252px, 100%);
  min-height: 158px;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid rgba(214, 178, 106, 0.36);
  background: linear-gradient(155deg, #211d1a 0%, #171513 100%);
  color: #f4ede2;
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 245, 224, 0.08);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  text-align: center;
  transform: scale(1);
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease;
}
.sw-holiday-backdrop[data-state="closing"] .sw-holiday-card {
  transform: scale(0.96);
  opacity: 0;
}
.sw-holiday-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  min-height: 158px;
  padding: 22px 18px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
}
.sw-holiday-wrap:focus-visible,
.sw-holiday-dismiss:focus-visible {
  outline: 2px solid #e6c27a;
  outline-offset: -3px;
}
.sw-holiday-ribbon-h,
.sw-holiday-ribbon-v {
  position: absolute;
  pointer-events: none;
  background: linear-gradient(180deg, #a82d2f 0%, #821d20 100%);
  box-shadow: 0 0 0 1px rgba(232, 198, 128, 0.45);
  transition: transform 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease;
}
.sw-holiday-ribbon-h {
  left: 0;
  right: 0;
  top: 50%;
  height: 18px;
  transform: translateY(-50%);
}
.sw-holiday-ribbon-v {
  top: 0;
  bottom: 0;
  left: 50%;
  width: 18px;
  transform: translateX(-50%);
}
.sw-holiday-bow {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #c63b3e, #7e1b1e);
  border: 1px solid rgba(236, 206, 142, 0.65);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.38);
  transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease;
}
.sw-holiday-bow::before,
.sw-holiday-bow::after {
  content: '';
  position: absolute;
  width: 14px;
  height: 10px;
  border-radius: 999px;
  border: 2px solid rgba(236, 206, 142, 0.8);
  background: #9a2628;
}
.sw-holiday-bow::before {
  left: -9px;
  transform: rotate(-18deg);
}
.sw-holiday-bow::after {
  right: -9px;
  transform: rotate(18deg);
}
.sw-holiday-unwrap-label {
  position: relative;
  z-index: 2;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(23, 21, 19, 0.88);
  border: 1px solid rgba(232, 198, 128, 0.42);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: #f6ead6;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.32);
}
.sw-holiday-card[data-state="unwrapped"] .sw-holiday-ribbon-h {
  transform: translateY(-50%) scaleY(0);
  opacity: 0;
}
.sw-holiday-card[data-state="unwrapped"] .sw-holiday-ribbon-v {
  transform: translateX(-50%) scaleX(0);
  opacity: 0;
}
.sw-holiday-card[data-state="unwrapped"] .sw-holiday-bow {
  transform: scale(1.25);
  opacity: 0;
}
.sw-holiday-reveal {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  min-height: 158px;
  padding: 24px 20px 18px;
  cursor: pointer;
  animation: sw-holiday-fade-in 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sw-holiday-reveal[hidden],
.sw-holiday-wrap[hidden] {
  display: none;
}
.sw-holiday-greeting {
  margin: 0;
  font-family: 'Literata', Georgia, serif;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.01em;
}
.sw-holiday-footer {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
.sw-holiday-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid rgba(214, 178, 106, 0.4);
  opacity: 0.88;
  flex-shrink: 0;
}
.sw-holiday-dismiss {
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid rgba(214, 178, 106, 0.36);
  background: rgba(255, 248, 236, 0.08);
  color: inherit;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 150ms ease, border-color 150ms ease;
}
.sw-holiday-dismiss:hover {
  background: rgba(255, 248, 236, 0.16);
  border-color: rgba(232, 198, 128, 0.62);
}
@keyframes sw-holiday-fade-in {
  from { opacity: 0; transform: translateY(4px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@media (prefers-color-scheme: light) {
  .sw-holiday-backdrop {
    background: rgba(34, 28, 22, 0.36);
  }
  .sw-holiday-card {
    background: linear-gradient(155deg, #fbf6ee 0%, #f2e8d8 100%);
    color: #27201a;
    border-color: rgba(158, 118, 54, 0.34);
    box-shadow: 0 18px 40px rgba(34, 24, 14, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.72);
  }
  .sw-holiday-unwrap-label {
    background: rgba(251, 246, 238, 0.94);
    color: #3a241c;
    border-color: rgba(158, 118, 54, 0.36);
  }
  .sw-holiday-dismiss {
    background: rgba(39, 32, 26, 0.06);
    border-color: rgba(158, 118, 54, 0.36);
  }
  .sw-holiday-dismiss:hover {
    background: rgba(39, 32, 26, 0.12);
  }
}
@media (prefers-reduced-motion: reduce) {
  .sw-holiday-backdrop,
  .sw-holiday-card,
  .sw-holiday-ribbon-h,
  .sw-holiday-ribbon-v,
  .sw-holiday-bow,
  .sw-holiday-reveal {
    transition: none !important;
    animation: none !important;
  }
}
`

/** @param {Pick<Storage, 'getItem'> | null | undefined} storage */
function readUnwrappedFlag(storage) {
  try {
    return storage?.getItem?.(HOLIDAY_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/** @param {Pick<Storage, 'setItem'> | null | undefined} storage */
function writeUnwrappedFlag(storage) {
  try {
    storage?.setItem?.(HOLIDAY_STORAGE_KEY, '1')
  } catch {
    // Restricted storage contexts simply skip persistence.
  }
}

/** @param {any} node @param {any} parent */
function detach(node, parent) {
  if (!node) return
  if (typeof node.remove === 'function') {
    node.remove()
    return
  }
  if (Array.isArray(parent?.children)) {
    const idx = parent.children.indexOf(node)
    if (idx >= 0) parent.children.splice(idx, 1)
  }
}

/**
 * Mounts the one-time holiday greeting card overlay over `rootEl`.
 * Returns a cleanup function that removes all DOM, styles, timers, and listeners.
 *
 * @param {HTMLElement} rootEl
 * @param {{ storage?: Pick<Storage, 'getItem' | 'setItem'> | null, fadeMs?: number, unwrapMs?: number, reducedMotion?: boolean }} [options]
 * @returns {() => void}
 */
export function mountHolidayCard(rootEl, options = {}) {
  if (!rootEl || typeof document === 'undefined') return () => {}

  const storage = 'storage' in options
    ? options.storage
    : (() => {
        try {
          return globalThis.localStorage ?? null
        } catch {
          return null
        }
      })()

  if (readUnwrappedFlag(storage)) return () => {}

  const reducedMotion = 'reducedMotion' in options
    ? Boolean(options.reducedMotion)
    : Boolean(globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)

  const unwrapMs = reducedMotion ? 0 : (options.unwrapMs ?? 160)
  const fadeMs = reducedMotion ? 0 : (options.fadeMs ?? 220)

  const styleParent = document.head ?? rootEl
  const styleEl = document.createElement('style')
  styleEl.id = HOLIDAY_STYLE_ID
  styleEl.textContent = SCOPED_CSS
  styleParent.append(styleEl)

  const backdrop = document.createElement('div')
  backdrop.className = 'sw-holiday-backdrop'
  backdrop.dataset.state = 'wrapped'
  backdrop.setAttribute('role', 'dialog')
  backdrop.setAttribute('aria-modal', 'true')
  backdrop.setAttribute('aria-label', 'Holiday greeting card')

  const card = document.createElement('div')
  card.className = 'sw-holiday-card'
  card.dataset.state = 'wrapped'

  const wrapBtn = document.createElement('button')
  wrapBtn.className = 'sw-holiday-wrap'
  wrapBtn.type = 'button'
  wrapBtn.setAttribute('aria-label', 'Click to unwrap holiday greeting')

  const ribbonH = document.createElement('span')
  ribbonH.className = 'sw-holiday-ribbon-h'
  ribbonH.setAttribute('aria-hidden', 'true')

  const ribbonV = document.createElement('span')
  ribbonV.className = 'sw-holiday-ribbon-v'
  ribbonV.setAttribute('aria-hidden', 'true')

  const bow = document.createElement('span')
  bow.className = 'sw-holiday-bow'
  bow.setAttribute('aria-hidden', 'true')

  const unwrapLabel = document.createElement('span')
  unwrapLabel.className = 'sw-holiday-unwrap-label'
  unwrapLabel.textContent = 'Click to unwrap'

  wrapBtn.append(ribbonH, ribbonV, bow, unwrapLabel)

  const revealEl = document.createElement('div')
  revealEl.className = 'sw-holiday-reveal'
  revealEl.hidden = true

  const greetingEl = document.createElement('p')
  greetingEl.className = 'sw-holiday-greeting'
  greetingEl.textContent = HOLIDAY_GREETING

  const footerEl = document.createElement('div')
  footerEl.className = 'sw-holiday-footer'

  const avatarEl = document.createElement('img')
  avatarEl.className = 'sw-holiday-avatar'
  avatarEl.width = 28
  avatarEl.height = 28
  avatarEl.alt = 'Wabull'
  avatarEl.src = HOLIDAY_AVATAR_DATA_URL

  const dismissBtn = document.createElement('button')
  dismissBtn.className = 'sw-holiday-dismiss'
  dismissBtn.type = 'button'
  dismissBtn.textContent = 'Open shelf'

  footerEl.append(avatarEl, dismissBtn)
  revealEl.append(greetingEl, footerEl)
  card.append(wrapBtn, revealEl)
  backdrop.append(card)
  rootEl.append(backdrop)

  let state = 'wrapped'
  /** @type {ReturnType<typeof setTimeout> | null} */
  let unwrapTimer = null
  /** @type {ReturnType<typeof setTimeout> | null} */
  let closeTimer = null
  let cleaned = false

  function cleanup() {
    if (cleaned) return
    cleaned = true
    if (unwrapTimer !== null) {
      clearTimeout(unwrapTimer)
      unwrapTimer = null
    }
    if (closeTimer !== null) {
      clearTimeout(closeTimer)
      closeTimer = null
    }
    wrapBtn.removeEventListener('click', onUnwrap)
    wrapBtn.removeEventListener('keydown', onWrapKeyDown)
    revealEl.removeEventListener('click', onDismiss)
    dismissBtn.removeEventListener('click', onDismiss)
    globalThis.window?.removeEventListener?.('keydown', onWindowKeyDown)
    detach(backdrop, rootEl)
    detach(styleEl, styleParent)
  }

  function finishUnwrap() {
    if (cleaned || state !== 'unwrapping') return
    state = 'unwrapped'
    wrapBtn.hidden = true
    revealEl.hidden = false
    backdrop.dataset.state = 'unwrapped'
    dismissBtn.focus?.()
  }

  function onUnwrap() {
    if (cleaned || state !== 'wrapped') return
    state = 'unwrapping'
    card.dataset.state = 'unwrapped'
    if (unwrapMs <= 0) {
      finishUnwrap()
    } else {
      unwrapTimer = setTimeout(finishUnwrap, unwrapMs)
    }
  }

  /** @param {KeyboardEvent} event */
  function onWrapKeyDown(event) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault?.()
      onUnwrap()
    }
  }

  /** @param {Event} [event] */
  function onDismiss(event) {
    event?.stopPropagation?.()
    if (cleaned || state === 'closing') return
    state = 'closing'
    writeUnwrappedFlag(storage)
    backdrop.dataset.state = 'closing'
    if (fadeMs <= 0) {
      cleanup()
    } else {
      closeTimer = setTimeout(cleanup, fadeMs)
    }
  }

  /** @param {KeyboardEvent} event */
  function onWindowKeyDown(event) {
    if (event.key === 'Escape' && (state === 'unwrapped' || state === 'unwrapping')) {
      event.preventDefault?.()
      onDismiss()
    }
  }

  wrapBtn.addEventListener('click', onUnwrap)
  wrapBtn.addEventListener('keydown', onWrapKeyDown)
  revealEl.addEventListener('click', onDismiss)
  dismissBtn.addEventListener('click', onDismiss)
  globalThis.window?.addEventListener?.('keydown', onWindowKeyDown)

  return cleanup
}
