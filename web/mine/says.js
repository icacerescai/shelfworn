// Every text of this page, in English and Spanish. `app`: what the app says in another way here.

/** @typedef {'en' | 'es'} Language */
const en = {
  title: 'Your own shelf, here',
  lead: 'Choose the folder with your music, comics or books. In a moment they are on a shelf you can pick up, play and read.',
  choose: 'Choose a folder', drop: 'or drop it anywhere on this page', drop_now: 'Let go: it stays on this device',
  stays: 'Your files stay on this device. Nothing is uploaded, nothing is installed, and there is no account.',
  how: 'How can I check?', how_says: 'Turn off your connection once your shelf is there: it goes on working. The page can only talk to this site, and it never sends a file, a name or a title.',
  many: 'This browser gives files, not folders: choose all you want on the shelf.',
  looking: 'Looking through the folder: {n} files so far', reading: '{n} on the shelf. Reading {read} of {total}',
  other: 'Choose another folder',
  none: 'There is nothing in “{folder}” that can go on the shelf: no music, comics, PDF or EPUB. Your files are fine. Choose another folder.',
  unread: 'There are files in “{folder}”, but none of them could be opened. They may be protected, damaged, or still in the cloud.',
  unchosen: 'No folder was chosen. If the browser did not accept yours, choose one inside it: some whole ones, such as Downloads, are not allowed.',
  denied: 'The browser was not allowed to read the folder, so the shelf is still closed. Nothing was lost. Try again and choose “Allow”, or choose another folder.',
  gone: 'The folder is not where it was. If it is on a drive, connect it and try again, or choose another folder.',
  back: 'Your shelf is here', back_says: '{n} things from {folders}, as you left them. Your browser may ask before it lets this page see the folder again.',
  open: 'Open my shelf', again: 'Choose {folders} again', again_says: '{n} things, as you left them. This browser does not remember folders: choose the same one and your places are kept.',
  twice: 'Your shelf is open in another tab. Close that one, then reload this page.',
  failed: 'The shelf could not be opened. Reload the page to try again.',
  script: 'Your own shelf needs JavaScript, which is turned off in this browser.',
  cannot: 'This browser cannot open your own shelf: it is missing something the page needs. A recent Chrome, Edge, Firefox or Safari can.',
  flat: 'This browser cannot draw the 3D shelf here. Hardware acceleration may be off in its settings, or another browser may do it.',
  unkept: 'This window does not let the page keep anything, not even on this device, and the shelf needs that. Try a window that is not private.',
  made: 'See the made-up shelf', other_language: 'Español', app_get: 'Shelfworn is also a free app for',
  forget: 'Forget this shelf', forget_says: 'Deletes what this browser keeps of your shelf. Your files are not touched.',
  app_title: 'In the app', app_says: 'It opens by itself with your folders, finds missing covers and lyrics if you want, and on Android keeps playing with the screen off.', app_windows: 'Shelfworn for Windows', app_android: 'Shelfworn for Android',
  app: {
    video_picked: 'Automatic chose {preset} for this device.', video_waiting: 'Automatic measures this device the first time.', closed: 'the browser does not let its folder be read',
    searching: 'Choose a folder.', found_none: 'Choose a folder.', format: 'this browser cannot play {format}',
    folder_closed: 'The browser does not let it be read. Choose it again.', folder_gone: '{path} is not open in this tab. Its discs are kept, but will not play', folder_shut: 'The browser does not let {path} be read. What it has is kept here, but will not open'
  }
}
/** @type {typeof en} */
const es = {
  title: 'Tu propio estante, acá',
  lead: 'Elegí la carpeta de tu música, tus cómics o tus libros. En un momento están en un estante para agarrarlos, escucharlos y leerlos.',
  choose: 'Elegir una carpeta', drop: 'o soltala en cualquier parte de esta página', drop_now: 'Soltala: se queda en este dispositivo',
  stays: 'Tus archivos se quedan en este dispositivo. No se sube nada, no se instala nada y no hay cuenta.',
  how: '¿Cómo lo compruebo?', how_says: 'Cortá la conexión cuando tu estante ya esté: sigue andando. La página solo puede hablar con este sitio, y nunca manda un archivo, un nombre ni un título.',
  many: 'Este navegador da archivos y no carpetas: elegí todos los que quieras en el estante.',
  looking: 'Mirando la carpeta: {n} archivos hasta ahora', reading: '{n} en el estante. Leyendo {read} de {total}',
  other: 'Elegir otra carpeta',
  none: 'En “{folder}” no hay nada que pueda ir al estante: ni música, ni cómics, ni PDF, ni EPUB. Tus archivos están bien. Elegí otra carpeta.',
  unread: 'En “{folder}” hay archivos, pero ninguno se pudo abrir. Pueden estar protegidos, dañados o todavía en la nube.',
  unchosen: 'No se eligió ninguna carpeta. Si el navegador no aceptó la tuya, elegí una que esté adentro: algunas enteras, como Descargas, no se permiten.',
  denied: 'El navegador no tuvo permiso para leer la carpeta, así que el estante sigue cerrado. No se perdió nada. Probá otra vez y elegí “Permitir”, o elegí otra carpeta.',
  gone: 'La carpeta no está donde estaba. Si está en un disco externo, conectalo y probá otra vez, o elegí otra carpeta.',
  back: 'Tu estante está acá', back_says: '{n} cosas de {folders}, como las dejaste. El navegador puede preguntar antes de dejar que esta página vuelva a ver la carpeta.',
  open: 'Abrir mi estante', again: 'Elegir {folders} otra vez', again_says: '{n} cosas, como las dejaste. Este navegador no recuerda carpetas: elegí la misma y se conserva por dónde ibas.',
  twice: 'Tu estante está abierto en otra pestaña. Cerrala y recargá esta página.',
  failed: 'El estante no se pudo abrir. Recargá la página para probar otra vez.',
  script: 'Tu propio estante necesita JavaScript, que está apagado en este navegador.',
  cannot: 'Este navegador no puede abrir tu propio estante: le falta algo que la página necesita. Un Chrome, Edge, Firefox o Safari reciente sí puede.',
  flat: 'Este navegador no puede dibujar el estante 3D acá. Puede que la aceleración por hardware esté apagada en su configuración, o que otro navegador sí pueda.',
  unkept: 'Esta ventana no deja que la página guarde nada, ni siquiera en este dispositivo, y el estante lo necesita. Probá en una ventana que no sea privada.',
  made: 'Ver el estante inventado', other_language: 'English', app_get: 'Shelfworn también es una app gratis para',
  forget: 'Olvidar este estante', forget_says: 'Borra lo que este navegador guarda de tu estante. Tus archivos no se tocan.',
  app_title: 'En la app', app_says: 'Se abre sola con tus carpetas, busca las tapas y letras que falten si querés, y en Android sigue sonando con la pantalla apagada.', app_windows: 'Shelfworn para Windows', app_android: 'Shelfworn para Android',
  app: {
    video_picked: 'Automático eligió {preset} para este dispositivo.', video_waiting: 'Automático mide este dispositivo la primera vez.', closed: 'el navegador no deja leer su carpeta',
    searching: 'Elegí una carpeta.', found_none: 'Elegí una carpeta.', format: 'este navegador no puede reproducir {format}',
    folder_closed: 'El navegador no deja leerla. Elegila otra vez.', folder_gone: '{path} no está abierta en esta pestaña. Sus discos se conservan, pero no suenan', folder_shut: 'El navegador no deja leer {path}. Lo que tiene se guarda acá, pero no se abre'
  }
}
export const MINE = { en, es }
