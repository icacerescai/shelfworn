// Every setting there is, once: where it goes, what it is called, how it is now, and what changing it asks of the page.
// src/settings.js draws whatever is here. A new setting is one more row, and a section is seen when one of its rows is.
import { SHELF_ROWS } from './shelf-rows.js'
import { CHOICES, KEYS, NAMES } from './video.js'
import { SKINS, getSkin } from './skin.js'
import { THEMES } from './theme.js'
import { CREDIT, DISCORD, GITHUB, PRIVACY, SUPPORT } from './links.js'
import { TEXT_CHOICES, TEXT_SIZE, TEXT_WORDS } from './reader/text-tastes.js'
import { WORDS as READS } from './reader/words.js'
import { pct } from './parts.js'
import { sideFrom, SIDES } from './reading-side.js'
import { languageFor, LANGUAGES } from './words.js'

/**
 * What a row is drawn and asked with. `pad`: how a controller is used, or nothing without one; `updates`: somebody brings new versions;
 * `fingers`: it is used without a mouse; `keyboard`: there is one.
 * @typedef {{ now: import('./menu.js').Now, words: import('./menu.js').Words, page: import('./menu.js').Page, pad: boolean, updates: boolean, fingers: boolean, keyboard: boolean }} At
 * @typedef {(at: At) => string} Says
 * @typedef {{ id: string, name: Says, hint?: Says, shown?: (at: At) => boolean }} Named `hint`: a smaller line under its name
 * @typedef {Named & { kind: 'choice', options: readonly string[], says: (at: At, option: string) => string, value: (at: At) => string, set: (at: At, option: string) => void }} Choice one of a few
 * @typedef {Named & { kind: 'switch', value: (at: At) => boolean, set: (at: At, on: boolean) => void, off?: (at: At) => boolean }} Switch `off`: it waits for something else to be on
 * @typedef {Named & { kind: 'slider', step: number, says: Says, value: (at: At) => number, set: (at: At, level: number) => void, off?: (at: At) => boolean }} Slider from 0 to 1; `off`: it waits for something else to be on
 * @typedef {Named & { kind: 'steps', says: Says, less: (at: At) => void, more: (at: At) => void, canLess: (at: At) => boolean, canMore: (at: At) => boolean, lessSays: Says, moreSays: Says, reset?: (at: At) => void, canReset?: (at: At) => boolean, resetSays?: Says }} Steps
 * @typedef {Named & { kind: 'action', act: (at: At) => void }} Action
 * @typedef {Named & { kind: 'link', href: (at: At) => string }} Link a page outside, in the browser
 * @typedef {Named & { kind: 'page', rows: Row[], title?: Says }} Deeper more rows, one step further in; `title`: what it is called there, when it is not its name
 * @typedef {Named & { kind: 'held', act: (at: At) => void }} Held a page that is a panel of others: `act` asks for it
 * @typedef {Named & { kind: 'text' }} Text only to be read
 * @typedef {Named & { kind: 'fact', says: Says }} Fact a name and what it is
 * @typedef {{ kind: 'own', id: string, shown?: (at: At) => boolean }} Own drawn by whoever makes it
 * @typedef {Choice | Switch | Slider | Steps | Action | Link | Deeper | Text | Fact | Held | Own} Row
 * @typedef {{ title?: Says, rows: Row[] }} Group
 * @typedef {{ id: 'general' | 'appearance' | 'sound' | 'reading' | 'controls' | 'updates' | 'support' | 'about', icon: string, groups: Group[] }} Section
 */

/** Named by one of the page's words. @param {string} key @returns {Says} */
const word = (key) => ({ words }) => /** @type {Record<string, string>} */ (words)[key]
const tongue = (/** @type {At} */ { now }) => languageFor(now.language)
/** Whether there are any on the shelf; before that is known, it is taken for granted. @param {...string} media @returns {(at: At) => boolean} */
const has = (...media) => ({ now }) => !now.media?.length || media.some((m) => now.media?.includes(m))
const worn = (/** @type {At} */ { now }) => now.worn ?? { on: true, level: 0.5 }
const text = (/** @type {At} */ { now }) => /** @type {NonNullable<typeof now.text>} */ (now.text)
const reads = (/** @type {At} */ at) => READS[tongue(at)]
/** @type {{ [key: string]: (at: At, value: string) => string }} */
const VIDEO_SAYS = {
  scale: ({ now }, v) => pct(Number(v), now.language),
  aa: ({ words }, v) => (Number(v) ? `${v}×` : words.video_off),
  detail: ({ words }, v) => (Number(v) ? v : words.video_all),
  cap: ({ words }, v) => (Number(v) ? v : words.video_screen)
}

