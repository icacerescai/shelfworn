// The page of the PC, inside the Android app: what the telephone needs around it, and then the page itself.
import './shell.js'
import './updates.js' // before the page: it looks for them as it is made
import './usage.js' // and for this
import '../../src/main.js'
import { fetch } from './fetch.js'
import { WORDS } from './words.js'
import { hello } from './hello.js'
import { listen, tell } from './native.js'

if (hello.stillAvailable) {
  const control = document.createElement('button')
  control.className = 'chip still'
  const label = document.createElement('span')
  control.append(label)
  document.querySelector('#menu .sheet-foot')?.prepend(control)
  let on = hello.stillOn
  const draw = () => {
    label.textContent = ({ es: 'No molestar', ja: 'サイレント モード', en: 'Do Not Disturb' })[/** @type {'en' | 'es' | 'ja'} */ (document.documentElement.lang)] ?? 'Do Not Disturb'
    control.setAttribute('aria-pressed', String(on))
  }
  control.addEventListener('click', () => { void tell('still', { on: !on }).then((answer) => { on = answer.on; draw() }).catch(() => {}) })
  listen((event) => { if (event.event === 'still') { on = event.on; draw() } })
  new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
  const reading = () => void tell('stillBook', { on: document.body.classList.contains('reading') }).catch(() => {})
  new MutationObserver(reading).observe(document.body, { attributes: true, attributeFilter: ['class'] })
  reading()
  draw()
}

// The licences of what is inside, in About: on the PC they are files next to the program.
const words = WORDS[/** @type {import('../../src/words.js').Language} */ (document.documentElement.lang)]
const make = (/** @type {string} */ tag, /** @type {keyof typeof words | undefined} */ word = undefined) => {
  const e = document.createElement(tag)
  if (word) Object.assign(e, { textContent: words[word] }).dataset.word = word // the page translates what has it
  return e
}
const open = make('button', 'licences')
const panel = /** @type {HTMLDialogElement} */ (make('dialog'))
const [title, text, row, close] = [make('h1', 'licences'), make('pre'), make('p'), make('button', 'back')]
panel.id = 'licences'
row.className = 'row'
open.className = 'set-row licences'
close.className = 'solid'
row.append(close)
panel.append(title, text, row)
document.body.append(panel)
document.querySelector('#settings [data-place="about"] section:last-child .set-group')?.append(open)
close.addEventListener('click', () => panel.close())
open.addEventListener('click', async () => {
  panel.showModal()
  text.textContent ||= await (await fetch('/licences.txt')).text()
})
