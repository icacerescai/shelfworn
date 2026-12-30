// What the reader says, in each language.

const en = {
  page: 'Page {page} of {pages}', pages: 'Pages {first} and {last} of {pages}', go: 'Go to page', close: 'Close', music: 'Music', pause: 'Pause the music', play: 'Play the music',
  look: 'Light and sound', light: 'Warm light', sound: 'Paper sound', off: 'Off', bar: 'Reading', rtl: 'Right to left', ltr: 'Left to right', asks: 'Which way is it read?', failed: 'Page {page} cannot be opened', zoom: 'Zoom', menu: 'Menu'
}
/** @type {typeof en} */
const es = {
  page: 'Página {page} de {pages}', pages: 'Páginas {first} y {last} de {pages}', go: 'Ir a la página', close: 'Cerrar', music: 'Música', pause: 'Pausar la música', play: 'Reproducir la música',
  look: 'Luz y sonido', light: 'Luz cálida', sound: 'Sonido del papel', off: 'No', bar: 'Lectura', rtl: 'De derecha a izquierda', ltr: 'De izquierda a derecha', asks: '¿Hacia dónde se lee?', failed: 'La página {page} no se puede abrir', zoom: 'Acercar', menu: 'Menú'
}
export const WORDS = { en, es }

/** @param {string} text @param {Record<string, string | number>} values */
export const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, name) => String(values[name]))
