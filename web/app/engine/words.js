// The app's texts, and the few the page says about its samples.
import { KEYS as APP_KEYS, WORDS as APP } from '../../../src/words.js'

export { decadeIn, languageFor, LANGUAGES } from '../../../src/words.js'

// The sound of this page cannot be turned by hand, so its help does not say so, as the app's does. Its entrance has a button of its own for the sound.
export const WORDS = {
  en: { ...APP.en, menu_touches_sub: 'As you move', help_how: 'Choose a disc to open its case and pick a track, or take a comic, manga or book to turn it and read a few pages. Your files stay where they are.', collection: 'A collection of sample CDs, comics, manga and books. Press ? for the keys', pile: '', silent: 'This sample has no music on it, only its case', unreadable: 'the music did not arrive. Check the connection and try again' },
  es: { ...APP.es, menu_touches_sub: 'Al moverte', help_how: 'Elegí un disco para abrir su caja y elegí un tema, o sacá un cómic, manga o libro para girarlo y leer unas páginas. Tus archivos quedan donde están.', collection: 'Una colección de CDs, cómics, manga y libros de muestra. Con ? se ven las teclas', pile: '', silent: 'Esta muestra no tiene música, solo su caja', unreadable: 'la música no llegó. Revisá la conexión y probá de nuevo' }
}
/** Only the three views the page shows. */
export const KEYS = APP_KEYS.map((line) => (line[1] === 'help_views' ? /** @type {typeof line} */ ([['3', '5', '6'], 'help_views']) : line))