const video = KEYS.map(/** @returns {Choice} */ (key) => ({
  kind: 'choice', id: key, name: word(`video_${key}`),
  options: CHOICES[key].map(String), says: (at, v) => (VIDEO_SAYS[key] ?? ((at, v) => word(`video_${v}`)(at)))(at, v),
  value: ({ now }) => String(now.video.values[key]),
  set: ({ page }, v) => page.video.set(key, typeof CHOICES[key][0] === 'number' ? Number(v) : v),
  shown: ({ now }) => now.video.shape || !['scale', 'aa', 'glass'].includes(key)
}))
const tastes = /** @type {const} */ (['light', 'sound']).map(/** @returns {Slider} */ (which) => ({
  kind: 'slider', id: which, step: 0.05, name: (at) => reads(at)[which],
  value: ({ now }) => now.tastes?.[which] ?? 0, set: ({ page }, level) => page.taste?.(which, level),
  says: (at) => (at.now.tastes?.[which] ? pct(at.now.tastes[which], at.now.language) : reads(at).off)
}))
const letters = /** @type {const} */ (['font', 'margin', 'theme']).map(/** @returns {Choice} */ (key) => ({
  kind: 'choice', id: key, name: (at) => TEXT_WORDS[tongue(at)][key], options: TEXT_CHOICES[key],
  says: (at, option) => TEXT_WORDS[tongue(at)][/** @type {'serif'} */ (option)],
  value: (at) => text(at)[key], set: ({ page }, option) => page.text?.({ [key]: option }), shown: has('books')
}))

/** The website has one look, and offers none. @type {Choice} */
const theme = {
  kind: 'choice', id: 'look_theme', name: word('look_theme'), options: THEMES, says: (at, option) => word(`look_theme_${option}`)(at),
  value: ({ page }) => page.looks?.look_theme.now() ?? '', set: ({ page }, option) => page.looks?.look_theme.set(option), shown: ({ page }) => Boolean(page.looks)
}

