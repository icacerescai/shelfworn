// The painters: they make the prints away from the page's own thread, several at a time.

/** @typedef {import('./kept.js').Kept} Kept */
/** @typedef {import('./glimpses.js').Glimpse} Glimpse */

/** Who draws the words of the spines, a few at a time: src/title-painter.js. @param {number} many workers, made once there is something to draw */
export function createTitlePainters(many) {
  /** @type {{ worker: Worker, jobs: Map<number, (drawn: any[]) => void> }[]} */
  const all = []
  let last = 0
  function another() {
    const one = { worker: new Worker('/src/title-painter.js', { type: 'module' }), jobs: new Map() }
    one.worker.addEventListener('message', ({ data }) => {
      one.jobs.get(data.job)?.(data.drawn)
      one.jobs.delete(data.job)
    })
    all.push(one)
  }
  return {
    /** Ready before the first is asked for: a worker and its letters take longer to come than what they draw. */
    ready() { while (all.length < many) another() },
    /** @param {import('./title-painter.js').Words[]} some @returns {Promise<(import('./painter.js').Pixels | null)[]>} */
    draw(some) {
      this.ready()
      return new Promise((resolve) => {
        const one = all.reduce((a, b) => (b.jobs.size < a.jobs.size ? b : a))
        one.jobs.set(++last, resolve)
        one.worker.postMessage({ job: last, some })
      })
    }
  }
}

/** @param {number} most painters at once @param {boolean} small whether to ask for covers already made small */
export function createPainters(most, small) {
  /** @type {{ worker: Worker, jobs: Map<number, (done: any) => void> }[]} */
  const all = []
  let last = 0
  function another() {
    const one = { worker: new Worker('/src/painter.js', { type: 'module' }), jobs: new Map() }
    one.worker.addEventListener('message', ({ data }) => {
      one.jobs.get(data.job)?.(data)
      if (!data.more) one.jobs.delete(data.job)
    })
    all.push(one)
  }
  // All from the start: a worker needs the page's own thread to begin, and that one is soon busy.
  while (all.length < most) another()
  const freest = () => all.reduce((a, b) => (b.jobs.size < a.jobs.size ? b : a))
  return {
    /** @param {import('./art.js').Album} album @param {object} how @param {(glimpse: Glimpse | null) => void} [glimpsed] given its glimpse, if that was asked for, after the rest @returns {Promise<any>} */
    order: (album, how, glimpsed) => new Promise((resolve) => {
      const one = freest()
      one.jobs.set(++last, (said) => (said.glimpse === undefined ? resolve(said) : glimpsed?.(said.glimpse)))
      one.worker.postMessage({ job: last, album, small, ...how })
    }),
    /** Gives each print kept from another day, as it is read. @param {(id: string, kept: Kept) => void} give @returns {Promise<void>} once there are no more */
    kept: (give) => new Promise((resolve) => {
      all[0].jobs.set(++last, ({ id, kept, more }) => (more ? give(id, kept) : resolve()))
      all[0].worker.postMessage({ job: last, kept: true })
    }),
    /** Whose glimpses are kept, once those of any other disc are gone. @param {string[]} ids @returns {Promise<string[]>} */
    glimpsesOf: (ids) => new Promise((resolve) => {
      all[0].jobs.set(++last, ({ ids }) => resolve(ids))
      all[0].worker.postMessage({ job: last, glimpsesOf: ids })
    }),
    /** Gives each glimpse kept that was made of that, as it is read. @param {{ id: string, of: string }[]} wanted @param {import('./skin.js').Skin} look @param {(id: string, glimpse: Glimpse) => void} give @returns {Promise<void>} once there are no more */
    glimpses: (wanted, look, give) => new Promise((resolve) => {
      const one = freest()
      one.jobs.set(++last, ({ id, glimpse, more }) => (more ? give(id, glimpse) : resolve()))
      one.worker.postMessage({ job: last, glimpses: wanted, look })
    }),
    /** Lets go of the prints kept of any other disc. @param {string[]} ids */
    keepOnly: (ids) => all[0].worker.postMessage({ only: ids })
  }
}
