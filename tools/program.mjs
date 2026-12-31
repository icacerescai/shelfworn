// The program itself, as a person gets it: opened with made-up music and a data folder of its own,
// hidden and silent, and looked at from outside.
//
//   node tools/program.mjs [path to Shelfworn.exe] [--here] [--software | --integrated]
//
// With --here it keeps its data where a person's goes, and only if there is none. With --software it
// draws without the graphics card, with what Windows has for a PC whose card is of no use; with
// --integrated, with the processor's own graphics, as on a PC without a card.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { openProgram } from './app.mjs'
import { flacFile, JPEG } from './made.mjs'
import { writeFolder } from './folders.mjs'

const here = process.argv.includes('--here')
const software = process.argv.includes('--software')
const integrated = process.argv.includes('--integrated')
const program = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/win-unpacked/Shelfworn.exe'
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-program-'))
const [data, music] = [here ? join(process.env.LOCALAPPDATA ?? '', 'Shelfworn') : join(dir, 'data'), join(dir, 'music')]
assert.ok(!existsSync(data), `${data} is somebody's`)
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

await mkdir(join(music, 'Nobody', '2001 - Heard'), { recursive: true })
// Nobody is asked about discs that do not exist.
await mkdir(data)
await writeFile(join(data, 'settings.json'), JSON.stringify({ folders: [], online: false, lookupConsent: 'answered' }))
for (let n = 1; n <= 8; n++) await copyFile('test/tone.flac', join(music, 'Nobody', '2001 - Heard', `0${n} Tone ${n}.flac`))
for (let i = 1; i <= 12; i++) {
  const disc = join(music, `Artist ${i % 4}`, `Disc ${i}`)
  await mkdir(disc, { recursive: true })
  for (let t = 1; t <= 3; t++) await writeFile(join(disc, `${t}.flac`), flacFile({ artist: `Artist ${i % 4}`, album: `Disc ${i}`, title: `Song ${t}`, number: t, year: 1980 + i, picture: JPEG }))
}

const open = () => openProgram({
  program, env: here ? {} : { SHELFWORN_DATA: data, LOCALAPPDATA: join(dir, 'local') },
  flags: [...(software ? ['--disable-gpu', '--enable-logging=stderr'] : []), ...(integrated ? ['--force_low_power_gpu'] : []), ...(process.env.CI ? ['--enable-unsafe-swiftshader'] : [])]
})

