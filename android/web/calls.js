// The way to the library from the page and from its painter, and the library's own end of it. On the PC there is
// a server at the other side of /api/; here a worker is, and all of them hear the same channel.

/**
 * @typedef {{ ask: string, url: string, method: string, body: string }} Call `ask`: a name for it, to know its answer by
 * @typedef {{ answer: string, status: number, body: Uint8Array<ArrayBuffer> | string, type?: string, headers?: Record<string, string> }} Reply `type`: of what the bytes are
 * @typedef {{ ready: true }} Ready the library has just come: whatever was asked before that is asked again
 * @typedef {{ came: string }} Came the answer to that call was heard: the library need not keep it any more
 */
/**
 * Now and then a page is not given a message, and hears the next one: seen in Chrome on GitHub's machines, one start in
 * six, and why is not known. Whoever waited for it did so for ever, with its place among the few covers made at once. So
 * what has no answer is asked for again after so many milliseconds.
 */
const AGAIN = 1000
/** Milliseconds an answer is kept for whoever does not say that it came: it may be gone, as a painter that was let go of. */
const KEPT = 60000
const channel = new BroadcastChannel('api')
const me = Math.random().toString(36).slice(2)
/** Where whoever asked hears its answers. Nobody else does: each that hears a picture, a painter that has nothing to do too, would keep it for as long as it likes. */
const backTo = (/** @type {string} */ who) => new BroadcastChannel(`api ${who}`)
const mine = backTo(me)

/** @type {Map<string, { call: Call, done: (reply: Reply) => void }>} */
const waiting = new Map()
let last = 0
/** @type {ReturnType<typeof setInterval> | undefined} */
let asking
const askAgain = () => { for (const { call } of waiting.values()) channel.postMessage(call) }

/** @param {string} url @param {string} method @param {string} body @returns {Promise<Reply>} */
export const ask = (url, method, body) => new Promise((done) => {
  const call = { ask: `${me} ${++last}`, url, method, body }
  waiting.set(call.ask, { call, done })
  channel.postMessage(call)
  asking ??= setInterval(askAgain, AGAIN)
})
channel.addEventListener('message', (/** @type {MessageEvent<Call | Ready | Came>} */ { data }) => {
  if ('ready' in data) askAgain()
})
mine.addEventListener('message', (/** @type {MessageEvent<Reply>} */ { data }) => {
  channel.postMessage({ came: data.answer })
  waiting.get(data.answer)?.done(data)
  waiting.delete(data.answer)
  if (waiting.size) return
  clearInterval(asking)
  asking = undefined
})

/** For the library: answers whatever is asked. @param {(call: Call) => Promise<{ status?: number, body: Reply['body'], type?: string, headers?: Record<string, string> }>} how */
export function serve(how) {
  /** What was asked and is not known to have been heard, with its answer once there is one: it is done once, however many times it is asked for. @type {Map<string, { reply: Reply, gone: ReturnType<typeof setTimeout> } | null>} */
  const asked = new Map()
  /** @type {Map<string, BroadcastChannel>} */
  const ways = new Map()
  const send = (/** @type {Reply} */ reply) => {
    const [who] = reply.answer.split(' ')
    const way = ways.get(who) ?? backTo(who)
    ways.set(who, way)
    way.postMessage(reply)
  }
  channel.addEventListener('message', async (/** @type {MessageEvent<Call | Ready | Came>} */ { data }) => {
    if ('came' in data) {
      clearTimeout(asked.get(data.came)?.gone)
      return void asked.delete(data.came)
    }
    if (!('ask' in data)) return
    const known = asked.get(data.ask)
    if (known) return send(known.reply)
    if (known === null) return // it is being done
    asked.set(data.ask, null)
    const { status = 200, body, type, headers } = await how(data).catch((error) => {
      console.error(error)
      return { status: 500, body: '{"error":"failed"}', type: undefined, headers: undefined }
    })
    const reply = { answer: data.ask, status, body, type, ...(headers ? { headers } : {}) }
    asked.set(data.ask, { reply, gone: setTimeout(() => asked.delete(data.ask), KEPT) })
    send(reply)
  })
  channel.postMessage({ ready: true })
}
