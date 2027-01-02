// The pages for who looks for one thing that Shelfworn does: each has an address and a title in the words people type.
// They are short and true: what the app does not do is said where it would change somebody's mind.

/** @typedef {'en' | 'es'} Language */
/**
 * @typedef {{
 *   at: string, title: string, description: string, link: string, heading: string, lead: string, more: string,
 *   picture: string, alt: string, opens: string, asked: [question: string, answer: string][], note?: string
 * }} Page `link`: what it is called on the download page; `picture`: a file of pictures/
 */

/** @type {Record<Language, { try_it: string, opens: string, files: [string, string], other: string }>} */
export const SHARED = {
  en: {
    try_it: 'Try it with your own folder',
    opens: 'What it opens',
    files: ['What happens to my files?', 'Shelfworn reads them where they are and does not change them. The app sends which parts you use and what fails, without titles or file names. You can turn that off in Settings, and in some countries it starts off.'],
    other: 'Español'
  },
  es: {
    try_it: 'Pruébalo con tu propia carpeta',
    opens: 'Qué abre',
    files: ['¿Qué pasa con mis archivos?', 'Shelfworn los lee donde están y no los cambia. La app envía qué partes usas y qué falla, sin títulos ni nombres de archivo. Puedes apagarlo en Ajustes, y en algunos países empieza apagado.'],
    other: 'English'
  }
}

