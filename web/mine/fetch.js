// What `fetch` is in the app's page once it is here: the library's worker answers what the PC's server does.
import { ask } from '../../android/web/calls.js'
import { fetch as toLibrary } from '../../android/web/fetch.js'
export { EventSource } from '../../android/web/fetch.js'

/** @param {RequestInfo | URL} what @param {RequestInit} [how] */
export async function fetch(what, how) {
  if (typeof what !== 'string' || !what.startsWith('/api/audio/')) return toLibrary(what, how)
  const [, from, to] = /bytes=(\d+)-(\d+)/.exec(String(new Headers(how?.headers).get('range'))) ?? [0, 0, (1 << 17) - 1]
  const { status, body, headers } = await ask(`${what}?from=${from}&length=${Number(to) - Number(from) + 1}`, 'GET', '')
  return new Response(body, { status, headers })
}
