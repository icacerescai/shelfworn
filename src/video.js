// The video settings: what is drawn and how finely, kept from one day to the next, and the preset a PC gets
// the first time. Pure: node --test can check it. What each setting does is the stage's and the page's.
import { LIGHT } from './quality.js'

/** @typedef {{ scale: number, aa: number, glass: 'full' | 'simple', shine: 'off' | 'soft' | 'full', shadows: 'off' | 'on', detail: number, cap: number }} Values */
/** @typedef {'low' | 'medium' | 'high' | 'ultra'} Preset */
/** @typedef {{ preset: Preset | 'auto' | 'custom', values: Values, picked: Preset | null, card: string }} Settings `picked`: what Automatic chose for `card`, once it measured */

/**
 * What each setting can be, from the lightest to the finest.
 * `scale`: the pixels drawn for each of the screen's, each way; `aa`: samples of each, for the thin edges of the plastic;
 * `glass`: the plastic's reflections in the rings of the corners, or only its bevels; `shine`: the colours the track of a disc
 * sends back; `shadows`: the soft shade and haze around the picture; `detail`: how many cases, the nearest, are drawn at
 * their best (0: all); `cap`: pictures a second at most (0: as many as the screen has).
 */
export const CHOICES = {
  scale: [0.5, 0.62, 0.8, 1, 1.25, 1.5],
  aa: [0, 2, 4, 8],
  glass: ['simple', 'full'],
  shine: ['off', 'soft', 'full'],
  shadows: ['off', 'on'],
  detail: [3, 6, 12, 0],
  cap: [30, 60, 120, 0]
}
/** @type {(keyof Values)[]} In the order the menu shows them. */
export const KEYS = ['scale', 'aa', 'glass', 'shine', 'shadows', 'detail', 'cap']

/** @type {Record<Preset, Values>} High is how the page has always drawn. */
export const PRESETS = {
  low: { scale: 1, aa: 2, glass: 'simple', shine: 'soft', shadows: 'off', detail: 6, cap: 60 },
  medium: { scale: 1, aa: 4, glass: 'full', shine: 'soft', shadows: 'on', detail: 12, cap: 60 },
  high: { scale: 1.25, aa: 8, glass: 'full', shine: 'full', shadows: 'on', detail: 0, cap: 0 },
  ultra: { scale: 1.5, aa: 8, glass: 'full', shine: 'full', shadows: 'on', detail: 0, cap: 0 }
}
export const NAMES = /** @type {Preset[]} */ (Object.keys(PRESETS))

/** The steps down from a level when the pictures come late, as in LEVELS: [scale, samples]. */
const COARSER = [[1.25, 8], [1, 8], [1, 4], [0.8, 2], [0.62, 2]]
/** And for light drawing, which goes lower. */
const COARSER_LIGHT = [[1, 2], [0.8, 2], [0.62, 2], [0.5, 2], [0.5, 0]]

/**
 * The levels the page moves along as the card keeps up or not: the finest is what was asked for.
 * @param {Values} values @returns {import('./quality.js').Level[]}
 */
export function ladder({ scale, aa, glass }) {
  const clear = glass === 'simple'
  /** @type {import('./quality.js').Level} */
  let last = { sharp: scale, samples: aa, ...(clear ? { clear } : {}) }
  const all = [last]
  for (const [sharp, samples] of clear ? COARSER_LIGHT : COARSER) {
    if (sharp > scale) continue
    const next = { sharp, samples: Math.min(aa, samples), ...(clear ? { clear } : {}) }
    if (next.sharp >= last.sharp && next.samples >= last.samples) continue
    all.push((last = next))
  }
  const least = LIGHT[LIGHT.length - 1]
  if (clear && last.sharp === least.sharp && last.samples === least.samples) last.moving = least.moving
  return all
}

/**
 * Starting level and modest stepping for the current video settings, so switching between Simple and Full
 * glass updates quality behaviour live without restarting.
 * @param {{ values: Values, preset: Settings['preset'], away: boolean, levels: number }} what
 */
export function qualityMode({ values, preset, away, levels }) {
  const modest = values.glass === 'simple' && !away
  const start = preset === 'auto' ? Math.min(levels - 1, modest ? 3 : away ? 2 : 0) : 0
  return { modest, start }
}

/** @param {Values} a @param {Values} b */
export const same = (a, b) => KEYS.every((key) => a[key] === b[key])

/** The preset some values are, or null. @param {Values} values @returns {Preset | null} */
export const presetOf = (values) => NAMES.find((name) => same(PRESETS[name], values)) ?? null

/** Where it starts when nobody has said. @type {Settings} */
export const FIRST = { preset: 'auto', values: PRESETS.high, picked: null, card: '' }

