// The bar that offers to go on with what was left halfway, when that is a comic or a book: what was used last and nothing else, at
// the page it was left at; the next of its series once it was finished; and nothing, with nothing said, when there is no next one or
// its file is gone. Nothing of the page moves as it comes. With made-up volumes, on the page of the PC and on that of the
// Android app, in a hidden browser.
//
//   node tools/comics/go-on.mjs [pc|phone] [--shots folder]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { addFolder } from '../folders.mjs'
import { plugPad, pulsePad, unplugPad } from '../pad.mjs'
import { bookOf, zipOf } from '../reader/zip.mjs'
import { begins, comicsCome, openApp, wait } from './app.mjs'

const { values: { shots }, positionals } = parseArgs({ allowPositionals: true, options: { shots: { type: 'string' } } })
if (shots) await mkdir(shots, { recursive: true })

const PAGES = 8
const drawn = (/** @type {string} */ inside) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="440">${inside}</svg>`)).jpeg().toBuffer()
/** Three comics of a series, and a book of words whose last chapter is one short page. @returns {Promise<string>} */
async function makeVolumes() {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-go-on-'))
  for (let n = 1; n <= 3; n++) {
    const pages = await Promise.all(Array.from({ length: PAGES }, async (_, i) => /** @type {[string, Buffer]} */ ([`${i}.jpg`, await drawn(i
      ? `<rect width="300" height="440" fill="#f6f2e8"/><text x="150" y="240" font-family="Arial" font-size="90" text-anchor="middle">${i + 1}</text>`
      : `<rect width="300" height="440" fill="hsl(${n * 90} 50% 40%)"/><text x="150" y="90" font-family="Arial" font-size="44" text-anchor="middle" fill="#fff">HARBOUR</text><text x="150" y="330" font-family="Arial" font-size="160" text-anchor="middle" fill="#fff">${n}</text>`)])))
    const info = Buffer.from(`<?xml version="1.0"?><ComicInfo><Series>Harbour</Series><Number>${n}</Number><Manga>No</Manga></ComicInfo>`)
    await writeFile(join(root, `Harbour ${n}.cbz`), zipOf([...pages, ['ComicInfo.xml', info]]))
  }
  const words = '<p>The harbour was quiet that morning, and nobody had yet counted the boats, though everyone on the pier had an opinion about how many there ought to be by noon.</p>'
  const chapters = [words.repeat(60), words.repeat(60), '<p>The end.</p>']
  const entry = (/** @type {string} */ name, /** @type {string | Buffer} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
  await writeFile(join(root, 'Salt Road.epub'), bookOf([
    entry('book.opf', `<package><metadata><title>Salt Road</title><language>en</language></metadata><manifest><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>${chapters.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`),
    ...chapters.map((body, i) => entry(`c${i}.xhtml`, `<html><body>${body}</body></html>`)),
    entry('cover.jpg', await drawn('<rect width="300" height="440" fill="#7a3b2e"/><text x="150" y="200" font-family="Georgia" font-size="48" text-anchor="middle" fill="#f3e6c8">Salt Road</text>'))
  ]))
  return root
}

/** @param {'pc' | 'phone'} where */
async function look(where) {
  const phone = where === 'phone'
  const folder = await makeVolumes()
  const app = await openApp({ phone, discs: 3, playable: true, folders: [folder], query: 'sharp=0.3', ...(phone ? { scale: 2 } : { width: 1280, height: 720 }) })
  const { page } = app
  const ok = (/** @type {string} */ text) => console.log(`ok  ${where}: ${text} (${(performance.now() / 1000).toFixed(0)} s)`)
  const run = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
  const until = (/** @type {string} */ what) => page.waitForFunction(`(() => { const { cds } = window; return ${what} })()`, { timeout: 30000, polling: 50 })
  const isOffered = () => page.$eval('#close-up', (e) => !(/** @type {HTMLElement} */ (e)).hidden && e.classList.contains('of-left'))
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('resume') ?? 'null'))
  const says = () => page.evaluate(() => [document.getElementById('bar-name')?.textContent, document.getElementById('bar-time')?.textContent, document.getElementById('play')?.ariaLabel, document.getElementById('back')?.ariaLabel])
  /** The page starts again, and what it asks before it offers anything is answered. */
  const anew = async () => {
    await page.reload()
    await until('cds?.begun && !document.getElementById("signature")')
  }
  const offers = async (/** @type {string} */ title, /** @type {string} */ said) => {
    await anew()
    await page.waitForSelector('#close-up.of-left:not([hidden]) #play', { visible: true, timeout: 30000 })
    assert.deepEqual((await says()).slice(0, 2), [title, said])
    assert.equal(await run('cds.comics?.holds() || cds.now.playing'), false, 'it goes on by itself')
  }
  const nothing = async (/** @type {string} */ when) => {
    await anew()
    await until('cds.comics?.items.length')
    await wait(2000)
    assert.equal(await isOffered(), false, `${when}: something is offered`)
    assert.equal(await page.evaluate(() => (document.querySelector('#note.on') ? document.getElementById('note-says')?.textContent : null)), null, `${when}: something is said`)
  }
  const press = async (/** @type {string} */ selector) => {
    await run('cds.hud.come(9000)')
    await until('!document.body.matches(".quiet, .coming")')
    await wait(300)
    if (phone) await page.tap(selector)
    else await page.click(selector)
  }
  const reading = () => until('cds.comics?.state().holds === "reading" && document.querySelector(".reader.open, .text-reader.open")')
  const shut = async () => {
    await run('void cds.comics.shutPages()')
    await until('cds.comics.holds() === "hand"')
    await run('void cds.comics.back()')
    await until('!cds.comics.state().out && !cds.comics.state().going')
  }
  /** Taken out by hand and opened, whatever the bar offers. @param {string} title */
  const open = async (title) => {
    await until('cds.comics?.items.length === 4')
    await run('cds.showCollection("all")')
    await until('cds.collection === "all" && !cds.state.then')
    await run(`cds.choose(cds.rows.row().findIndex((i) => i.title === ${JSON.stringify(title)}))`)
    await until('cds.comics.holds() === "hand"')
    await run('void cds.comics.open()')
    await reading()
  }
  /** @param {string} title @param {number[]} pages gone to in turn, from 0 */
  const read = async (title, ...pages) => {
    await open(title)
    for (const n of pages) {
      await run(`void cds.comics.reader().goTo(${n})`)
      await until(`cds.comics.reader().state().seen.includes(${n}) && cds.comics.reader().state().doing === 'none'`)
      await wait(300)
    }
    await shut()
  }
  const turn = async (/** @type {number} */ times) => {
    for (let i = 0; i < times; i++) await run('void cds.comics.reader().turn(1)')
    await wait(300)
  }
  const placeOf = (/** @type {string} */ title) => page.evaluate((title) => new Promise((done) => {
    const { id } = /** @type {any} */ (window).cds.comics.items.find((/** @type {any} */ i) => i.title === title).volume
    const asked = indexedDB.open('shelfworn-reader')
    asked.onsuccess = () => {
      const store = asked.result.transaction('kept').objectStore('kept')
      const [place, text] = [store.get(`place:${id}`), store.get(`text-place:${id}`)]
      text.onsuccess = () => { asked.result.close(); done({ place: place.result, text: text.result }) }
    }
  }), title)
  const shot = async (/** @type {string} */ name) => {
    if (!shots) return
    await run('cds.hud.come(9000)')
    await wait(900)
    await page.screenshot({ path: /** @type {`${string}.png`} */ (join(shots, `${where}-${name}.png`)) })
  }

  try {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]) // a volume is open at once
    await begins(page, app.wrong)
    if (phone) await addFolder(page)
    await comicsCome(page, where, 4)
    await run('cds.tutorial?.skip?.()')
    await nothing('nothing was read')
    await open('Harbour 1')
    await shut()
    assert.equal(await kept(), null, 'looked at its cover and shut, it was not read')

    // One page at a time on a telephone, two on a PC: page 3 is in front in both.
    await read('Harbour 1', 5, 2)
    const at = Number((await placeOf('Harbour 1')).place)
    assert.ok(at === 1 || at === 2, `it was left at ${at}`)
    const watching = await page.evaluateOnNewDocument(() => {
      const w = /** @type {any} */ (window)
      w.moves = []
      // On the PC the answer that says its file is there waits, as on a slow disk: the shelf is seen for a while without the bar.
      const { fetch } = w
      const slow = new Promise((done) => { w.answers = done })
      w.fetch = async (/** @type {any[]} */ ...asked) => {
        if (String(asked[0]).includes('length=1')) await slow
        return fetch(...asked)
      }
      new PerformanceObserver((list) => {
        for (const e of /** @type {any[]} */ (list.getEntries())) w.moves.push({ at: e.startTime, what: e.sources.map((/** @type {any} */ s) => s.node?.id || s.node?.parentElement?.id || String(s.node?.nodeName)) })
      }).observe({ type: 'layout-shift', buffered: true })
      // Where all that is over the shelf is, in the last picture before the bar and in the first ones with it.
      const all = () => Object.fromEntries(['views', 'media', 'more', 'surprise', 'search-button', 'note'].flatMap((id) => {
        const r = document.getElementById(id)?.getBoundingClientRect()
        return r?.width ? [[id, [r.x, r.y, r.width, r.height].map(Math.round).join()]] : []
      }))
      const each = () => {
        const bar = document.getElementById('close-up')
        if (w.cds?.begun && bar?.classList.contains('of-left') && !bar.hidden) {
          w.came ??= performance.now()
          w.after = all()
          if (performance.now() - w.came > 1500) return
        } else if (w.cds?.begun) w.before = all()
        requestAnimationFrame(each)
      }
      requestAnimationFrame(each)
    })
    let answers = () => {}
    if (app.phone) app.phone.files = new Promise((done) => { answers = () => done(null) })
    await anew()
    await wait(1500)
    assert.equal(await isOffered(), false, 'it is offered before its file is known to be there')
    // Something is being said as it comes.
    await page.evaluate(() => {
      const says = document.getElementById('note-says')
      if (says) says.textContent = 'A line made up to see where it goes'
      document.getElementById('note')?.classList.add('on')
    })
    await wait(600)
    answers()
    await page.evaluate(() => /** @type {any} */ (window).answers())
    await page.waitForSelector('#close-up.of-left:not([hidden]) #play', { visible: true, timeout: 30000 })
    assert.deepEqual((await says()).slice(0, 2), ['Harbour 1', `${at + 1} / ${PAGES}`])
    await wait(1700)
    const { before, after, moves } = await page.evaluate(() => { const w = /** @type {any} */ (window); return { before: w.before, after: w.after, moves: w.moves.filter((/** @type {any} */ m) => m.at >= w.came - 50) } })
    assert.ok(before?.views && before.note, 'the views and the notice were there before the bar')
    assert.deepEqual(after, before, 'something moves as the bar comes')
    assert.deepEqual(moves, [], 'the browser says that something moved')
    await page.evaluate(() => document.getElementById('note')?.classList.remove('on'))
    await page.removeScriptToEvaluateOnNewDocument(watching.identifier)
    if (app.phone) app.phone.files = null
    ok('a comic is offered at the page it was left at, and not at the furthest; as the bar comes nothing else moves')
    await shot('comic')

    await press('#play')
    await reading()
    assert.equal(await run('cds.comics.state().out.id === cds.comics.items.find((i) => i.title === "Harbour 1").id && cds.comics.reader().state().seen.includes(2)'), true)
    assert.equal(await isOffered(), false)
    await shut()
    ok('its button opens it there')

    for (const [language, ...labels] of [['es', 'Seguir leyendo', 'Dejar de ofrecerlo'], ['ja', '続きを読む', 'この本の続きを表示しない'], ['en', 'Continue reading', 'Stop offering this']]) {
      await page.evaluate((language) => localStorage.setItem('language', language), language)
      await offers('Harbour 1', `${at + 1} / ${PAGES}`)
      assert.deepEqual((await says()).slice(2), labels)
    }
    ok('in the three languages')

    await page.keyboard.press('Escape')
    await wait(400)
    assert.equal(await isOffered(), false, 'Escape leaves it in sight')
    await offers('Harbour 1', `${at + 1} / ${PAGES}`)
    for (let n = 0; n < 30 && (await page.evaluate(() => document.activeElement?.id)) !== 'play'; n++) await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await reading()
    await shut()
    await offers('Harbour 1', `${at + 1} / ${PAGES}`)
    await plugPad(page, 'Xbox made up (045e)')
    await pulsePad(page, 'button', 1)
    await wait(600)
    assert.equal(await isOffered(), false, 'B leaves it in sight')
    await unplugPad(page)
    await offers('Harbour 1', `${at + 1} / ${PAGES}`)
    await plugPad(page, 'Xbox made up (045e)')
    await pulsePad(page, 'button', 2)
    await reading()
    await unplugPad(page)
    await shut()
    ok('a keyboard and a controller open it and put it out of sight')

    // A disc after the comic, and then the comic with the disc still on.
    const plays = async () => {
      await run('void cds.player.songs(cds.albums[0].id).then((songs) => cds.player.play(cds.albums[0].id, songs.at(-1).id, undefined, 30))')
      await until('cds.now.playing && cds.player.position()?.at > 30')
      await wait(500)
    }
    const stops = async () => {
      if (app.phone) {
        Object.assign(app.phone, { albumId: null, songs: [], index: 0 })
        app.phone.move({ playing: false, at: 0 })
      } else await run('void cds.player.pause()')
      await until('!cds.now.playing')
    }
    await plays()
    assert.equal(typeof (await kept()).track, 'string', 'the disc was used last')
    await read('Harbour 1', 4)
    await wait(1500)
    await stops()
    assert.equal(typeof (await kept()).volume, 'string', 'the music behind it takes the place of the comic')
    await offers('Harbour 1', `${Number((await placeOf('Harbour 1')).place) + 1} / ${PAGES}`)
    ok('with music on behind it, what was used last is the comic')
    await plays()
    await stops()
    await anew()
    await page.waitForSelector('#close-up.of-left:not([hidden]) #play', { visible: true, timeout: 30000 })
    assert.equal((await says())[2], 'Continue', 'it is the disc that is offered')
    ok('and a disc put on after it takes its place')

    await read('Harbour 1', PAGES - 1)
    await offers('Harbour 2', `1 / ${PAGES}`)
    await press('#play')
    await reading()
    assert.equal(await run('cds.comics.state().out.id === cds.comics.items.find((i) => i.title === "Harbour 2").id'), true)
    await shut()
    ok('once it was finished the next one of its series is offered')
    await read('Harbour 3', PAGES - 1)
    await nothing('the last of the series was finished')
    ok('and after the last one, nothing')

    await read('Harbour 2', 4)
    const file = join(folder, 'Harbour 2.cbz')
    const was = Number((await placeOf('Harbour 2')).place) // a telephone that looks at its folders takes it off the shelf meanwhile
    await rename(file, `${file}.away`)
    await nothing('its file is gone')
    await rename(`${file}.away`, file)
    await offers('Harbour 2', `${was + 1} / ${PAGES}`)
    ok('with its file gone nothing is offered nor said, and it is offered again once it is back')

    await open('Salt Road')
    await turn(5)
    await shut()
    const { text } = await placeOf('Salt Road')
    await anew()
    await page.waitForSelector('#close-up.of-left:not([hidden]) #play', { visible: true, timeout: 30000 })
    const [title, said] = await says()
    assert.equal(title, 'Salt Road')
    assert.match(String(said), /^\d+\s?%$/)
    await shot('book')
    await press('#play')
    await reading()
    await shut()
    assert.deepEqual((await placeOf('Salt Road')).text, text, 'it opened somewhere else')
    ok(`a book is offered where it was left, ${said}, and opens there`)
    await open('Salt Road')
    await run('void cds.comics.reader().goTo(1e6)')
    await until('cds.comics.reader().state().end')
    await wait(300)
    await shut()
    await nothing('a book was finished')
    ok('a finished book is not offered')

    await read('Harbour 1', 3)
    await offers('Harbour 1', `${Number((await placeOf('Harbour 1')).place) + 1} / ${PAGES}`)
    if (phone) {
      assert.equal(await run('cds.stepBack()'), true, 'Back leaves the app with the offer in sight')
      assert.equal(await isOffered(), false)
      await offers('Harbour 1', `${Number((await placeOf('Harbour 1')).place) + 1} / ${PAGES}`)
    }
    const place = await placeOf('Harbour 1')
    await press('#back')
    assert.equal(await kept(), null)
    await nothing('after its cross')
    assert.deepEqual(await placeOf('Harbour 1'), place, 'the page it was left at is kept')
    ok('its cross takes the offer away, and the page stays')
    // Chrome writes down each answer that is a no: the one about the file that was gone is asked for here.
    assert.deepEqual(app.wrong.filter((said) => !/404 .*\/api\/comic-range\/\w+\?from=0&length=1$/.test(said)), [])
  } catch (error) {
    if (shots) await page.screenshot({ path: join(shots, `${where}-failed.png`) }).catch(() => {})
    throw error
  } finally {
    await app.close()
    await rm(folder, { recursive: true, force: true }).catch(() => {})
  }
}

for (const where of /** @type {const} */ (['pc', 'phone'])) if (!positionals.length || positionals.includes(where)) await look(where)
