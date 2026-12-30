// What `fetch` and `EventSource` are in src/ once it is inside the Android app: build.mjs puts these in their place.
import { ask } from './calls.js'

/** What the page answers itself, because only it can talk with the Android half. @type {Map<string, (body: any) => Promise<unknown>>} */
const here = new Map()
export const answerHere = (/** @type {string} */ path, /** @type {(body: any) => Promise<unknown>} */ how) => void here.set(path, how)

/** @param {RequestInfo | URL} what @param {RequestInit} [how] */
export async function fetch(what, how = {}) {
  if (typeof what !== 'string' || !what.startsWith('/api/')) return globalThis.fetch(what, how)
  const body = String(how.body ?? '')
  const own = here.get(what)
  if (own) return Response.json(await own(body ? JSON.parse(body) : {}))
  const reply = await ask(what, how.method ?? 'GET', body)
  return new Response(reply.body, { status: reply.status, headers: { 'content-type': reply.type ?? 'application/json', ...(reply.headers ?? {}) } })
}

// What reads the folders starts again with the page, and the screen of the collection has to know.
Object.assign(globalThis, { shelfworn: { .../** @type {any} */ (globalThis).shelfworn, inPage: true } })

/** The PC's server stops with its last window. Here there is none to stop. */
export class EventSource {}
