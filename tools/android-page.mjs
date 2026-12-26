// The page of an app that is open on a real telephone, through the WebView's own door for developers (a debug or a trial
// build). It installs nothing and changes no setting. With `folder`, that app runs another page's program and models until
// it is next started, so a change can be tried with no APK. Its workers and its styles are still the app's.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ADB = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, 'platform-tools', 'adb') : 'adb'
const PORT = 9335
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** @param {{ serial?: string, app: string }} which */
export async function openDevice({ serial, app }) {
  const adb = (/** @type {string[]} */ ...how) => execFileSync(ADB, [...(serial ? ['-s', serial] : []), ...how], { encoding: 'utf8' })
  const pid = adb('shell', `pidof ${app} || true`).trim()
  assert.ok(pid, `${app} is not open on the phone`)
  adb('shell', 'input keyevent KEYCODE_WAKEUP')
  await wait(700)
  assert.match(adb('shell', 'dumpsys window | grep mCurrentFocus'), new RegExp(app.replaceAll('.', '\\.')), `${app} is not in front, or the phone is locked`)
  // A lock screen or a bubble of another app is drawn over this one, which does not know: what is seen would not be the app.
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
  /** @type {((method: string, params: any) => void)[]} */
  const hearing = []
  line.onmessage = (/** @type {MessageEvent<string>} */ { data }) => {
    const { id, result, error, method, params } = JSON.parse(data)
    if (method) for (const hear of hearing) hear(method, params)
    const [resolve, reject] = waiting.get(id) ?? []
    waiting.delete(id)
    if (error) reject?.(new Error(error.message))
    else resolve?.(result)
  }
  line.onclose = () => {
    for (const [, reject] of waiting.values()) reject(new Error('the telephone went away'))
    waiting.clear()
  }
  /** @param {string} method @param {object} [params] @returns {Promise<any>} */
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++last, [resolve, reject])
    line.send(JSON.stringify({ id: last, method, params }))
  })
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
  const begun = () => until(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), 'the shelf', 90000)

  /**
   * Starts the page again, with the program and the models of a folder when one is given. The app answers for its own files
   * before anybody else can, so its program is kept from starting, and this one is given to the page as text.
   * @param {string | undefined} folder @param {string} [first] a program for the page, before any of its own
   */
  async function load(folder, first) {
    await call('Page.enable')
    await call('Network.enable')
    /** @type {string[]} */
    const added = []
    const before = async (/** @type {string} */ source) => void added.push((await call('Page.addScriptToEvaluateOnNewDocument', { source })).identifier)
    if (first) await before(first)
    if (folder) {
      const read = (/** @type {string} */ file) => readFileSync(join(folder, file)).toString('base64')
      await call('Page.setBypassCSP', { enabled: true })
      await call('Network.setBlockedURLs', { urls: ['*/src/main.js'] })
      await before(`(${(/** @type {Record<string, string>} */ models) => {
        const asked = window.fetch
        window.fetch = (what, how) => {
          const { pathname } = new URL(what instanceof Request ? what.url : String(what), location.href)
          return models[pathname] ? asked(`data:model/gltf-binary;base64,${models[pathname]}`) : asked(what, how)
        }
      }})(${JSON.stringify(Object.fromEntries(['case', 'double'].map((name) => [`/models/${name}.glb`, read(`models/${name}.glb`)])))})`)
      await call('Page.reload')
      await wait(1500)
      assert.equal(await page(() => 'cds' in window), false, "the app's own program started")
      await page(async (/** @type {string} */ text) => {
        const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
        await import(URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' })))
      }, read('src/main.js'))
    } else {
      await call('Page.reload')
      await wait(1500)
    }
    for (const identifier of added) await call('Page.removeScriptToEvaluateOnNewDocument', { identifier })
    await call('Network.setBlockedURLs', { urls: [] })
    await begun()
    await wait(3000)
  }
  function close() {
    line.close()
    adb('forward', '--remove', `tcp:${PORT}`)
  }
  /** The telephone's screen, as a PNG. */
  const screen = () => execFileSync(ADB, [...(serial ? ['-s', serial] : []), 'exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 })
  return { adb, screen, call, page, until, load, begun, hear: (/** @type {(method: string, params: any) => void} */ how) => void hearing.push(how), close }
}
