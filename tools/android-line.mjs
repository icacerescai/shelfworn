// The way to an app that is open on a real telephone: adb, and its page through the WebView's own door for developers, which
// a debug or a trial build has. For the tools that measure there.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const ADB = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, 'platform-tools', 'adb') : 'adb'
const PORT = 9335
export const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** @param {{ serial?: string, app: string }} which */
export async function openLine({ serial, app }) {
  const adb = (/** @type {string[]} */ ...how) => execFileSync(ADB, [...(serial ? ['-s', serial] : []), ...how], { encoding: 'utf8' })

  const pid = adb('shell', `pidof ${app} || true`).trim()
  assert.ok(pid, `${app} is not open on the phone`)
  adb('shell', 'input keyevent KEYCODE_WAKEUP')
  await wait(700)
  assert.match(adb('shell', 'dumpsys window | grep mCurrentFocus'), new RegExp(app.replaceAll('.', '\\.')), `${app} is not in front, or the phone is locked`)
  // A lock screen or a bubble of another app is drawn over this one, which does not know: the numbers would be of something nobody sees.
  const over = adb('shell', 'dumpsys window windows').split(/^ {2}Window #/m).slice(1)
  const cover = over.slice(0, over.findIndex((w) => w.includes(`package=${app} `))).find((w) => /isVisible=true/.test(w) && /mAttrs=\{\(0,0\)\(fillx(fill|\d{4})\)/.test(w) && !w.includes('package=com.android.systemui '))
  assert.ok(!cover, `something covers the app: ${cover?.match(/Window\{\S+ (.*?)\}/)?.[1]}`)
  adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`)
  const target = /** @type {any[]} */ (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page')
  const line = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => Object.assign(line, { onopen: resolve, onerror: reject }))
  let last = 0
  /** @type {Map<number, [(said: any) => void, (error: Error) => void]>} */
  const waiting = new Map()
  /** @param {string} method @param {object} [params] @returns {Promise<any>} */
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++last, [resolve, reject])
    line.send(JSON.stringify({ id: last, method, params }))
  })
  line.onmessage = (/** @type {MessageEvent<string>} */ { data }) => {
    const { id, result, error } = JSON.parse(data)
    const [resolve, reject] = waiting.get(id) ?? []
    waiting.delete(id)
    if (error) reject?.(new Error(error.message))
    else resolve?.(result)
  }
  /** @param {Function} what @param {...unknown} args @returns {Promise<any>} */
  async function page(what, ...args) {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression: `(${what})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  /** @param {Function} what @param {string} name */
  async function until(what, name, ms = 40000) {
    for (const end = performance.now() + ms; performance.now() < end; await wait(250)) if (await page(what).catch(() => false)) return
    throw new Error(`Waited ${ms / 1000} s for ${name}`)
  }
  return {
    adb, pid, call, page, until,
    close() {
      line.close()
      adb('forward', '--remove', `tcp:${PORT}`)
    }
  }
}
