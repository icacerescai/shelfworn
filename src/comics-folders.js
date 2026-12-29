// Where the comics and manga are: a panel with their folders, how the reading of them goes, and what was skipped and why.
// It is like the music's, and apart from it: neither has to be there for the other.
import { againFor, fill } from './library.js'
import { firstWall } from './meanwhile.js'
import { AFTER } from './waits.js'

/** @typedef {typeof import('./words.js').WORDS.en} Words */
/** @typedef {import('../server/library/comics/shelf.mjs').Status} Status */
/** @typedef {Status & { shelf?: import('../server/library/comics/shelf.mjs').Shelved[] }} Told what the server says of the comics: `shelf`, the volumes, when they are not those of the version asked about */

/** @param {string} what @param {object} [body] @param {AbortSignal} [signal] @returns {Promise<any>} */
async function ask(what, body = {}, signal) {
  const res = await fetch(what, { method: 'POST', body: JSON.stringify(body), signal })
  if (!res.ok) throw new Error(`${what}: ${res.status}`)
  return res.json()
}
/** @param {number} [version] the one already known @param {AbortSignal} [signal] @returns {Promise<Told>} */
export const comicsNow = (version, signal) => ask('/api/comics', { version }, signal)

/** What there is to say of a folder: what is wrong with it, and what of it was left out. @param {Words} words @param {Status['folders'][number]} folder */
export function folderSays(words, { trouble, closed = 0, others, broken, cloud, protected: locked = 0, tooLarge = 0, left = [] }) {
  /** Which they are, inside the sentence that counts them. @param {string} text @param {number} n @param {NonNullable<Status['folders'][number]['left']>[number]['why']} why */
  const which = (text, n, why) => {
    const names = left.filter((one) => one.why === why).map(({ name }) => name).join(', ')
    const more = n - left.filter((one) => one.why === why).length
    return names ? text.replace(/\.$/, () => ` (${names}${more > 0 ? ` ${fill(words.and_more, { n: more })}` : ''}).`) : text
  }
  return [
    trouble ? words[/** @type {const} */ (`comics_${trouble}`)] : '',
    !trouble && closed ? fill(words.folders_closed, { n: closed }) : '',
    others ? which(others === 1 ? words.comics_other : fill(words.comics_others, { n: others }), others, 'others') : '',
    locked ? which(fill(words.comics_protected, { n: locked }), locked, 'protected') : '',
    tooLarge ? which(fill(words.comics_too_large, { n: tooLarge }), tooLarge, 'tooLarge') : '',
    broken ? which(fill(words.comics_broken, { n: broken }), broken, 'broken') : '',
    cloud ? which(fill(words.comics_cloud, { n: cloud }), cloud, 'cloud') : ''
  ].filter(Boolean).join(' ')
}

/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {Partial<HTMLElementTagNameMap[K]>} [props] @param {...Node} inside @returns {HTMLElementTagNameMap[K]} */
function make(tag, props = {}, ...inside) {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...inside)
  return e
}

/** One panel for as long as the page is there. @type {ReturnType<typeof createPanel> | null} */
let panel = null
/** @param {Words} words @param {{ told: (told: Told) => void, shown: () => void, beside?: () => Promise<void>, put?: (dialog: HTMLDialogElement) => void }} how `told`: what the server said, each time; `shown`: the person asked to see them, and there are some; `beside`: saves what was chosen under this panel, before it is left behind; `put`: opens it as a page of Settings */
export function openComicFolders(words, how) {
  panel ??= createPanel()
  void panel.open(words, how)
}

