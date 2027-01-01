// Shelfworn as a program of its own: the server, for this PC only, and a window that shows its page.
// The page is like any web page: it has no Node, runs in its sandbox, and can go nowhere else.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, powerMonitor, screen, session, shell } from 'electron'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { release, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, KEY } from '../server/app.mjs'
import { openComics } from '../server/library/comics/shelf.mjs'
import { dataFolder, openLibrary, saveBytes } from '../server/library/library.mjs'
import { createLrclib } from '../server/library/lrclib.mjs'
import { namePlaces } from '../server/library/model.mjs'
import { createOnline } from '../server/library/online.mjs'
import { opensOutside } from '../src/links.js'
import { fallenPage, tooMany } from './fallen.mjs'
import { createGround } from './ground.mjs'
import { followHome, namesOf, portableAt, PORTABLE_PORTS } from './portable.mjs'
import { createUpdater } from './updater.mjs'
import { about as usageAbout, createSender, doorFor } from './usage.mjs'
import { appVersion, buildIdentity, sameOrigin, testDataName } from './version.mjs'

/** The first free one of these, always the same on most PCs: the page remembers the volume and the language by its address. */
const PORTS = [...Array.from({ length: 10 }, (_, i) => 47810 + i), 0]
const PORTABLE = portableAt(process.execPath, process.env)
/** @type {string | null} */
let BUILD = null
/** Where it looks for a newer one, and whose signature it believes. One without it does not look. @type {import('./updater.mjs').Source | null} */
let UPDATES = null
/** Where the numbers of how it is used go, if anywhere. @type {import('./usage.mjs').Where | null} */
let USAGE = null
try {
  const about = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8'))
  BUILD = buildIdentity(about.shelfwornBuild)
  UPDATES = about.shelfwornUpdates ?? null
  USAGE = doorFor(about.shelfwornUsage, process.env, { packaged: app.isPackaged, version: appVersion(app), build: BUILD, hidden: Boolean(process.env.SHELFWORN_HIDDEN) })
} catch { /* ordinary builds have no test id */ }
const DATA = PORTABLE && !process.env.SHELFWORN_DATA ? PORTABLE.data : BUILD && !process.env.SHELFWORN_DATA ? join(process.env.LOCALAPPDATA || process.env.HOME || '.', testDataName(process.env, BUILD)) : dataFolder()
/** For the tools: nothing is heard, and the window is beyond every screen. One that is not shown at all draws once a second. */
const HIDDEN = Boolean(process.env.SHELFWORN_HIDDEN)

app.setAppUserModelId(BUILD ? 'dev.shelfworn.test' : PORTABLE ? 'dev.shelfworn.portable' : 'dev.shelfworn.app')
/** Nothing was ever kept: it was just installed. It is asked before Electron makes its folder. */
const FRESH = !['window', 'settings.json', 'comics.json'].some((name) => existsSync(join(DATA, name)))
app.setPath('userData', join(DATA, 'window'))
/** On a USB stick or over a network, as its launcher says. A stick takes up to a second for each small write, and Chromium's caches are most of them: the music waited behind. From a disk of the PC they stay, because the reader moves better with them. */
const SLOW = Boolean(PORTABLE && process.env.SHELFWORN_SLOW)
if (SLOW) for (const cache of ['disable-http-cache', 'disable-gpu-shader-disk-cache']) app.commandLine.appendSwitch(cache)
// On a laptop with two cards pages are drawn by the slow one unless they ask.
if (!app.commandLine.hasSwitch('force_low_power_gpu')) app.commandLine.appendSwitch('force_high_performance_gpu')
// A page whose card fell twice is otherwise left without 3D, black, until the program is opened again.
app.disableDomainBlockingFor3DAPIs()
if (HIDDEN) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
Menu.setApplicationMenu(null)
ipcMain.on('shelfworn:version', (event) => { event.returnValue = appVersion(app) })
ipcMain.on('shelfworn:build', (event) => { event.returnValue = BUILD })
ipcMain.on('shelfworn:quit', () => app.quit())
const ground = createGround(join(DATA, 'window', 'theme'), nativeTheme, FRESH)
ipcMain.on('shelfworn:theme:now', (event) => { event.returnValue = ground.theme() })
const paint = () => { if (window && !window.isDestroyed()) window.setBackgroundColor(ground.colour()) }
ipcMain.on('shelfworn:theme', (_, theme) => { if (ground.choose(theme)) paint() })
nativeTheme.on('updated', paint)

