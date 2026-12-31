// Going on with the disc that was left halfway, as a person does it: a disc plays, the page starts again, and one tap goes
// on from that song and second. Nothing sounds by itself, and nothing is said when the song cannot be read any more. On the
// page of the PC, with silent songs of a minute, and on that of the Android app, with its half made up. A hidden browser.
//
//   node tools/resume.mjs [--gpu] [--only pc,phone]
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { SEE } from './folders.mjs'
import { openPhone } from './made-phone.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, only: { type: 'string' } } })
const only = values.only?.split(',')
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)

/** The page's side of what a person does and sees. @param {import('puppeteer-core').Page} page */
function hands(page) {
  const run = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
  const until = (/** @type {string} */ what) => page.waitForFunction(what, { timeout: 60000 })
  const ready = () => until('window.cds?.begun && !document.getElementById("signature")')
  return {
    run, until, ready,
    anew: async () => {
      await page.reload()
      await ready()
    },
    kept: () => /** @type {Promise<{ album: string, track: string, at: number } | null>} */ (page.evaluate(() => JSON.parse(localStorage.getItem('resume') ?? 'null'))),
    offered: () => page.waitForSelector('#note.on.offer #note-act', { visible: true, timeout: 30000 }),
    says: () => page.evaluate(() => ({ text: document.getElementById('note-says')?.textContent, button: document.getElementById('note-act')?.textContent })),
    /** Nothing is over the shelf: no offer, and no word of anything wrong. @param {string} when */
    async nothing(when) {
      await wait(1500)
      const seen = await page.evaluate(() => (document.querySelector('#note.on') ? document.getElementById('note-says')?.textContent : null))
      assert.equal(seen, null, `${when}: something is said`)
    },
    /** Nothing sounds, and nothing is loaded. */
    async quiet() {
      assert.deepEqual(await run('[cds.now.playing, cds.now.albumId, cds.player.position()]'), [false, null, null], 'it sounds by itself')
    }
  }
}

async function pc() {
  const SECONDS = 60
  const silence = Buffer.alloc(44 + 8000 * SECONDS * 2)
  silence.write('RIFF', 0)
  silence.writeUInt32LE(silence.length - 8, 4)
  silence.write('WAVEfmt ', 8)
  for (const [at, value] of [[16, 16], [24, 8000], [28, 16000], [40, silence.length - 44]]) silence.writeUInt32LE(value, at)
  for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) silence.writeUInt16LE(value, at)
  silence.write('data', 36)
  const file = join(await mkdtemp(join(tmpdir(), 'shelfworn-resume-')), 'silence.wav')
  await writeFile(file, silence)

  /** What is wrong with the files now: `audio`, as they are asked for; `list`, as the disc's songs say it. @type {{ audio: string | null, list: string | null }} */
  const gone = { audio: null, list: null }
  const made = pretendCollection(3)
  const collection = /** @type {typeof made} */ ({
    ...made,
    albums: made.albums.map((a) => ({ ...a, tracks: 3 })),
    tracks: (id) => [1, 2, 3].map((n) => ({ id: `t${id.slice(1)}-${n}`, title: `Song ${n}`, seconds: SECONDS, disc: 1, number: n, ...(gone.list ? { trouble: gone.list } : {}) })),
    audio: async () => ({ path: file, size: silence.length, missing: gone.audio, type: 'audio/wav' })
  })
  const { page, close } = await openPage({ width: 390, height: 844, mobile: true, gpu: Boolean(values.gpu), collection, query: 'light' })
  /** @type {string[]} */
  const broke = []
  page.on('pageerror', (e) => broke.push(String(e)))
  const it = hands(page)
  /** A disc is put on at a song and taken to a second of it. @param {number} disc @param {number} song @param {number} at */
  const listen = async (disc, song, at) => {
    await it.run(`void cds.player.play(cds.albums[${disc}].id, 't' + cds.albums[${disc}].id.slice(1) + '-${song}')`)
    await it.until(`cds.now.playing && cds.now.trackId?.endsWith('-${song}') && cds.now.albumId === cds.albums[${disc}].id`)
    await it.run(`void cds.player.seek(${at})`)
    await it.until(`cds.now.playing && cds.player.position()?.at > ${at + 1}`)
  }
  try {
    await it.run('cds.tutorial.skip()')
    await it.anew()
    await it.nothing('a new shelf')

    await listen(0, 2, 20)
    await it.anew()
    await it.offered()
    const left = await it.kept()
    assert.ok(left && left.track.endsWith('-2') && left.at > 20, JSON.stringify(left))
    assert.deepEqual(await it.says(), { text: 'Song 2 · Somebody 001', button: 'Continue' })
    await wait(1500)
    await it.quiet()
    ok(`started again, the song and its disc are offered, and nothing sounds: ${left.at.toFixed(1)} s`)

    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.places = []
      w.recording = setInterval(() => {
        const place = w.cds.player.position()
        if (place) w.places.push(place.at)
      }, 5)
    })
    await page.tap('#note-act')
    await it.until(`cds.now.playing && cds.player.position().at > ${left.at + 1}`)
    const places = /** @type {number[]} */ (await page.evaluate(() => { const w = /** @type {any} */ (window); clearInterval(w.recording); return w.places }))
    assert.ok(Math.min(...places) > left.at - 0.2, `it began before the second it was left at: ${Math.min(...places)}`)
    assert.deepEqual(await it.run('[cds.now.albumId, cds.now.trackId]'), [left.album, left.track])
    assert.equal(await page.$('#note.on.offer'), null, 'the offer stays after it was taken')
    ok('one tap goes on with that song from that second, never from the start')

    await it.run('void cds.player.pause()')
    await it.until('!cds.now.playing')
    await page.evaluate(() => localStorage.setItem('language', 'es'))
    await it.anew()
    await it.offered()
    assert.equal((await it.says()).button, 'Seguir')
    await page.evaluate(() => localStorage.setItem('language', 'en'))

    // Its files are not there: the list of what was read still has them, and then the list says so.
    const before = await it.kept()
    for (const [what, how] of /** @type {const} */ ([['audio', 'file_gone'], ['audio', 'away'], ['list', 'away']])) {
      gone[what] = how
      const looked = page.waitForResponse((res) => res.url().includes(what === 'audio' ? '/api/audio/' : '/api/tracks/'), { timeout: 60000 })
      await page.reload()
      await looked
      await it.ready()
      await it.nothing(`${how} by the ${what}`)
      await it.quiet()
      assert.deepEqual(await it.kept(), before, 'the record is kept for another day')
      gone[what] = null
    }
    await it.anew()
    await it.offered()
    ok('with the file gone or its folder away nothing is offered nor said, and it is offered again once they are back')

    await it.run('void cds.player.play(cds.albums[1].id)')
    await it.until('cds.now.playing')
    assert.equal(await page.$('#note.on.offer'), null)
    ok('another disc takes the offer away')

    await listen(1, 2, 15)
    await it.anew()
    await it.offered()
    await page.tap('#note-close')
    assert.equal(await it.kept(), null)
    await it.anew()
    await it.nothing('after its cross')
    ok('its cross forgets it')

    await listen(0, 3, SECONDS - 6)
    await it.until('cds.now.albumId === null')
    assert.equal(await it.kept(), null)
    await it.anew()
    await it.nothing('after a disc that ran out')
    ok('a disc that ran out is not offered')

    await listen(2, 2, 25)
    await it.anew()
    await it.offered()
    await it.run('cds.settings.open("general")')
    await page.waitForSelector('#settings [data-set=forgetUses]', { timeout: 5000 })
    await wait(300)
    // Pressed by the page: the offer is over the panel too, and where it covers a row is not what is checked here.
    await page.$eval('#settings [data-set=forgetUses]', (e) => /** @type {HTMLElement} */ (e).click())
    await page.waitForSelector('#forget-uses[open]', { timeout: 5000 })
    await wait(200)
    await page.$eval('#forget-uses button:not(.main)', (e) => /** @type {HTMLElement} */ (e).click())
    await page.waitForFunction("!document.querySelector('#forget-uses').open", { timeout: 5000 })
    assert.equal(await it.kept(), null)
    assert.equal(await page.$('#note.on.offer'), null, 'what was deleted is still offered')
    await it.anew()
    await it.nothing('after the history was deleted')
    ok('deleting the history deletes it')
    assert.deepEqual(broke, [])
  } finally {
    await close()
  }
}

