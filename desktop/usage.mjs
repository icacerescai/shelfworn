// The one way out for what src/usage.js has to tell, on Windows. It knows nothing of Electron: main.mjs gives it what it needs.
// Usage.kt does the same on a phone. Where it goes is in package.json: null is nowhere, and then the page is
// not even told that there is a way.
import { clean } from '../src/usage-list.js'

/** @typedef {{ address: string, site: string }} Where */

/** Milliseconds until it is left alone, whatever came of it. */
const LONGEST = 5000
/** What a connection that was never made says, here and in Chromium: only then did nothing leave. */
const NEVER = /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|CONNECTION_REFUSED|PROXY_CONNECTION_FAILED|NETWORK_ACCESS_DENIED)|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/

/** Where it goes. The tools can point it at a server of their own, and only on this same PC. @param {Where | null | undefined} where @param {Record<string, string | undefined>} env @returns {Where | null} */
export function doorFor(where, env) {
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}\/$/.test(env.SHELFWORN_USAGE ?? '')) return { address: /** @type {string} */ (env.SHELFWORN_USAGE), site: 'made-up' }
  return where ?? null
}

/** What the page is told of where it runs, all of it from the list. @param {{ portable: boolean, version: string, release: string, country: string, fell: boolean }} of `release`: as Windows numbers itself, `10.0.22631` */
export const about = ({ portable, version, release, country, fell }) => ({ app: portable ? 'portable' : 'installed', version, system: Number(release.split('.')[2]) >= 22000 ? 'Windows 11' : 'Windows 10', country, fell })

/** @param {{ where: Where | null, fetch: typeof globalThis.fetch, longest?: number }} how */
export function createSender({ where, fetch, longest = LONGEST }) {
  /** @type {AbortController | null} */
  let going = null
  return {
    /** @param {unknown} notices @returns {Promise<'sent' | 'away'>} `sent` also when it is not known: it is never told twice */
    async send(notices) {
      if (!where) return 'away'
      // Looked at again: whatever the page says, nothing else gets out.
      const all = Array.isArray(notices) ? notices.slice(0, 200).flatMap((said) => clean(said) ?? []) : []
      if (!all.length) return 'sent'
      const body = JSON.stringify(all.map(({ name, week, ...data }) => ({ type: 'event', payload: { website: where.site, hostname: 'app', url: '/', name, timestamp: Date.parse(week) / 1000, data } })))
      const mine = going = new AbortController()
      const timer = setTimeout(() => mine.abort(), longest)
      try {
        // Chromium would say its name, its version and the language of the PC, which can have its country in it.
        const answer = await fetch(where.address, { method: 'POST', body, headers: { 'content-type': 'application/json', 'user-agent': 'Shelfworn', 'accept-language': '*' }, credentials: 'omit', cache: 'no-store', redirect: 'error', signal: mine.signal })
        await answer.body?.cancel()
        return 'sent'
      } catch (error) {
        const { message, cause } = /** @type {Error & { cause?: { code?: string } }} */ (error)
        return NEVER.test(`${message} ${cause?.code}`) ? 'away' : 'sent'
      } finally {
        clearTimeout(timer)
        if (going === mine) going = null
      }
    },
    stop: () => going?.abort()
  }
}
