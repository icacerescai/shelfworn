// A CBZ that the person picks, read in a worker by server/library/comics/. The page has no paths: this stands in for what
// those files take from node:fs/promises, over the picked files. Nothing is written, and nothing leaves the device.

/** @type {Map<string, File>} */
const files = new Map()
const gone = (/** @type {string} */ path) => Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })
const find = (/** @type {string} */ path) => {
  const file = files.get(path)
  if (!file) throw gone(path)
  return file
}
/** @param {File} file @returns {string} the path it is asked for by */
export function put(file) {
  const path = `/${file.name.replaceAll('/', '_')}`
  files.set(path, file)
  return path
}

export const stat = async (/** @type {string} */ path) => ({ size: find(path).size, isDirectory: () => false, isFile: () => true, ino: undefined })
export const realpath = async (/** @type {string} */ path) => path
export const readdir = async (/** @type {string} */ path) => {
  throw gone(path)
}
export const open = async (/** @type {string} */ path) => ({
  stat: () => stat(path),
  /** @param {Uint8Array} to @param {number} at @param {number} length @param {number} from */
  async read(to, at, length, from) {
    const bytes = new Uint8Array(await find(path).slice(from, from + length).arrayBuffer())
    to.set(bytes, at)
    return { bytesRead: bytes.length }
  },
  close: async () => {}
})
