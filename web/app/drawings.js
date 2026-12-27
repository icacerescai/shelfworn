// What each goal is, seen before it is read: small drawings, made here so that they weigh nothing to bring.
// What moves in them has a class: `turn` goes round, `wipe` uncovers.

const CREAM = '#f5ebdd', PINK = '#e0568f', NIGHT = '#17121c', INK = '#241a30'

/** From one edge of the disc to the other. */
const BANDS = [[224, 86, 143], [246, 166, 107], [245, 235, 221], [122, 150, 200], [69, 58, 120]]
/** The order in which the squares of a screen of few colours take the next one. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const rgb = (/** @type {number[]} */ c) => `rgb(${c})`

/** The disc in big squares of five colours, as a console of then would have shown it. */
function squares() {
  const S = 4
  let all = ''
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
    const [dx, dy] = [x * S + S / 2 - 48, y * S + S / 2 - 48]
    const r = Math.hypot(dx, dy)
    if (r > 43 || r < 7) continue
    const along = ((dx + dy) / 122 + 0.5) * (BANDS.length - 1)
    const band = Math.min(BANDS.length - 1, Math.floor(along + (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16))
    all += `<path fill="${r < 15 ? (r < 11 ? '#5c5168' : CREAM) : rgb(BANDS[band])}" d="M${x * S} ${y * S}h${S}v${S}h-${S}z"/>`
  }
  return all
}
/** The same five colours without squares, on a disc. @param {string} id */
const sheen = (id) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="17.5" y1="17.5" x2="78.5" y2="78.5">${BANDS.map((c, i) => `<stop offset="${i / (BANDS.length - 1)}" stop-color="${rgb(c)}"/>`).join('')}</linearGradient>`
const smooth = (/** @type {string} */ id) => `<g fill="none"><circle cx="48" cy="48" r="29" stroke="url(#${id})" stroke-width="28"/><circle cx="48" cy="48" r="13" stroke="${CREAM}" stroke-width="4"/><circle cx="48" cy="48" r="9" stroke="#5c5168" stroke-width="4"/></g>`
const cds = () => `<defs>${sheen('d-cds')}</defs><g class="turn">${smooth('d-cds')}</g>`
const looks = () => `<defs>
  ${sheen('d-looks')}
  <clipPath id="d-half"><path class="wipe" d="M50 0h60v96H50z"/></clipPath>
  <clipPath id="d-rest"><path d="M0 0h46v96H0z"/></clipPath></defs>
  <g clip-path="url(#d-rest)" >${smooth('d-looks')}</g>
  <g clip-path="url(#d-half)" shape-rendering="crispEdges">${squares()}</g>`

const reel = (/** @type {number} */ x) => `<g class="turn"><circle cx="${x}" cy="47" r="8" fill="${CREAM}"/><circle cx="${x}" cy="47" r="4.6" fill="${NIGHT}"/>${[0, 60, 120, 180, 240, 300].map((a) => `<path d="M${x - 0.9} 41.6h1.8v2.6h-1.8z" fill="${CREAM}" transform="rotate(${a} ${x} 47)"/>`).join('')}</g>`
const cassettes = () => `<rect x="4" y="18" width="88" height="60" rx="5" fill="#5c5168"/><rect x="4" y="18" width="88" height="60" rx="5" fill="none" stroke="#7d7089"/>
  <path d="M11 24h74v40H11z" fill="${CREAM}"/><path d="M11 24h74v9H11z" fill="${PINK}"/><path d="M16 28.5h34" stroke="${INK}" stroke-width="1.6"/><path d="M11 58h74v2.5H11z" fill="${PINK}"/>
  <rect x="19" y="36.5" width="58" height="21" rx="10.5" fill="${INK}"/><circle cx="31" cy="47" r="10" fill="#4a332f"/><path d="M41 41h14v12H41z" fill="${NIGHT}"/>${reel(31)}${reel(65)}
  <path d="M22 78l4-11h44l4 11z" fill="#453a50"/><circle cx="33" cy="73" r="1.7" fill="${NIGHT}"/><circle cx="63" cy="73" r="1.7" fill="${NIGHT}"/><circle cx="48" cy="72" r="1.4" fill="${NIGHT}"/>`

const vinyl = () => `<circle cx="44" cy="50" r="41" fill="#0d0a10" stroke="#5c5168"/>${[36, 32.5, 29, 25.5, 22].map((r) => `<circle cx="44" cy="50" r="${r}" fill="none" stroke="#3b3244" stroke-width="1"/>`).join('')}
  <path d="M44 50L22 15.5A41 41 0 0 1 38 9.5zM44 50L66 84.5A41 41 0 0 1 50 90.5z" fill="#fff" opacity=".13"/>
  <g class="turn"><circle cx="44" cy="50" r="15" fill="${PINK}"/><path d="M34 45.5l19-2.4.5 4-19 2.4z" fill="${CREAM}"/><path d="M36 55h14" stroke="${INK}" stroke-width="1.6"/></g><circle cx="44" cy="50" r="2" fill="${NIGHT}"/>
  <path d="M87 13v34L70 66" fill="none" stroke="${CREAM}" stroke-width="3" stroke-linejoin="round"/><path d="M72.5 59.5l4.5 4-8 9-4.5-4z" fill="${CREAM}"/><circle cx="87" cy="13" r="6.5" fill="#5c5168" stroke="${CREAM}" stroke-width="2"/>`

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

/** Further on: only the outline of each thing, and what tells it apart. */
const outline = (/** @type {string} */ edge, /** @type {string} */ inside) => `<g fill="none" stroke="#857a8e" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><g stroke-dasharray="3.5 3.5">${edge}</g>${inside}</g>`

/** @type {Record<string, () => string>} */
const DRAWINGS = {
  cds, comics, books, looks, cassettes, vinyl, android,
  video: () => outline('<rect x="9" y="5" width="46" height="62" rx="3"/>', '<path d="M15 5v62M28 27l15 9-15 9z"/>'),
  games: () => outline('<path d="M19 33h26c9 0 13 10 14 21 1 9-3 13-7 13-5 0-7-9-11-9H23c-4 0-6 9-11 9-4 0-8-4-7-13 1-11 5-21 14-21z"/>', '<path d="M20 40v10M15 45h10"/><circle cx="42" cy="48" r="1.8"/><circle cx="48" cy="42" r="1.8"/>')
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
