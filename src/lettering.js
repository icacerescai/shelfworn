// The lettering of discs, spines and lids, bundled so that Windows and Android show the same. One record always gets
// the same, and a shelf of them does not look like a single label: two plain faces for anything small, which is nearly
// all of it, and a serif besides for the large titles, whose fine strokes are lost at a small size.
// Their licences are beside them, in public/font/.

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'
const CYRILLIC = 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'

/** Family, file and the characters it has; a file whose characters are not said has all of its own. @type {[string, string, string?][]} */
export const FILES = [
  ['Schibsted Grotesk', '/font/schibsted-grotesk.woff2'],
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

/** As a canvas takes a font, with `{s}` for the pixels. */
const font = (/** @type {string} */ own) => `700 {s}px ${own}, ${SYSTEM}`
const GROTESK = font('"Schibsted Grotesk", "Atkinson Hyperlegible", "Inter"')
const LEGIBLE = font('"Atkinson Hyperlegible", "Inter"')

/** The list inside the lid is in one face on every record, the app's, in the weight it is asked in. @param {number} weight */
export const listFont = (weight) => GROTESK.replace('700', String(weight))

/** What a record's lettering is: `large` for its titles when they are printed big, `small` for all the rest. */
export const FACES = [{ large: GROTESK, small: GROTESK }, { large: LEGIBLE, small: LEGIBLE }, { large: font('"Literata"'), small: LEGIBLE }]

/** Brings the faces to a worker, which has none of the page's. One that does not come is drawn with the system's. @param {string[]} [only] these families, instead of all */
export const loadFaces = (only) => Promise.all(FILES.filter(([family]) => !only || only.includes(family)).map(([family, file, characters]) =>
  new FontFace(family, `url(${file})`, { weight: family === 'Schibsted Grotesk' ? '400 900' : '700', ...(characters ? { unicodeRange: characters } : {}) })
    .load()
    .then((face) => /** @type {any} */ (self).fonts.add(face))
    .catch((error) => console.warn(`The face ${family} did not come: ${error}`))
))
