// Updating from inside the program: it looks, once a day at most, and downloads and installs when the person says so. What
// goes on is one state, which the page draws. It knows nothing of Electron: main.mjs gives it what it needs, and a test
// gives it another. Updates.kt does the same on a phone.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { saveBytes } from '../server/library/library.mjs'
import { isNewer, NAMES, openList, Refused } from './update-list.mjs'

/**
 * @typedef {'away' | 'refused' | 'older' | 'broken' | 'room' | 'launcher' | 'failed' | 'unfinished'} Trouble
 *   `away`: nobody answered; `refused`: the list is not of who publishes Shelfworn; `older`: it is, and one of a later version was already seen; `broken`: the file is not the one in the list; `launcher`: a portable whose own file is not known
 * @typedef {{ at: 'idle' | 'looking' | 'current' | 'installing' } | { at: 'found', version: string, size: number, ask: boolean } | { at: 'downloading', version: string, got: number, size: number } | { at: 'ready', version: string, ask: boolean } | { at: 'trouble', what: Trouble }} State
 *   `ask`: the person is to be asked, and has not said no to that version
 * @typedef {State & { daily: boolean }} Told `daily`: it looks by itself once a day
 * @typedef {{ day?: string, skipped?: string, off?: boolean, seen?: string }} Kept the last day it looked, the version that was not wanted, whether it is not to look by itself, and the list of the highest version it has seen: as it came, so that a damaged one is not of our key and counts for nothing
 * @typedef {{ list: string, files: string, keys: string[] }} Source `list`: where the list is; `files`: where the files are, with {version} and {name}
 */

const LONGEST = 1 << 16 // bytes of a list
/** A list of ours, and of a version before one that was already seen: an old copy, or somebody who hides the new one. */
class Older extends Refused {}

