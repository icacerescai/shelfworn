// What is said over the discs. A confirmation leaves by itself. What is wrong stays until the person closes it or
// its cause is gone: one for each cause, the newest in sight and the ones before it kept under it. An offer is under all of them.

/**
 * @typedef {{ says: () => string, act: () => void }} Remedy what puts it right, for a button
 * @typedef {{ text: () => string, kind: 'word' | 'done' | 'wrong' | 'stays' | 'offer', remedy?: Remedy | null, declined?: () => void }} Notice `word`: a short one, with no time to
 * close it; `wrong`: something is, and the person can close it; `stays`: nothing but its cause going takes it away; `offer`: nothing is wrong,
 * and the person can take it or close it; `declined`: they closed it by its cross
 */

const WORD = 4200 // milliseconds under which what is said is only a word

/**
 * @param {(notice: Notice | null) => void} show
 * @param {{ later?: (act: () => void, ms: number) => unknown, forget?: (timer: any) => void }} [clock]
 */
export function createNotices(show, { later = setTimeout, forget = clearTimeout } = {}) {
  /** By cause, the newest last. @type {Map<string, Notice>} */
  const wrong = new Map()
  /** A confirmation, over what is wrong while it lasts. @type {Notice | null} */
  let passing = null
  /** @type {Notice | null} */
  let offered = null
  /** @type {unknown} */
  let timer
  const top = () => [...wrong.values()].find((n) => n.kind === 'stays') ?? passing ?? [...wrong.values()].at(-1) ?? offered
  const draw = () => show(top())
  function pass(/** @type {Notice | null} */ next) {
    forget(timer)
    passing = next
  }
  return {
    draw,
    /** @param {() => string} text in the language of when it is drawn @param {number} [ms] */
    say(text, ms = WORD) {
      pass({ text, kind: ms < WORD ? 'word' : 'done' })
      timer = later(() => {
        passing = null
        draw()
      }, ms)
      draw()
    },
    /** @param {string} cause said again, it takes the place of what was said of it @param {() => string} text @param {{ stays?: boolean, remedy?: Remedy | null }} [how] */
    wrong(cause, text, { stays = false, remedy = null } = {}) {
      pass(null)
      wrong.delete(cause)
      wrong.set(cause, { text, kind: stays ? 'stays' : 'wrong', ...(remedy ? { remedy } : {}) })
      draw()
    },
    /** @param {() => string} text @param {Remedy} remedy its button @param {() => void} declined */
    offer(text, remedy, declined) {
      offered = { text, kind: 'offer', remedy, declined }
      draw()
    },
    /** There is nothing to offer any more. */
    withdraw() {
      if (!offered) return
      offered = null
      draw()
    },
    /** Its cause is gone. @param {string} cause */
    gone(cause) {
      if (wrong.delete(cause)) draw()
    },
    /**
     * The person closes what is in sight. @param {boolean} [byCross] by its cross, and not only stepping back
     * @returns {boolean} whether there was something to close
     */
    close(byCross = false) {
      const seen = top()
      if (seen && seen === offered) {
        offered = null
        if (byCross) seen.declined?.()
        draw()
        return true
      }
      const cause = [...wrong].find(([, n]) => n === seen)?.[0]
      if (cause === undefined || seen?.kind !== 'wrong') return false
      wrong.delete(cause)
      draw()
      return true
    }
  }
}
