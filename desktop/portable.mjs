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

/**
 * A USB drive gets another letter on another PC: the folders chosen on it are looked for where it is now.
 * @param {string} data @param {string} home @param {(path: string, text: string) => Promise<void>} write
 */
export async function followDrive(data, home, write) {
  const now = driveOf(home)
  const mark = join(data, 'drive.json')
  const read = async (/** @type {string} */ path) => { try { return JSON.parse(await readFile(path, 'utf8')) } catch { return null } }
  const was = (await read(mark))?.drive
  if (was === now) return false
  const follow = typeof was === 'string' && was !== '' && now !== ''
  if (follow) {
    for (const name of ['settings.json', 'library.json', 'comics.json', 'comics-index.json']) {
      const kept = await read(join(data, name))
      if (kept) await write(join(data, name), JSON.stringify(moved(kept, was, now)))
    }
  }
  // The last of all: if it is cut short, it is done again, and what was already moved has nothing left to move.
  await write(mark, JSON.stringify({ drive: now }))
  return follow
}
