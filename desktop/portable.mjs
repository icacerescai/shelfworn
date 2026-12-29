// The portable: the program runs from Shelfworn-data\app\<version>, beside the one file the person opens, and
// everything it keeps goes in Shelfworn-data too. That place is all that tells it from an installed one.
import { readFile, stat } from 'node:fs/promises'
import { join, win32 } from 'node:path'
import { isIn, namedPath, pathKey } from '../server/library/model.mjs'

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

/** Where a portable was, and what its places are called in the ids: `home`, empty when it is not known; `era`: how many times it went somewhere else. @typedef {{ home: string, era?: number, names?: Record<string, string> }} Place */
/** What Shelfworn-data/drive.json says; `left`: by the first file of a pair, where it was when that pair could not follow it. The first ones said only a letter. @typedef {Partial<Place> & { drive?: string, left?: Record<string, string | Place> }} Mark */

const bare = (/** @type {string} */ path) => path.replace(/\\+$/, '')
const keyAt = (/** @type {string} */ path) => bare(pathKey(path))
const steps = (/** @type {string} */ path) => bare(win32.normalize(path)).split('\\')
/** The same path from another folder. Not by its length: accents can be written in two ways. @param {string} path @param {string} from @param {string} to */
function put(path, from, to) {
  const there = win32.join(`${bare(to)}\\`, ...steps(path).slice(steps(from).length))
  return there.length > 3 ? bare(there) : there
}
/** What the places of a portable are called. The rest of its drive has a name without the letter, another one each time it goes somewhere else: what is later put where it was is not what it had. @param {Place} place @returns {import('../server/library/model.mjs').Names} */
export function namesOf({ home, era = 0, names = {} }) {
  const drive = driveOf(home)
  return [...Object.entries(names).sort(([a], [b]) => b.length - a.length), ...(drive ? [/** @type {[string, string]} */ ([drive, `own${era || ''}:`])] : [])]
}

/** The folders, what is known of what is in them, and what each was given to. @type {string[][]} */
const PAIRS = [['settings.json', 'library.json'], ['comics.json', 'comics-index.json', 'comics-only.json']]
/** What is kept in a file; null where there is none, or it is damaged. One that an antivirus holds is tried again, and is an error if it goes on. @param {string} path @param {(path: string) => Promise<string>} read @param {number} [most] tries after the first @returns {Promise<any>} */
async function keptIn(path, read, most = 3) {
  for (let tries = 0; ; tries++) {
    try { return JSON.parse(await read(path)) } catch (error) {
      if (error instanceof SyntaxError || /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null
      if (tries >= most) throw error
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** tries))
    }
  }
}
/** Whether something is there. A network that does not answer is not waited for. @param {string} path */
const isThere = (path) => Promise.race([stat(path).then(() => true, () => false), new Promise((resolve) => setTimeout(resolve, 3000, false).unref())])
const texts = (/** @type {any} */ list) => /** @type {string[]} */ (Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [])

/**
 * Where each folder is now that the portable is somewhere else. One inside it goes with it, and one outside stays, but for the letter of its drive.
 * Not when what it had is still where it was and is not in the new place: only the program was moved.
 * @param {string[]} roots @param {string[]} chosen those of them that are chosen now @param {string[]} files what is known to be in them @param {string} from @param {string} to @param {(path: string) => Promise<unknown>} there
 */
async function follow(roots, chosen, files, from, to, there) {
  const [was, now] = [keyAt(from), keyAt(to)]
  const letter = driveOf(from) !== '' && driveOf(to) !== '' && was.slice(2) === now.slice(2)
  const holds = async (/** @type {string} */ root, /** @type {string} */ at) => {
    const known = files.filter((f) => isIn(pathKey(f), keyAt(root))).slice(0, 20)
    for (const file of known) if (await there(put(file, root, at))) return true
    return known.length === 0 && keyAt(at) !== now && Boolean(await there(at))
  }
  /** @type {{ from: string, to: string, inside: boolean }[]} */
  const ways = await Promise.all(roots.map(async (root) => {
    const key = keyAt(root)
    const inside = isIn(key, was)
    const next = inside ? put(root, from, to) : driveOf(from) && driveOf(root) === driveOf(from) && driveOf(to) ? put(root, driveOf(from), driveOf(to).toUpperCase()) : root
    // Inside where it is now too: it may have followed already, when this was cut short.
    const sure = inside ? !isIn(key, now) : letter
    const taken = chosen.some((other) => keyAt(other) === keyAt(next))
    const goes = !taken && (await holds(root, next) ? sure || !(await there(root)) : sure && !(await there(root)))
    return { from: root, to: goes ? next : root, inside }
  }))
  // Inside a folder that was chosen, the portable takes what it has with it too. One that is a copy has other discs.
  const around = ways.find((way) => !way.inside && isIn(was, keyAt(way.from)) && isIn(now, keyAt(way.to)))
  if (around && !letter && await holds(from, to) && !(await holds(from, from))) ways.push({ from, to, inside: true })
  return { ways, letter }
}
/** Where a path is now: with the deepest of the folders that it is in. @param {{ from: string, to: string }[]} ways @returns {(path: any) => any} */
const along = (ways) => (path) => {
  const [way] = typeof path !== 'string' ? [] : ways.filter(({ from }) => isIn(pathKey(path), keyAt(from))).sort((a, b) => keyAt(b.from).length - keyAt(a.from).length)
  return way && way.from !== way.to ? put(path, way.from, way.to) : path
}
/** @param {any} kept @param {(path: any) => any} path */
function moved(kept, path) {
  const { folders, files, only } = kept
  return {
    ...kept,
    ...(Array.isArray(folders) ? { folders: folders.map(path) } : {}),
    ...(only && typeof only === 'object' ? { only: Object.fromEntries(Object.entries(only).map(([p, kind]) => [path(p), kind])) } : {}),
    ...(Array.isArray(files) ? { files: files.map((f) => f && typeof f === 'object' ? { ...f, path: path(f.path), root: path(f.root) } : f) }
      : files && typeof files === 'object' ? { files: Object.fromEntries(Object.entries(files).map(([p, f]) => [path(p), f])) } : {})
  }
}

