// The first thing of all: what telephone this is. The library is brought up with it, before the page asks for its discs.
import { ask } from './calls.js'
import { answerHere } from './fetch.js'
import { listen, tell } from './native.js'
import { WORDS } from './words.js'
import { systemSays } from '../../src/theme.js'

export const hello = await tell('hello')

new Worker(`/library.js?formats=${hello.formats.join(',')}`, { type: 'module' })
answerHere('/api/config', async () => ({ output: 'android', away: false, library: true, comics: true, lyrics: true, returned: hello.returned, about: { version: hello.version, android: hello.android } }))
answerHere('/api/library/known', async () => tell('roots'))
/** Chosen and not saved by either yet: a panel may still have it ticked, so it is not given back. @type {Set<string>} */
const chosen = new Set()
answerHere('/api/library/choose', async () => {
  const got = await tell('choose')
  if (got.path) chosen.add(got.path)
  const says = document.getElementById('music-says')
  // Said where the page says how the folders are: it would otherwise seem that the button does nothing.
  if (got.picker === false && says) {
    says.textContent = WORDS[/** @type {'en' | 'es'} */ (document.documentElement.lang)].no_picker
  }
  return got
})
/** @param {string} url @param {unknown} how */
async function toLibrary(url, how) {
  const { status, body } = await ask(url, 'POST', JSON.stringify(how))
  if (status !== 200) throw new Error(url)
  return JSON.parse(String(body))
}
const pathsOf = (/** @type {{ folders: { path: string }[] }} */ said) => said.folders.map((f) => f.path)
// Android gives back the permission of the folders that are not used any more: it is told of the music's and the comics' together.
// While either does not know which ones it had, nothing is given back.
/** @param {{ folders: { path: string }[], recovering?: boolean, settingsUnavailable?: boolean }[]} both */
function keep(...both) {
  if (both.some((one) => one.recovering || one.settingsUnavailable)) return Promise.resolve()
  const saved = both.flatMap(pathsOf)
  for (const path of saved) chosen.delete(path)
  return tell('keep', { paths: [...new Set([...saved, ...chosen])] })
}
const BOTH = ['/api/library', '/api/comics']
const keepBoth = async () => {
  return keep(...await Promise.all(BOTH.map((url) => toLibrary(url, {}))))
}
/**
 * A folder chosen again, because Android forgot its permission or it has another place now. The same one keeps its path, and
 * with it all that is known of what it has; another one takes its place among the music's and the comics'.
 */
answerHere('/api/library/again', async ({ path }) => {
  const got = await tell('choose', { at: path })
  if (!got.path) return got
  chosen.add(got.path)
  for (const url of BOTH) {
    const said = await toLibrary(url, {})
    const paths = pathsOf(said)
    if (!paths.includes(path)) continue
    const now = (/** @type {string} */ p) => (p === path ? got.path : p)
    if (got.path === path) await toLibrary(`${url}/refresh`, {})
    else await toLibrary(`${url}/folders`, { folders: paths.map(now), ...(said.only ? { only: Object.fromEntries(Object.entries(said.only).map(([p, kind]) => [now(p), kind])) } : {}) })
  }
  await keepBoth()
  return got
})
/** Chosen when whoever asked was gone, with the list it had: it joins the music's and the comics', as one that is added does. @param {string} path */
async function takeIn(path) {
  chosen.add(path)
  for (const url of BOTH) {
    const paths = pathsOf(await toLibrary(url, {}))
    if (paths.includes(path)) await toLibrary(`${url}/refresh`, {})
    else await toLibrary(`${url}/folders`, { folders: [...paths, path] })
  }
  await keepBoth()
}
answerHere('/api/library/folders', async (how) => {
  const said = await toLibrary('/api/library/folders', how)
  await keep(said, await toLibrary('/api/comics', {}))
  return said
})
answerHere('/api/comics/folders', async (how) => {
  const said = await toLibrary('/api/comics/folders', how)
  await keep(await toLibrary('/api/library', {}), said)
  return said
})

// Once it is behind another app, Android can end this one without a word: what the library has still to write is written now.
document.addEventListener('visibilitychange', () => { if (document.hidden) void ask('/api/library/keep', 'POST', '') })

/** The room the bars and the camera take. @param {import('./bridge.js').Insets} insets */
function keepClear(insets) {
  for (const side of /** @type {const} */ (['top', 'right', 'bottom', 'left'])) document.documentElement.style.setProperty(`--android-inset-${side}`, `${insets[side]}px`)
}
keepClear(hello.insets)
listen((told) => told.event === 'insets' && keepClear(told))
systemSays(hello.night)
listen((told) => told.event === 'night' && systemSays(told.on))
/** The whole screen, which a WebView cannot ask for as a browser does. */
const full = {
  on: hello.full === true,
  turn() {
    full.on = !full.on
    void tell('full', { on: full.on }).catch(console.error)
  }
}
Object.assign(globalThis, { shelfworn: { .../** @type {any} */ (globalThis).shelfworn, ground: (/** @type {import('../../src/theme.js').Theme} */ theme) => void tell('theme', { theme }).catch(() => {}), full: hello.full === null ? null : full, returned: hello.returned } })
// Said as a browser says it: without its own permission to look, a WebView never knows.
listen((told) => told.event === 'connected' && window.dispatchEvent(new Event('online')))
// Before the page asks for its discs: the first time, it is to find a folder and not ask for one again.
if (hello.chosen) await takeIn(hello.chosen).catch(console.error)
listen((told) => { if (told.event === 'chosen') void takeIn(told.path).catch(console.error) })
