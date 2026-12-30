// What each goal is, seen before it is read: small drawings, made here so that they weigh nothing to bring.
// What moves in them has a class: `turn` goes round.

const CREAM = '#f5ebdd', PINK = '#e0568f', NIGHT = '#17121c', INK = '#241a30'

/** From one edge of the disc to the other. */
const BANDS = [[224, 86, 143], [246, 166, 107], [245, 235, 221], [122, 150, 200], [69, 58, 120]]
const rgb = (/** @type {number[]} */ c) => `rgb(${c})`

/** The five colours, on a disc. @param {string} id */
const sheen = (id) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="17.5" y1="17.5" x2="78.5" y2="78.5">${BANDS.map((c, i) => `<stop offset="${i / (BANDS.length - 1)}" stop-color="${rgb(c)}"/>`).join('')}</linearGradient>`
const smooth = (/** @type {string} */ id) => `<g fill="none"><circle cx="48" cy="48" r="29" stroke="url(#${id})" stroke-width="28"/><circle cx="48" cy="48" r="13" stroke="${CREAM}" stroke-width="4"/><circle cx="48" cy="48" r="9" stroke="#5c5168" stroke-width="4"/></g>`
const cds = () => `<defs>${sheen('d-cds')}</defs><g class="turn">${smooth('d-cds')}</g>`
const android = () => `<rect x="24" y="3" width="48" height="90" rx="7" fill="#5c5168"/><rect x="24" y="3" width="48" height="90" rx="7" fill="none" stroke="#7d7089"/><rect x="28" y="9" width="40" height="76" rx="2" fill="${NIGHT}"/><path d="M43 89h10" stroke="${CREAM}" stroke-width="1.6" stroke-linecap="round"/>
  <defs>${sheen('d-android')}</defs><g class="turn"><g transform="translate(48 47) scale(.42) translate(-48 -48)">${smooth('d-android')}</g></g>`

const comics = () => `<rect x="5" y="18" width="86" height="64" rx="4" fill="#5c5168" stroke="#7d7089"/>
  <path d="M10 22h37v54H10zM49 22h37v54H49z" fill="${CREAM}"/>
  <path d="M10 76h37v3H10zM49 76h37v3H49z" fill="#cfc3b4"/>
  <path d="M48 20v59" stroke="${INK}" stroke-width="2.2"/>
  <rect x="14" y="26" width="29" height="22" fill="${PINK}" stroke="${INK}" stroke-width="1.5"/>
  <circle cx="28.5" cy="37" r="6" fill="${CREAM}"/>
  <rect x="14" y="52" width="13" height="20" fill="${NIGHT}" stroke="${INK}" stroke-width="1.5"/>
  <rect x="30" y="52" width="13" height="20" fill="#f6a66b" stroke="${INK}" stroke-width="1.5"/>
  <rect x="53" y="26" width="29" height="19" fill="${NIGHT}" stroke="${INK}" stroke-width="1.5"/>
  <circle cx="62" cy="35" r="4.2" fill="#f6a66b"/>
  <path d="M68 38l11-7M71 42l8-5" stroke="${CREAM}" stroke-width="1.2" opacity=".7"/>
  <rect x="53" y="49" width="29" height="23" fill="#e8dfd0" stroke="${INK}" stroke-width="1.5"/>
  <ellipse cx="67.5" cy="59" rx="10" ry="6" fill="${CREAM}" stroke="${INK}" stroke-width="1.4"/>
  <path d="M63 64l-2 4 5-3z" fill="${CREAM}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/>`

const books = () => `<path d="M54 82v11l4.5-3.2L63 93V82z" fill="${PINK}"/>
  <path d="M25 8h48a4 4 0 0 1 4 4v72H25a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z" fill="#5c5168" stroke="#7d7089"/>
  <path d="M25 8h7v76h-7a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z" fill="#453a50"/>
  <path d="M32 8v68" stroke="${INK}" stroke-width="1.6"/>
  <path d="M25 75h51v8H25a4 4 0 0 1 0-8z" fill="${CREAM}"/>
  <path d="M26 78.5h49M26 81h49" stroke="#cfc3b4" stroke-width="1"/>
  <path d="M19 78a6 6 0 0 0 6 6h52" fill="none" stroke="#7d7089" stroke-width="1.4"/>
  <rect x="40" y="19" width="29" height="20" rx="2" fill="${CREAM}"/>
  <path d="M45 26h19M45 32h13" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M40 48h29" stroke="#f6a66b" stroke-width="2" stroke-linecap="round"/>
  <path d="M40 55h18" stroke="${CREAM}" stroke-width="1.8" stroke-linecap="round" opacity=".65"/>
  <path d="M22 22h7M22 62h7" stroke="#f6a66b" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`

/** @type {Record<string, () => string>} */
const DRAWINGS = {
  cds, comics, books, android
}
/** @param {string} id @param {string} box */
export function drawing(id, box) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', box)
  svg.setAttribute('aria-hidden', 'true')
  svg.innerHTML = DRAWINGS[id]?.() ?? ''
  return svg
}
/** Whether there is a drawing of it. */
export const isDrawn = (/** @type {string} */ id) => id in DRAWINGS
