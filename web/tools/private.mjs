// What web/dist must not tell: this computer's name and its user's, folders, e-mail addresses, and addresses that
// only work inside a network. Every file is read, also the ones that are not text: pictures and music carry notes.
import { execFileSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { hostname, userInfo } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = fileURLToPath(new URL('../dist', import.meta.url))
const plain = (/** @type {string} */ text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** What git signs with here: nobody else needs it. @param {string} what */
const signs = (what) => {
  try {
    return execFileSync('git', ['config', what], { encoding: 'utf8', windowsHide: true }).trim()
  } catch {
    return ''
  }
}
const TEXT = new Set(['', '.html', '.js', '.css', '.svg', '.json', '.txt', '.webmanifest'])
/** In any file: names long enough not to be there by chance. */
const names = [hostname(), userInfo().username, signs('user.email')].filter((n) => n.length > 3).map((n) => new RegExp(plain(n), 'i'))
const ANYWHERE = [...names, /[A-Z]:[\\/]+Users\b/i, /file:\/\/\//]
/** In what is text. */
const WRITTEN = [
  /\b[A-Z]:(\\\\?|\/)[\w-]{2,}/,
  /\/(home|Users|mnt)\/\w+/,
  /[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
  /\b(127\.0\.0\.1|localhost|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)\b/,
  /[\w-]+\.(ts\.net|local|lan|internal)\b/
]
/** The app's own examples of how to write a folder. */
const EXAMPLES = /D:\\\\(Music|M\\xFAsica|Música|Comics|C\\xF3mics|Cómics)/g

/** @returns {Promise<{ found: string[], links: string[], files: number }>} */
export async function lookForPrivate() {
  const found = []
  const links = new Set()
  let files = 0
  for (const entry of await readdir(DIST, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || ['.br', '.gz'].includes(extname(entry.name))) continue
    files++
    const path = join(entry.parentPath, entry.name)
    const where = path.slice(DIST.length + 1)
    const bytes = await readFile(path)
    const isText = TEXT.has(extname(entry.name)) && !bytes.includes(0)
    const text = bytes.toString(isText ? 'utf8' : 'latin1').replace(EXAMPLES, '')
    for (const what of isText ? [...ANYWHERE, ...WRITTEN] : ANYWHERE) {
      const at = text.search(what)
      if (at >= 0) found.push(`${where}: ${JSON.stringify(text.slice(Math.max(0, at - 30), at + 60))}`)
    }
    if (isText) for (const [to] of text.matchAll(/https?:\/\/[^\s"'`<>()|\\]+/g)) links.add(`${to}  (${where.replace(/\.[A-Z0-9]{8}\./, '.')})`)
  }
  return { found, links: [...links].sort(), files }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { found, links, files } = await lookForPrivate()
  console.log(`${files} files\nlinks:\n  ${links.join('\n  ')}\nprivate:\n  ${found.join('\n  ') || 'nothing'}`)
  process.exit(found.length ? 1 : 0)
}
