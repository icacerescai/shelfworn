import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('desktop main keeps watch paused across power resume while the screen stays locked, and closes once the index is written', async () => {
  const data = await mkdtemp(join(tmpdir(), 'shelfworn-watch-'))
  const power = new EventEmitter()
  /** @type {any} */
  let win = null
  let paused = false
  let stopped = false
  let pauses = 0
  let resumes = 0
  let quits = 0
  /** @type {(() => void)[]} */
  const writing = []
  /** @type {() => void} */
  let loaded = () => {}
  const ready = new Promise((resolve) => { loaded = () => resolve(undefined) })

  class FakeWindow extends EventEmitter {
    constructor() {
      super()
      this._minimized = false
      this._visible = true
      this._destroyed = false
      this.webContents = {
        setAudioMuted() {}, setWindowOpenHandler() {},
        on() {}
      }
      win = this
    }
    isMinimized() { return this._minimized }
    isVisible() { return this._visible }
    isDestroyed() { return this._destroyed }
    show() { this._visible = true; this.emit('show') }
    showInactive() { this._visible = true }
    restore() { this._minimized = false; this.emit('restore') }
    focus() {}
    async loadURL() { loaded() }
  }

  const fakeElectron = {
    app: Object.assign(new EventEmitter(), {
      getAppPath: () => process.cwd(),
      setAppUserModelId() {},
      setPath() {},
      commandLine: { hasSwitch: () => true, appendSwitch() {} },
      disableDomainBlockingFor3DAPIs() {},
      requestSingleInstanceLock: () => true,
      whenReady: () => Promise.resolve(),
      quit() { quits++ },
      exit() {}
    }),
    BrowserWindow: FakeWindow,
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showErrorBox() {} },
    ipcMain: { on() {} },
    Menu: { setApplicationMenu() {} },
    nativeTheme: { themeSource: 'system', shouldUseDarkColors: true, on() {} },
    powerMonitor: power,
    screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1280, height: 720 } }) },
    session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} } } },
    shell: { openExternal: async () => {} }
  }
  const watchFn = Object.assign(() => { stopped = true }, {
    pause() { if (!paused) pauses++; paused = true },
    resume() { if (paused) resumes++; paused = false }
  })
  const fakeLibrary = {
    dataFolder: () => data,
    saveBytes: async () => {},
    openLibrary: async () => ({
      refresh: async () => {},
      watch: () => watchFn,
      complete() {},
      settle: () => new Promise((resolve) => { writing.push(() => resolve(undefined)) }),
      useLyrics() {}
    })
  }
  const fakeApp = {
    KEY: 'x-shelfworn-key',
    createApp: () => ({
      once() {},
      removeAllListeners() {},
      listen(/** @type {number} */ _p, /** @type {string} */ _h, /** @type {() => void} */ cb) { cb() },
      address: () => ({ port: 47810 })
    })
  }

  const stubs = /** @type {Record<string, any>} */ ({
    'stub:electron': fakeElectron,
    'stub:library': fakeLibrary,
    'stub:app': fakeApp
  })
  const g = /** @type {any} */ (globalThis)
  g.__desktopWatchStubs = stubs
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'electron') return { url: 'stub:electron', shortCircuit: true }
      if (specifier === '../server/library/library.mjs') return { url: 'stub:library', shortCircuit: true }
      if (specifier === '../server/app.mjs') return { url: 'stub:app', shortCircuit: true }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url in stubs) {
        const exports = Object.keys(stubs[url]).map((k) => `export const ${k} = globalThis.__desktopWatchStubs[${JSON.stringify(url)}].${k}`).join('\n')
        return { format: 'module', source: exports, shortCircuit: true }
      }
      return nextLoad(url, context)
    }
  })

  try {
    await import('../desktop/main.mjs')
    await ready
    assert.ok(win)
    assert.equal(paused, false)

    // Lock screen, then suspend, then resume: screen is still locked, so watch must stay paused.
    power.emit('lock-screen')
    assert.equal(paused, true)
    power.emit('suspend')
    assert.equal(paused, true)
    power.emit('resume')
    assert.equal(paused, true, 'power resume must not unpause watch while screen is still locked')
    assert.equal(resumes, 0)

    // Unlocking the screen resumes watch once.
    power.emit('unlock-screen')
    assert.equal(paused, false)
    assert.equal(resumes, 1)

    // Suspend while unlocked, then resume: resumes once.
    power.emit('suspend')
    assert.equal(paused, true)
    power.emit('resume')
    assert.equal(paused, false)
    assert.equal(resumes, 2)

    // Minimize while unlocked, then unlock-screen must not resume while minimized.
    win._minimized = true
    win.emit('minimize')
    assert.equal(paused, true)
    power.emit('unlock-screen')
    assert.equal(paused, true)
    win._minimized = false
    win.emit('restore')
    assert.equal(paused, false)
    assert.equal(resumes, 3)

    // Closing stops watch and removes powerMonitor listeners.
    win.emit('closed')
    assert.equal(stopped, true)
    assert.equal(power.listenerCount('lock-screen'), 0)
    assert.equal(power.listenerCount('unlock-screen'), 0)
    assert.equal(power.listenerCount('suspend'), 0)
    assert.equal(power.listenerCount('resume'), 0)
    assert.ok(pauses >= 3)

    // What was read of the files is written before the app goes, once, however many times it is told to.
    const leave = () => {
      let held = false
      fakeElectron.app.emit('before-quit', { preventDefault: () => { held = true } })
      return held
    }
    assert.equal(leave(), true, 'it waits for what is still to be written')
    assert.equal(leave(), true)
    assert.equal(writing.length, 1)
    assert.equal(quits, 0)
    writing[0]()
    // The pages unpacked for a while go too, and they are on the disk.
    for (const end = Date.now() + 5000; !quits && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(quits, 1)
    assert.equal(leave(), false, 'and then it goes')
  } finally {
    hooks.deregister()
    delete g.__desktopWatchStubs
    await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
