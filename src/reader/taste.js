// What a person likes of the reader, seen and changed from outside it. It is kept with the rest of what the reader keeps,
// which can take seconds to answer: a change is joined to what was saved, and never written over what was not read yet.

/**
 * @template {object} T
 * @param {{ get: (name: string) => Promise<any>, put: (name: string, value: unknown) => Promise<void> }} keep
 * @param {string} name @param {T} usual what it is while nothing was saved @param {() => void} drawn it was read
 */
export function createTaste(keep, name, usual, drawn) {
  let now = usual
  /** Asked for before the saved ones were known. @type {Partial<T>} */
  let ahead = {}
  let known = false
  let reading = false
  const write = () => void keep.put(name, now).catch(() => {})
  /** Again each time it is looked at: the reader changes it too. */
  function read() {
    if (reading) return
    reading = true
    keep.get(name).then((kept) => {
      const waits = Object.keys(ahead).length > 0
      now = { ...usual, ...kept, ...ahead }
      ahead = {}
      known = true
      if (waits) write()
      drawn()
    }).catch(() => { known = false }).finally(() => { reading = false })
  }
  return {
    now: () => now, read,
    /** @param {Partial<T>} part */
    change(part) {
      now = { ...now, ...part }
      if (known && !reading) return write()
      ahead = { ...ahead, ...part }
      read()
    }
  }
}
