// The sheet under a finger or the mouse. From its bar and its head, or from what is in it while that is at its top, it
// goes down with the hand; let go far enough down, or thrown, it closes, and otherwise it goes back. A sheet that shows
// no bar is not one to pull.

/** `slop`: pixels before it is known where a hand goes; `far`: of its height, `most` pixels: let go further down, it closes; `flick`: pixels per millisecond that close it from `least` down; `back`: going up faster than this, it stays. */
export const PULL = { slop: 8, far: 0.3, most: 160, flick: 0.5, least: 24, back: -0.15 }
/** Milliseconds: what of a movement tells its speed, and what it takes to leave or to go back, as in style.css. */
const [LATELY, LEAVES, RETURNS] = [60, 260, 260]
/** How much faster than on the whole it sets out: the slope with which the curve `--slide` of style.css begins. */
const SETS_OUT = 0.72 / 0.32

/** Whether letting go closes it. @param {number} down pixels @param {number} speed pixels per millisecond, down is more than 0 @param {number} height of the sheet */
export const closes = (down, speed, height) => speed > PULL.back && (down > Math.min(PULL.most, height * PULL.far) || (down > PULL.least && speed > PULL.flick))

/**
 * @param {HTMLDialogElement} panel
 * @param {{ bar: HTMLElement, content: HTMLElement, still: () => boolean }} parts `bar`: the sign that it can be pulled; `content`: what scrolls in it; `still`: the person asked for less motion
 */
export function bindPull(panel, { bar, content, still }) {
  /** @type {{ x: number, y: number, inside: boolean, pointer: number | null, down: number, pulls: boolean, trail: [number, number][] } | null} */
  let hand = null
  let leaving = false
  let swallow = false
  let timer = 0

  function rest() {
    clearTimeout(timer)
    panel.classList.remove('pulled', 'returning', 'leaving')
    panel.style.translate = ''
    panel.style.transitionDuration = ''
    leaving = false
  }
  function goBack() {
    if (still()) return rest()
    panel.classList.remove('pulled')
    panel.classList.add('returning')
    panel.style.translate = ''
    timer = window.setTimeout(rest, RETURNS)
  }
  /** @param {number} height @param {number} left how far it still has to go @param {number} speed the hand's: it goes on with it */
  function leave(height, left, speed) {
    if (still()) return panel.close()
    leaving = true
    panel.classList.remove('pulled')
    panel.classList.add('leaving')
    panel.style.translate = `0 ${Math.round(height + 48)}px`
    const ms = Math.round(Math.max(120, Math.min(LEAVES, (SETS_OUT * left) / Math.max(0.01, speed))))
    panel.style.transitionDuration = `${ms}ms`
    timer = window.setTimeout(() => {
      panel.classList.add('gone')
      panel.close()
    }, ms)
  }

  /** @param {number} x @param {number} y @param {number} time @param {EventTarget | null} target @param {number | null} pointer the mouse's; null for a finger */
  function down(x, y, time, target, pointer) {
    swallow = false
    if (!panel.open || leaving || !bar.getClientRects().length) return
    const box = panel.getBoundingClientRect()
    // Outside it is its backdrop; a slider has its own way with the hand.
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return
    const e = /** @type {Element | null} */ (target)
    if (e?.closest('input')) return
    const inside = content.contains(e)
    // The mouse scrolls with its wheel, and does not pull what is in it.
    if (inside && (pointer !== null || content.scrollTop > 0)) return
    rest()
    hand = { x, y, inside, pointer, down: 0, pulls: false, trail: [[time, y]] }
  }
  /** @param {number} x @param {number} y @param {number} time @param {Event} event */
  function move(x, y, time, event) {
    if (!hand) return
    const [across, along] = [x - hand.x, y - hand.y]
    if (!hand.pulls) {
      if (hand.inside) {
        // What is in it scrolls: the finger is the browser's.
        if (content.scrollTop > 0 || along < -2 || !event.cancelable) return void (hand = null)
        // Held before the browser takes it to scroll, which at its top it would not do anyway.
        if (along > 0 && along >= Math.abs(across)) event.preventDefault()
      }
      if (Math.max(Math.abs(across), Math.abs(along)) < PULL.slop) return
      if (along <= Math.abs(across)) return void (hand = null)
      hand.pulls = true
      panel.classList.add('pulled')
      if (hand.pointer !== null) panel.setPointerCapture?.(hand.pointer)
    }
    if (event.cancelable) event.preventDefault()
    hand.down = Math.max(0, along - PULL.slop)
    hand.trail.push([time, y])
    while (hand.trail.length > 2 && time - hand.trail[1][0] >= LATELY) hand.trail.shift()
    panel.style.translate = `0 ${hand.down}px`
  }
  /** @param {number} time */
  function up(time) {
    const was = hand
    hand = null
    if (!was?.pulls) return
    // The click that a mouse makes as it lets go is not for what is under it.
    swallow = true
    setTimeout(() => { swallow = false })
    const [[from, y], [to, end]] = [was.trail[0], was.trail[was.trail.length - 1]]
    // A hand that stopped before letting go throws nothing.
    const speed = time - to > LATELY || to === from ? 0 : (end - y) / (to - from)
    const { height } = panel.getBoundingClientRect()
    if (closes(was.down, speed, height)) leave(height, height + 48 - was.down, speed)
    else goBack()
  }
  function cancel() {
    const pulled = hand?.pulls
    hand = null
    if (pulled) goBack()
  }

  panel.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) return cancel()
    const [{ clientX, clientY }] = e.touches
    down(clientX, clientY, e.timeStamp, e.target, null)
  }, { passive: true })
  panel.addEventListener('touchmove', (e) => {
    if (hand?.pointer === null) move(e.touches[0].clientX, e.touches[0].clientY, e.timeStamp, e)
  }, { passive: false })
  panel.addEventListener('touchend', (e) => up(e.timeStamp))
  panel.addEventListener('touchcancel', cancel)
  panel.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button === 0) down(e.clientX, e.clientY, e.timeStamp, e.target, e.pointerId)
  })
  panel.addEventListener('pointermove', (e) => {
    if (hand?.pointer !== e.pointerId) return
    if (e.buttons & 1) move(e.clientX, e.clientY, e.timeStamp, e)
    else up(e.timeStamp) // let go where nothing told of it
  })
  panel.addEventListener('pointerup', (e) => {
    if (hand?.pointer === e.pointerId) up(e.timeStamp)
  })
  panel.addEventListener('pointercancel', (e) => {
    if (hand?.pointer === e.pointerId) cancel()
  })
  panel.addEventListener('click', (e) => {
    if (!swallow) return
    swallow = false
    e.stopImmediatePropagation()
    e.preventDefault()
  }, { capture: true })
  panel.addEventListener('close', () => {
    hand = null
    rest()
    setTimeout(() => panel.classList.remove('gone'), 100) // once a picture without it was drawn
  })
}
