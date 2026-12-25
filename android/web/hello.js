// The first thing of all: what telephone this is. The library is brought up with it, before the page asks for its discs.
import { ask } from './calls.js'
import { answerHere } from './fetch.js'
import { listen, tell } from './native.js'
import { WORDS } from './words.js'

export const hello = await tell('hello')

new Worker(`/library.js?formats=${hello.formats.join(',')}`, { type: 'module' })
answerHere('/api/config', async () => ({ output: 'android', away: false, library: true, lyrics: true, about: { version: hello.version, android: hello.android } }))
answerHere('/api/library/choose', async () => {
  const got = await tell('choose')
  const says = document.getElementById('music-says')
  // Said where the page says how the folders are: it would otherwise seem that the button does nothing.
  if (got.picker === false && says) {
    says.textContent = WORDS[/** @type {'en' | 'es'} */ (document.documentElement.lang)].no_picker
  }
  return got
})
answerHere('/api/library/folders', async (how) => {
  const { status, body } = await ask('/api/library/folders', 'POST', JSON.stringify(how))
  if (status !== 200) throw new Error('folders')
  const said = JSON.parse(String(body))
  // Android gives back the permission of those that are not used any more.
  await tell('keep', { paths: said.folders.map((/** @type {{ path: string }} */ f) => f.path) })
  return said
})

/** The room the bars and the camera take. @param {import('./bridge.js').Insets} insets */
function keepClear(insets) {
  for (const side of /** @type {const} */ (['top', 'right', 'bottom', 'left'])) document.documentElement.style.setProperty(`--android-inset-${side}`, `${insets[side]}px`)
}
keepClear(hello.insets)
listen((told) => told.event === 'insets' && keepClear(told))
// Said as a browser says it: without its own permission to look, a WebView never knows.
listen((told) => told.event === 'connected' && window.dispatchEvent(new Event('online')))
