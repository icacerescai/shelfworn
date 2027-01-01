// What the reader says, in each language.

const en = {
  page: 'Page {page} of {pages}', pages: 'Pages {first} and {last} of {pages}', go: 'Go to page', close: 'Close', pause: 'Pause the music', play: 'Play the music',
  look: 'Reading options', light: 'Warm light', sound: 'Paper sound', off: 'Off', bar: 'Reading', side: 'Reading side', rtl: 'Right to left', ltr: 'Left to right', asks: 'Which way is it read?', failed: 'Page {page} cannot be opened', zoom: 'Zoom', menu: 'Menu', before: 'Previous volume', after: 'Next volume', chapters: 'Chapters'
}
/** @type {typeof en} */
const es = {
  page: 'Página {page} de {pages}', pages: 'Páginas {first} y {last} de {pages}', go: 'Ir a la página', close: 'Cerrar', pause: 'Pausar la música', play: 'Reproducir la música',
  look: 'Opciones de lectura', light: 'Luz cálida', sound: 'Sonido del papel', off: 'No', bar: 'Lectura', side: 'Lado de lectura', rtl: 'De derecha a izquierda', ltr: 'De izquierda a derecha', asks: '¿Hacia dónde se lee?', failed: 'La página {page} no se puede abrir', zoom: 'Acercar', menu: 'Menú', before: 'Tomo anterior', after: 'Tomo siguiente', chapters: 'Capítulos'
}
export const WORDS = { en, es }

/** @param {string} text @param {Record<string, string | number>} values */
export const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, name) => String(values[name]))
