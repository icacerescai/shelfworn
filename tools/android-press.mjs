// A finger on a button of the page of the Android app, and sure that it was pressed. Just after one of Android's own windows
// closes, the app is on the screen and is not given what is touched yet: Android drops the tap ("No new touched window") and
// the page never knows of it. On a slow machine one can also last so long that it selects a word instead.
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Where the page begins, in the screen's pixels: Android's black strips come before it. @param {(command: string) => Promise<string>} shell */
export async function pageAt(shell) {
  // An app that is busy does not answer in time, and what Android says of it then has no views.
  for (let time = 0; time < 20; time++, await wait(500)) {
    const found = [...(await shell('dumpsys activity top')).matchAll(/android\.webkit\.WebView\{\S+ \S+ \S+ (\d+),(\d+)-/g)].at(-1)
    if (found) return { x: Number(found[1]), y: Number(found[2]) }
  }
  throw new Error('there is no page among what is on the screen')
}

/**
 * What the page says of a button: where its middle is when it can be pressed, whether it was since the first time this was
 * asked, and whether something began: the button rests, its panel is gone or the page is another one.
 * @typedef {{ at: { x: number, y: number } | null, pressed: boolean, began: boolean }} Button
 */
/** Runs in the page. @param {string} selector @returns {Button} */
export function lookAt(selector) {
  const w = /** @type {any} */ (window)
  const e = /** @type {HTMLButtonElement | null} */ (document.querySelector(selector))
  if (w.watched === undefined) {
    // A page that comes after the one that was pressed says so by what that one left.
    w.watched = sessionStorage.getItem('pressed') === selector ? 'after' : 'first'
    e?.addEventListener('click', () => sessionStorage.setItem('pressed', selector), { capture: true })
  }
  const pressed = sessionStorage.getItem('pressed') === selector
  const r = e?.getBoundingClientRect()
  const there = Boolean(e && !e.disabled && r?.width)
  return { at: there && r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null, pressed, began: pressed && (w.watched === 'after' || !there) }
}

/**
 * Taps until the page was pressed, and no more: one that was and began nothing is a fault of the app, and is said.
 * @param {{ look: () => Promise<Button>, inFront: () => Promise<boolean>, tap: (at: { x: number, y: number }) => Promise<unknown>, say?: (text: string) => void, every?: number, ms?: number }} how `look`: `lookAt`, in the page; `inFront`: whether the app's window has what is touched; `ms`: that each thing is waited for
 * @returns {Promise<number>} when the tap that was taken was given
 */
export async function pressSurely({ look, inFront, tap, say = console.log, every = 250, ms = 10000 }) {
  /** The page does not answer while it goes from one to another. */
  const now = () => look().catch(() => null)
  const until = async (/** @type {() => Promise<unknown>} */ what) => {
    for (const end = performance.now() + ms; performance.now() < end; await wait(every)) if (await what()) return true
    return false
  }
  await now()
  for (let taps = 1; taps <= 4; taps++) {
    let last = ''
    let at = /** @type {Button['at']} */ (null)
    const still = await until(async () => {
      if (!(await inFront())) return void (last = '')
      at = (await now())?.at ?? null
      const is = JSON.stringify(at)
      if (at && is === last) return true
      last = is
    })
    if (!still || !at) throw new Error('the button cannot be pressed: it is not there and still, with the app in front')
    const given = performance.now()
    await tap(at)
    if (await until(async () => (await now())?.pressed)) {
      if (await until(async () => (await now())?.began)) return given
      throw new Error('the button was pressed and nothing began')
    }
    say(`    tap ${taps} was lost: the page was not pressed`)
  }
  throw new Error('the button takes no tap')
}

/** Runs in the page: what was chosen is read, and there is something of it to see. The versions before 0.5.3 read it once they are told to go on. */
export const canSee = () => {
  const done = /** @type {HTMLButtonElement | null} */ (document.getElementById('done'))
  return Boolean(done?.getClientRects().length) && !done?.disabled && document.getElementById('again')?.getAttribute('aria-disabled') !== 'true'
}