/** What is opened once nothing of this one is left. @type {{ file: string, args: string[] } | null} */
let next = null
/** Only for one that was installed, or a portable: over any other copy there is nothing to put. */
const updater = UPDATES && (PORTABLE || existsSync(join(dirname(process.execPath), 'Uninstall Shelfworn.exe'))) ? createUpdater({
  source: UPDATES, version: appVersion(app), kind: PORTABLE ? 'portable' : 'setup', folder: join(DATA, 'window', 'update'), launcher: PORTABLE?.launcher,
  // Apart from the page's, which can go nowhere but to its own server.
  fetch: (url, how) => session.fromPartition('updates').fetch(String(url), how),
  leave(then) { next = { ...then, args: PORTABLE && HIDDEN ? ['/S'] : then.args }; app.quit() },
  say: (told) => { if (window && !window.isDestroyed()) window.webContents.send('shelfworn:update', told) }
}) : null
ipcMain.on('shelfworn:updates', (event) => { event.returnValue = updater !== null })
if (updater) {
  ipcMain.handle('shelfworn:update', (_, /** @type {string} */ what) => {
    // The page does not let it be pressed while something sounds. Here it is known for certain.
    if (what === 'install' && !window?.webContents.isCurrentlyAudible()) return updater.install()
    if (what === 'look' || what === 'download' || what === 'daily' || what === 'skip') return updater[what]()
    return what === 'on' || what === 'off' ? updater.turn(what === 'on') : updater.state()
  })
  // After what the library had to write: the installer ends whatever it finds open.
  app.on('quit', () => { if (next) spawn(next.file, next.args, { detached: true, stdio: 'ignore', cwd: PORTABLE ? dirname(next.file) : tmpdir() }).unref() })
}

/** Whether the page before this one fell: the next that is whole tells it. */
let fell = false
// Apart from the page's, which can go nowhere but to its own server. With nowhere to go there is none, and the page does not ask.
const sender = USAGE && createSender({ where: USAGE, fetch: (url, how) => session.fromPartition('usage').fetch(String(url), how) })
ipcMain.on('shelfworn:usage', (event) => { event.returnValue = sender && usageAbout({ portable: Boolean(PORTABLE), version: appVersion(app), release: release(), country: app.getLocaleCountryCode(), fell }) })
if (sender) {
  ipcMain.handle('shelfworn:usage:send', (_, notices) => sender.send(notices))
  ipcMain.on('shelfworn:usage:stop', () => sender.stop())
}

/** @type {BrowserWindow | undefined} */
let window
ipcMain.on('shelfworn:full', (event) => { event.returnValue = window?.isFullScreen() ?? false })
ipcMain.on('shelfworn:full:turn', () => window?.setFullScreen(!window.isFullScreen()))
let quitting = false
/** Writes what the library still has to, and removes the pages unpacked for a while; there is none until they open. @type {(() => Promise<unknown>) | null} */
let settle = null
/** `asked`: it is being written; `done`: nothing holds the app any more. */
const parting = { asked: false, done: false }
app.on('before-quit', (event) => {
  quitting = true
  if (!settle || parting.done) return
  event.preventDefault()
  if (parting.asked) return
  parting.asked = true
  void settle().catch(console.error).then(() => updater?.written()).then(() => {
    parting.done = true
    app.quit()
  })
})

