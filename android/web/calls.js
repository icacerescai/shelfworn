// The way to the library from the page and from its painter, and the library's own end of it. On the PC there is
// a server at the other side of /api/; here a worker is, and all of them hear the same channel.

/**
 * @typedef {{ ask: string, url: string, method: string, body: string }} Call `ask`: a name for it, to know its answer by
 * @typedef {{ answer: string, status: number, body: Uint8Array<ArrayBuffer> | string, type?: string, headers?: Record<string, string> }} Reply `type`: of what the bytes are
 * @typedef {{ ready: true }} Ready the library has just come: whatever was asked before that is asked again
 */
const channel = new BroadcastChannel('api')
const me = Math.random().toString(36).slice(2)
/** Where whoever asked hears its answers. Nobody else does: each that hears a picture, a painter that has nothing to do too, would keep it for as long as it likes. */
const backTo = (/** @type {string} */ who) => new BroadcastChannel(`api ${who}`)
const mine = backTo(me)

/** @type {Map<string, { call: Call, done: (reply: Reply) => void }>} */
const waiting = new Map()
let last = 0

/** @param {string} url @param {string} method @param {string} body @returns {Promise<Reply>} */
export const ask = (url, method, body) => new Promise((done) => {
  const call = { ask: `${me} ${++last}`, url, method, body }
  waiting.set(call.ask, { call, done })
  channel.postMessage(call)
})
channel.addEventListener('message', (/** @type {MessageEvent<Call | Ready>} */ { data }) => {
  if ('ready' in data) for (const { call } of waiting.values()) channel.postMessage(call)
})
mine.addEventListener('message', (/** @type {MessageEvent<Reply>} */ { data }) => {
  waiting.get(data.answer)?.done(data)
  waiting.delete(data.answer)
})

/** For the library: answers whatever is asked. @param {(call: Call) => Promise<{ status?: number, body: Reply['body'], type?: string, headers?: Record<string, string> }>} how */
export function serve(how) {
  /** Being answered now: one can come twice when it was asked just as the library came. @type {Set<string>} */
  const busy = new Set()
  /** @type {Map<string, BroadcastChannel>} */
  const ways = new Map()
  channel.addEventListener('message', async (/** @type {MessageEvent<Call | Ready>} */ { data }) => {
    if (!('ask' in data) || busy.has(data.ask)) return
    busy.add(data.ask)
    const { status = 200, body, type, headers } = await how(data).catch((error) => {
      console.error(error)
      return { status: 500, body: '{"error":"failed"}', type: undefined, headers: undefined }
    })
    const [who] = data.ask.split(' ')
    const way = ways.get(who) ?? backTo(who)
    ways.set(who, way)
    way.postMessage({ answer: data.ask, status, body, type, ...(headers ? { headers } : {}) })
    busy.delete(data.ask)
  })
  channel.postMessage({ ready: true })
}
