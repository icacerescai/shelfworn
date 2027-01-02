// A newer Shelfworn: one question, when there is one and nobody is listening nor reading, and in Settings a row to look for it
// and a switch for the daily look. The program or the telephone does it all, and says what goes on; this draws it, and goes
// from one step to the next once the person has said yes. Where nobody is behind it, as in the public one today, there is
// nothing of this to be seen.

/**
 * @typedef {(import('../desktop/updater.mjs').State | { at: 'allow', version: string } | { at: 'trouble', what: 'certificate' }) & { daily?: boolean }} State `allow`: Android has still to let Shelfworn install it
 * @typedef {'state' | 'daily' | 'look' | 'download' | 'install' | 'allow' | 'skip' | 'on' | 'off'} Step
 * @typedef {{ ask: (what: Step) => Promise<State>, listen: (hear: (state: State) => void) => void, phone?: boolean }} Bridge
 * @typedef {'music' | 'book' | 'other' | null} Busy what the person is at, that is not to be cut short
 */

import { languageFor } from './words.js'

export const WORDS = {
  en: {
    ask: 'Shelfworn {version} is ready.\nUpdate now?',
    ask_sub: 'It is {size} MB. Shelfworn closes and opens again.',
    ask_sub_phone: 'It is {size} MB.',
    ask_sub_here: 'It is already downloaded.',
    yes: 'Update',
    no: 'Not now',
    allow: 'Android has to let Shelfworn install it',
    allow_sub: 'Turn on the switch of the next screen and come back.',
    go_on: 'Continue',
    hide: 'Hide',
    close: 'Close',
    look: 'Look for a new version',
    looking: 'Looking for a new version…',
    current: 'This is the latest version',
    found: 'Update to Shelfworn {version}',
    downloading: 'Downloading Shelfworn {version}: {percent}%',
    ready: 'Shelfworn {version} is downloaded',
    waits: 'It updates when the music stops and the book is closed.',
    installing: 'Updating…',
    daily: 'Look for new versions once a day',
    away: 'No answer. Check the connection and try again.',
    refused: 'It is not signed by whoever makes Shelfworn. Nothing was downloaded.',
    older: 'The list of versions is an old one. Try again later.',
    broken: 'The file is not the one that was published. It was deleted.',
    certificate: 'The file is not signed by whoever makes Shelfworn. It was deleted.',
    room: 'There is not enough room to download it.',
    launcher: 'Open Shelfworn from Shelfworn-Portable.exe and try again.',
    failed: 'It could not be updated. Try again.',
    unfinished: 'The last update did not finish. Try again.'
  },
  es: {
    ask: 'Shelfworn {version} está lista.\n¿Actualizar ahora?',
    ask_sub: 'Son {size} MB. Shelfworn se cierra y se abre de nuevo.',
    ask_sub_phone: 'Son {size} MB.',
    ask_sub_here: 'Ya está descargada.',
    yes: 'Actualizar',
    no: 'Ahora no',
    allow: 'Android tiene que permitir que Shelfworn la instale',
    allow_sub: 'Activa el interruptor de la pantalla que sigue y vuelve.',
    go_on: 'Continuar',
    hide: 'Ocultar',
    close: 'Cerrar',
    look: 'Buscar una versión nueva',
    looking: 'Buscando una versión nueva…',
    current: 'Esta es la última versión',
    found: 'Actualizar a Shelfworn {version}',
    downloading: 'Descargando Shelfworn {version}: {percent} %',
    ready: 'Shelfworn {version} está descargada',
    waits: 'Se actualiza al parar la música y cerrar el libro.',
    installing: 'Actualizando…',
    daily: 'Buscar versiones nuevas una vez al día',
    away: 'No hay respuesta. Revisa la conexión y prueba de nuevo.',
    refused: 'No está firmada por quien hace Shelfworn. No se descargó nada.',
    older: 'La lista de versiones es vieja. Prueba de nuevo más tarde.',
    broken: 'El archivo no es el que se publicó. Se borró.',
    certificate: 'El archivo no está firmado por quien hace Shelfworn. Se borró.',
    room: 'No hay lugar para descargarla.',
    launcher: 'Abre Shelfworn desde Shelfworn-Portable.exe y prueba de nuevo.',
    failed: 'No se pudo actualizar. Prueba de nuevo.',
    unfinished: 'La última actualización no terminó. Prueba de nuevo.'
  },
  ja: {
    ask: 'Shelfworn {version} の準備ができました。\n今すぐアップデートしますか?',
    ask_sub: 'サイズは {size} MB です。Shelfworn が再起動します。',
    ask_sub_phone: 'サイズは {size} MB です。',
    ask_sub_here: 'ダウンロードは済んでいます。',
    yes: 'アップデート',
    no: '後で',
    allow: 'Android で Shelfworn からのインストールを許可してください',
    allow_sub: '次の画面でスイッチをオンにして、この画面に戻ってください。',
    go_on: '続ける',
    hide: '非表示',
    close: '閉じる',
    look: '新しいバージョンを確認',
    looking: '新しいバージョンを確認しています...',
    current: '最新のバージョンです',
    found: 'Shelfworn {version} にアップデート',
    downloading: 'Shelfworn {version} をダウンロードしています: {percent}%',
    ready: 'Shelfworn {version} をダウンロードしました',
    waits: '音楽の再生と読書が終わると、自動的にアップデートします。',
    installing: 'アップデートしています...',
    daily: '新しいバージョンを 1 日に 1 回確認する',
    away: '応答がありません。接続を確認して、もう一度お試しください。',
    refused: 'Shelfworn の発行元の署名がありません。何もダウンロードしませんでした。',
    older: 'バージョン情報が古いため、確認できませんでした。時間をおいてもう一度お試しください。',
    broken: '公開されたファイルと一致しなかったため、削除しました。',
    certificate: 'ファイルに Shelfworn の発行元の署名がないため、削除しました。',
    room: '空き容量が足りないため、ダウンロードできません。',
    launcher: 'Shelfworn-Portable.exe から Shelfworn を開いて、もう一度お試しください。',
    failed: 'アップデートできませんでした。もう一度お試しください。',
    unfinished: '前回のアップデートが完了しませんでした。もう一度お試しください。'
  }
}
const filled = (/** @type {string} */ text, /** @type {Record<string, unknown>} */ of) => text.replace(/\{(\w+)\}/g, (_, key) => String(of[key]))
const megas = (/** @type {number} */ bytes) => Math.ceil(bytes / 1e6)

