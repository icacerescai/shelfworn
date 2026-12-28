// The portable: the program runs from Shelfworn-data\app\<version>, beside the one file the person opens, and
// everything it keeps goes in Shelfworn-data too. That place is all that tells it from an installed one.
import { readFile } from 'node:fs/promises'
import { join, win32 } from 'node:path'

/** Its own, so that an installed one open at the same time keeps the address its page remembers things by. */
export const PORTABLE_PORTS = [...Array.from({ length: 10 }, (_, i) => 47820 + i), 0]

/**
 * Where a portable is; null for an installed one.
 * @param {string} program the .exe that runs @param {NodeJS.ProcessEnv} env
 * @returns {{ home: string, data: string, launcher: string | null } | null} `launcher`: the file the person opened, unknown when they opened the program inside
 */
export function portableAt(program, env) {
  const parts = win32.normalize(program).split('\\')
  const [folder, app] = parts.slice(-4, -2)
  if (folder?.toLowerCase() !== 'shelfworn-data' || app?.toLowerCase() !== 'app' || parts.length < 5) return null
  const home = win32.join(parts.slice(0, -4).join('\\'), '\\')
  // A portable of another folder may have opened this one, and what it was told is not for this one.
  const said = env.SHELFWORN_LAUNCHER
  const mine = said && win32.isAbsolute(said) && win32.join(win32.dirname(said), '\\').toLowerCase() === home.toLowerCase()
  return { home, data: win32.join(home, 'Shelfworn-data'), launcher: mine ? said : null }
}

/** The drive of a path, as `e:`; empty for one of the network. @param {string} path */
export const driveOf = (path) => /^[a-z]:/i.exec(path)?.[0].toLowerCase() ?? ''

/** What was kept, with the paths of one drive in another: only where a path is kept. @param {any} kept @param {string} from @param {string} to */
export function moved(kept, from, to) {
  const path = (/** @type {any} */ p) => typeof p === 'string' && driveOf(p) === from ? to.toUpperCase() + p.slice(2) : p
  if (!kept || typeof kept !== 'object') return kept
  const { folders, files } = kept
  return {
    ...kept,
    ...(Array.isArray(folders) ? { folders: folders.map(path) } : {}),
    ...(Array.isArray(files) ? { files: files.map((f) => f && typeof f === 'object' ? { ...f, path: path(f.path), root: path(f.root) } : f) }
      : files && typeof files === 'object' ? { files: Object.fromEntries(Object.entries(files).map(([p, f]) => [path(p), f])) } : {})
  }
}

const FOLLOW = ['settings.json', 'library.json', 'comics.json', 'comics-index.json']
/** What is kept in a file; null where there is none, or it is damaged. One that an antivirus holds is tried again, and is an error if it goes on. @param {string} path @param {(path: string) => Promise<string>} read @returns {Promise<any>} */
async function keptIn(path, read) {
  for (let tries = 0; ; tries++) {
    try { return JSON.parse(await read(path)) } catch (error) {
      if (error instanceof SyntaxError || /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null
      if (tries > 2) throw error
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** tries))
    }
  }
}

/**
 * A USB drive gets another letter on another PC: the folders chosen on it are looked for where it is now. One of the files that
 * could not be read or written is left for the next time, with the letter that is in it.
 * @param {string} data @param {string} home @param {(path: string, text: string) => Promise<void>} write @param {(path: string) => Promise<string>} [read]
 * @returns {Promise<boolean>} whether there was anything to follow
 */
export async function followDrive(data, home, write, read = (path) => readFile(path, 'utf8')) {
  const now = driveOf(home)
  const mark = join(data, 'drive.json')
  /** @type {{ drive?: string, left?: Record<string, string> } | null | undefined} `left`: the letter that is still in a file */
  const was = await keptIn(mark, read).catch(() => undefined)
  if (!now || was === undefined) return false // nothing is taken for done: it is seen to the next time
  /** @type {Record<string, string>} */
  const left = {}
  let follow = false
  for (const name of FOLLOW) {
    const from = was?.left?.[name] ?? was?.drive
    if (!from || from === now) continue
    follow = true
    try {
      const kept = await keptIn(join(data, name), read)
      if (kept) await write(join(data, name), JSON.stringify(moved(kept, from, now)))
    } catch { left[name] = from }
  }
  if (!follow && was?.drive === now) return false
  // The last of all: if it is cut short, it is done again, and what was already moved has nothing left to move.
  await write(mark, JSON.stringify({ drive: now, ...(Object.keys(left).length ? { left } : {}) }))
  return follow
}
