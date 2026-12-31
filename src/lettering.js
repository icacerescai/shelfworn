// The lettering of discs, spines and lids, bundled so that Windows and Android show the same. One record always gets
// the same, and a shelf of them does not look like a single label: two plain faces for anything small, which is nearly
// all of it, and a serif besides for the large titles, whose fine strokes are lost at a small size.
// Their licences are beside them, in public/font/.

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'
const CYRILLIC = 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'

// The letters of Polish, Turkish, Czech, French and the like that the app's own file is without: all that its face has of them.
const GROTESK_EXT = 'U+0100-017E,U+018F,U+0192,U+019D,U+01CD-01CE,U+01E6-01E7,U+01EA-01EB,U+01FA-01FF,U+0218-021B,U+0232-0233,U+0237,U+0259,U+0272,U+02BB-02BC,U+02C6-02C7,U+1E80-1E85,U+1E9E,U+1EA0-1EA1,U+1EB8-1EB9,U+1EBC-1EBD,U+1ECA-1ECD,U+1EE4-1EE5,U+1EF2-1EF3,U+1EF8-1EF9'

/** Family, file and the characters it has; a file whose characters are not said has all of its own. `rare`: it only comes for a record that has them. @type {[string, string, string?, 'rare'?][]} */
export const FILES = [
  ['Schibsted Grotesk', '/font/schibsted-grotesk.woff2'],
  ['Schibsted Grotesk', '/font/schibsted-grotesk-latin-ext.woff2', GROTESK_EXT, 'rare'],
  ['Atkinson Hyperlegible', '/font/atkinson-hyperlegible-latin.woff2', LATIN],
  ['Atkinson Hyperlegible', '/font/atkinson-hyperlegible-latin-ext.woff2', LATIN_EXT],
  ['Literata', '/font/literata-latin.woff2', LATIN],
  ['Literata', '/font/literata-latin-ext.woff2', LATIN_EXT],
  ['Literata', '/font/literata-cyrillic.woff2', CYRILLIC],
  // The Cyrillic of the two that have none.
  ['Inter', '/font/inter-cyrillic.woff2', CYRILLIC]
]

/** Japanese, Korean and Chinese are the system's own: a face with them all would weigh more than the app. */
const SYSTEM = '"Yu Gothic UI", "Malgun Gothic", "Microsoft YaHei UI", sans-serif'

/** A worker goes on answering a list of families as it did the first time, whatever face has come since. So once a rare one is here the lists end in one word more, which changes nothing but that. */
let again = ''
/** As a canvas takes a font, with `{s}` for the pixels. */
const font = (/** @type {string} */ own) => () => `700 {s}px ${own}, ${SYSTEM}${again}`
const GROTESK = font('"Schibsted Grotesk", "Atkinson Hyperlegible", "Inter"')
const LEGIBLE = font('"Atkinson Hyperlegible", "Inter"')

/** The list inside the lid is in one face on every record, the app's, in the weight it is asked in. @param {number} weight */
export const listFont = (weight) => GROTESK().replace('700', String(weight))

/** The families of a volume's, which are the app's own. */
export const volumeFamilies = () => `"Schibsted Grotesk", system-ui, sans-serif${again}`

/** What a record's lettering is: `large` for its titles when they are printed big, `small` for all the rest. */
export const FACES = [[GROTESK, GROTESK], [LEGIBLE, LEGIBLE], [font('"Literata"'), LEGIBLE]].map(([large, small]) => ({ get large() { return large() }, get small() { return small() } }))

/** @param {string} [ranges] as a style sheet has them @returns {RegExp} */
const anyOf = (ranges = '') => new RegExp(`[${ranges.replace(/U\+/g, '').split(',').map((r) => r.split('-').map((c) => `\\u{${c}}`).join('-')).join('')}]`, 'u')
/** The rare files, with what asks for each and, in a worker, their face. */
const RARE = FILES.filter(([, , , rare]) => rare).map((of) => ({ of, asks: anyOf(of[2]), face: /** @type {FontFace | null} */ (null) }))
/** Which rare files some words need. @param {string} words */
export const rareFor = (words) => RARE.filter(({ asks }) => asks.test(words.normalize()) || asks.test(words.normalize().toUpperCase()))
/** Brings what some words need and has not come yet: nothing, for nearly all of them. @param {string} words */
export const lettersFor = (words) => Promise.all(rareFor(words).map(({ of, face }) => face?.load().then(() => void (again = ', sans-serif')).catch((error) => console.warn(`${of[1]} did not come: ${error}`))))

/** @param {typeof FILES[number]} file */
const faceOf = ([family, file, characters]) => new FontFace(family, `url(${file})`, { weight: family === 'Schibsted Grotesk' ? '400 900' : '700', ...(characters ? { unicodeRange: characters } : {}) })
/** Brings the faces to a worker, which has none of the page's. One that does not come is drawn with the system's. @param {string[]} [only] these families, instead of all */
export function loadFaces(only) {
  const { fonts } = /** @type {any} */ (self)
  // The rare ones are only named.
  for (const one of RARE) if (!only || only.includes(one.of[0])) fonts.add(one.face ??= faceOf(one.of))
  return Promise.all(FILES.filter(([family, , , rare]) => !rare && (!only || only.includes(family))).map((file) =>
    faceOf(file).load().then((face) => fonts.add(face)).catch((error) => console.warn(`The face ${file[0]} did not come: ${error}`))))
}
