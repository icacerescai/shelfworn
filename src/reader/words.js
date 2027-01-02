// What the reader says, in each language.

const en = {
  page: 'Page {page} of {pages}', stop: '. ', pages: 'Pages {first} and {last} of {pages}', go: 'Go to page', close: 'Close', pause: 'Pause the music', play: 'Play the music',
  look: 'Reading options', light: 'Warm light', sound: 'Paper sound', off: 'Off', bar: 'Reading', side: 'Reading side', rtl: 'Right to left', ltr: 'Left to right', asks: 'Which way is it read?', failed: 'Page {page} cannot be opened', zoom: 'Zoom', menu: 'Menu', before: 'Previous volume', after: 'Next volume', chapters: 'Chapters'
}
/** @type {typeof en} */
const es = {
  page: 'Página {page} de {pages}', stop: '. ', pages: 'Páginas {first} y {last} de {pages}', go: 'Ir a la página', close: 'Cerrar', pause: 'Pausar la música', play: 'Reproducir la música',
  look: 'Opciones de lectura', light: 'Luz cálida', sound: 'Sonido del papel', off: 'No', bar: 'Lectura', side: 'Lado de lectura', rtl: 'De derecha a izquierda', ltr: 'De izquierda a derecha', asks: '¿Hacia dónde se lee?', failed: 'La página {page} no se puede abrir', zoom: 'Acercar', menu: 'Menú', before: 'Tomo anterior', after: 'Tomo siguiente', chapters: 'Capítulos'
}
/** @type {typeof en} */
const ja = {
  page: '{page}/{pages} ページ', stop: '。', pages: '{first}-{last}/{pages} ページ', go: 'ページに移動', close: '閉じる', pause: '音楽を一時停止', play: '音楽を再生',
  look: '読書の設定', light: '暖色の明かり', sound: '紙の音', off: 'オフ', bar: '読書', side: '本を開く方向', rtl: '右開き (右から左へ)', ltr: '左開き (左から右へ)', asks: '右開きですか、左開きですか?', failed: '{page} ページを開けません', zoom: '拡大', menu: 'メニュー', before: '前の巻', after: '次の巻', chapters: '目次'
}
export const WORDS = { en, es, ja }

/** @param {string} text @param {Record<string, string | number>} values */
export const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, name) => String(values[name]))
