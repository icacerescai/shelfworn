// The app's texts, and the few the page says about its samples.
import { KEYS as APP_KEYS, WORDS as APP } from '../../../src/words.js'

export { decadeIn, languageFor, LANGUAGES } from '../../../src/words.js'

// The sound of this page cannot be turned by hand, so its help does not say so, as the app's does.
export const WORDS = {
  en: { ...APP.en, keys_discs: 'Discs', help_how: 'Choose a disc, open its case, and pick a track. Your music files stay where they are.', collection: 'A collection of sample CDs. Press ? for the keys', pile: '', silent: 'This sample has no music on it, only its case', unreadable: 'the music did not arrive. Check the connection and try again' },
  es: { ...APP.es, keys_discs: 'Discos', help_how: 'Elegí un disco, abrí su caja y elegí un tema. Tu música queda donde está.', collection: 'Una colección de CDs de muestra. Con ? se ven las teclas', pile: '', silent: 'Esta muestra no tiene música, solo su caja', unreadable: 'la música no llegó. Revisá la conexión y probá de nuevo' }
}
/** Only the three views and CD actions the page shows. */
export const KEYS = APP_KEYS.filter(([, what]) => what !== 'help_read_zoom').map((line) => (line[1] === 'help_views' ? /** @type {typeof line} */ ([['3', '5', '6'], 'help_views']) : line))