/** @type {Section[]} */
export const SECTIONS = [
  { id: 'general', icon: 'sliders', groups: [
    { rows: [{ kind: 'choice', id: 'language', name: word('language'), options: Object.keys(LANGUAGES), says: (_, to) => LANGUAGES[languageFor(to)], value: ({ now }) => now.language, set: ({ page }, to) => page.speak(to), shown: ({ now }) => now.speaks !== false }] },
    { rows: [
      { kind: 'page', id: 'unopened', name: ({ now, words }) => (now.unopened === 1 ? words.unopened_one : words.unopened.replace('{n}', String(now.unopened ?? 0))), title: word('unopened_title'), rows: [{ kind: 'own', id: 'left' }], shown: ({ now }) => Boolean(now.unopened) },
      { kind: 'held', id: 'folders', name: word('where_collection'), act: ({ page }) => page.act.folders(), shown: ({ now }) => now.folders }
    ] },
    { rows: [{ kind: 'action', id: 'forgetUses', name: word('forget_uses'), hint: word('forget_uses_hint'), act: ({ page }) => page.act.forgetUses() }] }
  ] },
  { id: 'appearance', icon: 'look', groups: [
    { rows: [theme] },
    { rows: [
      { kind: 'choice', id: 'skin', name: word('menu_case_style'), options: SKINS, says: ({ words }, skin) => /** @type {Record<string, string>} */ (words)[`skin_${skin}`], value: getSkin, set: ({ page }, skin) => page.skin?.(skin), shown: has('music') },
      { kind: 'switch', id: 'worn', name: word('set_worn'), value: (at) => worn(at).on, set: (at, on) => at.page.wear?.({ ...worn(at), on }) },
      { kind: 'slider', id: 'wornLevel', step: 0.5, name: word('menu_worn_level'), value: (at) => worn(at).level, set: (at, level) => at.page.wear?.({ ...worn(at), level }), says: (at) => word(`worn_${worn(at).level * 2}`)(at), off: (at) => !worn(at).on }
    ] },
    { rows: [
      { kind: 'switch', id: 'full', name: word('menu_full'), value: ({ now }) => now.full, set: ({ page }) => page.act.full(), shown: ({ now }) => now.canFill },
      { kind: 'switch', id: 'awake', name: word('set_awake'), value: ({ now }) => Boolean(now.awake), set: ({ page }, on) => page.awake?.(on), shown: ({ page }) => Boolean(page.awake) },
      { kind: 'choice', id: 'shelfRows', name: word('set_shelf_rows'), hint: word('set_shelf_rows_hint'), options: SHELF_ROWS.map(String), says: (_, n) => n, value: ({ now }) => String(now.shelfRows ?? 1), set: ({ page }, n) => page.shelfRows?.(Number(n)), shown: ({ page }) => Boolean(page.shelfRows) },
      { kind: 'switch', id: 'guides', name: word('menu_guides'), value: ({ now }) => now.guides, set: ({ page }) => page.act.guides() },
      { kind: 'switch', id: 'zoomViews', name: word('set_zoom_views'), hint: (at) => word(at.pad ? 'set_zoom_views_pad' : at.fingers ? 'set_zoom_views_touch' : 'set_zoom_views_mouse')(at), value: ({ now }) => Boolean(now.zoomViews), set: ({ page }, on) => page.zoomViews?.(on) }
    ] },
    { rows: [
      {
        kind: 'choice', id: 'preset', name: word('menu_video_quality'), options: ['auto', ...NAMES], says: ({ words }, preset) => /** @type {Record<string, string>} */ (words)[`video_${preset}`],
        value: ({ now }) => now.video.preset, set: ({ page }, preset) => page.video.choose(/** @type {'auto'} */ (preset)),
        hint: ({ now: { video }, words }) => (video.preset === 'custom' ? words.video_custom : video.preset !== 'auto' || !video.shape ? '' : video.picked ? words.video_picked.replace('{preset}', words[/** @type {'video_low'} */ (`video_${video.picked}`)]) : '')
      },
      { kind: 'page', id: 'fine', name: word('menu_fine_video'), rows: video }
    ] }
  ] },
  { id: 'sound', icon: 'loud', groups: [
    { rows: [
      { kind: 'switch', id: 'touches', name: word('menu_touches'), hint: word('menu_touches_sub'), value: ({ now }) => now.touches, set: ({ page }) => page.act.touches() },
      { kind: 'switch', id: 'opening', name: word('menu_opening'), value: ({ now }) => now.opening !== false, set: ({ page }, on) => page.openingSound?.(on), off: ({ now }) => !now.touches, shown: ({ page }) => Boolean(page.openingSound) },
      { kind: 'slider', id: 'touchLevel', step: 0.01, name: word('menu_touch_volume'), value: ({ now }) => now.touchLevel, set: ({ page }, level) => page.touchVolume(level), says: ({ now }) => pct(now.touchLevel, now.language), off: ({ now }) => !now.touches }
    ] },
    { rows: [
      { kind: 'slider', id: 'vibration', step: 0.05, name: word('set_vibration'), value: ({ now }) => now.vibration ?? 0, set: ({ page }, level) => page.vibration?.(level), says: ({ now, words }) => (now.vibration ? pct(now.vibration, now.language) : words.video_off), shown: ({ now }) => now.vibration !== undefined }
    ] }
  ] },
  { id: 'reading', icon: 'book', groups: [
    { rows: [
      { kind: 'choice', id: 'side', name: word('set_side'), hint: word('set_side_hint'), options: SIDES, says: (at, to) => word(`side_${to}`)(at), value: ({ now }) => now.side ?? 'auto', set: ({ page }, to) => page.side?.(sideFrom(to)), shown: has('comics', 'books') }
    ] },
    { rows: [
      ...tastes.map((r) => ({ ...r, shown: has('comics', 'books') }))
    ] },
    { title: word('show_books'), rows: [
      {
        kind: 'steps', id: 'textSize', name: (at) => TEXT_WORDS[tongue(at)].size, says: (at) => `${text(at).size} px`, shown: has('books'),
        less: (at) => at.page.text?.({ size: Math.max(TEXT_SIZE.min, text(at).size - TEXT_SIZE.step) }), more: (at) => at.page.text?.({ size: Math.min(TEXT_SIZE.max, text(at).size + TEXT_SIZE.step) }),
        canLess: (at) => text(at).size > TEXT_SIZE.min, canMore: (at) => text(at).size < TEXT_SIZE.max, lessSays: word('set_smaller'), moreSays: word('set_larger')
      },
      ...letters
    ] }
  ] },
  { id: 'controls', icon: 'keys', groups: [
    { rows: [{ kind: 'action', id: 'tutorial', name: word('menu_guide'), act: ({ page }) => page.act.tutorial(), shown: ({ now }) => now.guide !== false }] },
    // The gestures have it among them; the website says something else here.
    { rows: [{ kind: 'text', id: 'how', name: word('help_how'), shown: ({ fingers, page }) => !fingers || !page.looks }] },
    { rows: [{ kind: 'own', id: 'pad', shown: ({ pad }) => pad }] },
    { rows: [{ kind: 'own', id: 'gestures', shown: ({ fingers }) => fingers }] },
    { rows: [{ kind: 'own', id: 'keys', shown: ({ keyboard }) => keyboard }] }
  ] },
  { id: 'updates', icon: 'update', groups: [{ rows: [{ kind: 'own', id: 'updates', shown: ({ updates }) => updates }] }] },
  { id: 'support', icon: 'support', groups: [{ rows: [
    { kind: 'link', id: 'support', name: word('menu_support_row'), href: () => SUPPORT }
  ] }] },
  { id: 'about', icon: 'about', groups: [
    { rows: [
      {
        kind: 'fact', id: 'version', name: () => 'Shelfworn',
        says({ words }) {
          const info = /** @type {{ shelfworn?: { version?: string, build?: string | null } }} */ (globalThis).shelfworn
          return [info?.version, info?.build ? `(${words.menu_test_build} ${info.build})` : ''].filter(Boolean).join(' ')
        }
      },
      { kind: 'link', id: 'credit', name: word('menu_credit'), href: () => CREDIT }
    ] },
    { rows: [
      { kind: 'switch', id: 'usage', name: word('usage_switch'), hint: word('usage_says'), value: ({ page }) => Boolean(page.usage?.on()), set: ({ page }, on) => void page.usage?.turn(on), shown: ({ page }) => Boolean(page.usage) },
      { kind: 'page', id: 'usageSent', name: word('usage_see'), rows: [
        .../** @type {const} */ (['usage_what', 'usage_once', 'usage_with', 'usage_never']).map(/** @returns {Text} */ (key) => ({ kind: 'text', id: key, name: word(key) })),
        { kind: 'own', id: 'sent' }
      ], shown: ({ page }) => Boolean(page.usage) }
    ] },
    { rows: [
      { kind: 'link', id: 'discord', name: () => 'Discord', href: () => DISCORD },
      { kind: 'link', id: 'github', name: () => 'GitHub', href: () => GITHUB },
      { kind: 'link', id: 'privacy', name: word('menu_privacy'), href: () => PRIVACY },
      { kind: 'action', id: 'report', name: word('menu_report'), act: ({ page }) => page.act.report(), shown: ({ now }) => now.reports }
    ] }
  ] }
]

/** All the rows of a section, those further in too. @param {Section} section @returns {Row[]} */
export const rowsOf = (section) => section.groups.flatMap((group) => group.rows.flatMap((row) => (row.kind === 'page' ? [row, ...row.rows] : [row])))
/** The sections that have something in them now. @param {At} at */
export const settingsShown = (at) => SECTIONS.filter((section) => rowsOf(section).some((row) => !row.shown || row.shown(at)))