/** @type {Record<Language, Page>[]} */
export const FIND = [
  {
    en: {
      at: '/pdf-reader-like-a-book/',
      title: 'PDF reader like a book, for Windows and Android',
      description: 'Open your PDFs as a book whose pages you turn. Try it in your browser with your own folder, or download it free for Windows and Android.',
      link: 'PDFs like a book',
      heading: 'Read your PDFs like a book',
      lead: 'Your PDF opens as a book on the screen, and you turn each page by dragging it with the mouse or a finger.',
      more: 'You choose a folder, and each PDF in it is a book on a shelf. A wide screen shows two pages at once, and a phone held upright shows one. The book opens again at the page where you left it.',
      picture: 'pdf.en', alt: 'A PDF open as a book in Shelfworn, with two illustrated pages and one more halfway through its turn',
      opens: 'PDF and EPUB. In an EPUB you also choose the size of the letters, the margins and the paper.',
      asked: [
        ['Will it open all my PDFs?', 'PDFs with a password or DRM do not open. A large one can take a while to open.'],
        ['Can I highlight or take notes?', 'Not yet. For now it is only for reading.']
      ]
    },
    es: {
      at: '/es/lector-de-pdf-como-libro/',
      title: 'Lector de PDF como libro, para PC y Android',
      description: 'Abre tus PDF como un libro y pasa las páginas. Pruébalo en el navegador con tu propia carpeta, o descárgalo gratis para Windows y Android.',
      link: 'PDF como libro',
      heading: 'Lee tus PDF como un libro',
      lead: 'Tu PDF se abre como un libro en la pantalla, y pasas cada página arrastrándola con el mouse o con el dedo.',
      more: 'Eliges una carpeta, y cada PDF que tiene es un libro en un estante. En una pantalla ancha ves dos páginas a la vez, y en el teléfono en vertical, una. El libro se vuelve a abrir en la página donde lo dejaste.',
      picture: 'pdf.es', alt: 'Un PDF abierto como libro en Shelfworn, con dos páginas ilustradas y otra a medio pasar',
      opens: 'PDF y EPUB. En un EPUB eliges también el tamaño de la letra, los márgenes y el papel.',
      asked: [
        ['¿Abre todos mis PDF?', 'Los PDF con contraseña o DRM no se abren. Uno grande puede tardar en abrirse.'],
        ['¿Puedo subrayar o tomar notas?', 'Todavía no. Por ahora es solo para leer.']
      ]
    }
  },
  {
    en: {
      at: '/cbz-cbr-comic-reader/',
      title: 'CBZ and CBR comic reader for Windows and Android',
      description: 'Your CBZ and CBR comics and manga on a 3D shelf, to read in either direction. Try it in your browser, or download it free for Windows and Android.',
      link: 'CBZ and CBR comics',
      heading: 'Your CBZ and CBR comics, on a shelf',
      lead: 'Your comics and manga stand on a 3D shelf with their covers, and you take one out, open it and read it there.',
      more: 'You turn the pages with the mouse, the keyboard, a gamepad or a finger. Each volume opens again at the page where you left it.',
      picture: 'comics.en', alt: 'A row of comic and manga volumes in Shelfworn, each with its cover and its spine',
      opens: 'CBZ, CBR, CB7, CBT, ZIP, PDF and folders of images.',
      asked: [
        ['Does it read manga from right to left?', 'Yes. If the file does not say its direction, Shelfworn asks you, and it remembers your answer for the whole series.'],
        ['Which files do not open?', 'Those with a password or DRM, and Kindle files.']
      ]
    },
    es: {
      at: '/es/lector-de-comics-cbz-cbr/',
      title: 'Lector de cómics CBZ y CBR para PC y Android',
      description: 'Tus cómics y manga en CBZ y CBR en un estante 3D, para leer en los dos sentidos. Pruébalo en el navegador, o descárgalo gratis para Windows y Android.',
      link: 'Cómics CBZ y CBR',
      heading: 'Tus cómics CBZ y CBR, en un estante',
      lead: 'Tus cómics y manga están en un estante 3D con sus tapas, y sacas uno, lo abres y lo lees ahí mismo.',
      more: 'Pasas las páginas con el mouse, el teclado, un gamepad o el dedo. Cada tomo se vuelve a abrir en la página donde lo dejaste.',
      picture: 'comics.es', alt: 'Una fila de tomos de cómic y manga en Shelfworn, cada uno con su tapa y su lomo',
      opens: 'CBZ, CBR, CB7, CBT, ZIP, PDF y carpetas de imágenes.',
      asked: [
        ['¿Lee manga de derecha a izquierda?', 'Sí. Si el archivo no dice en qué sentido va, Shelfworn te pregunta y recuerda tu respuesta para toda la serie.'],
        ['¿Qué archivos no abre?', 'Los que tienen contraseña o DRM, y los de Kindle.']
      ]
    }
  },
  {
    en: {
      at: '/music-like-cover-flow/',
      title: 'Music like Cover Flow, for Android and Windows',
      description: 'Go through your own albums disc by disc, on a 3D shelf. Try it in your browser with your own folder, or download it free for Windows and Android.',
      link: 'Music like Cover Flow',
      heading: 'Go through your music disc by disc',
      lead: 'Your albums become CDs in a row, and you go through them by their covers, much as in Cover Flow.',
      more: 'Take one out, open its case and press a track to play it. The row in the picture is called Cascade, and there are four other ways to lay out the shelf.',
      picture: 'music.en', alt: 'A row of CD cases in Shelfworn, one behind another, with the cover of each album printed on its disc',
      opens: 'FLAC, WAV, MP3, AAC, Ogg Vorbis and Opus. On Windows, also Apple Lossless and AIFF.',
      asked: [
        ['Does it play from streaming services?', 'No. It plays the music files you have on your PC or your phone.'],
        ['Is there an app for iPhone?', 'No. With iOS 18.4 or newer, you can open a folder in the version that runs in the browser.']
      ],
      note: 'Cover Flow is a name of Apple. Shelfworn has no connection with Apple.'
    },
    es: {
      at: '/es/musica-como-cover-flow/',
      title: 'Tu música como en Cover Flow, en Android y PC',
      description: 'Recorre tus propios álbumes disco por disco, en un estante 3D. Pruébalo en el navegador con tu carpeta, o descárgalo gratis para Windows y Android.',
      link: 'Música como en Cover Flow',
      heading: 'Recorre tu música disco por disco',
      lead: 'Tus álbumes se vuelven CD en una fila, y los recorres por sus tapas, de forma parecida a Cover Flow.',
      more: 'Saca uno, abre su caja y toca una canción para escucharla. La fila de la imagen se llama Cascada, y hay otras cuatro formas de ordenar el estante.',
      picture: 'music.es', alt: 'Una fila de cajas de CD en Shelfworn, una detrás de otra, con la tapa de cada álbum impresa en su disco',
      opens: 'FLAC, WAV, MP3, AAC, Ogg Vorbis y Opus. En Windows, también Apple Lossless y AIFF.',
      asked: [
        ['¿Reproduce música de servicios de streaming?', 'No. Reproduce los archivos de música que tienes en la PC o en el teléfono.'],
        ['¿Hay una app para iPhone?', 'No. Con iOS 18.4 o posterior puedes abrir una carpeta en la versión que funciona en el navegador.']
      ],
      note: 'Cover Flow es un nombre de Apple. Shelfworn no tiene relación con Apple.'
    }
  }
]
