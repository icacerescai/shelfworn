// A finger on a button of the page of the Android app, and sure that it was pressed. Just after one of Android's own windows
// closes, the app is on the screen and is not given what is touched yet: Android drops the tap ("No new touched window") and
// the page never knows of it. On a slow machine one can also last so long that it selects a word instead.
//
// And what else the checks of that app need of the device: adb, waiting, and the page through the WebView's own door.
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

export const ADB = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, 'platform-tools', 'adb') : 'adb'
export const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** adb of this PC, each command with so long to end. @param {number} timeout */
export function adbWithin(timeout) {
  const run = promisify(execFile)
  const adb = async (/** @type {string[]} */ ...how) => (await run(ADB, how, { timeout, maxBuffer: 1 << 26, encoding: 'buffer' })).stdout
  return { adb, shell: async (/** @type {string} */ what) => String(await adb('shell', what)) }
}

/** @template T @param {() => Promise<T | false | null | undefined>} what @param {string} name @returns {Promise<T>} */
export async function until(what, name, ms = 30000) {
  let last
  for (const end = performance.now() + ms; performance.now() < end; await wait(250)) {
    const is = await what().catch((error) => void (last = error))
    if (is) return is
  }
  throw new Error(`Waited ${ms / 1000} s for ${name}${last ? `: ${last}` : ''}`)
}

/**
 * The page of the app through the WebView's own door for developers, which a debug build opens, and so does any on an
 * Android made for tests, as the emulator's. `connect` again once the app was started again.
 * @param {{ adb: (...how: string[]) => Promise<unknown>, shell: (what: string) => Promise<string>, app: string, port: number,
 *   answer?: number, where?: (url: string) => boolean, ms?: number }} how `answer`: that the page is given to answer;
 *   `where` and `ms`: which page is taken, and how long it is waited for
 */
export function doorTo({ adb, shell, app, port, answer = 20000, where = () => true, ms }) {
  let line = /** @type {WebSocket | null} */ (null)
  let last = 0
  /** @type {Map<number, (said: any) => void>} */
  const waiting = new Map()
  /** Asks the door, and waits for nothing. @param {string} method @param {object} params */
  const send = (method, params, id = ++last) => line?.send(JSON.stringify({ id, method, params }))
  const close = () => line?.close()
  async function connect() {
    close()
    const pid = await until(async () => (await shell(`pidof ${app}`)).trim(), 'the app')
    await adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`)
    const target = await until(async () => /** @type {any[]} */ (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && where(t.url)), 'its page', ms)
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }))
    socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data)
      waiting.get(id)?.(error ? { exceptionDetails: error } : result)
      waiting.delete(id)
    }
    line = socket
  }
  /** Runs something in the page. @param {string | Function} what @param {...unknown} args @returns {Promise<any>} */
  async function page(what, ...args) {
    const id = ++last
    const expression = typeof what === 'string' ? what : `(${what})(...${JSON.stringify(args)})`
    const result = await Promise.race([wait(answer).then(() => ({ exceptionDetails: 'no answer' })), new Promise((resolve) => {
      waiting.set(id, resolve)
      send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, id)
    })])
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 600))
    return result.result.value
  }
  return { connect, page, send, close }
}

/** What `uiautomator dump` wrote, thing by thing. @param {string} xml */
export const nodesOf = (xml) => [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => node)

/** The middle of the first of Android's own things that says so. @param {string[]} nodes @param {RegExp} text */
export function centreOf(nodes, text) {
  for (const node of nodes) {
    const [, name, about] = /\btext="([^"]*)".*?content-desc="([^"]*)"/.exec(node) ?? []
    if (!text.test(name) && !text.test(about)) continue
    const [a, b, c, d] = (/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node) ?? []).slice(1).map(Number)
    return { x: (a + c) / 2, y: (b + d) / 2 }
  }
  return null
}

/** Where the page begins, in the screen's pixels: Android's black strips come before it. @param {(command: string) => Promise<string>} shell */
export async function pageAt(shell) {
  // An app that is busy does not answer in time, and what Android says of it then has no views.
  for (let time = 0; time < 20; time++, await wait(500)) {
    const found = [...(await shell('dumpsys activity top')).matchAll(/android\.webkit\.WebView\{\S+ \S+ \S+ (\d+),(\d+)-/g)].at(-1)
    if (found) return { x: Number(found[1]), y: Number(found[2]) }
  }
  throw new Error('there is no page among what is on the screen')
}

/**
 * What the page says of a button: where its middle is when it can be pressed, whether it was since the first time this was
 * asked, and whether something began: the button rests, its panel is gone or the page is another one.
 * @typedef {{ at: { x: number, y: number } | null, pressed: boolean, began: boolean }} Button
 */
/** Runs in the page. @param {string} selector @returns {Button} */
export function lookAt(selector) {
  const w = /** @type {any} */ (window)
  const e = /** @type {HTMLButtonElement | null} */ (document.querySelector(selector))
  if (w.watched === undefined) {
    // A page that comes after the one that was pressed says so by what that one left.
    w.watched = sessionStorage.getItem('pressed') === selector ? 'after' : 'first'
    e?.addEventListener('click', () => sessionStorage.setItem('pressed', selector), { capture: true })
  }
  const pressed = sessionStorage.getItem('pressed') === selector
  const r = e?.getBoundingClientRect()
  const there = Boolean(e && !e.disabled && r?.width)
  return { at: there && r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null, pressed, began: pressed && (w.watched === 'after' || !there) }
}

/**
 * Taps until the page was pressed, and no more: one that was and began nothing is a fault of the app, and is said.
 * @param {{ look: () => Promise<Button>, inFront: () => Promise<boolean>, tap: (at: { x: number, y: number }) => Promise<unknown>, say?: (text: string) => void, every?: number, ms?: number }} how `look`: `lookAt`, in the page; `inFront`: whether the app's window has what is touched; `ms`: that each thing is waited for
 * @returns {Promise<number>} when the tap that was taken was given
 */
export async function pressSurely({ look, inFront, tap, say = console.log, every = 250, ms = 10000 }) {
  /** The page does not answer while it goes from one to another. */
  const now = () => look().catch(() => null)
  const until = async (/** @type {() => Promise<unknown>} */ what) => {
    for (const end = performance.now() + ms; performance.now() < end; await wait(every)) if (await what()) return true
    return false
  }
  await now()
  for (let taps = 1; taps <= 4; taps++) {
    let last = ''
    let at = /** @type {Button['at']} */ (null)
    const still = await until(async () => {
      if (!(await inFront())) return void (last = '')
      at = (await now())?.at ?? null
      const is = JSON.stringify(at)
      if (at && is === last) return true
      last = is
    })
    if (!still || !at) throw new Error('the button cannot be pressed: it is not there and still, with the app in front')
    const given = performance.now()
    await tap(at)
    if (await until(async () => (await now())?.pressed)) {
      if (await until(async () => (await now())?.began)) return given
      throw new Error('the button was pressed and nothing began')
    }
    say(`    tap ${taps} was lost: the page was not pressed`)
  }
  throw new Error('the button takes no tap')
}

/** Runs in the page: what was chosen is read, and there is something of it to see. The versions before 0.5.3 read it once they are told to go on. */
export const canSee = () => {
  const done = /** @type {HTMLButtonElement | null} */ (document.getElementById('done'))
  return Boolean(done?.getClientRects().length) && !done?.disabled && document.getElementById('again')?.getAttribute('aria-disabled') !== 'true'
}
