// The part of node:path that server/library/ uses, for whole paths that begin with one slash. The test compares it with Node's own.

/** @param {string} path @param {RegExp} slash @param {string} sep */
function clean(path, slash, sep) {
  /** @type {string[]} */
  const out = []
  for (const part of path.split(slash)) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  const end = out.length && slash.test(path.slice(-1)) ? sep : ''
  return sep + out.join(sep) + end
}

/** @param {RegExp} slash @param {string} sep */
function make(slash, sep) {
  const normalize = (/** @type {string} */ path) => clean(path, slash, sep)
  const join = (/** @type {string[]} */ ...parts) => normalize(parts.filter(Boolean).join(sep))
  /** Where the last name begins, and where it ends. @param {string} path */
  const last = (path) => {
    let to = path.length
    while (to > 1 && slash.test(path[to - 1])) to--
    let from = to
    while (from > 0 && !slash.test(path[from - 1])) from--
    return { from, to }
  }
  const basename = (/** @type {string} */ path) => {
    const { from, to } = last(path)
    return path.slice(from, to)
  }
  const dirname = (/** @type {string} */ path) => {
    let { from } = last(path)
    if (!from) return '.'
    while (from > 1 && slash.test(path[from - 1])) from--
    return path.slice(0, from)
  }
  const extname = (/** @type {string} */ path) => {
    const name = basename(path)
    const dot = name.lastIndexOf('.')
    return dot > 0 && name !== '..' ? name.slice(dot) : ''
  }
  const resolve = (/** @type {string[]} */ ...parts) => normalize(parts.reduce((at, part) => (slash.test(part[0] ?? '') ? part : `${at}${sep}${part}`), sep)).replace(/(.)[\\/]$/, '$1')
  const isAbsolute = (/** @type {string} */ path) => slash.test(path[0] ?? '')
  const parse = (/** @type {string} */ path) => ({ root: isAbsolute(path) ? path[0] : '' })
  return { sep, normalize, join, basename, dirname, extname, resolve, isAbsolute, parse }
}

export const posix = make(/\//, '/')
const windows = make(/[\\/]/, '\\')
export const { normalize, join, basename, dirname, extname, resolve, isAbsolute, parse } = posix
export const win32 = {
  ...windows,
  /** A sheet can name its file with a place of another PC. @param {string} path */
  basename: (path) => windows.basename(path.replace(/^[a-z]:/i, '')),
  /** From one place to another, neither caring about capitals. @param {string} from @param {string} to */
  relative(from, to) {
    const [a, b] = [from, to].map((path) => windows.resolve(path).split('\\').filter(Boolean))
    let same = 0
    while (same < a.length && same < b.length && a[same].toLowerCase() === b[same].toLowerCase()) same++
    return [...a.slice(same).map(() => '..'), ...b.slice(same)].join('\\')
  }
}
