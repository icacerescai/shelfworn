// Updating from inside the program: it looks, downloads and installs, each only when it is told to. What goes on is one
// state, which the menu draws. It knows nothing of Electron: main.mjs gives it what it needs, and a test gives it another.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isNewer, NAMES, openList, Refused } from './update-list.mjs'

/**
 * @typedef {'away' | 'refused' | 'broken' | 'room' | 'launcher' | 'failed' | 'unfinished'} Trouble
 *   `away`: nobody answered; `refused`: the list is not of who publishes Shelfworn; `broken`: the file is not the one in the list; `launcher`: a portable whose own file is not known
 * @typedef {{ at: 'idle' | 'looking' | 'current' | 'installing' } | { at: 'found', version: string, size: number } | { at: 'downloading', version: string, got: number, size: number } | { at: 'ready', version: string } | { at: 'trouble', what: Trouble }} State
 * @typedef {{ list: string, files: string, keys: string[] }} Source `list`: where the list is; `files`: where the files are, with {version} and {name}
 */

const LONGEST = 1 << 16 // bytes of a list
const QUIET = 30000 // milliseconds without a byte before it is given up

/** @param {string} path */
async function sha256(path) {
  const hash = createHash('sha256')
  for await (const piece of createReadStream(path)) hash.update(piece)
  return hash.digest('hex')
}

/**
 * @param {{ source: Source, version: string, kind: 'setup' | 'portable', folder: string, launcher?: string | null, fetch: typeof globalThis.fetch,
 *   leave: (then: { file: string, args: string[] }) => void, say?: (state: State) => void, quiet?: number }} how
 *   `folder`: its own, for what is downloaded; `launcher`: the file of a portable; `leave`: closes the program, and opens that once nothing of it is left
 */
export function createUpdater({ source, version, kind, folder, launcher = null, fetch, leave, say = () => {}, quiet = QUIET }) {
  /** @type {State} */
  let state = { at: 'idle' }
  /** @type {{ version: string, size: number, sha256: string } | null} */
  let found = null
  const [file, part, mark] = [join(folder, NAMES[kind]), join(folder, `${NAMES[kind]}.part`), join(folder, 'going.json')]
  const set = (/** @type {State} */ next) => {
    state = next
    say(state)
    return state
  }
  /** @param {any} error @returns {Trouble} */
  const why = (error) => (error instanceof Refused ? 'refused' : error?.code === 'ENOSPC' ? 'room' : typeof error?.code === 'string' && /^E(ACCES|PERM|BUSY|ROFS)$/.test(error.code) ? 'failed' : 'away')
  /** Nothing else begins while something goes on. */
  const going = () => state.at === 'looking' || state.at === 'downloading' || state.at === 'installing'

  /** What is at an address, piece by piece, until it says nothing for too long. @param {string} url @param {(piece: Uint8Array) => Promise<void> | void} take */
  async function get(url, take) {
    const stop = new AbortController()
    let timer = setTimeout(() => stop.abort(), quiet)
    try {
      // No cookies, nothing of the person, and not even which version asks.
      const answer = await fetch(url, { headers: { 'user-agent': 'Shelfworn' }, credentials: 'omit', cache: 'no-store', signal: stop.signal })
      if (!answer.ok || !answer.body) throw new Error(`${answer.status}`)
      for await (const piece of /** @type {AsyncIterable<Uint8Array>} */ (/** @type {unknown} */ (answer.body))) {
        clearTimeout(timer)
        await take(piece)
        timer = setTimeout(() => stop.abort(), quiet)
      }
    } finally {
      clearTimeout(timer)
      stop.abort()
    }
  }

  return {
    state: () => state,

    /** How the last one ended, said once: to be called as the program opens. */
    async settle() {
      const was = await readFile(mark, 'utf8').then(JSON.parse, () => null)
      if (!was) return state
      await rm(folder, { recursive: true, force: true }).catch(() => {})
      if (was.to === version && launcher) await rm(`${launcher}.old`, { force: true }).catch(() => {})
      return was.to === version ? state : set({ at: 'trouble', what: 'unfinished' })
    },

    async look() {
      if (going()) return state
      set({ at: 'looking' })
      try {
        /** @type {Uint8Array[]} */
        const pieces = []
        let long = 0
        await get(source.list, (piece) => {
          if ((long += piece.length) > LONGEST) throw new Refused('too long')
          pieces.push(piece)
        })
        const list = openList(Buffer.concat(pieces).toString('utf8'), source.keys)
        const listed = list.files[kind]
        if (!listed || !isNewer(list.version, version)) return set({ at: 'current' })
        found = { version: list.version, size: listed.size, sha256: listed.sha256 }
        return set({ at: 'found', version: found.version, size: found.size })
      } catch (error) {
        return set({ at: 'trouble', what: why(error) })
      }
    },

    async download() {
      if (going() || !found) return state
      const { version: to, size, sha256: hash } = found
      set({ at: 'downloading', version: to, got: 0, size })
      try {
        await rm(folder, { recursive: true, force: true })
        await mkdir(folder, { recursive: true })
        const into = await open(part, 'wx')
        let got = 0
        try {
          let said = 0
          await get(source.files.replace('{version}', to).replace('{name}', NAMES[kind]), async (piece) => {
            // One that goes on for ever would fill the drive.
            if ((got += piece.length) > size) throw new Refused('longer than it is')
            await into.writeFile(piece)
            if (got - said < size / 100 && got < size) return
            said = got
            set({ at: 'downloading', version: to, got, size })
          })
          await into.sync()
        } finally {
          await into.close()
        }
        if (got !== size || (await sha256(part)) !== hash) throw new Refused('not the one in the list')
        await rename(part, file) // only one that is whole and right ever has a name that opens
        return set({ at: 'ready', version: to })
      } catch (error) {
        await rm(folder, { recursive: true, force: true }).catch(() => {})
        const what = why(error)
        return set({ at: 'trouble', what: what === 'refused' ? 'broken' : what })
      }
    },

    async install() {
      if (state.at !== 'ready' || !found) return state
      if (kind === 'portable' && !launcher) return set({ at: 'trouble', what: 'launcher' })
      set({ at: 'installing' })
      try {
        // Again: it may have waited here for days.
        if ((await stat(file)).size !== found.size || (await sha256(file)) !== found.sha256) throw new Refused('changed since')
        await writeFile(mark, JSON.stringify({ to: found.version }))
        if (kind === 'setup') leave({ file, args: ['--updated', '/S', '--force-run'] })
        else {
          const own = /** @type {string} */ (launcher)
          await rename(own, `${own}.old`)
          try { await rename(file, own) } catch (error) {
            await rename(`${own}.old`, own)
            throw error
          }
          leave({ file: own, args: [] })
        }
        return state
      } catch (error) {
        await rm(folder, { recursive: true, force: true }).catch(() => {})
        return set({ at: 'trouble', what: error instanceof Refused ? 'broken' : 'failed' })
      }
    }
  }
}
