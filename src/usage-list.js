// What may be told of how Shelfworn is used, and where that starts off: nothing leaves that is not written here, and
// docs/privacy.md says the same. Pure: the page decides with it, and desktop/usage.mjs looks at it all again on the way out.

/**
 * Where it stays off until the person turns it on, by the country the device is set to or by its time zone. One line each:
 * a line taken out is a place where it starts on, and docs/privacy.md, which names it, changes with it.
 */
export const OFF = [
  { name: 'Europe', zones: /^(Europe\/|Arctic\/|Atlantic\/(Reykjavik|Faroe|Faeroe|Canary|Madeira|Azores)$|Africa\/Ceuta$|Asia\/(Nicosia|Famagusta|Istanbul)$|America\/(Cayenne|Guadeloupe|Martinique|Marigot)$|Indian\/(Reunion|Mayotte)$)/, countries: 'AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GF GG GI GP GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MF MK MQ MT NL NO PL PT RE RO RS RU SE SI SJ SK SM TR UA VA XK YT' },
  { name: 'Canada', zones: /^(Canada\/|America\/(Toronto|Montreal|Nipigon|Thunder_Bay|Rainy_River|Atikokan|Coral_Harbour|Iqaluit|Pangnirtung|Vancouver|Creston|Dawson_Creek|Fort_Nelson|Edmonton|Yellowknife|Inuvik|Cambridge_Bay|Winnipeg|Rankin_Inlet|Resolute|Regina|Swift_Current|Halifax|Glace_Bay|Moncton|Goose_Bay|Blanc-Sablon|St_Johns|Whitehorse|Dawson)$)/, countries: 'CA' },
  { name: 'South Korea', zones: /^Asia\/Seoul$/, countries: 'KR' },
  { name: 'China', zones: /^Asia\/(Shanghai|Urumqi|Chongqing|Chungking|Harbin|Kashgar)$/, countries: 'CN' }
]

/** Whether it starts off there. Where it is not known, it does. @param {string | null | undefined} zone as `Europe/Madrid` @param {string | null | undefined} country as `ES` */
export function startsOff(zone, country) {
  // A place is «region/city»: UTC and its like are nowhere.
  if (!zone?.includes('/') || zone.startsWith('Etc/')) return true
  const of = (country ?? '').toUpperCase()
  return OFF.some(({ zones, countries }) => zones.test(zone) || countries.split(' ').includes(of))
}

/** The kinds of file an error can name. */
const FILES = ['mp3', 'flac', 'm4a', 'ogg', 'opus', 'wav', 'aiff', 'cbz', 'cbr', 'cb7', 'cbt', 'pdf', 'epub', 'other']
/** What each can be: the whole of it. @type {Record<string, string[]>} */
export const LIST = {
  used: ['yes'],
  days: ['1', '2-3', '4-7'],
  first: ['song', 'comic', 'book'],
  'first-took': ['5 min', 'same day', 'later'],
  opened: ['music', 'comics', 'books'],
  finished: ['disc', 'comic', 'book'],
  view: ['wave', 'shelf', 'crate', 'floor', 'skewed'],
  feature: ['search', 'surprise', 'lyrics', 'turn by hand', 'closer', 'order'],
  by: ['mouse', 'keys', 'touch', 'controller'],
  changed: ['theme', 'language', 'lookups'],
  'shelf-in': ['2 s', '5 s', '15 s', 'more'],
  quality: ['low', 'medium', 'high', 'ultra', 'custom'],
  error: ['no shelf', 'page fell', 'graphics', 'format', 'unreadable', 'unopened', 'failed']
}
const APPS = ['installed', 'portable', 'android']
const TENURES = ['first week', '2-4', '5-12', '13+', 'before']
const SYSTEM = /^(Windows (10|11)|Android \d{1,2})$/

/** @typedef {{ name: string, value: string, week: string, app: string, version: string, system: string, tenure: string, file?: string }} Notice one fact alone: `week`, the Monday of its week; `tenure`, how many weeks ago it began; `file`, only with an error */

/** The Monday of a moment's week, as the person's clock has it: no other time is ever told. @param {number} time */
export function weekOf(time) {
  const day = new Date(time)
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7))
  return dayOf(day.getTime())
}
/** @param {number} time */
export function dayOf(time) {
  const day = new Date(time)
  return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-')
}
/** Weeks from one Monday to another. @param {string} from @param {string} to */
export const weeksBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / (7 * 86400000))
/** @param {number} weeks since the one it began in */
export const tenureOf = (weeks) => (weeks < 1 ? TENURES[0] : weeks < 4 ? TENURES[1] : weeks < 12 ? TENURES[2] : TENURES[3])

/** @param {unknown} said as a player names it */
function fileOf(said) {
  const name = String(said).toLowerCase()
  const known = /** @type {Record<string, string>} */ ({ alac: 'm4a', aac: 'm4a', vorbis: 'ogg', pcm: 'wav' })
  return Object.hasOwn(known, name) ? known[name] : FILES.includes(name) ? name : 'other'
}

/** The notice with only what is in the list, or null when it is not one. @param {any} said @returns {Notice | null} */
export function clean(said) {
  if (!said || typeof said !== 'object') return null
  const { name, value, week, app, version, system, tenure, file } = said
  if (![name, value, week, app, version, system, tenure].every((what) => typeof what === 'string')) return null
  if (!Object.hasOwn(LIST, name) || !LIST[name].includes(value)) return null
  if (!/^\d{4}-\d\d-\d\d$/.test(week) || new Date(week).getUTCDay() !== 1) return null
  if (!APPS.includes(app) || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version) || !SYSTEM.test(system) || !TENURES.includes(tenure)) return null
  return { name, value, week, app, version, system, tenure, ...(name === 'error' && file !== undefined ? { file: fileOf(file) } : {}) }
}
