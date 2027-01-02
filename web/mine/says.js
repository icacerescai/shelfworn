// Every text of this page, in each language. `app`: what the app says in another way here.
/** @typedef {'en' | 'es' | 'ja'} Language */
const en = {
  title: 'Your own shelf',
  lead: 'Pick a folder with your music (FLAC, MP3), comics and manga (CBZ, CBR) or books (EPUB, PDF).',
  choose: 'Choose a folder', drop: 'or drop it here', drop_now: 'Drop it here',
  many: 'Choose the files you want on the shelf.',
  unheard: 'This browser opens your comics and books, but does not play MP3 or FLAC. Safari does from version 26.',
  looking: 'Looking through the folder: {n} files', reading: 'Reading {read} of {total}',
  opening: 'Opening your shelf',
  other: 'Choose another folder',
  none: 'There are no music, comic or book files in “{folder}”. Choose another folder or try the sample shelf.',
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
  made: 'Try a sample shelf', other_language: 'Español', privacy: 'Privacy', home: 'Home', download: 'Download', support: 'Support',
  nofolder: 'This iPhone or iPad cannot open a folder in the browser: that needs iOS 18.4 or newer.',
  forget: 'Forget this shelf', forget_says: 'Deletes this shelf from the browser, not your files.',
  app_windows: 'Shelfworn for Windows', app_android: 'Shelfworn for Android',
  app: {
    closed: 'the browser does not let its folder be read',
    format: 'this browser cannot play {format}',
    folder_closed: 'The browser does not let it be read. Choose it again.', folder_gone: '{path} is not open in this tab. Its discs will not play', folder_shut: 'The browser does not let {path} be read'
  }
}
/** @type {typeof en} */
const es = {
  title: 'Tu propio estante',
  lead: 'Elige una carpeta con tu música (FLAC, MP3), cómics y manga (CBZ, CBR) o libros (EPUB, PDF).',
  choose: 'Elegir una carpeta', drop: 'o suéltala aquí', drop_now: 'Suéltala aquí',
  many: 'Elige los archivos que quieras en el estante.',
  unheard: 'Este navegador abre tus cómics y libros, pero no reproduce MP3 ni FLAC. Safari sí, desde la versión 26.',
  looking: 'Mirando la carpeta: {n} archivos', reading: 'Leyendo {read} de {total}',
  opening: 'Abriendo tu estante',
  other: 'Elegir otra carpeta',
  none: 'En “{folder}” no hay archivos de música, cómics ni libros. Elige otra carpeta o prueba el estante de muestra.',
  unread: 'No se pudo abrir ningún archivo de “{folder}”. Pueden estar protegidos, dañados o todavía en la nube.',
  unchosen: 'Si el navegador no aceptó tu carpeta, elige una que esté dentro.',
  denied: 'El navegador no dejó leer la carpeta. Prueba otra vez y elige “Permitir”.',
  gone: 'La carpeta no está. Si está en un disco externo, conéctalo y prueba otra vez.',
  back: 'Tu estante', back_says: '{n} cosas de {folders}',
  open: 'Abrir mi estante', again: 'Elegir {folders} otra vez', again_says: 'Elige la misma carpeta para seguir donde estabas.',
  twice: 'Tu estante está abierto en otra pestaña. Ciérrala y recarga esta página.',
  failed: 'El estante no se pudo abrir. Recarga la página para probar otra vez.',
  script: 'Activa JavaScript para abrir tu estante.',
  cannot: 'Este navegador no puede abrir tu estante. Prueba con un Chrome, Edge o Firefox reciente.',
  flat: 'Este navegador no puede dibujar el estante 3D. Activa la aceleración por hardware en su configuración, o prueba con otro.',
  unkept: 'El estante no se puede abrir en esta ventana. Prueba en una que no sea privada.',
  made: 'Prueba un estante de muestra', other_language: 'English', privacy: 'Privacidad', home: 'Inicio', download: 'Descargar', support: 'Apoyar',
  nofolder: 'Este iPhone o iPad no puede abrir una carpeta en el navegador: hace falta iOS 18.4 o posterior.',
  forget: 'Olvidar este estante', forget_says: 'Borra este estante del navegador, no tus archivos.',
  app_windows: 'Shelfworn para Windows', app_android: 'Shelfworn para Android',
  app: {
    closed: 'el navegador no deja leer su carpeta',
    format: 'este navegador no puede reproducir {format}',
    folder_closed: 'El navegador no deja leerla. Elígela otra vez.', folder_gone: '{path} no está abierta en esta pestaña. Sus discos no suenan', folder_shut: 'El navegador no deja leer {path}'
  }
}
/** @type {typeof en} */
const ja = {
  title: '自分の棚',
  lead: '音楽 (FLAC、MP3)、コミックやマンガ (CBZ、CBR)、本 (EPUB、PDF) の入ったフォルダーを選んでください。',
  choose: 'フォルダーを選択', drop: 'またはここにドロップ', drop_now: 'ここにドロップ',
  many: '棚に並べるファイルを選んでください。',
  unheard: 'このブラウザーでは、マンガや本は開けますが、MP3 と FLAC は再生できません。Safari ではバージョン 26 から再生できます。',
  looking: 'フォルダーの中を調べています: ファイル {n} 個', reading: '読み込んでいます ({read}/{total})',
  opening: '棚を開いています',
  other: '別のフォルダーを選択',
  none: '「{folder}」には音楽、コミック、本のファイルがありません。別のフォルダーを選ぶか、サンプルの棚をお試しください。',
  unread: '「{folder}」のファイルを 1 つも開けませんでした。保護されているか、破損しているか、まだクラウドにある可能性があります。',
  unchosen: 'ブラウザーでそのフォルダーを選べなかった場合は、その中にあるフォルダーを選んでください。',
  denied: 'ブラウザーがフォルダーの読み取りを許可しませんでした。もう一度試して、[許可する] を選んでください。',
  gone: 'フォルダーが見つかりません。外付けのドライブにある場合は、接続してからもう一度お試しください。',
  back: '自分の棚', back_says: '「{folders}」の {n} 点',
  open: '自分の棚を開く', again: '「{folders}」をもう一度選択', again_says: '同じフォルダーを選ぶと、続きから使えます。',
  twice: '棚は別のタブで開いています。そのタブを閉じてから、このページを再読み込みしてください。',
  failed: '棚を開けませんでした。ページを再読み込みして、もう一度お試しください。',
  script: '棚を開くには JavaScript をオンにしてください。',
  cannot: 'このブラウザーでは棚を開けません。新しいバージョンの Chrome、Edge、Firefox でお試しください。',
  flat: 'このブラウザーでは 3D の棚を表示できません。設定でハードウェア アクセラレーションをオンにするか、別のブラウザーでお試しください。',
  unkept: 'このウィンドウでは棚を開けません。通常のウィンドウでお試しください。',
  made: 'サンプルの棚を試す', other_language: 'English', privacy: 'プライバシー (英語)', home: 'ホーム', download: 'ダウンロード', support: '支援',
  nofolder: 'この iPhone または iPad のブラウザーではフォルダーを開けません。iOS 18.4 以降が必要です。',
  forget: 'この棚を削除', forget_says: 'ブラウザーからこの棚を削除します。ファイルは削除しません。',
  app_windows: 'Windows 版 Shelfworn', app_android: 'Android 版 Shelfworn',
  app: {
    closed: 'ブラウザーがフォルダーの読み取りを許可していません',
    format: 'このブラウザーは {format} を再生できません',
    folder_closed: 'ブラウザーが読み取りを許可していません。選び直してください。', folder_gone: '「{path}」はこのタブで開いていないため、中の CD を再生できません', folder_shut: 'ブラウザーが「{path}」の読み取りを許可していません'
  }
}
export const MINE = { en, es, ja }
