// How Shelfworn is used, told in a few notices a week, and only where the person lets it: src/usage-list.js has all that can be
// said. Each notice is one fact alone with the Monday of its week, and nothing that says which others came from the same place.
// What is kept to count is on this device, and is deleted with the switch. Pure but for what it is handed: node --test checks it.
import { clean, dayOf, LIST, startsOff, tenureOf, weekOf, weeksBetween } from './usage-list.js'

/** @typedef {import('./usage-list.js').Notice} Notice */
/**
 * The way out, which only the program has. `away`: it did not leave, and can be tried again.
 * @typedef {{ app: string, version: string, system: string, country: string, send: (notices: Notice[]) => Promise<'sent' | 'away'>, stop: () => void, fell?: boolean }} Bridge `country`: as the device is set; it is looked at here and never sent. `fell`: the page before this one fell
 */
/**
 * What is kept. While it is off there is only the first.
 * @typedef {{ choice?: boolean, began?: number, first?: boolean, week?: string, days?: string[], facts?: string[], errors?: string[], due?: Notice[], last?: Notice[] }} Kept
 *   `began`: when, of whoever began with it; `facts`: those of this week, told in the next; `due`: to be sent; `last`: what was sent the last time
 */

const KEY = 'usage'
/** Milliseconds from the moment the shelf is seen until anything is sent: opening has nothing to wait for. */
const AFTER = 60000
/** Errors told in a week, at the most. */
const ERRORS = 5
/** Weeks that what could not be sent is kept. */
const WEEKS = 4
/** Of these there is one a week: the first. */
const ONCE = ['shelf-in', 'quality']

/**
 * @param {{ bridge: Bridge | null, keep: { get: (key: string) => Promise<any>, put: (key: string, value: unknown) => Promise<unknown> }, mark: { get: () => boolean, set: (on: boolean) => void },
 *   zone: () => string, now?: () => number, after?: (ms: number, what: () => void) => unknown, random?: () => number }} how
 *   `bridge`: null where nothing can leave, and then it does nothing; `mark`: written at once, whether an opening has not got to the shelf yet
 */