/**
 * A portable is opened from another place: a USB drive with another letter, a folder with another name, a copy on another PC. The
 * folders inside it are looked for where it is now, and all that was chosen keeps its ids. What could not be read or written is
 * left for the next time, with the place that is in it.
 * @param {string} data @param {string} home @param {(path: string, text: string) => Promise<void>} write @param {(path: string) => Promise<string>} [read] @param {(path: string) => Promise<unknown>} [there]
 * @returns {Promise<import('../server/library/model.mjs').Names>} what its places are called
 */
export async function followHome(data, home, write, read = (path) => readFile(path, 'utf8'), there = isThere) {
  const file = join(data, 'drive.json')
  /** @type {Mark | null | undefined} */
  const mark = await keptIn(file, read, 6).catch(() => undefined)
  if (mark === undefined) return namesOf({ home }) // nothing is taken for done: it is seen to the next time
  /** With only a letter, the rest is taken for the same. @param {string | Mark} said @returns {Place} */
  const placeOf = (said) => typeof said === 'string' ? { home: said && driveOf(home) ? said + home.slice(2) : '' } : said.home ? { home: said.home, era: said.era, names: said.names } : placeOf(said.drive ?? '')
  const was = placeOf(mark ?? '')
  const same = keyAt(was.home) === keyAt(home)
  const say = (/** @type {Place} */ place, /** @type {Record<string, string | Place>} */ left) => write(file, JSON.stringify({ drive: driveOf(home), ...place, ...(Object.keys(left).length ? { left } : {}) }))
  const behind = PAIRS.map((pair) => ({ pair, waits: mark?.left?.[pair[0]] ?? mark?.left?.[pair[1]] })).map(({ pair, waits }) => ({ pair, from: placeOf(waits ?? was), waits })).filter(({ from, waits }) => from.home && (waits || !same))
  if (!behind.length) {
    const place = { ...was, home }
    if (!mark?.home || mark.left) await say(place, {}).catch(console.error)
    return namesOf(place)
  }

  /** @type {Record<string, string | Place>} */
  const left = {}
  /** @type {[string, any][]} */
  const next = []
  /** By place, what it is called: what had a name, what stays and what goes. @type {Record<string, string>[]} */
  const [had, stay, go] = [{}, {}, {}]
  /** @type {{ from: string, to: string, inside: boolean, was: string }[]} */
  const own = []
  let elsewhere = false
  /** @type {Set<string>} */
  const chosen = new Set()
  for (const { pair, from } of behind) {
    left[pair[0]] = from
    /** @type {any[]} */
    let kept
    try { kept = await Promise.all(pair.map((name) => keptIn(join(data, name), read))) } catch { continue }
    const files = kept[1]?.files
    const records = Array.isArray(files) ? files.filter((f) => f && typeof f === 'object') : []
    const roots = [...new Map(texts([...texts(kept[0]?.folders), ...records.map((f) => f.root)]).map((p) => [keyAt(p), p])).values()]
    for (const root of roots) chosen.add(keyAt(root))
    const { ways, letter } = await follow(roots, texts(kept[0]?.folders), Array.isArray(files) ? texts(records.map((f) => f.path)) : Object.keys(files ?? {}), from.home, home, there)
    const nameWas = (/** @type {string} */ path) => bare(namedPath(path, namesOf(from)))
    for (const way of ways) (way.from === way.to ? stay : go)[keyAt(way.to)] = nameWas(way.from)
    for (const [at, name] of Object.entries(from.names ?? {})) had[keyAt(along(ways)(at))] = name
    own.push(...ways.filter(({ inside }) => inside).map((way) => ({ ...way, was: nameWas(from.home) })))
    elsewhere ||= !letter || ways.some((way) => way.from === way.to && driveOf(way.from) === driveOf(from.home))
    pair.forEach((name, i) => { if (kept[i]) next.push([name, moved(kept[i], along(ways))]) })
    if (!next.some(([name]) => pair.includes(name))) delete left[pair[0]]
  }
  const era = (was.era ?? 0) + (elsewhere && !same ? 1 : 0)
  // The whole of it has the name it had, so that a folder taken out and chosen again is still the same one.
  if (own.length && own.every((way) => way.from !== way.to)) go[keyAt(home)] = own[0].was
  // And where it was, if that is in a folder that was chosen, may have others some day.
  for (const { from } of own) if (keyAt(from) === keyAt(was.home) && !chosen.has(keyAt(from))) stay[keyAt(from)] = `own${era || ''}:${keyAt(from)}`
  /** @type {Place} */
  const place = { home, ...(era ? { era } : {}), names: { ...had, ...stay, ...(same ? was.names : {}), ...go } }
  // Said before it is done: once a folder has followed, nothing else tells what it was called.
  try { await say(place, left) } catch (error) {
    console.error(error)
    return namesOf(was)
  }
  // What is known goes before the folders: if there is no room for it, neither has followed.
  for (const pair of PAIRS) {
    const both = next.filter(([name]) => pair.includes(name)).reverse()
    try {
      for (const [name, kept] of both) await write(join(data, name), JSON.stringify(kept))
      if (both.length) delete left[pair[0]]
    } catch { /* the next time */ }
  }
  await say(place, left).catch(console.error)
  return namesOf(place)
}
