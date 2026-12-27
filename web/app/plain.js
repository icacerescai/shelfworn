// The same discs without 3D: their covers, and their music, for a browser that cannot draw the cases.
import { USUAL, volumeFor } from './loudness.js'
import { cleanThanks } from './thanks.js'
import { SAYS } from './words.js'

/** @param {import('./words.js').Language} language @returns {Promise<{ albums: import('../../src/art.js').Album[], thankNow: () => void }>} what it shows */
export async function showPlain(language) {
  const says = SAYS[language]
  document.body.className = 'flat'
  const root = /** @type {HTMLElement} */ (document.getElementById('plain'))
  root.hidden = false
  for (const page of document.querySelectorAll('.page')) {
    if (page.id === 'thanks-words') page.setAttribute('inert', '')
    else page.removeAttribute('inert')
  }
  // One under the other and with no tabs to go by, what can be taken away comes first.
  document.getElementById('support-words')?.before(/** @type {HTMLElement} */ (document.getElementById('download-words')))
  /** @type {import('../../src/art.js').Album[]} */
  const albums = await (await fetch('/api/albums')).json()
  const thanks = cleanThanks(await fetch('/api/thanks').then((r) => (r.ok ? r.json() : [])).catch(() => []))
  const audio = new Audio()
  /** @type {HTMLElement | null} */
  let playing = null
  const mark = () => playing?.setAttribute('aria-pressed', String(!audio.paused))
  for (const what of ['play', 'pause', 'ended']) audio.addEventListener(what, mark)
  const list = document.createElement('ul')
  /** @type {HTMLElement | null} */
  let thanksItem = null
  /** @type {HTMLButtonElement | null} */
  let thanksPlayBtn = null
  /** @type {HTMLElement | null} */
  let thanksWelcome = null

  const playButton = (/** @type {string} */ label, /** @type {string} */ file, /** @type {number} */ gain) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label })
    b.style.display = 'block'
    b.addEventListener('click', () => {
      if (playing === b) return void (audio.paused ? audio.play() : audio.pause())
      playing?.setAttribute('aria-pressed', 'false')
      playing = b
      audio.src = String(file)
      audio.volume = volumeFor(USUAL, gain)
      void audio.play()
    })
    return b
  }

  for (const album of albums.filter(({ id }) => id !== 'support' && id !== 'download')) {
    /** @type {{ title: string, file?: string, gain?: number }[]} */
    const tracks = await (await fetch(`/api/tracks/${album.id}`)).json()
    const item = document.createElement('li')
    const tracksBox = document.createElement('div')
    if (album.id === 'thanks') {
      item.className = 'plain-thanks'
      thanksItem = item
      const lofi = tracks.find((t) => t.file)
      thanksWelcome = Object.assign(document.createElement('p'), { className: 'plain-thanks-welcome', textContent: says.thanks_immediate, hidden: true })
      const note = Object.assign(document.createElement('div'), { className: 'isa-note plain-isa-note' })
      note.append(
        Object.assign(document.createElement('p'), { className: 'isa-note-kicker', textContent: says.isa_note_kicker }),
        Object.assign(document.createElement('p'), { textContent: says.isa_note_p1 }),
        Object.assign(document.createElement('p'), { textContent: says.isa_note_p2 }),
        Object.assign(document.createElement('p'), { className: 'isa-note-sign', textContent: says.isa_note_sign })
      )
      tracksBox.append(note)
      if (lofi?.file) {
        thanksPlayBtn = playButton(says.thanks_first, lofi.file, lofi.gain ?? 0)
        tracksBox.append(thanksPlayBtn)
      } else {
        tracksBox.append(Object.assign(document.createElement('p'), { textContent: says.thanks_first }))
      }
      for (const entry of thanks) {
        if (lofi?.file) tracksBox.append(playButton(entry.name, lofi.file, lofi.gain ?? 0))
        else tracksBox.append(Object.assign(document.createElement('p'), { className: 'plain-thanks-name', textContent: entry.name }))
      }
      tracksBox.append(Object.assign(document.createElement('p'), { className: 'plain-thanks-next', textContent: says.thanks_next }))
      item.append(
        Object.assign(new Image(), { src: `/covers/small/${album.hasCover}.webp`, alt: '', loading: 'lazy' }),
        Object.assign(document.createElement('h2'), { textContent: says.thanks_title }),
        thanksWelcome,
        tracksBox
      )
      list.append(item)
      continue
    }
    for (const { title, file, gain = 0 } of tracks) {
      if (file) tracksBox.append(playButton(title, file, gain))
    }
    if (!tracksBox.childElementCount) tracksBox.textContent = says.silent
    item.append(Object.assign(new Image(), { src: `/covers/small/${album.hasCover}.webp`, alt: '', loading: 'lazy' }), Object.assign(document.createElement('h2'), { textContent: album.title }), Object.assign(document.createElement('p'), { textContent: album.artist }), tracksBox)
    list.append(item)
  }
  root.replaceChildren(Object.assign(document.createElement('p'), { textContent: says.plain }), list)
  /** @type {{ id: string, series: string, number: number | null, title: string, author: string, pages: number, rtl: boolean, kind: string, cover: string, samplePages: string[] }[]} */
  const comics = await fetch('/api/comics').then((r) => (r.ok ? r.json() : [])).catch(() => [])
  if (comics.length) {
    const heading = Object.assign(document.createElement('h2'), { className: 'comics-heading', textContent: says.plain_comics })
    const comicList = document.createElement('ul')
    for (const comic of comics) {
      const item = document.createElement('li')
      item.className = 'comic-item'
      const preview = document.createElement('div')
      preview.className = 'comic-preview'
      preview.hidden = true
      const toggle = Object.assign(document.createElement('button'), { type: 'button', textContent: says.plain_open })
      toggle.addEventListener('click', () => {
        const opening = preview.hidden
        if (opening && !preview.childElementCount) {
          for (const src of comic.samplePages.slice(1)) preview.append(Object.assign(new Image(), { src, alt: '', loading: 'lazy' }))
        }
        preview.hidden = !opening
        toggle.textContent = opening ? says.plain_close : says.plain_open
        toggle.setAttribute('aria-pressed', String(opening))
      })
      item.append(
        Object.assign(new Image(), { src: comic.cover, alt: '', loading: 'lazy' }),
        Object.assign(document.createElement('h2'), { textContent: comic.number === null ? comic.series : `${comic.series} #${comic.number}` }),
        Object.assign(document.createElement('p'), { textContent: comic.title === comic.series ? comic.author : `${comic.title} · ${comic.author}` }),
        toggle,
        preview
      )
      comicList.append(item)
    }
    root.append(heading, comicList)
  }
  const thankNow = () => {
    if (thanksWelcome) thanksWelcome.hidden = false
    thanksItem?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
    if (thanksPlayBtn && (playing !== thanksPlayBtn || audio.paused)) thanksPlayBtn.click()
  }
  return { albums, thankNow }
}
