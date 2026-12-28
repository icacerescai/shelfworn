// The page of the PC, inside the Android app: what the telephone needs around it, and then the page itself.
import './shell.js'
import './updates.js' // before the page: it looks for them as it is made
import '../../src/main.js'
import { fetch } from './fetch.js'
import { WORDS } from './words.js'

// The licences of what is inside, in the menu's help: on the PC they are files next to the program.
const words = WORDS[/** @type {'en' | 'es'} */ (document.documentElement.lang)]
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
open.className = close.className = 'solid'
row.append(close)
panel.append(title, text, row)
document.body.append(panel)
document.querySelector('#menu .menu-help')?.append(open)
close.addEventListener('click', () => panel.close())
open.addEventListener('click', async () => {
  panel.showModal()
  text.textContent ||= await (await fetch('/licences.txt')).text()
})