/** What the row of Settings says, and whether there is anything to press. @param {State} state @param {keyof typeof WORDS} language */
export function rowOf(state, language) {
  const w = WORDS[language]
  switch (state.at) {
    case 'looking': return { title: w.looking, sub: '', on: false }
    case 'current': return { title: w.current, sub: '', on: true }
    case 'found': return { title: filled(w.found, state), sub: '', on: true }
    case 'downloading': return { title: filled(w.downloading, { version: state.version, percent: Math.floor((state.got / state.size) * 100) }), sub: '', on: true }
    case 'ready': return { title: filled(w.ready, state), sub: state.ask ? '' : w.waits, on: true }
    case 'allow': return { title: w.allow, sub: '', on: true }
    case 'installing': return { title: w.installing, sub: '', on: false }
    case 'trouble': return { title: w.look, sub: w[state.what], on: true }
    default: return { title: w.look, sub: '', on: true }
  }
}
/**
 * What the question says: its two answers are the step each one is; null when there is nothing to be asked.
 * @param {State} state @param {keyof typeof WORDS} language @param {boolean} [phone]
 * @returns {{ title: string, sub: string, share: number | null, yes: [string, Step] | null, no: [string, Step | null] | null } | null}
 */
export function cardOf(state, language, phone = false) {
  const w = WORDS[language]
  switch (state.at) {
    case 'found': return { title: filled(w.ask, state), sub: filled(phone ? w.ask_sub_phone : w.ask_sub, { size: megas(state.size) }), share: null, yes: [w.yes, 'download'], no: [w.no, 'skip'] }
    case 'downloading': return { title: rowOf(state, language).title, sub: '', share: state.got / state.size, yes: null, no: [w.hide, null] }
    case 'ready': return state.ask ? { title: filled(w.ask, state), sub: w.ask_sub_here, share: null, yes: [w.yes, 'install'], no: [w.no, 'skip'] } : { title: filled(w.ready, state), sub: w.waits, share: null, yes: null, no: [w.close, null] }
    case 'allow': return { title: w.allow, sub: w.allow_sub, share: null, yes: [w.go_on, 'allow'], no: [w.no, 'skip'] }
    case 'installing': return { title: w.installing, sub: '', share: null, yes: null, no: null }
    case 'trouble': return { title: w[state.what], sub: '', share: null, yes: null, no: [w.close, null] }
    default: return null
  }
}

/** Seconds that nobody has to be at anything before the question comes, or before it closes to update. */
export const CALM = 3
/** Milliseconds that a question that came by itself takes no answer: what is pressed then was meant for what was there before. */
const UNSEEN = 1000
const DAILY = 3000 // milliseconds after the page is there: opening goes first

/**
 * @param {{ busy: () => Busy, bridge?: Bridge }} how `busy`: asked each second, and only while something waits for a moment
 */
