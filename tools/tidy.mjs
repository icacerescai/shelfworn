// What a test does to its own folders, around a library that may still be writing there, and a Windows that may
// still be holding a file.
import { rename, rm } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'

/**
 * Removes a test's folder once what the test started in it has ended. `t.after` hooks run in the order they were
 * given, so a removal given on its own would run with the lookups still saving there.
 * @param {import('node:test').TestContext} t @param {string} dir
 */
export function tidy(t, dir) {
  /** @type {(() => Promise<void>)[]} */
  const stops = []
  t.after(async () => {
    await Promise.all(stops.map((stop) => stop()))
    await rm(dir, { recursive: true, force: true })
  })
  return (/** @type {() => Promise<void>} */ stop) => (stops.push(stop), stop)
}

/**
 * Renames, as soon as Windows lets go: it refuses to move a folder while anything, an antivirus too, has a file in it
 * open, which for one just written is now and then some milliseconds.
 * @param {string} from @param {string} to
 */
export async function moved(from, to) {
  for (let tries = 0; ; tries++) {
    try {
      return await rename(from, to)
    } catch (error) {
      if (tries >= 100 || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error
      await wait(20)
    }
  }
}
