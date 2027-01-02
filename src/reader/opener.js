// Opens pictures with decode.js, one at a time. A browser keeps the file of every picture that a worker was given until that
// worker's own memory is tidied, which for one that does nothing else may be never: a volume of 600 MB read to its end would
// all be there. So after so many bytes the worker is let go of, with all it was given, and another one takes its place.

/** @typedef {import('./decode.js').Job} Job */
/** @typedef {import('./decode.js').Done} Done */

/** @param {() => Worker} another a worker of decode.js @param {number} [most] bytes that one is given */
export function createOpener(another, most = 24e6) {
  /** @type {Worker | null} */
  let worker = null
  let [given, last, ended] = [0, 0, false]
  /** @type {((done: Done) => void) | null} */
  let answer = null
  /** @type {((done: Done) => void) | undefined} */
  let early
  /** @type {Promise<unknown>} */
  let before = Promise.resolve()
  const nothing = (/** @type {string} */ error) => ({ job: last, error, width: 0, height: 0 })
  function letGo() {
    worker?.terminate()
    worker = null
    given = 0
  }
  function start() {
    const own = another()
    own.onmessage = ({ data }) => (data.more ? early : answer)?.(data)
    own.onerror = () => {
      if (worker === own) letGo()
      answer?.(nothing('worker'))
    }
    return own
  }
  return {
    /** What is wrong with it is said, and not thrown. @param {Omit<Job, 'job'>} what its `data` is given away @param {(done: Done) => void} [first] given what is there before the rest; without it that comes with the rest @returns {Promise<Done>} */
    open(what, first) {
      const mine = before.then(() => new Promise((/** @type {(done: Done) => void} */ done) => {
        if (ended) return done(nothing('ended'))
        let soon = {}
        answer = (all) => done({ ...soon, ...all })
        early = first ?? ((part) => { soon = { small: part.small } })
        worker ??= start()
        given += what.data instanceof Blob ? what.data.size : what.data.byteLength
        worker.postMessage({ job: ++last, ...what }, what.data instanceof Blob ? [] : [what.data])
      })).then((done) => {
        answer = null
        if (given >= most) letGo()
        return done
      })
      before = mine.catch(() => {})
      return mine
    },
    end() {
      ended = true
      letGo()
      answer?.(nothing('ended'))
    }
  }
}
