// The page of the PC, in a browser, over a folder of whoever visits. It lives in a frame: it may start again as often as
// it likes, and the page around it (mine.js) keeps the folder open meanwhile, which most browsers give only once.
import { answerHere } from '../../android/web/fetch.js'
import support from '../data/support.json' with { type: 'json' }
import { watch, watchLinks } from '../app/watch.js'
import { FRONT } from '../app/words.js'
import { MINE } from './says.js'

const { links } = support

const around = /** @type {{ chooseFolder: () => Promise<{ path: string | null }>, forget: () => Promise<void> }} */ (/** @type {any} */ (parent))
answerHere('/api/config', async () => ({ output: 'direct', away: false, library: true, comics: true, lyrics: true, about: { version: SHELFWORN_VERSION } }))
answerHere('/api/library/known', async () => ({ paths: [] }))
answerHere('/api/library/choose', () => around.chooseFolder())
await import('../../src/main.js')

const text = () => MINE[/** @type {import('./says.js').Language} */ (document.documentElement.lang)] ?? MINE.en
/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {Partial<HTMLElementTagNameMap[K]>} how @param {...(Node | string)} children @returns {HTMLElementTagNameMap[K]} */
const make = (tag, how, ...children) => {
  const e = Object.assign(document.createElement(tag), how)
  e.append(...children)
  return e
}
const [sample, front_] = [make('span', { className: 'of-sample' }), make('span', { className: 'of-home' })]
const made = make('a', { className: 'row-action to-front', target: '_top' }, sample, front_)
const [download, support_, privacy] = [make('a', { className: 'row-action', target: '_top' }), make('a', { className: 'row-action', target: '_top' }), make('a', { className: 'row-action', target: '_top' })]
// The logo, before the types: the way back to the front page's shelf. A telephone held upright has it in the menu.
const home = make('a', { id: 'home', target: '_top' }, make('img', { src: '/icon.svg', alt: '' }))
const part = make('div', { className: 'in-app' })
/** The way back to the made-up shelf, at the logo and in the foot of the menu, with the download and the support beside it; and one quiet place in Settings: the apps, and how to leave nothing here. */
function write() {
  const t = text()
  const lang = /** @type {import('./says.js').Language} */ (document.documentElement.lang)
  const front = FRONT[lang] ?? FRONT.en
  made.href = `${front}#look`
  sample.textContent = t.made
  front_.textContent = t.home // where the logo has no room (inner.css)
  Object.assign(download, { href: `${front}#download`, textContent: t.download })
  Object.assign(support_, { href: `${front}#support`, textContent: t.support })
  Object.assign(privacy, { href: lang === 'es' ? '/es/privacy/' : '/privacy/', textContent: t.privacy })
  home.href = `${front}#look`
  home.setAttribute('aria-label', t.home)
  const away = (/** @type {'windows' | 'android'} */ system) => make('a', { href: links[system], target: '_blank', rel: 'noopener' }, t[`app_${system}`])
  const forget = make('button', { type: 'button', className: 'solid', title: t.forget_says, onclick: () => void around.forget() }, t.forget)
  part.replaceChildren(make('p', {}, away('windows'), ' · ', away('android')), make('p', {}, forget, make('br', {}), make('small', {}, t.forget_says)))
}
watchLinks(links)
watch(/** @type {any} */ (window).cds, () => fetch('/api/comics', { method: 'POST', body: '{}' }).then((r) => r.json()).then((said) => said.shelf ?? []))
write()
new MutationObserver(write).observe(document.documentElement, { attributeFilter: ['lang'] })
document.querySelector('#menu .sheet-foot')?.append(made, download, support_, privacy)
document.body.append(home)
document.querySelector('#settings [data-place="about"]')?.append(part)
