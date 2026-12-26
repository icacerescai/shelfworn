// The trial page of the reader: two made-up books on a table, and the person's own CBZ if they pick one.
import { startOf } from '../../src/reader/book.js'
import { createKeep } from '../../src/reader/keep.js'
import { recordings } from '../../src/reader/paper.js'
import { openReader } from '../../src/reader/reader.js'
import { createTune } from './tune.js'

/** @typedef {import('../../src/reader/book.js').Volume} Volume */
/** @typedef {{ volume: Volume, picture: (n: number) => Promise<import('../../src/reader/pages.js').Picture>, tells: boolean, mark?: string }} Book `tells`: its file says which way it is read; `mark`: changes with its file */
/** What build.mjs puts in: the two workers, as text, and the made-up books. */
const { decode, files, books, sounds } = /** @type {{ decode: string, files: string, books: Volume[], sounds: Record<import('../../src/reader/paper.js').Sound, string> }} */ (/** @type {any} */ (globalThis).TRIAL)

const spanish = navigator.language.startsWith('es')
const says = spanish
  ? { title: '¿Qué lees hoy?', own: 'Abrir un CBZ', new: 'Sin empezar', at: 'Página {page} de {pages}', bad: 'No se puede abrir {name}: {why}' }
  : { title: 'What are you reading today?', own: 'Open a CBZ', new: 'Not started', at: 'Page {page} of {pages}', bad: '{name} cannot be opened: {why}' }
document.documentElement.lang = spanish ? 'es' : 'en'
const get = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
/** From a text, so that this also works from a file and not only from a server. @param {string} text */
const workerOf = (text) => new Worker(URL.createObjectURL(new Blob([text], { type: 'text/javascript' })))

const keep = createKeep()
const tune = createTune()
/** @type {Map<string, Book>} */
const shelf = new Map()
/** @type {ReturnType<typeof openReader> | null} */
let reader = null

// --- The made-up pages: files of the folder, or inside this one ------------------------------------------------
/** @param {string} id @param {number} n */
async function madeUp(id, n) {
  const name = `${id}/${String(n).padStart(3, '0')}.webp`
  const inside = document.getElementById(name)
  const answer = await fetch(inside ? `data:image/webp;base64,${inside.textContent}` : `pages/${name}`)
  if (!answer.ok) throw new Error(name)
  return { data: await answer.arrayBuffer(), width: 0, height: 0 }
}
for (const volume of books) shelf.set(volume.id, { volume, picture: (n) => madeUp(volume.id, n), tells: true })

// --- The person's own ------------------------------------------------------------------------------------------
/** @type {Worker | null} */
let opener = null
/** @type {Map<number, (answer: any) => void>} */
const asked = new Map()
let job = 0
/** @param {{ file?: File, id: string, n?: number }} what @returns {Promise<any>} */
const ask = (what) => new Promise((done, failed) => {
  if (!opener) {
    opener = workerOf(files)
    opener.onmessage = ({ data }) => {
      asked.get(data.job)?.(data)
      asked.delete(data.job)
    }
  }
  asked.set(++job, (answer) => (answer.error ? failed(new Error(answer.error)) : done(answer)))
  opener.postMessage({ job, ...what })
})
const input = /** @type {HTMLInputElement} */ (document.querySelector('#own input'))
input.addEventListener('change', async () => {
  get('said').textContent = ''
  let only = ''
  const picked = [...input.files ?? []]
  for (const file of picked) {
    const id = `own:${file.name}:${file.size}`
    try {
      const { volume } = await ask({ file, id })
      // Only a manga's file says it. Without that word it may be either.
      shelf.set(id, { volume, picture: (n) => ask({ id, n }), tells: volume.rtl, mark: String(file.lastModified) })
      only = id
    } catch (error) {
      get('said').textContent = says.bad.replace('{name}', file.name).replace('{why}', /** @type {Error} */ (error).message)
    }
  }
  input.value = ''
  await lay()
  if (picked.length === 1 && only) await read(only)
})
get('own').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') input.click() })

// --- The table ------------------------------------------------------------------------------------------------
/** @type {string[]} */
let covers = []
async function lay() {
  covers.forEach((url) => URL.revokeObjectURL(url))
  covers = []
  const made = await Promise.all([...shelf].map(async ([id, { volume, picture }]) => {
    const at = startOf({ ...volume, at: Number(await keep.get(`place:${id}`).catch(() => 0) ?? 0) })
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.id = id
    const image = new Image()
    image.alt = ''
    void picture(0).then(({ data }) => {
      covers.push(image.src = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])))
    }).catch(() => {})
    const [name, place] = [document.createElement('b'), document.createElement('i')]
    name.textContent = `${volume.series}${volume.number === null ? '' : ` · ${volume.number}`}`
    place.textContent = at ? says.at.replace('{page}', String(at + 1)).replace('{pages}', String(volume.pages)) : says.new
    button.append(image, name, place)
    button.addEventListener('click', (e) => {
      // A finger wants the whole screen; a mouse has its window.
      if (/** @type {PointerEvent} */ (e).pointerType === 'touch') void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
      void read(id)
    })
    return button
  }))
  get('books').replaceChildren(...made)
}

/** @param {string} id */
async function read(id) {
  if (reader) return
  const { volume, picture, tells, mark = '' } = /** @type {Book} */ (shelf.get(id))
  const [at, rtl, tastes] = await Promise.all([keep.get(`place:${id}`), keep.get(`rtl:${volume.series}`), keep.get('tastes')]).catch(() => [])
  history.pushState({ reading: id }, '')
  get('table').inert = true
  reader = openReader({
    into: document.body, sounds: (set) => recordings(sounds[set]), volume: { ...volume, at: at ?? volume.at, rtl: rtl ?? volume.rtl }, picture: (_, n) => picture(n), worker: () => workerOf(decode),
    unsure: !tells && rtl === undefined, turned: (to) => void keep.put(`rtl:${volume.series}`, to).catch(() => {}),
    left: (page) => void keep.put(`place:${id}`, page).catch(() => {}), smalls: keep.smalls(id, mark), music: tune, language: spanish ? 'es' : 'en',
    tastes, tasted: (to) => void keep.put('tastes', to).catch(() => {}),
    closed() {
      reader = null
      get('table').inert = false
      if (history.state?.reading) history.back()
      void lay().then(() => /** @type {HTMLElement | null} */ (document.querySelector(`[data-id="${CSS.escape(id)}"]`))?.focus())
      if (document.fullscreenElement) void document.exitFullscreen()
    }
  })
}
addEventListener('popstate', () => reader?.close())

document.querySelector('#table h1')?.append(says.title)
document.querySelector('#own span')?.append(says.own)
Object.assign(globalThis, { trial: { read, state: () => reader?.state(), reader: () => reader, keep } })
void lay()