function createPanel() {
  /** @type {Words} */
  let words
  /** @type {Parameters<typeof openComicFolders>[1]} */
  let how
  /** @type {{ path: string, on: boolean, says: string, wrong: boolean, lost?: boolean }[]} */
  let lines = []
  let [busy, turn, volumes] = [false, 0, 0]
  let recovering = false, unavailable = false
  /** The folders the server has. @type {string[]} */
  let saved = []
  const title = make('h1')
  title.id = 'comics-title'
  const says = make('p', { className: 'says' })
  says.setAttribute('role', 'status')
  const bar = make('progress', { hidden: true })
  const list = make('ul', { className: 'folders' })
  const button = (/** @type {string} */ cls = '') => make('button', { type: 'button', className: `solid ${cls}`.trim() })
  const [choose, browse, again, done] = [button('choose'), button('browse'), button(), button('main')]
  const path = make('input', { type: 'text', spellcheck: false, autocomplete: 'off' })
  const add = make('form', { className: 'add' }, choose, browse, path)
  const [where, inside, use, shut] = [make('p', { className: 'small' }), make('ul', { className: 'inside' }), button('main'), button()]
  const browser = make('section', { className: 'browser', hidden: true }, where, inside, make('p', { className: 'row' }, use, shut))
  const back = make('button', { type: 'button', className: 'way-back' })
  back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>'
  back.addEventListener('click', () => dialog.close())
  const dialog = make('dialog', { id: 'comics' }, title, says, bar, list, add, browser, make('p', { className: 'row' }, again, done), back)
  dialog.setAttribute('aria-labelledby', 'comics-title')
  document.body.append(dialog)

  function draw() {
    list.replaceChildren(...lines.map((line) => {
      const box = make('input', { type: 'checkbox', checked: line.on, disabled: busy })
      box.addEventListener('change', () => {
        line.on = box.checked
        draw()
      })
      return make('li', {}, make('label', {}, box, make('span', { textContent: line.path }), make('small', { textContent: line.says, className: line.wrong ? 'wrong' : '' })), ...(line.lost ? againFor(words, line.path, busy, (path) => {
        if (path) void follow(++turn, false)
        else says.textContent = words.failed_picker
      }) : []))
    }))
    for (const e of [choose, browse, path, again, done]) e.toggleAttribute('disabled', busy)
    again.hidden = !saved.length && !unavailable
    // With no folder left there is nothing to show, but taking away the last one is said here too.
    done.toggleAttribute('disabled', busy || unavailable || (!lines.some((l) => l.on) && !saved.length && !recovering))
    if (busy) browser.hidden = true
  }
  /** @param {string} folder */
  function put(folder) {
    const was = lines.find((l) => l.path.toLowerCase() === folder.toLowerCase())
    if (was) was.on = true
    else lines.push({ path: folder, on: true, says: '', wrong: false })
    draw()
    done.focus()
  }
  /** @param {Told} told */
  function take(told) {
    how.told(told)
    recovering = Boolean(told.recovering)
    unavailable = Boolean(told.settingsUnavailable)
    volumes = told.volumes
    lines = told.folders.map((folder) => ({ path: folder.path, on: true, says: folderSays(words, folder), wrong: Boolean(folder.trouble || folder.closed || folder.others || folder.broken || folder.cloud || folder.protected || folder.tooLarge), lost: folder.trouble === 'away' || folder.trouble === 'closed' }))
  }
  /** Follows the reading until it ends. @param {number} mine @param {boolean} shows whether the person waits to see them */
  async function follow(mine, shows) {
    busy = true
    draw()
    for (;;) {
      const told = await comicsNow().catch(() => null)
      if (mine !== turn) return
      if (!told) {
        busy = false
        bar.hidden = true
        draw()
        return void (says.textContent = words.comics_failed)
      }
      const going = told.phase === 'looking' || told.phase === 'reading'
      bar.hidden = !going
      if (told.phase === 'reading' && told.total) Object.assign(bar, { max: told.total, value: told.read })
      else bar.removeAttribute('value')
      if (!going) {
        busy = false
        take(told)
        draw()
        says.textContent = unavailable ? words.comics_unavailable : recovering ? words.comics_recovered : !told.folders.length ? '' : !told.volumes ? words.comics_none : told.volumes === 1 ? words.comics_volume : fill(words.comics_volumes, { n: told.volumes })
        // What was left out is read before it goes: then the panel stays.
        if (shows && dialog.open && told.volumes && !lines.some((l) => l.wrong)) {
          dialog.close()
          how.shown()
        }
        return
      }
      how.told(told)
      // With a panel under this one there is no shelf behind them yet.
      if (how.beside) for (const v of told.shelf ?? []) firstWall().cover(v.id, `/api/comic/${v.id}/0`)
      says.textContent = told.phase === 'reading' ? fill(words.comics_reading, { read: told.read, total: told.total }) : words.comics_looking
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }

  /** The folders of this PC, in the page: a controller cannot drive the window Windows opens. @param {string} at */
  async function look(at) {
    const got = await ask('/api/library/browse', { path: at, selected: lines.filter((l) => l.on).map((l) => l.path) }).catch(() => ({ error: 'x' }))
    if (got.error) return void (says.textContent = words.browse_wrong)
    browser.hidden = false
    browser.dataset.path = got.path
    where.textContent = got.path || words.browse_drives
    use.toggleAttribute('disabled', !got.path)
    const entry = (/** @type {string} */ name, /** @type {string} */ to) => {
      const b = make('button', { type: 'button', textContent: name })
      b.addEventListener('click', () => void look(to))
      return make('li', {}, b)
    }
    inside.replaceChildren(...(got.parent === null ? [] : [entry(`← ${words.browse_up}`, got.parent)]), ...got.folders.map((/** @type {{ name: string, path: string }} */ f) => entry(f.name, f.path)))
    ;(inside.querySelector('button') ?? shut).focus()
  }
  browse.addEventListener('click', () => void look(''))
  use.addEventListener('click', () => {
    browser.hidden = true
    if (browser.dataset.path) put(browser.dataset.path)
  })
  shut.addEventListener('click', () => {
    browser.hidden = true
    browse.focus()
  })
  choose.addEventListener('click', async () => {
    choose.toggleAttribute('disabled', true)
    const got = await ask('/api/library/choose', { title: words.where_comics }).catch(() => null)
    draw()
    if (got?.path) return put(got.path)
    if (!got || got.picker === false) says.textContent = got && 'no_picker' in words ? String(words.no_picker) : words.failed_picker
    choose.focus()
  })
  function written() {
    const folder = path.value.trim().replace(/^"(.*)"$/, '$1')
    path.value = ''
    if (/^([a-z]:|\\\\[^\\/]+[\\/][^\\/]+)/i.test(folder)) put(/^[a-z]:$/i.test(folder) ? `${folder}\\` : folder)
    else if (folder) says.textContent = words.whole_path
  }
  path.addEventListener('change', written)
  add.addEventListener('submit', (e) => {
    e.preventDefault()
    written()
  })
  /** @param {string} what @param {object} body @param {boolean} shows */
  async function order(what, body, shows) {
    if (busy) return
    const mine = ++turn
    busy = true
    draw()
    if (await ask(what, body).catch(() => null)) return follow(mine, shows)
    if (mine !== turn) return
    busy = false
    draw()
    says.textContent = words.comics_failed
  }
  done.addEventListener('click', async () => {
    const chosen = lines.filter((l) => l.on).map((l) => l.path)
    if (how.beside) {
      busy = true
      draw()
      const kept = await how.beside().then(() => true, () => false)
      busy = false
      if (!kept) {
        draw()
        return void (says.textContent = words.failed_saving)
      }
    }
    const same = !recovering && !busy && chosen.length === saved.length && chosen.every((p, i) => p === saved[i])
    saved = chosen
    if (same) return void follow(++turn, true).then(() => {
      // Read already, what was left out and why: now they are only wanted.
      if (!dialog.open || busy || !volumes) return
      dialog.close()
      how.shown()
    })
    void order('/api/comics/folders', { folders: chosen, recovered: recovering }, true)
  })
  again.addEventListener('click', () => void order('/api/comics/refresh', {}, false))
  dialog.addEventListener('click', (e) => {
    const box = dialog.getBoundingClientRect()
    if (e.target === dialog && e.detail && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) dialog.close()
  })
  // The browser says it closed a moment after it did: by then the panel may be open again, and that opening goes on.
  dialog.addEventListener('close', () => {
    if (!dialog.open) turn++
  })

  return {
    /** @param {Words} to @param {Parameters<typeof openComicFolders>[1]} then */
    async open(to, then) {
      [words, how] = [to, then]
      const mine = ++turn
      // Until the server says which folders there are: one put in before would be lost.
      busy = true
      for (const [e, key] of /** @type {[HTMLElement, keyof Words][]} */ ([[title, 'where_comics'], [choose, 'choose_folder'], [browse, 'browse_folders'], [use, 'browse_add'], [shut, 'browse_close'], [again, 'read_again'], [done, 'comics_show']])) e.textContent = words[key]
      back.setAttribute('aria-label', words.back)
      back.title = words.back
      path.placeholder = words.comics_folder_or_write
      path.setAttribute('aria-label', words.comics_folder_or_write)
      browser.hidden = true
      says.textContent = ''
      lines = []
      draw()
      if (how.put) how.put(dialog)
      else dialog.showModal()
      const late = setTimeout(() => { if (mine === turn) says.textContent = words.comics_opening }, AFTER)
      const told = await comicsNow().catch(() => null)
      clearTimeout(late)
      if (mine !== turn) return
      busy = false
      if (!told) {
        draw()
        return void (says.textContent = words.comics_failed)
      }
      saved = told.folders.map((f) => f.path)
      take(told)
      if (recovering) {
        const known = await ask('/api/library/known').catch(() => null)
        if (mine !== turn) return
        for (const path of known?.paths ?? []) if (!lines.some((line) => line.path === path)) lines.push({ path, on: false, says: '', wrong: false })
        says.textContent = words.comics_recovered
        draw()
        return
      }
      if (unavailable) {
        says.textContent = words.comics_unavailable
        draw()
        return
      }
      if (told.folders.length) return follow(mine, false)
      draw()
      ;(document.body.classList.contains('controller-connected') ? browse : choose).focus()
    }
  }
}
