// What says that a book is on its way, while nothing else is seen to happen. It comes only when the wait is long enough to
// wonder, stays long enough to be read, and a screen reader says it too.

/** Milliseconds of nothing until it is said. */
export const AFTER = 400
/** And that it stays, once it is there: one that goes at once is a flash. */
const STAYS = 600

/** Those that wait for something now, of all that say it here: it stays for as long as one does. @type {Set<object>} */
const busy = new Set()

/** @param {() => string} opening what it says of a wait nobody says more of */
export function createWaits(opening) {
  // It is there from the start, empty: a screen reader tells of what changes in one it already knows. And there is only one,
  // though the volumes are made again when their folders are chosen.
  const root = document.getElementById('waits') ?? Object.assign(document.createElement('output'), { id: 'waits' })
  if (!root.isConnected) document.body.append(root)
  const me = {}
  let waiting = false
  /** What is being done, when that is known. @type {string | null} */
  let doing = null
  let shownAt = 0
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  function show() {
    const says = doing ?? opening()
    if (root.textContent !== says) root.textContent = says
    if (root.classList.contains('on')) return
    root.classList.add('on')
    shownAt = performance.now()
  }
  const hide = () => {
    if (busy.size) return
    root.classList.remove('on')
    timer = setTimeout(() => { if (!busy.size) root.textContent = '' }, 200) // once it has gone out
  }
  function changed() {
    clearTimeout(timer)
    const on = root.classList.contains('on')
    if (doing !== null || waiting) busy.add(me)
    else busy.delete(me)
    if (doing !== null || (waiting && on)) show()
    else if (waiting) timer = setTimeout(show, AFTER)
    else if (on) timer = setTimeout(hide, Math.max(0, shownAt + STAYS - performance.now()))
    else if (!busy.size) root.textContent = ''
  }
  return {
    /** Whether something is waited for and nothing moves. @param {boolean} on */
    wait(on) {
      if (waiting === on) return
      waiting = on
      changed()
    },
    /** What moves now is seen: a wait that was not said yet begins again after it, and one that was goes on. */
    moves() {
      if (!root.classList.contains('on')) this.wait(false)
    },
    /** What takes so long, or that it is done. @param {string | null} what */
    say(what) {
      if (doing === what) return
      doing = what
      changed()
    }
  }
}

/** Says it for as long as this takes. @template T @param {string} says @param {Promise<T>} work @returns {Promise<T>} */
export function saysWhile(says, work) {
  const waits = createWaits(() => says)
  waits.wait(true)
  return work.finally(() => waits.wait(false))
}