async function telephone() {
  const { page, phone, port, wrong, close } = await openPhone({ gpu: values.gpu, discs: 2 })
  const it = hands(page)
  const half = /** @type {any} */ (phone)
  try {
    await page.goto(`http://127.0.0.1:${port}/?sharp=0.3`)
    await page.waitForSelector('#music[open]')
    await page.tap('#choose')
    await page.waitForSelector(SEE, { timeout: 90000 })
    await page.tap('#done')
    await it.ready()
    await it.until('cds.albums.length > 1')
    await it.run('cds.tutorial?.skip?.()')
    await it.run('void cds.player.songs(cds.albums[0].id).then((songs) => cds.player.play(cds.albums[0].id, songs[1].id))')
    await it.until('cds.now.playing')
    half.move({ at: 83 })
    await it.until('cds.player.position().at >= 83')

    await it.anew()
    await it.until('cds.now.playing')
    await it.nothing('with the music still going')
    ok('on Android, with the music still going, nothing is offered')

    // Android ends its service in the middle of the song, with the page there.
    Object.assign(half, { albumId: null, songs: [], index: 0 })
    half.move({ playing: false, at: 0 })
    await it.until('cds.now.albumId === null')
    const left = await it.kept()
    assert.ok(left && left.at >= 83, JSON.stringify(left))
    await it.anew()
    await it.offered()
    assert.equal(half.playing, false, 'it sounds by itself')
    await page.tap('#note-act')
    await it.until('cds.now.playing')
    assert.equal(half.songs[half.index]?.id, left.track)
    assert.ok(half.at >= left.at - 0.01 && half.at < left.at + 1, `Android was told to begin at ${half.at}, and it was left at ${left.at}`)
    ok(`and after its service ended, one tap tells Android that song and second: ${left.at.toFixed(1)} s`)
    assert.deepEqual(wrong, [])
  } finally {
    await close()
  }
}

for (const [name, part] of /** @type {const} */ ([['pc', pc], ['phone', telephone]])) if (!only || only.includes(name)) await part()
