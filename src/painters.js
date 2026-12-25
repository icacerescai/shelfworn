// The painters: they make the prints away from the page's own thread, several at a time.

/** @typedef {import('./kept.js').Kept} Kept */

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
  return {
    /** @param {import('./art.js').Album} album @param {object} how @returns {Promise<any>} */
    order: (album, how) => new Promise((resolve) => {
      const one = all.reduce((a, b) => (b.jobs.size < a.jobs.size ? b : a))
      one.jobs.set(++last, resolve)
      one.worker.postMessage({ job: last, album, small, ...how })
    }),
    /** Gives each print kept from another day, as it is read. @param {(id: string, kept: Kept) => void} give @returns {Promise<void>} once there are no more */
    kept: (give) => new Promise((resolve) => {
      all[0].jobs.set(++last, ({ id, kept, more }) => (more ? give(id, kept) : resolve()))
      all[0].worker.postMessage({ job: last, kept: true })
    }),
    /** Lets go of the prints kept of any other disc. @param {string[]} ids */
    keepOnly: (ids) => all[0].worker.postMessage({ only: ids })
  }
}
