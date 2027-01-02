// The app's texts, and the few the page says about its samples.
import { WORDS as APP } from '../../../src/words.js'

export { decadeIn, KEYS, LANGUAGES } from '../../../src/words.js'

/** The site is not in Japanese yet, as the app is: it answers in English. @param {string | null | undefined} wanted @returns {'en' | 'es'} */
export const languageFor = (wanted) => (/^es\b/i.test(wanted ?? '') ? 'es' : 'en')

// The sound of this page cannot be turned by hand, so its help does not say so, as the app's does. Its entrance has a button of its own for the sound.
export const WORDS = {
  en: { ...APP.en, menu_touches_sub: 'As you move', help_how: 'Choose a disc to open its case and pick a track, or take a comic, manga or book to turn it and read a few pages.', collection: 'A collection of sample CDs, comics, manga and books. Press ? for the keys', pile: '', silent: 'This sample has no music on it, only its case', unreadable: 'the music did not arrive. Check the connection and try again' },
  es: { ...APP.es, menu_touches_sub: 'Al moverte', help_how: 'Elige un disco para abrir su caja y elige un tema, o saca un cómic, manga o libro para girarlo y leer unas páginas.', collection: 'Una colección de CDs, cómics, manga y libros de muestra. Con ? se ven las teclas', pile: '', silent: 'Esta muestra no tiene música, solo su caja', unreadable: 'la música no llegó. Revisa la conexión y prueba de nuevo' }
}