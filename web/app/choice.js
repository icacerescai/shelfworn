// The switch of the privacy page: whether this browser's visits are counted. What is chosen there wins over the place.
import { askedNotTo, choose, counts } from './measure.js'

const room = /** @type {HTMLElement} */ (document.getElementById('count'))
const box = /** @type {HTMLInputElement} */ (room.querySelector('input'))
box.checked = counts(window)
box.disabled = askedNotTo(window)
const said = /** @type {HTMLElement} */ (room.querySelector('[data-asked]'))
said.hidden = !box.disabled
box.addEventListener('change', () => choose(window, box.checked))
room.hidden = false
