// The keys screen: the same keys as a plain list, in groups that are read at a glance. What few need goes last, with no name.

/** @typedef {typeof import('./words.js').KEYS[number]} Line its keys, and what they do: a name of words.js */
/** @typedef {keyof typeof import('./words.js').WORDS.en} Word */

/** @type {{ name: Word | null, of: Word[] }[]} */
export const GROUPS = [
  { name: 'keys_music', of: ['help_space', 'help_skip', 'help_volume', 'help_mute', 'help_shuffle', 'help_lyrics', 'help_lines', 'help_locate', 'help_seek', 'help_tracks'] },
  { name: 'keys_discs', of: ['help_browse', 'help_surprise', 'help_enter', 'help_escape', 'help_turn', 'help_ends', 'help_read_zoom'] },
  { name: 'keys_views', of: ['help_views', 'help_order', 'help_guides', 'help_groups'] },
  { name: 'keys_window', of: ['help_full', 'help_menu', 'help_help'] },
  { name: null, of: ['help_zoom', 'help_reset', 'help_move'] }
]

/** @param {Word | null} name @param {Line[]} rows @param {Record<Word, string>} words */
function group(name, rows, words) {
  const make = (/** @type {string} */ tag, /** @type {(Node | string)[]} */ ...inside) => {
    const e = document.createElement(tag)
    e.append(...inside)
    return e
  }
  const list = make('dl', ...rows.flatMap(([keys, what]) => [make('dt', ...keys.map((key) => make('kbd', key))), make('dd', words[what])]))
  return make('section', ...(name ? [make('h2', words[name])] : []), list)
}
/** @param {Line[]} lines @param {Record<Word, string>} words @returns {HTMLElement[]} */
export const keyGroups = (lines, words) => GROUPS.map(({ name, of }) => group(name, lines.filter(([, what]) => of.includes(what)).sort((a, b) => of.indexOf(a[1]) - of.indexOf(b[1])), words))

/** @typedef {{ menu: string, left: string, right: string, accept: string, back: string, view: string, stickLeft: string, stickRight: string, play: string, lyrics: string, previous: string, next: string }} Buttons what a controller calls its own */
/** The same list, of the controller that is connected. @param {Buttons} of @param {Record<Word, string>} words */
export const padGroup = (of, words) => group('keys_pad', [
  [[of.accept], 'pad_accept'],
  [[of.back], 'pad_back'],
  [[of.play], 'pad_play'],
  [[of.lyrics], 'pad_lyrics'],
  [[words.pad_dpad, words.pad_left], 'pad_browse'],
  [[words.pad_right], 'pad_turn'],
  [[of.left, of.right], 'pad_sections'],
  [[of.previous, of.next], 'pad_skip'],
  [[of.stickLeft, of.stickRight], 'pad_zoom'],
  [[of.view], 'pad_line'],
  [[of.menu], 'pad_menu']
], words)