export function createUpdates({ busy, bridge = /** @type {{ shelfworn?: { updates?: Bridge } }} */ (globalThis).shelfworn?.updates }) {
  /** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} name @param {...Node} inside */
  const make = (tag, name, ...inside) => {
    const e = document.createElement(tag)
    e.className = name
    e.append(...inside)
    return e
  }
  const [title, sub, dailyName] = ['row-title', 'row-sub', 'row-title'].map((name) => make('span', name))
  const row = make('button', 'row-action update-btn', make('span', 'row-text', title, sub))
  const daily = make('button', 'row-action update-daily', dailyName, make('span', 'switch'))
  daily.setAttribute('role', 'switch')
  row.hidden = daily.hidden = !bridge
  const none = { rows: [row, daily], draw() {} }
  if (!bridge) return none

  const card = make('dialog', 'update-card')
  const [heading, detail, bar] = [make('h1', ''), make('p', ''), make('progress', '')]
  const [yes, no] = [make('button', 'solid main'), make('button', 'solid')]
  heading.id = 'update-title'
  heading.setAttribute('role', 'status')
  card.setAttribute('aria-labelledby', heading.id)
  const logo = Object.assign(make('img', 'logo'), { src: 'icon.svg', alt: '' })
  const answers = make('p', 'row', yes, no)
  card.append(logo, heading, detail, bar, answers)
  document.body.append(card)

  /** @type {State} */
  let state = { at: 'idle' }
  /** The person said yes, to this one, now: it goes on by itself. */
  let agreed = false
  /** Seconds that nobody has been at anything. */
  let calm = 0
  let clock = 0
  /** @returns {keyof typeof WORDS} */
  const spoken = () => languageFor(document.documentElement.lang)
  const say = (/** @type {Element} */ e, /** @type {string} */ text) => { if (e.textContent !== text) e.textContent = text }

  function show() {
    const language = spoken()
    const says = rowOf(state, language)
    say(title, says.title)
    say(sub, says.sub)
    sub.hidden = !says.sub
    row.setAttribute('aria-disabled', String(!says.on)) // it keeps the focus while it works
    say(dailyName, WORDS[language].daily)
    daily.setAttribute('aria-checked', String(state.daily !== false))
    const asks = cardOf(state, language, bridge?.phone)
    if (!asks) return card.close()
    say(heading, asks.title)
    say(detail, asks.sub)
    detail.hidden = !asks.sub
    bar.hidden = asks.share === null
    if (asks.share !== null) bar.value = asks.share
    for (const [e, answer] of /** @type {const} */ ([[yes, asks.yes], [no, asks.no]])) {
      e.hidden = !answer
      if (answer) say(e, answer[0])
    }
  }
  /** @param {boolean} [asked] by the person, who then has the yes at hand. One that comes by itself has no answer chosen. */
  const open = (asked = false) => {
    show()
    if (card.open || !cardOf(state, spoken(), bridge?.phone)) return
    answers.inert = !asked
    card.showModal()
    if (!asked) setTimeout(() => { answers.inert = false }, UNSEEN)
  }
  const failed = () => hear({ at: 'trouble', what: 'failed', daily: state.daily })
  const tell = (/** @type {Step} */ step) => /** @type {Bridge} */ (bridge).ask(step).then(hear, failed)

  /** Something is to be asked, or to be done, that waits for a moment when nobody is at anything. */
  const waits = () => (state.at === 'found' && state.ask && !card.open) || (state.at === 'ready' && (agreed || (state.ask && !card.open)))
  function tick() {
    if (!waits()) {
      clearInterval(clock)
      clock = calm = 0
      return
    }
    calm = busy() === null || (card.open && busy() === 'other') ? calm + 1 : 0
    if (calm < CALM && !(card.open && calm)) return
    calm = 0
    if (state.at === 'ready' && agreed) {
      agreed = false
      // Something began to sound just now: it goes on waiting.
      void tell('install').then(() => { if (state.at === 'ready') { agreed = true; hear(state) } })
    } else open()
  }
  /** @param {State} next */
  function hear(next) {
    const was = state.at
    state = next
    if (state.at === 'trouble' || state.at === 'found') agreed = false
    // Android came back without having let it: the question is there again, and it is not left waiting.
    // And before the window goes, it is said why, and nothing else can be begun.
    if ((state.at === 'allow' && was !== 'allow') || state.at === 'installing') open()
    // A no to Android's own question is a no here too.
    if (state.at === 'found' && !state.ask && was !== 'found') card.close()
    show()
    if (waits() && !clock) {
      clock = window.setInterval(tick, 1000)
      if (card.open) tick()
    }
  }

  yes.addEventListener('click', () => {
    const answer = cardOf(state, spoken(), bridge.phone)?.yes
    if (!answer) return
    if (answer[1] === 'download') agreed = true
    if (answer[1] !== 'install') return void tell(answer[1])
    agreed = true
    hear({ ...state })
  })
  const refuse = () => {
    const answer = cardOf(state, spoken(), bridge.phone)?.no
    if (!answer) return
    card.close()
    if (answer[1]) void tell(answer[1])
  }
  no.addEventListener('click', refuse)
  // Escape and Android's Back are a no as well.
  card.addEventListener('cancel', (event) => {
    event.preventDefault()
    if (!answers.inert) refuse()
  })
  // A second Escape would close it without asking.
  card.addEventListener('keydown', (event) => { if (answers.inert) event.preventDefault() })
  row.addEventListener('click', () => {
    if (cardOf(state, spoken(), bridge.phone) && state.at !== 'trouble') return open(true)
    if (state.at === 'looking' || state.at === 'installing') return
    void tell('look').then(() => { if (state.at === 'found') open(true) })
  })
  daily.addEventListener('click', () => void tell(state.daily === false ? 'on' : 'off'))
  bridge.listen(hear)
  void bridge.ask('state').then(hear, () => {})
  setTimeout(() => void bridge.ask('daily').then(hear, () => {}), DAILY)
  return { rows: [row, daily], draw: show }
}
