// Every text of this page, in English and Spanish. `app`: what the app says in another way here.
/** @typedef {'en' | 'es'} Language */
const en = {
  title: 'Your own shelf',
  lead: 'Pick a folder with your music, comics or books.',
  choose: 'Choose a folder', drop: 'or drop it here', drop_now: 'Drop it here',
  many: 'Choose the files you want on the shelf.',
  looking: 'Looking through the folder: {n} files', reading: 'Reading {read} of {total}',
  other: 'Choose another folder',
  none: 'There are no music, comic or book files in “{folder}”.',
  unread: 'None of the files in “{folder}” could be opened. They may be protected, damaged, or still in the cloud.',
  unchosen: 'If the browser did not accept your folder, choose one inside it.',
  denied: 'The browser did not let the folder be read. Try again and choose “Allow”.',
  gone: 'The folder is not there. If it is on a drive, connect it and try again.',
  back: 'Your shelf', back_says: '{n} things from {folders}',
  open: 'Open my shelf', again: 'Choose {folders} again', again_says: 'Choose the same folder to go on where you left off.',
  twice: 'Your shelf is open in another tab. Close that one, then reload this page.',
  failed: 'The shelf could not be opened. Reload the page to try again.',
  script: 'Turn on JavaScript to open your shelf.',
  cannot: 'This browser cannot open your shelf. Try a recent Chrome, Edge or Firefox.',
  flat: 'This browser cannot draw the 3D shelf. Turn on hardware acceleration in its settings, or try another browser.',
  unkept: 'The shelf cannot open in this window. Try one that is not private.',
  made: 'Try a sample shelf', other_language: 'Español', privacy: 'Privacy',
  forget: 'Forget this shelf', forget_says: 'Deletes this shelf from the browser, not your files.',
  app_windows: 'Shelfworn for Windows', app_android: 'Shelfworn for Android',
  app: {
    video_picked: 'Automatic chose {preset} for this device.', video_waiting: 'Automatic measures this device the first time.', closed: 'the browser does not let its folder be read',
    searching: 'Choose a folder.', found_none: 'Choose a folder.', format: 'this browser cannot play {format}',
    folder_closed: 'The browser does not let it be read. Choose it again.', folder_gone: '{path} is not open in this tab. Its discs will not play', folder_shut: 'The browser does not let {path} be read'
  }
}
/** @type {typeof en} */
const es = {
  title: 'Tu propio estante',
  lead: 'Elegí una carpeta con tu música, cómics o libros.',
  choose: 'Elegir una carpeta', drop: 'o soltala acá', drop_now: 'Soltala acá',
  many: 'Elegí los archivos que quieras en el estante.',
  looking: 'Mirando la carpeta: {n} archivos', reading: 'Leyendo {read} de {total}',
  other: 'Elegir otra carpeta',
  none: 'En “{folder}” no hay archivos de música, cómics ni libros.',
  unread: 'No se pudo abrir ningún archivo de “{folder}”. Pueden estar protegidos, dañados o todavía en la nube.',
  unchosen: 'Si el navegador no aceptó tu carpeta, elegí una que esté adentro.',
  denied: 'El navegador no dejó leer la carpeta. Probá otra vez y elegí “Permitir”.',
  gone: 'La carpeta no está. Si está en un disco externo, conectalo y probá otra vez.',
  back: 'Tu estante', back_says: '{n} cosas de {folders}',
  open: 'Abrir mi estante', again: 'Elegir {folders} otra vez', again_says: 'Elegí la misma carpeta para seguir donde estabas.',
  twice: 'Tu estante está abierto en otra pestaña. Cerrala y recargá esta página.',
  failed: 'El estante no se pudo abrir. Recargá la página para probar otra vez.',
  script: 'Activá JavaScript para abrir tu estante.',
  cannot: 'Este navegador no puede abrir tu estante. Probá con un Chrome, Edge o Firefox reciente.',
  flat: 'Este navegador no puede dibujar el estante 3D. Activá la aceleración por hardware en su configuración, o probá con otro.',
  unkept: 'El estante no se puede abrir en esta ventana. Probá en una que no sea privada.',
  made: 'Probá un estante de muestra', other_language: 'English', privacy: 'Privacidad',
  forget: 'Olvidar este estante', forget_says: 'Borra este estante del navegador, no tus archivos.',
  app_windows: 'Shelfworn para Windows', app_android: 'Shelfworn para Android',
  app: {
    video_picked: 'Automático eligió {preset} para este dispositivo.', video_waiting: 'Automático mide este dispositivo la primera vez.', closed: 'el navegador no deja leer su carpeta',
    searching: 'Elegí una carpeta.', found_none: 'Elegí una carpeta.', format: 'este navegador no puede reproducir {format}',
    folder_closed: 'El navegador no deja leerla. Elegila otra vez.', folder_gone: '{path} no está abierta en esta pestaña. Sus discos no suenan', folder_shut: 'El navegador no deja leer {path}'
  }
}
export const MINE = { en, es }
