// The page of the PC, in a browser, over a folder of whoever visits. It lives in a frame: it may start again as often as
// it likes, and the page around it (mine.js) keeps the folder open meanwhile, which most browsers give only once.
import { answerHere } from '../../android/web/fetch.js'
import support from '../data/support.json' with { type: 'json' }
import { MINE } from './says.js'

const { links } = support

const around = /** @type {{ chooseFolder: () => Promise<{ path: string | null }>, forget: () => Promise<void> }} */ (/** @type {any} */ (parent))
answerHere('/api/config', async () => ({ output: 'direct', away: false, library: true, comics: true, lyrics: true, about: { version: SHELFWORN_VERSION } }))
answerHere('/api/library/known', async () => ({ paths: [] }))
answerHere('/api/library/choose', () => around.chooseFolder())
await import('../../src/main.js')

const text = () => MINE[/** @type {'en' | 'es'} */ (document.documentElement.lang)] ?? MINE.en
const part = Object.assign(document.createElement('div'), { className: 'in-app' })
const link = (/** @type {'windows' | 'android'} */ system, /** @type {string} */ says) => Object.assign(document.createElement('a'), { href: links[system], textContent: says, target: '_blank', rel: 'noopener' })
/** One quiet place, in the menu's help: what the app does that a page cannot, and how to leave nothing here. */
function write() {
  const t = text()
  const forget = Object.assign(document.createElement('button'), { type: 'button', className: 'solid', textContent: t.forget, title: t.forget_says })
  forget.addEventListener('click', () => void around.forget())
  const made = Object.assign(document.createElement('a'), { href: document.documentElement.lang === 'es' ? '/es/' : '/', textContent: t.made, target: '_top' })
  part.replaceChildren(made, document.createElement('br'), Object.assign(document.createElement('b'), { textContent: t.app_title }), document.createElement('br'), t.app_says, document.createElement('br'),
    link('windows', t.app_windows), ' · ', link('android', t.app_android),
    document.createElement('br'), t.stays, document.createElement('br'), forget)
}
write()
new MutationObserver(write).observe(document.documentElement, { attributeFilter: ['lang'] })
document.querySelector('#menu .menu-help')?.append(part)
