// The page of the PC, in a browser, over a folder of whoever visits. It lives in a frame: it may start again as often as
// it likes, and the page around it (mine.js) keeps the folder open meanwhile, which most browsers give only once.
import { answerHere } from '../../android/web/fetch.js'
import support from '../data/support.json' with { type: 'json' }
import { MINE } from './says.js'

const { links } = support

const around = /** @type {{ chooseFolder: () => Promise<{ path: string | null }>, forget: () => Promise<void> }} */ (/** @type {any} */ (parent))
// A page in a browser has others beside it: on a computer it keeps a third of the cases, some 9 MB each.
answerHere('/api/config', async () => ({ cases: 24, output: 'direct', away: false, library: true, comics: true, lyrics: true, about: { version: SHELFWORN_VERSION } }))
answerHere('/api/library/known', async () => ({ paths: [] }))
answerHere('/api/library/choose', () => around.chooseFolder())
Object.assign(window, { shelfworn: { version: SHELFWORN_VERSION } }) // for Settings, About
await import('../../src/main.js')

const text = () => MINE[/** @type {'en' | 'es'} */ (document.documentElement.lang)] ?? MINE.en
/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {Partial<HTMLElementTagNameMap[K]>} how @param {...(Node | string)} children @returns {HTMLElementTagNameMap[K]} */
const make = (tag, how, ...children) => {
  const e = Object.assign(document.createElement(tag), how)
  e.append(...children)
  return e
}
const made = make('a', { className: 'row-action', target: '_top' })
const part = make('div', { className: 'in-app' })
/** The way back to the made-up shelf, in the foot of the menu; and in Settings, About: the apps, and how to leave nothing here. */
function write() {
  const t = text()
  Object.assign(made, { href: document.documentElement.lang === 'es' ? '/es/' : '/', textContent: t.made })
  const away = (/** @type {'windows' | 'android'} */ system) => make('a', { href: links[system], target: '_blank', rel: 'noopener' }, t[`app_${system}`])
  const forget = make('button', { type: 'button', className: 'solid', title: t.forget_says, onclick: () => void around.forget() }, t.forget)
  part.replaceChildren(make('p', {}, away('windows'), ' · ', away('android')), make('p', {}, forget, make('br', {}), make('small', {}, t.forget_says)))
}
write()
new MutationObserver(write).observe(document.documentElement, { attributeFilter: ['lang'] })
document.querySelector('#menu .sheet-foot')?.append(made)
document.querySelector('#settings [data-place="about"]')?.append(part)
