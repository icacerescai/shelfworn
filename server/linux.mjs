// Where things are in a Linux home: the folders of the XDG rules, the person's own ones by the names they have in their
// language, and the disks that are plugged in. Nothing here is asked of any other system.
import { readdir, readFile } from 'node:fs/promises'
import { basename, isAbsolute, join, normalize } from 'node:path'

/** @typedef {Record<string, string | undefined>} Env */
const PLACES = { data: ['XDG_DATA_HOME', '.local/share'], cache: ['XDG_CACHE_HOME', '.cache'], config: ['XDG_CONFIG_HOME', '.config'] }
/** One that is not a whole path counts for nothing, as the rules say. @param {keyof typeof PLACES} what @param {Env} [env] */
export function xdg(what, env = process.env) {
  const [name, usual] = PLACES[what]
  const said = env[name]
  return said && isAbsolute(said) ? said : join(env.HOME || '.', usual)
}

/** The person's folder for something, as `~/Música`; null when there is none, or it is the whole home. @param {'MUSIC' | 'DOCUMENTS'} what @param {Env} [env] */
export async function ownFolder(what, env = process.env) {
  const home = env.HOME || '/'
  const text = await readFile(join(xdg('config', env), 'user-dirs.dirs'), 'utf8').catch(() => '')
  const said = new RegExp(`^\\s*XDG_${what}_DIR="(.*)"\\s*$`, 'm').exec(text)?.[1].replace(/^\$HOME(?=\/|$)/, home).replace(/\\(.)/g, '$1')
  const path = normalize(said || join(home, what === 'MUSIC' ? 'Music' : 'Documents')).replace(/(?<=.)\/+$/, '')
  return path === normalize(home).replace(/(?<=.)\/+$/, '') || !isAbsolute(path) ? null : path
}

/** What is inside a folder that can be looked into. @param {string} path */
const foldersIn = async (path) => (await readdir(path, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => join(path, e.name))
/** The disks that are plugged in, where each desktop puts them. @param {Env} [env] */
export async function disks(env = process.env) {
  const who = env.USER || basename(env.HOME || '')
  return (await Promise.all([...(who ? [`/media/${who}`, `/run/media/${who}`] : []), '/mnt'].map(foldersIn))).flat()
}

/** Folders that may have music: the person's own, and those named like one at home or on a disk. @param {RegExp} musical @param {Env} [env] */
export async function musicFolders(musical, env = process.env) {
  const own = await ownFolder('MUSIC', env)
  const near = (await Promise.all([env.HOME || '/', ...(await disks(env))].map(foldersIn))).flat()
  const there = own && (await readdir(own).then(() => true, () => false))
  return [...(own && there ? [own] : []), ...near.filter((path) => path !== own && musical.test(basename(path).normalize('NFC')))]
}

/** Which Linux it is, as it calls itself: “Debian GNU/Linux 13 (trixie)”. */
export const distribution = async () => /^PRETTY_NAME="?([^"\n]*)/m.exec(await readFile('/etc/os-release', 'utf8').catch(() => ''))?.[1].replaceAll('/', ' ') || 'Linux'

/** Where to begin to look for a folder, as the drives are on Windows. @param {Env} [env] */
export async function startingPlaces(env = process.env) {
  const own = (await Promise.all([ownFolder('MUSIC', env), ownFolder('DOCUMENTS', env)])).filter((path) => path !== null)
  const there = await Promise.all(own.map((path) => readdir(path).then(() => true, () => false)))
  return [...new Set([...(env.HOME ? [env.HOME] : []), ...own.filter((_, i) => there[i]), ...(await disks(env)), '/'])]
}