export function createUsage({ bridge, keep, mark, zone, now = Date.now, after = (ms, what) => setTimeout(what, ms), random = Math.random }) {
  const opened = now()
  /** @type {Kept | null} until what was kept is read */
  let kept = null
  /** What the person said before that. @type {Kept} */
  let said = {}
  /** It could not be read: what they said is not known, and it is taken for a no. */
  let unknown = false
  /** Nothing of this was kept when the page opened. */
  let blank = false
  /** The person has no collection yet. */
  let begins = false
  let left = false
  let shelf = false
  let waits = false
  /** @type {Promise<unknown>} */
  let writing = Promise.resolve()

  const chosen = () => said.choice ?? kept?.choice
  const on = () => bridge !== null && (chosen() ?? (!unknown && !startsOff(zone(), bridge.country)))
  /** Whether it may count: what the person said is known, and it is on. */
  const counts = () => kept !== null && on()
  const save = () => {
    const what = structuredClone(kept)
    return (writing = writing.then(() => keep.put(KEY, what)).catch(() => {}))
  }

  /** @param {string} week @param {string} name @param {string} value @param {string} [file] */
  function owe(week, name, value, file) {
    if (!bridge || !kept) return
    const tenure = kept.began === undefined ? 'before' : tenureOf(weeksBetween(weekOf(kept.began), week))
    const notice = clean({ name, value, week, app: bridge.app, version: bridge.version, system: bridge.system, tenure, file })
    if (notice) (kept.due ??= []).push(notice)
  }
  /** A new week tells of the one before, and each day counts once. @returns {boolean} whether anything changed */
  function roll() {
    if (!kept) return false
    const [week, day] = [weekOf(now()), dayOf(now())]
    const fresh = kept.week !== week
    if (fresh) {
      if (kept.week) {
        const days = kept.days?.length ?? 0
        if (days) owe(kept.week, 'days', days < 2 ? '1' : days < 4 ? '2-3' : '4-7')
        for (const fact of kept.facts ?? []) owe(kept.week, ...(/** @type {[string, string]} */ (fact.split(':'))))
      }
      Object.assign(kept, { week, days: [], facts: [], errors: [] })
      owe(week, 'used', 'yes')
    }
    if (!fresh && kept.days?.includes(day)) return false
    kept.days = [...kept.days ?? [], day]
    return true
  }
  /** @param {string} value @param {string} [file] */
  function wrong(value, file = undefined) {
    const which = clean({ name: 'error', value, week: '2027-01-04', app: 'installed', version: '0.0.0', system: 'Windows 11', tenure: 'before', file })
    const errors = kept?.errors ?? []
    const key = which && `${value}:${which.file ?? ''}`
    if (!kept?.week || !key || errors.includes(key) || errors.length >= ERRORS) return false
    kept.errors = [...errors, key]
    owe(kept.week, 'error', value, file)
    return true
  }
  function start() {
    if (!counts()) {
      mark.set(false)
      // Somewhere else, or off: nothing that was counted stays.
      if (kept?.week) {
        kept = kept.choice === undefined ? {} : { choice: kept.choice }
        void save()
      }
      return false
    }
    roll()
    return true
  }

  /** Whoever begins with it: how long ago is known from now on, and what is already to be told says so. */
  function newcomer() {
    if (!begins || !blank || !kept?.week || kept.began !== undefined) return
    kept.began = opened
    for (const notice of kept.due ?? []) notice.tenure = tenureOf(0)
  }

  /** Sends what there is, a while after the shelf is seen. */
  function soon() {
    if (waits || !shelf || !kept?.due?.length || !counts()) return
    waits = true
    after(AFTER, () => {
      waits = false
      void send()
    })
  }
  async function send() {
    if (!bridge || !kept || !counts()) return
    const mine = kept
    const week = weekOf(now())
    const due = (mine.due ?? []).filter((notice) => weeksBetween(notice.week, week) <= WEEKS)
    if (!due.length) return
    // In no order of its own: what was done first is not told.
    for (let i = due.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[due[i], due[j]] = [due[j], due[i]]
    }
    const before = mine.last
    Object.assign(mine, { due: [], last: due })
    await save() // before it leaves: closed meanwhile, it is not told twice
    if (kept !== mine || !counts()) return
    const how = await bridge.send(due).catch(() => 'sent')
    if (how !== 'away' || kept !== mine) return
    Object.assign(mine, { due: [...due, ...mine.due ?? []], last: before })
    await save()
  }

  return {
    /** Whether there is a way out at all: without one, there is no switch. */
    there: bridge !== null,
    on,
    /** Whether the person is to be asked: it starts off where they are, and they have not said. */
    asks: () => bridge !== null && kept !== null && !unknown && chosen() === undefined && startsOff(zone(), bridge.country),
    /** What was sent the last time. @returns {Notice[]} */
    last: () => kept?.last ?? [],

    /** As the page opens: reads what was kept. Nobody waits for it. */
    async begin() {
      if (!bridge) return
      const fell = mark.get()
      try {
        const had = await keep.get(KEY)
        blank = !had
        kept = { ...had ?? {}, ...said }
      } catch {
        kept = { ...said }
        unknown = true
      }
      if (said.choice !== undefined) void save()
      if (!start()) return
      newcomer()
      if (bridge.fell) wrong('page fell')
      else if (fell) wrong('no shelf')
      mark.set(!shelf && !left)
      await save()
      soon()
    },
    /** The first screen is there, with no collection yet: no shelf is waited for. */
    fresh() {
      this.leave()
      begins = true
      if (!counts()) return
      newcomer()
      void save()
    },
    /** @param {boolean} to */
    turn(to) {
      if (!bridge) return writing
      said = { choice: to }
      if (!to) bridge.stop()
      if (!kept) return writing
      kept = to ? { ...kept, ...said } : { ...said }
      if (start()) newcomer()
      const written = save()
      soon()
      return written
    },
    /** The shelf is seen. @param {number | null} ms since it was opened; null when nobody was looking */
    shelf(ms) {
      shelf = true
      mark.set(false)
      if (ms !== null) this.note('shelf-in', ms < 2000 ? '2 s' : ms < 5000 ? '5 s' : ms < 15000 ? '15 s' : 'more')
      soon()
    },
    /** Something was used, or went wrong. @param {string} name @param {string} value @param {string} [file] */
    note(name, value, file = undefined) {
      if (!kept?.week || !Object.hasOwn(LIST, name) || !LIST[name].includes(value)) return
      const fact = `${name}:${value}`
      const had = name !== 'error' && name !== 'first' && (kept.facts ?? []).some((f) => (ONCE.includes(name) ? f.startsWith(`${name}:`) : f === fact))
      const today = kept.week === weekOf(now()) && kept.days?.includes(dayOf(now()))
      if ((had && today) || !counts()) return
      let changed = roll()
      if (name === 'error') changed = wrong(value, file) || changed
      else if (name === 'first') {
        if (kept.began !== undefined && !kept.first) {
          const took = now() - kept.began
          kept.first = changed = true
          owe(kept.week, 'first', value)
          owe(kept.week, 'first-took', took < 5 * 60000 ? '5 min' : dayOf(kept.began) === dayOf(now()) ? 'same day' : 'later')
        }
      } else if (name !== 'first-took' && name !== 'used' && name !== 'days' && !kept.facts?.includes(fact)) {
        kept.facts = [...kept.facts ?? [], fact]
        changed = true
      }
      if (!changed) return
      void save()
      soon()
    },
    /** It is being closed. */
    leave() {
      left = true
      mark.set(false)
    }
  }
}