/** @param {import('node:http').Server} server @returns {Promise<string>} its address */
async function listen(server) {
  for (const port of PORTABLE ? PORTABLE_PORTS : PORTS) {
    const open = await new Promise((resolve) => {
      server.once('error', () => resolve(false))
      server.listen(port, '127.0.0.1', () => resolve(true))
    })
    server.removeAllListeners('error')
    if (open) return `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  }
  throw new Error('No port is free')
}

/** Windows' own window to choose a folder. @param {string} title */
async function choose(title) {
  const { canceled, filePaths } = await dialog.showOpenDialog(/** @type {BrowserWindow} */ (window), { title, properties: ['openDirectory'] })
  return canceled ? null : filePaths[0]
}

async function start() {
  // Neither what is left of an update nor another place is worth not opening for.
  await updater?.settle().catch(console.error)
  if (PORTABLE) {
    const { home } = PORTABLE
    namePlaces(await followHome(DATA, home, (path, text) => saveBytes(path, Buffer.from(text))).catch((error) => {
      console.error(error)
      return namesOf({ home })
    }))
  }
  // Somebody who had B-Side already said where the music is.
  const library = await openLibrary({ data: DATA, before: BUILD || PORTABLE ? undefined : join(process.env.LOCALAPPDATA || '', 'B-Side', 'cache', 'library.json') })
  settle = () => library.settle()
  const comics = await openComics({ data: DATA })
  settle = () => Promise.all([library.settle(), comics.close()])
  // Another one each time, and only this window has it.
  const key = randomBytes(32).toString('base64url')
  const address = await listen(createApp(library, { library, comics, choose, key }))
  void library.refresh().catch(console.error)
  void comics.refresh()
  const watching = library.watch()
  library.complete(createOnline())
  library.useLyrics(createLrclib())

  const pages = session.defaultSession
  // Not even the whole screen: Chromium leaves the one a page asks for with Escape. The window's own is only left when it is asked to.
  pages.setPermissionRequestHandler((_, _what, answer) => answer(false))
  pages.setPermissionCheckHandler(() => false)
  pages.webRequest.onBeforeRequest(({ url }, answer) => answer({ cancel: !(url.startsWith(`${address}/`) || /^(blob|data|devtools):/.test(url)) }))
  pages.webRequest.onBeforeSendHeaders(({ url, requestHeaders }, answer) => answer({ requestHeaders: url.startsWith(`${address}/`) ? { ...requestHeaders, [KEY]: key } : requestHeaders }))

  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  window = new BrowserWindow({
    width: Math.round(Math.min(width * 0.9, 1600)), height: Math.round(Math.min(height * 0.9, 1000)), minWidth: 480, minHeight: 360,
    title: 'Shelfworn', backgroundColor: ground.colour(), show: false, autoHideMenuBar: true, ...(HIDDEN ? { x: -30000, y: -30000, skipTaskbar: true, focusable: false } : {}),
    webPreferences: { preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, spellcheck: false, autoplayPolicy: 'no-user-gesture-required', ...(SLOW ? { v8CacheOptions: 'none' } : {}) }
  })
  if (HIDDEN) {
    window.webContents.setAudioMuted(true)
    window.showInactive()
  }
  else window.once('ready-to-show', () => window?.show())
  for (const [what, on] of /** @type {const} */ ([['enter-full-screen', true], ['leave-full-screen', false]])) window.on(/** @type {any} */ (what), () => window?.webContents.send('shelfworn:full', on))
  let locked = false
  let suspended = false
  const syncWatch = () => {
    if (locked || suspended || !window || window.isDestroyed() || window.isMinimized() || !window.isVisible()) watching.pause()
    else watching.resume()
  }
  window.on('minimize', syncWatch)
  window.on('hide', syncWatch)
  window.on('restore', syncWatch)
  window.on('show', syncWatch)
  const onLock = () => { locked = true; syncWatch() }
  const onUnlock = () => { locked = false; syncWatch() }
  const onSuspend = () => { suspended = true; syncWatch() }
  const onResume = () => { suspended = false; syncWatch() }
  powerMonitor.on('lock-screen', onLock)
  powerMonitor.on('unlock-screen', onUnlock)
  powerMonitor.on('suspend', onSuspend)
  powerMonitor.on('resume', onResume)
  window.on('closed', () => {
    watching()
    powerMonitor.off('lock-screen', onLock)
    powerMonitor.off('unlock-screen', onUnlock)
    powerMonitor.off('suspend', onSuspend)
    powerMonitor.off('resume', onResume)
  })
  // Nothing opens in here. The one address the person's own browser is asked to open is a new report.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (opensOutside(url) && !HIDDEN) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => !sameOrigin(url, address) && event.preventDefault())
  window.webContents.on('will-redirect', (event, url) => !sameOrigin(url, address) && event.preventDefault())
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())
  /** When the page fell, of late. @type {number[]} */
  let falls = []
  let gaveUp = false
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let recovery
  window.webContents.on('did-navigate', (_, url) => { if (sameOrigin(url, address)) gaveUp = false })
  window.webContents.on('did-finish-load', () => { if (sameOrigin(window?.webContents.getURL() ?? '', address)) fell = false })
  window.webContents.on('render-process-gone', (_, { reason, exitCode }) => {
    console.error(`The page fell: ${reason} ${exitCode}`)
    if (quitting || !window || window.isDestroyed()) return
    fell = true
    clearTimeout(recovery)
    // Not even the page that says so can be shown.
    if (gaveUp) {
      dialog.showErrorBox('Shelfworn', `${reason} ${exitCode}\n\n${DATA}`)
      return app.exit(1)
    }
    falls = [...falls.filter((at) => Date.now() - at < 5 * 60000), Date.now()]
    gaveUp = tooMany(falls)
    if (gaveUp) falls = []
    const next = gaveUp ? fallenPage(address, app.getLocale(), ground.colour()) : address
    // Not from in here: while the page was still opening, what is asked for now goes with the one that fell.
    recovery = setTimeout(() => { if (!quitting && window && !window.isDestroyed()) void window.loadURL(next).catch(() => {}) }, 200)
  })
  app.on('child-process-gone', (_, { type, reason, exitCode }) => console.error(`${type} fell: ${reason} ${exitCode}`))
  await window.loadURL(address).catch(async (error) => {
    // If it fell as it opened it is on its way again, and that may be said a little after this.
    await new Promise((resolve) => setTimeout(resolve, 1000))
    if (!falls.length && !gaveUp) throw error
  })
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(start).catch((/** @type {Error} */ error) => {
    dialog.showErrorBox('Shelfworn', `${error.message}\n\n${DATA}`)
    app.exit(1)
  })
}
