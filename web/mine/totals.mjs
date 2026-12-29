// Beside Caddy, and off unless COUNT=1: the page asks for each of these files anyway, and one is added to a word of the day.
// The page sends nothing for this. Nothing else of who asks is read or kept: no address, no browser, no language, no hour.
import { readFile, rename, writeFile } from 'node:fs/promises'

/** Where somebody comes from: the mark in the link of a post (`?de=x`), or the site that sent them. @type {[string, RegExp][]} */
const SOURCES = [['x', /^(x|t\.co|twitter\.com|x\.com)$/], ['reddit', /^(r|(.*\.)?reddit\.com)$/], ['hn', /^(hn|news\.ycombinator\.com)$/], ['github', /^github\.com$/], ['search', /^(.*\.)?(google|bing|duckduckgo|ecosia)\.[a-z.]+$/]]

/** @param {string} address @param {import('node:http').IncomingHttpHeaders} headers @returns {string | null} */
export function wordOf(address, headers) {
  if (headers.dnt === '1' || headers['sec-gpc'] === '1' || headers['sec-purpose']) return null
  const url = new URL(address, 'http://here')
  if (url.searchParams.has('no-count')) return null
  // A folder that is new here is read with this file; one that was here before opens without it.
  if (url.pathname === '/reading.js') return 'chose'
  if (url.pathname === '/app.html') return 'shelf'
  if (/^\/get\/(windows|android)$/.test(url.pathname)) return url.pathname.slice(1).replace('/', '-')
  if (url.pathname !== '/') return null
  const by = headers.referer && URL.canParse(headers.referer) ? new URL(headers.referer).hostname.replace(/^www\./, '') : ''
  const from = url.searchParams.get('de') ?? by
  return `arrived-${from ? SOURCES.find(([, is]) => is.test(from))?.[0] ?? 'other' : 'direct'}`
}
let last = Promise.resolve()
/** @param {string} file @param {string} word */
export function addTo(file, word) {
  const day = new Date().toISOString().slice(0, 10)
  const next = last.then(async () => {
    const all = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'))
    all[day] = { ...all[day], [word]: (all[day]?.[word] ?? 0) + 1 }
    await writeFile(`${file}.new`, JSON.stringify(all, null, 1))
    await rename(`${file}.new`, file)
  })
  last = next.catch(() => {})
  return next
}