/** What the settings are, as they are written down: each of them only if it is one of the choices. @param {string | null | undefined} text @returns {Settings} */
export function read(text) {
  /** @type {Record<string, any>} */
  let found
  try {
    found = JSON.parse(text ?? '')
  } catch {
    return FIRST
  }
  if (!found || typeof found !== 'object') return FIRST
  /** @type {Settings['preset']} */
  const preset = found.preset === 'custom' || found.preset === 'auto' || NAMES.includes(found.preset) ? found.preset : 'auto'
  /** @type {Preset | null} */
  const picked = NAMES.includes(found.picked) ? found.picked : null
  const card = typeof found.card === 'string' ? found.card.slice(0, 200) : ''
  const values = /** @type {Values} */ ({ ...PRESETS.high })
  for (const key of KEYS) if (found.values && /** @type {any[]} */ (CHOICES[key]).includes(found.values[key])) /** @type {any} */ (values)[key] = found.values[key]
  const named = NAMES.find((name) => name === preset)
  return { preset, values: preset === 'custom' ? values : named ? PRESETS[named] : PRESETS.high, picked, card }
}

/** @param {Settings} settings */
export const write = (settings) => JSON.stringify(settings)

/**
 * What is drawn with. Automatic is what it measured on this card, and until it has, what a card of this kind has been given.
 * @param {Settings} settings @param {string} card as the browser tells it @param {(card: string) => boolean} modest
 * @returns {Values}
 */
export function valuesOf({ preset, values, picked, card: measured }, card, modest) {
  if (preset === 'custom') return values
  if (preset !== 'auto') return PRESETS[preset]
  if (picked && measured === card) return PRESETS[picked]
  return PRESETS[modest(card) ? 'low' : 'high']
}

/**
 * Changes one setting: the others stay, and what is left is a preset if it happens to be one.
 * @param {Settings} settings @param {Values} now what is drawn with @template {keyof Values} K @param {K} key @param {Values[K]} value @returns {Settings}
 */
export function change(settings, now, key, value) {
  if (!(/** @type {any[]} */ (CHOICES[key]).includes(value))) return settings
  const values = { ...now, [key]: value }
  return { ...settings, preset: 'custom', values }
}

/** Takes a preset, or Automatic (which measures again). @param {Settings} settings @param {Preset | 'auto'} preset @returns {Settings} */
export const choose = (settings, preset) => (preset === 'auto' ? { ...settings, preset, values: PRESETS.high, picked: null } : { ...settings, preset, values: PRESETS[preset] })

// --- Automatic ---------------------------------------------------------------------------------------------

/**
 * How long a picture takes in each preset, in High's: measured on the two cards of the developer's PC (an RTX 3060 laptop
 * and an Intel UHD) at 1080p, and on software drawing. See tools/weak.mjs and tools/video.mjs.
 * @type {Record<Preset, number>}
 */
export const COST = { low: 0.4, medium: 0.7, high: 1, ultra: 1.4 }

/** Milliseconds of each picture that leave room for the browser's own work, at the pace of the screen. @param {number} screen milliseconds one of its pictures takes */
export const budget = (screen) => Math.max(8, Math.min(screen, 1000 / 30) * 0.8 - 1.5)

/**
 * The finest preset whose pictures would still come in time, given how long High's take.
 * @param {{ ms: number, screen: number, modest: boolean }} what `ms`: a whole picture in High, until the card is done with it; `screen`: what one of the screen's takes
 * @returns {Preset}
 */
export function pick({ ms, screen, modest }) {
  if (modest) return 'low'
  const room = budget(screen)
  for (const name of /** @type {Preset[]} */ (['ultra', 'high', 'medium'])) if (ms * COST[name] <= room) return name
  return 'low'
}

/** The pictures a second are as many as the cap says, with the picture that is not owed let go. @param {number} cap pictures a second, 0 for no cap @returns {number} the milliseconds between two */
export const every = (cap) => (cap > 0 ? 1000 / cap : 0)

/**
 * Keeps a cap: of the screen's pictures, as many are left out as it takes. They are due at an even pace, whatever
 * the screen's own, so a screen of 144 under a cap of 60 draws 60 and not 48. @param {number} cap pictures a second, 0 for none
 * @returns {(t: number) => boolean} whether the picture of the screen at `t`, milliseconds, is left out
 */
export function cadence(cap) {
  const gap = every(cap)
  let due = 0
  return (t) => {
    if (!gap) return false
    // After a rest, or a late picture, it starts again from now: there is no catching up with what was not drawn.
    if (t - due > gap) due = t - 0.001
    if (t < due - 1.5) return true
    due += gap
    return false
  }
}
