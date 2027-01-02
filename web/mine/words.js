// The app's texts, where a page in a browser has something else to say.
import { WORDS as PC } from '../../src/words.js'
export { decadeIn, KEYS, languageFor, LANGUAGES } from '../../src/words.js'
import { MINE } from './says.js'

export const WORDS = {
  en: { ...PC.en, ...MINE.en.app },
  es: { ...PC.es, ...MINE.es.app },
  ja: { ...PC.ja, ...MINE.ja.app }
}
