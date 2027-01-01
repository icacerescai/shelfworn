// What the site counts, for the owner's own Umami (docs/privacy.md says it in words). It is off until web/data/measure.json
// says otherwise. In some places, and for a browser that asks not to be followed, it counts only who turns it on. Everything it may say is written here:
// a fact of this list, with words of these, and nothing else. No name of a file, disc, book or folder can get through,
// nor anything a person typed.
import config from '../data/measure.json' with { type: 'json' }

const KINDS = ['disc', 'comic', 'book', 'pdf']
const COUNTS = ['0', '1-10', '11-100', '101-1000', '1000+']
/** @type {Record<string, Record<string, readonly string[]>>} */
export const FACTS = {
  door: {},
  door_press: {},
  signature_skipped: {},
  shelf_ready: { seconds: ['under 2', '2-4', '4-8', '8 or more'] },
  no_3d: { why: ['no webgl', 'lost', 'failed'] },
  first_open: { kind: KINDS },
  open: { kind: KINDS },
  song: {},
  page_turned: { kind: KINDS },
  view: { view: ['shelf', 'floor', 'crate', 'wall', 'flow', 'spread'] },
  theme: { theme: ['light', 'dark'] },
  language: { to: ['en', 'es'] },
  folder: { did: ['tapped', 'chosen', 'cancelled', 'failed', 'nothing'] },
  folder_holds: { discs: COUNTS, volumes: COUNTS, comics: COUNTS, books: COUNTS },
  download: { system: ['windows', 'portable', 'android'] },
  support_seen: {},
  donate: {},
  went_to: { to: ['github', 'discord'] },
  time_on_shelf: { minutes: ['under 1', '1-5', '5-15', '15 or more'] }
}

export const bucket = (/** @type {number} */ n) => (n < 1 ? '0' : n <= 10 ? '1-10' : n <= 100 ? '11-100' : n <= 1000 ? '101-1000' : '1000+')
export const seconds = (/** @type {number} */ s) => (s < 2 ? 'under 2' : s < 4 ? '2-4' : s < 8 ? '4-8' : '8 or more')
export const minutes = (/** @type {number} */ m) => (m < 1 ? 'under 1' : m < 5 ? '1-5' : m < 15 ? '5-15' : '15 or more')

/** What of a fact may go: null if it is no fact of the list; a word that is not of its list is left out. @param {string} fact @param {Record<string, unknown>} [with_] */
export function allowed(fact, with_ = {}) {
  if (!Object.hasOwn(FACTS, fact)) return null
  return Object.fromEntries(Object.entries(FACTS[fact]).flatMap(([key, words]) => (words.includes(/** @type {string} */ (with_[key])) ? [[key, with_[key]]] : [])))
}

/** Whether the browser asks not to be followed. @param {any} w */
export const askedNotTo = (w) => w.navigator.globalPrivacyControl === true || w.navigator.doNotTrack === '1' || w.doNotTrack === '1'