const QUIET = 30000 // milliseconds without a byte before it is given up
/** The person's own day. */
const thisDay = () => { const now = new Date(); return [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-') }

/** Whole or not at all, and on the drive itself before it has its name: the power can go the moment after. @param {string} path @param {string} text */
const keepText = (path, text) => saveBytes(path, Buffer.from(text), { write: (to, bytes) => writeFile(to, bytes, { flush: true }) })

/** @param {string} path */
async function sha256(path) {
  const hash = createHash('sha256')
  for await (const piece of createReadStream(path)) hash.update(piece)
  return hash.digest('hex')
}

/**
 * @param {{ source: Source, version: string, kind: 'setup' | 'portable', folder: string, launcher?: string | null, fetch: typeof globalThis.fetch,
 *   leave: (then: { file: string, args: string[] }) => void, say?: (told: Told) => void, quiet?: number, today?: () => string, read?: (path: string) => Promise<string> }} how
 *   `folder`: its own, for what is downloaded, with what is kept from one day to the next beside it; `launcher`: the file of a portable; `leave`: closes the program, and opens that once nothing of it is left
 */
export function createUpdater({ source, version, kind, folder, launcher = null, fetch, leave, say = () => {}, quiet = QUIET, today = thisDay, read = (path) => readFile(path, 'utf8') }) {
  /** @type {State} */
  let state = { at: 'idle' }
  /** `list`: as it came, signed. @type {{ version: string, size: number, sha256: string, list: string } | null} */
  let found = null
  /** @type {Kept} */
  let kept = {}
  const [file, part, mark, waiting, book] = [join(folder, NAMES[kind]), join(folder, `${NAMES[kind]}.part`), join(folder, 'going.json'), join(folder, 'list.json'), `${folder}.json`]
  const told = () => ({ ...state, daily: !kept.off })
  const set = (/** @type {State} */ next) => {
    state = next
    say(told())
    return told()
  }
  let recalled = false
  /** What was kept from other days. An antivirus can hold it for a moment; one that cannot be read at all is never taken for one that is not there. */
  const recall = async () => {
    for (let tries = 0; !recalled; tries++) {
      try {
        const was = JSON.parse(await read(book))
        if (was && typeof was === 'object') kept = { ...was, ...kept }
      } catch (error) {
        if (!(error instanceof SyntaxError) && /** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') {
          if (tries > 2) throw error
          await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** tries))
          continue
        }
      }
      recalled = true
    }
  }
  /** @type {Promise<unknown>} */
  let writing = Promise.resolve()
  /** Whole or not at all: one cut short would forget that it is not to look. @param {Kept} more */
  const keep = (more) => {
    kept = { ...kept, ...more }
    const written = recall().then(() => keepText(book, JSON.stringify(kept)))
    writing = Promise.allSettled([writing, written])
    return written
  }
  const clean = () => rm(folder, { recursive: true, force: true })
  /** @param {any} error @returns {Trouble} */
  const why = (error) => (error instanceof Older ? 'older' : error instanceof Refused ? 'refused' : error?.code === 'ENOSPC' ? 'room' : typeof error?.code === 'string' && /^E(ACCES|PERM|BUSY|ROFS)$/.test(error.code) ? 'failed' : 'away')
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

  /** The highest version there is known to be; null when none is, or what is kept of it is damaged. */
  const highest = () => { try { return kept.seen ? openList(kept.seen, source.keys).version : null } catch { return null } }
  /** What a list has for this one, once it is known to be ours; null when it is nothing newer. @param {string} text */
  function newer(text) {
    const list = openList(text, source.keys)
    const last = highest()
    if (last && isNewer(last, version) && isNewer(last, list.version)) throw new Older('a later one was seen')
    const listed = list.files[kind]
    return listed && isNewer(list.version, version) ? { version: list.version, size: listed.size, sha256: listed.sha256, list: text } : null
  }

  /** @param {boolean} byItself nobody asked: it says nothing unless there is something to say */
  async function look(byItself) {
    if (going() || state.at === 'ready') return told()
    if (!byItself) set({ at: 'looking' })
    try {
      /** @type {Uint8Array[]} */
      const pieces = []
      let long = 0
      await get(source.list, (piece) => {
        if ((long += piece.length) > LONGEST) throw new Refused('too long')
        pieces.push(piece)
      })
      // Somebody pressed meanwhile: theirs goes on.
      if (byItself && (going() || told().at === 'ready')) return told()
      const text = Buffer.concat(pieces).toString('utf8')
      const next = newer(text)
      const last = highest()
      if (!last || isNewer(openList(text, source.keys).version, last)) await keep({ seen: text }).catch(() => {})
      found = next
      if (!found) return byItself ? told() : set({ at: 'current' })
      return set({ at: 'found', version: found.version, size: found.size, ask: !byItself || found.version !== kept.skipped })
    } catch (error) {
      return byItself ? told() : set({ at: 'trouble', what: why(error) })
    }
  }

  return {
    state: told,

    /** Once what the person answered is on the drive: whoever closes the program waits for it. */
    written: () => writing,

    /** What was kept, and how the last one ended, said once: to be called as the program opens. It asks nobody anything. */
    async settle() {
      await recall().catch(() => {})
      const last = await readFile(mark, 'utf8').catch(() => null)
      if (last !== null) {
        await clean().catch(() => {})
        let to = null
        try { to = JSON.parse(last)?.to } catch { /* damaged: something was being put in place, and it is not known what */ }
        return to === version ? told() : set({ at: 'trouble', what: 'unfinished' })
      }
      // It was wanted and downloaded, and the program was closed before there was a moment for it.
      const text = await readFile(waiting, 'utf8').catch(() => null)
      try { found = text === null ? null : newer(text) } catch { found = null }
      if (found && (await stat(file).catch(() => null))?.size === found.size) return set({ at: 'ready', version: found.version, ask: true })
      found = null
      await clean().catch(() => {})
      return told()
    },

    look: async () => {
      await keep({ day: today() }).catch(() => {})
      return look(false)
    },

    /** The first time of the day, and no other. Where that cannot be written down it does not look: it would each time. */
    async daily() {
      const day = today()
      try {
        await recall()
        if (kept.off || kept.day === day) return told()
        await keep({ day })
      } catch { return told() }
      return look(true)
    },

    /** @param {boolean} on whether it looks by itself */
    async turn(on) {
      await keep({ off: !on }).catch(() => {})
      return set(state)
    },

    /** Not that version: it is not asked about again. */
    async skip() {
      if (!found || (state.at !== 'found' && state.at !== 'ready')) return told()
      await keep({ skipped: found.version }).catch(() => {})
      if (state.at === 'ready') await clean().catch(() => {})
      return set({ at: 'found', version: found.version, size: found.size, ask: false })
    },

    async download() {
      if (going() || !found || state.at === 'ready') return told()
      const { version: to, size, sha256: hash, list } = found
      set({ at: 'downloading', version: to, got: 0, size })
      try {
        await clean()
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
        await keepText(waiting, list)
        await rename(part, file) // only one that is whole and right ever has a name that opens
        return set({ at: 'ready', version: to, ask: false })
      } catch (error) {
        await clean().catch(() => {})
        const what = why(error)
        return set({ at: 'trouble', what: what === 'refused' ? 'broken' : what })
      }
    },

    async install() {
      if (state.at !== 'ready' || !found) return told()
      if (kind === 'portable' && !launcher) return set({ at: 'trouble', what: 'launcher' })
      set({ at: 'installing' })
      try {
        // Again: it may have waited here for days. Between this and its opening it can still be changed, and that is left so: only
        // what runs as the person can write here, and it can change Shelfworn itself. To hold the file meanwhile takes native code.
        if ((await stat(file)).size !== found.size || (await sha256(file)) !== found.sha256) throw new Refused('changed since')
        await keepText(mark, JSON.stringify({ to: found.version }))
        if (kind === 'setup') leave({ file, args: ['--updated', '/S', '--force-run'] })
        else {
          const own = /** @type {string} */ (launcher)
          // In one step, over the one before: there is never a moment with nothing under the name the person opens.
          await rename(file, own)
          leave({ file: own, args: [] })
        }
        return told()
      } catch (error) {
        await clean().catch(() => {})
        return set({ at: 'trouble', what: error instanceof Refused ? 'broken' : 'failed' })
      }
    }
  }
}
