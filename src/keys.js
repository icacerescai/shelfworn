// The keys screen: the same keys as a plain list, in groups that are read at a glance. What few need goes last.

import { padGlyph } from './parts.js'

/** @typedef {typeof import('./words.js').KEYS[number]} Line its keys, and what they do: a name of words.js */
/** @typedef {keyof typeof import('./words.js').WORDS.en} Word */

/** @type {{ name: Word, of: Word[] }[]} */
export const GROUPS = [
  { name: 'keys_music', of: ['help_space', 'help_skip', 'help_volume', 'help_mute', 'help_shuffle', 'help_lyrics', 'help_lines', 'help_locate', 'help_seek', 'help_tracks', 'help_discs'] },
  { name: 'keys_discs', of: ['help_browse', 'help_surprise', 'help_enter', 'help_escape', 'help_turn', 'help_ends', 'help_read_zoom'] },
  { name: 'keys_views', of: ['help_views', 'help_order', 'help_guides', 'help_groups'] },
  { name: 'keys_window', of: ['help_full', 'help_menu', 'help_help'] },
  { name: 'keys_size', of: ['help_zoom', 'help_reset', 'help_move'] }
]

/** @param {Word} name @param {[keys: (Node | string)[], what: Word][]} rows @param {Record<Word, string>} words */
function group(name, rows, words) {
  const make = (/** @type {string} */ tag, /** @type {(Node | string)[]} */ ...inside) => {
    const e = document.createElement(tag)
    e.append(...inside)
    return e
  }
  const list = make('dl', ...rows.flatMap(([keys, what]) => [make('dt', ...keys.map((key) => make('kbd', key))), make('dd', words[what])]))
  return make('section', make('h2', words[name]), list)
}
/**
 * A card with its title, and a line for each: what it is, what it does, and smaller, when it does so.
 * @param {string} title @param {{ is: (Node | string)[], does: string, when?: string }[]} rows
 */
export function told(title, rows) {
  const e = (/** @type {string} */ tag, /** @type {string} */ name, /** @type {(Node | string)[]} */ ...inside) => {
    const made = document.createElement(tag)
    if (name) made.className = name
    made.append(...inside)
    return made
  }
  return e('section', '', e('h3', 'set-title', title), e('dl', 'set-group', ...rows.map(({ is, does, when }) => e('div', 'told', e('dt', '', ...is), e('dd', '', does, ...(when ? [e('small', '', when)] : []))))))
}
/** @param {Line[]} lines @param {Record<Word, string>} words @returns {HTMLElement[]} */
export const keyGroups = (lines, words) => GROUPS.map(({ name, of }) => told(words[name], of.flatMap((what) => lines.filter((line) => line[1] === what)).map(([keys, what]) => ({
  is: keys.map((key) => Object.assign(document.createElement('kbd'), { textContent: key })), does: words[what], when: /** @type {Record<string, string>} */ (words)[`${what}_when`]
}))))

/** @typedef {ReturnType<typeof import('./parts.js').controllerLabels>} Buttons what a controller calls its own */
/** The same list, of the controller that is connected. @param {Buttons} of @param {Record<Word, string>} words */
export const padGroup = (of, words) => group('keys_pad', [
  [[padGlyph(of.accept)], 'pad_accept'],
  [[padGlyph(of.back)], 'pad_back'],
  [[padGlyph(of.play)], 'pad_play'],
  [[words.pad_dpad, words.pad_left], 'pad_browse'],
  [[`${words.pad_right} ↑↓`], 'pad_volume'],
  [[words.pad_right], 'pad_look'],
  [[of.left, of.right], 'pad_sections'],
  [[of.before, of.after], 'pad_medium'],
  [[of.menu], 'pad_menu']
], words)