/** @type {Awaited<ReturnType<typeof open>> | null} */
let it = null
/** How much there is to be seen on the screen: nothing but black is 0. */
const bright = async () => Math.max(...(await sharp(await it?.page.screenshot()).stats()).channels.slice(0, 3).map((c) => c.stdev))
try {
  it = await open()
  await it.page.waitForSelector('#music[open]', { timeout: 30000 })
  step(`opened for the first time it asks where the music is, after ${Math.round(performance.now() - it.began)} ms`)
  await it.page.waitForFunction(() => !(/** @type {HTMLButtonElement} */ (document.getElementById('choose')).disabled))
  const ready = it.page.waitForFunction(() => /** @type {any} */ (window).cds?.ready(), { timeout: 90000 })
  ready.catch(() => {}) // if something before it goes wrong, that is what is to be told
  await writeFolder(it.page, music)
  await it.page.click('#done')
  await ready
  for (const end = performance.now() + 20000; (await bright()) <= 5; await wait(100)) assert.ok(performance.now() < end, 'the discs are ready, and there is nothing to be seen')
  // A whole picture, to count them: once all is still, only the discs that turn are drawn, which can be none.
  const seen = await it.page.evaluate(() => (/** @type {any} */ (window).cds.render(), { discs: /** @type {any} */ (window).cds.albums.length, light: /** @type {any} */ (window).cds.stage.modest, card: /** @type {any} */ (window).cds.stage.card, drawn: /** @type {any} */ (window).cds.stage.drawn() }))
  assert.equal(seen.discs, 13)
  assert.ok(seen.drawn > 3, `${seen.drawn} in the picture`)
  step(`the ${seen.discs} discs of the folder appear, ${seen.drawn} in the picture, ${seen.light ? 'light' : 'full'} drawing on ${seen.card}`)
  if (software || integrated) assert.ok(seen.light && !/NVIDIA/.test(seen.card), 'without a card of its own the PC draws lightly')

  const safe = await it.page.evaluate(async () => {
    const w = /** @type {any} */ (window)
    const reach = (/** @type {string} */ url) => fetch(url, { mode: 'no-cors' }).then(() => true, () => false)
    return { node: [typeof w.require, typeof w.process, typeof w.module], outside: await reach('https://example.com/'), neighbour: await reach('http://127.0.0.1:1/'), window: window.open('https://example.com/') === null, asks: (await navigator.permissions.query({ name: 'geolocation' })).state }
  })
  assert.deepEqual(safe, { node: ['undefined', 'undefined', 'undefined'], outside: false, neighbour: false, window: true, asks: 'denied' })
  const at = it.page.url()
  await it.page.evaluate(() => void (location.href = 'https://example.com/'))
  await wait(400)
  assert.equal(it.page.url(), at)
  step('its page has no Node, opens no other page and reaches no other address')
  // This is another program of the same PC, and another person's could be too: it can write any name, but has not the key.
  for (const path of ['', 'api/albums', 'api/library']) {
    const { status } = await fetch(at + path, { method: path === 'api/library' ? 'POST' : 'GET', headers: { origin: new URL(at).origin } })
    assert.equal(status, 403, `another program was given /${path}`)
  }
  step('its server answers its own window and nobody else')

  const report = new URL(await it.page.evaluate(() => /** @type {any} */ (window).cds.report()))
  assert.equal(report.origin + report.pathname, 'https://github.com/icacerescai/shelfworn/issues/new')
  const says = report.searchParams.get('body') ?? ''
  assert.match(says, /Windows: Windows .*\n- Graphics: \w.*\n- Drawing: (light|full)\n- Discs: 13\n/)
  assert.ok(![dir, 'Artist', process.env.USERNAME, process.env.COMPUTERNAME].some((name) => name && says.includes(name)), 'a report names nobody')
  step('a report of a problem is ready to be read, with no name in it')

  const asked = performance.now()
  await it.page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    // Written down here: the disc is short, and on a slow PC it can be over before somebody outside asks.
    let playing = cds.now.playing
    cds.heard = []
    Object.defineProperty(cds.now, 'playing', { enumerable: true, get: () => playing, set: (is) => {
      if (is !== playing) cds.heard.push([Math.round(performance.now()), is])
      playing = is
    } })
    return cds.player.play(cds.albums.find((/** @type {any} */ a) => a.title === 'Heard').id)
  })
  const { page } = it
  await page.waitForFunction(() => /** @type {any} */ (window).cds.heard.length > 0, { timeout: 60000, polling: 20 }).catch(async (error) => {
    throw new Error(`it does not play: ${JSON.stringify(await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      return { note: document.getElementById('note')?.textContent, now: cds.now, heard: cds.heard, place: cds.player.position(), audio: cds.player.output?.()?.context?.state, pictures: cds.frames.slice(-5) }
    }))}`, { cause: error })
  })
  step(`a track plays, after ${Math.round(performance.now() - asked)} ms`)
  console.log(`    closed in ${await it.close()} ms`)
  step('it goes away with its window')

  it = await open()
  await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 120000 })
  assert.equal(await it.page.evaluate(() => /** @type {any} */ (window).cds.albums.length), 13)
  step(`the next time it opens with them, the first picture after ${Math.round(performance.now() - it.began)} ms`)

  // A weak card, or its driver, falls now and then: Windows starts it again, and the discs have to be back.
  const whole = await bright()
  assert.ok(whole > 5, `there is something to be seen: ${whole}`)
  const cdp = await it.browser.target().createCDPSession()
  const fall = async () => {
    const fell = performance.now()
    await cdp.send(/** @type {any} */ ('Browser.crashGpuProcess')).catch(() => {})
    while (!/GPU fell/.test(it?.said.text ?? '') && performance.now() - fell < 10000) await wait(50)
    if (it) it.said.text = it.said.text.replaceAll('GPU fell', 'GPU had fallen')
    return fell
  }
  for (const time of ['once', 'twice']) {
    const fell = await fall()
    let sees = 0
    while (performance.now() - fell < 40000 && (sees = await bright().catch(() => 0)) < whole / 2) await wait(200)
    assert.ok(sees >= whole / 2, `after the card fell ${time} there is nothing to be seen: ${sees} of ${whole}`)
    console.log(`    the card fell, and the discs are back after ${Math.round(performance.now() - fell)} ms`)
  }
  step('when the card falls the discs come back')
  // At the third Chromium takes 3D away until the program is opened again.
  await fall()
  const told = () => it?.page.waitForFunction(() => /graphics card|tarjeta gráfica/.test(document.querySelector('#note.on')?.textContent ?? ''), { timeout: 30000, polling: 200 })
  await told()
  await it.page.reload()
  await told()
  step('without 3D it says so, and does not stay black and silent')
  console.log(`    closed in ${await it.close()} ms`)
  it = null
  for (const disc of await readdir(join(music, 'Artist 1'))) assert.ok((await readFile(join(music, 'Artist 1', disc, '1.flac'))).equals(flacFile({ artist: 'Artist 1', album: disc, title: 'Song 1', number: 1, year: 1980 + Number(disc.slice(5)), picture: JPEG })))
  step('the music is as it was')
} catch (error) {
  console.error(`What the program wrote:\n${it?.said.text}`)
  throw error
} finally {
  it?.child.kill()
  await wait(300)
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => console.log(`left behind: ${dir}`))
}
process.exit()