// Where nothing is counted until the person turns it on: Europe, and for now South Korea and China. The browser says
// where it is by its time zone and by the region of its language; nobody is asked, and no address is looked at.
/** Zones of Europe and of the Union that are not named Europe/. */
const EUROPE_ZONES = ['Atlantic/Reykjavik', 'Atlantic/Faroe', 'Atlantic/Faeroe', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Jan_Mayen', 'Arctic/Longyearbyen', 'Africa/Ceuta', 'Asia/Nicosia', 'Asia/Famagusta', 'Asia/Istanbul', 'America/Guadeloupe', 'America/Martinique', 'America/Cayenne', 'America/Marigot', 'Indian/Reunion', 'Indian/Mayotte']
const EUROPE = 'AD AL AT AX BA BE BG BY CH CY CZ DE DK EA EE ES EU FI FO FR GB GF GG GI GP GR HR HU IC IE IM IS IT JE LI LT LU LV MC MD ME MF MK MQ MT NL NO PL PT RE RO RS RU SE SI SJ SK SM TR UA VA XK YT 150'.split(' ')
/** To count in these two as anywhere else, empty both. */
const ALSO_OFF = { zones: ['Asia/Seoul', 'Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin', 'Asia/Kashgar'], regions: ['KR', 'CN'] }

/** Whether counting is off until turned on. No zone, or one of no place (UTC), says nothing of where: off. @param {string | undefined} zone @param {string | undefined} language */
export function offThere(zone, language) {
  if (!zone?.includes('/') || /^(Etc|Europe)\//.test(zone) || EUROPE_ZONES.includes(zone) || ALSO_OFF.zones.includes(zone)) return true
  let region
  try {
    region = new Intl.Locale(language ?? '').region
  } catch {
    return false // no language said: the zone has decided
  }
  return region !== undefined && (EUROPE.includes(region) || ALSO_OFF.regions.includes(region))
}

/** Where the person's own choice is kept, as 'on' or 'off'. It tells nobody apart. */
export const CHOICE = 'count-visits'
/** @param {any} w */
const chosen = (w) => {
  try {
    const said = w.localStorage.getItem(CHOICE)
    return said === 'on' || said === 'off' ? said === 'on' : null
  } catch {
    return null
  }
}
/** @param {any} w */
const zoneOf = (w) => {
  try {
    return w.Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return undefined
  }
}
/** Whether this browser's visits are counted: what the person chose; with no choice, off if it asks not to be followed, and else by the place. @param {any} w */
export const counts = (w) => chosen(w) ?? (!askedNotTo(w) && !offThere(zoneOf(w), w.navigator.language))
/** @param {any} w @param {boolean} on */
export const choose = (w, on) => w.localStorage.setItem(CHOICE, on ? 'on' : 'off')

/**
 * The one way anything is told. A page in a frame (one's own shelf) tells through the page around it.
 * @param {typeof config} how @param {any} w the window
 */
export function teller(how, w) {
  /** What was told before the counting script came. @type {[string, object][]} */
  const waiting = []
  const to = () => w.umami ?? (w.parent !== w ? w.parent?.umami : undefined)
  // Never the counting script's own title or address: the title of the page is the name of what is playing.
  const send = (/** @type {any} */ counter, /** @type {string} */ fact, /** @type {object} */ words) =>
    counter.track((/** @type {object} */ page) => ({ ...page, title: 'Shelfworn', url: (w.umami ? w : w.parent).location.pathname, name: fact, data: words }))
  return {
    tell(/** @type {string} */ fact, /** @type {Record<string, unknown>} */ with_ = {}) {
      const words = how.on && counts(w) ? allowed(fact, with_) : null
      if (!words) return
      const counter = to()
      if (counter) send(counter, fact, words)
      else if (waiting.length < 20) waiting.push([fact, words])
    },
    /** Brings the counting script, counts the page with where it came from, and takes that out of the address. @param {string} version */
    start(version) {
      const came = new URL(w.location.href)
      const clean = () => {
        const now = new URL(w.location.href)
        for (const key of [...now.searchParams.keys()]) if (key.startsWith('utm_')) now.searchParams.delete(key)
        if (now.href !== w.location.href) w.history.replaceState(w.history.state, '', now.pathname + now.search + now.hash)
      }
      if (!how.on || !counts(w)) return clean()
      const script = Object.assign(w.document.createElement('script'), { src: how.script, defer: true })
      for (const [key, value] of Object.entries({ 'data-website-id': how.id, 'data-domains': how.domains, 'data-auto-track': 'false', 'data-tag': version })) script.setAttribute(key, value)
      script.addEventListener('load', () => {
        // The address as it was when the page came: it may have been tidied since.
        const utm = new URLSearchParams([...came.searchParams].filter(([key]) => key.startsWith('utm_'))).toString()
        w.umami?.track((/** @type {object} */ page) => ({ ...page, title: 'Shelfworn', url: came.pathname + (utm && `?${utm}`) }))
        for (const [fact, words] of waiting.splice(0)) send(w.umami, fact, words)
        clean()
      })
      script.addEventListener('error', clean)
      w.document.head.append(script)
    }
  }
}

const own = teller(config, typeof window === 'undefined' ? { navigator: {}, parent: undefined } : window)
export const tell = own.tell
export const startCounting = own.start
