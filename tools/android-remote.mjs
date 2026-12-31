// The page of the Android app as on a TV, with nothing but a remote: arrows, OK, Back, the media keys and the menu.
// The Android half is made up, as in tools/android.mjs. No finger and no pointer is used anywhere here.
//
//   node tools/android-remote.mjs [--shots]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { FOLDER, openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const { values } = parseArgs({ options: { shots: { type: 'boolean' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const { page, phone, port, wrong, tellPage, close } = await openPhone({ discs: 8 })

const state = () => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const c = cds?.state.chosen
  const at = document.activeElement
  return {
    goal: cds?.state.goal, out: Boolean(c), opening: Boolean(c?.opening), open: c?.open ?? 0, over: c?.list?.over ?? -1, list: c?.list?.tracks.length ?? 0,
    dialog: [...document.querySelectorAll('dialog[open]')].at(-1)?.id ?? '', focus: at === document.body ? '' : at?.id || at?.closest('#folders label')?.querySelector('span')?.textContent || at?.textContent?.trim() || '',
    place: document.querySelector('#settings[open] .set-place:not([hidden])')?.getAttribute('data-place') ?? ''
  }
})
/** @param {(s: Awaited<ReturnType<typeof state>>) => boolean} good @param {string} what */
async function until(good, what, ms = 20000) {
  for (const end = performance.now() + ms; ; await wait(60)) {
    const s = await state().catch(() => null)
    if (s && good(s)) return s
    if (performance.now() > end) throw new Error(`${what}: still ${JSON.stringify(s)}`)
  }
}
/** What the page heard it say to play, pause or skip. @param {string} order */
async function heard(order, ms = 10000) {
  for (const end = performance.now() + ms; !phone.heard.includes(order); await wait(60)) assert.ok(performance.now() < end, `the Android half was not told to ${order}`)
  phone.heard.length = 0
}
/** Until the page has heard whether music sounds: a key goes by what the page knows, not by what the phone does. */
const knows = (/** @type {boolean} */ playing) => page.waitForFunction((p) => /** @type {any} */ (window).cds.now.playing === p, {}, playing)
/** What the button of the open case shows, and whether the word that something is on its way is there. */
const button = () => page.evaluate(() => ({ says: document.querySelector('#play')?.getAttribute('aria-label') ?? undefined, waits: document.querySelector('#waits.on')?.textContent ?? '' }))
/** @param {'Play' | 'Pause'} says @param {string} waits @param {string} when */
async function shows(says, waits, when, ms = 3000) {
  for (const end = performance.now() + ms; ; await wait(40)) {
    const got = await button()
    if (got.says === says && got.waits === waits) return
    if (performance.now() > end) assert.deepEqual(got, { says, waits }, when)
  }
}
const press = async (/** @type {Parameters<typeof page.keyboard.press>[0]} */ key) => {
  await page.keyboard.press(key)
  await wait(120)
}
/** Arrows until the focus is where it is wanted. @param {Parameters<typeof page.keyboard.press>[0]} key @param {string} to */
async function walk(key, to) {
  for (let i = 0; i < 12; i++) {
    if ((await state()).focus === to) return
    await press(key)
  }
  throw new Error(`${key} does not reach ${to}: ${JSON.stringify(await state())}`)
}
async function shot(/** @type {string} */ name) {
  if (!values.shots) return
  await mkdir('shots', { recursive: true })
  await page.screenshot({ path: `shots/android-tv-${name}.png` })
}

try {
  // What an Android TV gives a page: 960 by 540 points, and nothing to touch it with.
  await page.setViewport({ width: 960, height: 540, deviceScaleFactor: 1, isMobile: false, hasTouch: false })
  wrong.length = 0 // that change reloads the empty page before ours, where the made-up half cannot write
  phone.picker = false
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await walk('ArrowDown', 'choose')
  await press('Enter')
  await page.waitForFunction(() => document.getElementById('music-says')?.textContent?.includes('no way to choose a folder'))
  await until((s) => s.focus === 'choose', 'the focus stays on the button')
  await shot('no-picker')
  ok('with no folder picker it says so, and the remote is still on the button')

  phone.picker = true
  await press('Enter')
  await page.waitForSelector(SEE, { timeout: 90000 })
  // The folder can be left out and taken again with OK.
  const box = () => page.$eval('#folders input', (e) => /** @type {HTMLInputElement} */ (e).checked)
  await walk('ArrowUp', FOLDER)
  await press('Enter')
  assert.equal(await box(), false)
  await press('Enter')
  assert.equal(await box(), true)
  await walk('ArrowDown', 'done')
  await press('Enter')
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  ok('the arrows and OK choose the folder and show the collection')

  // The guide of the first time speaks of what a remote has.
  const guide = () => page.$eval('#tutorial', (e) => (/** @type {HTMLElement} */ (e).hidden ? '' : e.querySelector('.tut-msg')?.textContent ?? ''))
  const guided = async (/** @type {RegExp} */ says) => {
    for (const end = performance.now() + 10000; !says.test(await guide()); await wait(60)) assert.ok(performance.now() < end, `the guide does not say ${says} but ${JSON.stringify(await guide())}`)
  }
  await guided(/← →/)

  const from = (await state()).goal
  await press('ArrowRight')
  await until((s) => s.goal === from + 1, 'the next disc')
  await guided(/Press OK, and again to open it/)
  await press('Enter')
  await until((s) => s.out, 'the disc comes out')
  await press('Enter')
  await until((s) => s.opening && s.open > 0.95 && s.list === 9, 'the case opens, with its tracks')
  await guided(/↑ ↓ .* OK/)
  await press('ArrowDown')
  await press('ArrowDown')
  await until((s) => s.over === 1, 'down goes along the tracks')
  await press('ArrowUp')
  await until((s) => s.over === 0, 'and up')
  await press('ArrowDown')
  await until((s) => s.over === 1, 'the second track')
  await shot('track')
  // The phone takes its time with the songs, and the key comes before any music.
  let go = () => {}
  phone.ready = new Promise((resolve) => (go = () => resolve(null)))
  phone.heard.length = 0
  await press('Enter')
  assert.equal((await button()).says, 'Pause', 'asked for, the button does not stop it at once')
  await heard('play')
  await shows('Pause', 'Opening…', 'a song that takes long is not said to')
  await wait(300) // it is whole by now
  await shot('song-coming')
  const apart = await page.evaluate(() => {
    const [word, buttons] = ['waits', 'close-up'].map((id) => /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect())
    return Math.round(buttons.top - word.bottom)
  })
  assert.ok(apart >= 4 && apart < 40, `the word is not just over the buttons: ${apart} px`)
  await press('MediaPlayPause')
  assert.equal((await button()).says, 'Play', 'stopped before it came, the button does not play again')
  await heard('pause')
  await shows('Play', '', 'the word stays with the start stopped')
  phone.ready = null
  go()
  await heard('pause') // once more: the first came before the songs were there
  await knows(false)
  assert.deepEqual([phone.index, phone.playing], [1, false])
  await press('MediaPlayPause')
  await heard('resume')
  await knows(true)
  await shows('Pause', '', 'the song sounds')
  await guided(/Hold OK/)
  ok('a disc is taken out and opened; paused before its second track sounds, it stays quiet, and then plays it')

  await press('MediaPlayPause')
  await heard('pause')
  await knows(false)
  await press('MediaPlayPause')
  await heard('resume')
  await knows(true)

  // Another track of the disc that sounds, and the key while the page is still reading its songs.
  // What the page asks its library goes over a BroadcastChannel (android/web/calls.js): the question waits here, however
  // many times it is asked, as it is each second until it has an answer.
  await page.evaluate(() => {
    const send = BroadcastChannel.prototype.postMessage
    /** @type {string | null} */
    let holds = null
    BroadcastChannel.prototype.postMessage = function (/** @type {any} */ data) {
      if (!data?.url?.startsWith('/api/songs/') || (holds && holds !== data.ask)) return send.call(this, data)
      holds = data.ask
      Object.assign(window, { songs: () => {
        BroadcastChannel.prototype.postMessage = send
        send.call(this, data)
      } })
    }
  })
  await press('ArrowDown')
  await until((s) => s.over === 2, 'the third track')
  await press('Enter')
  await press('MediaPlayPause')
  await heard('pause')
  await page.evaluate(() => /** @type {any} */ (window).songs())
  await heard('play')
  await knows(false)
  assert.deepEqual([phone.index, phone.playing], [2, false])
  await press('MediaPlayPause')
  await heard('resume')
  await knows(true)

  // What was asked for does not come: Android takes the order and then cannot read the song, or refuses to sound (another
  // app keeps the sound, or something stops it at once). Nothing is on its way, and the key asks for the music again.
  await press('ArrowUp')
  await until((s) => s.over === 1, 'back up the tracks')
  for (const fails of /** @type {const} */ (['unreadable', 'refused'])) {
    phone.fails = fails
    phone.heard.length = 0
    await press('Enter')
    await heard('play')
    await until(() => !phone.loading, 'the start has failed')
    await wait(200)
    await knows(false)
    await shows('Play', '', `${fails}: the button does not go back to play`)
    if (fails === 'unreadable') assert.match(await page.$eval('#note.on.wrong', (e) => e.textContent ?? ''), /did not respond/)
    phone.fails = null
    await press('MediaPlayPause')
    await heard('resume')
    await knows(true)
  }
  ok('a disc that fails before it is heard, or is refused, is asked to sound again')

  // After a skip, or a song that cannot be read, Android is getting the next one: the key is about that one.
  /** The sound stops while the next song is got. */
  const stalls = async () => {
    phone.move({ playing: false, loading: true })
    await knows(false)
  }
  await stalls()
  phone.move({ index: 3 })
  await tellPage({ event: 'trouble', what: 'failed', trackId: phone.songs[2].id })
  await press('MediaPlayPause')
  await heard('pause')
  await knows(false)
  await press('MediaPlayPause')
  await heard('resume')
  await knows(true)
  // Their drive goes while it is being got: nothing comes any more.
  await stalls()
  phone.move({ loading: false })
  await tellPage({ event: 'trouble', what: 'away', trackId: phone.songs[3].id })
  await wait(200)
  await press('MediaPlayPause')
  await heard('resume')
  await knows(true)
  ok('while the next song is on its way the key pauses it, and once nothing is, asks for the music')

  await press('MediaTrackNext')
  await heard('skip')
  await press('MediaTrackPrevious')
  await heard('skip')
  ok('the media keys pause, go on and change the track')

  // The song that did not come is still said: the first Back is for that, and the case stays as it was.
  assert.match(await page.$eval('#note.on.wrong', (e) => e.textContent ?? ''), /not connected/)
  await tellPage({ event: 'back' })
  await page.waitForFunction(() => !document.querySelector('#note.on'))
  assert.equal((await state()).opening, true, 'closing what is said leaves the case open')
  await tellPage({ event: 'back' })
  await until((s) => s.out && !s.opening, 'back closes the case')
  await tellPage({ event: 'back' })
  await until((s) => !s.out, 'back puts it away')
  ok('Back goes one step at a time')

  await tellPage({ event: 'menu' })
  await until((s) => s.dialog === 'menu' && s.focus !== '', 'the menu, with the remote in it')
  await shot('menu')
  assert.equal(await guide(), '', 'opening the menu does not end the guide')
  for (let i = 0; i < 24 && !(await page.evaluate(() => document.activeElement?.classList.contains('settings-row'))); i++) await press(await page.evaluate(() => document.activeElement?.classList.contains('look-btn')) ? 'ArrowRight' : 'ArrowDown') // it is beside light and dark
  await press('Enter')
  await until((s) => s.dialog === 'settings', 'the last row of the menu opens Settings')
  // The arrows and OK alone: to a section, further in, and Back goes one step each time with the app in front.
  const { narrow } = await page.$eval('#settings', (e) => ({ narrow: e.classList.contains('narrow') }))
  await press('ArrowDown')
  await press(narrow ? 'Enter' : 'ArrowRight')
  await until((s) => s.place === 'appearance', 'its second section')
  for (let i = 0; i < 24 && !(await page.evaluate(() => document.activeElement?.getAttribute('data-set') === 'fine')); i++) await press('ArrowDown')
  await press('Enter')
  await until((s) => s.place === 'fine', 'further in')
  await shot('settings')
  phone.heard.length = 0
  await tellPage({ event: 'back' })
  await until((s) => s.place === 'appearance', 'Back goes one step')
  assert.deepEqual(phone.heard, [], 'Back further in left the app')
  await tellPage({ event: 'menu' })
  await until((s) => s.dialog === '' && s.focus === '', 'the menu key closes it, and it keeps nothing of the keyboard')
  await press('ArrowRight')
  await press('Enter')
  await until((s) => s.out && s.dialog === '', 'OK is for the shelf again')
  ok('the menu and Settings open, are walked with the arrows, go back a step at a time, and close')

  // Seen again with music on: the next song is nobody's doing, and the guide waits for the person.
  await tellPage({ event: 'back' })
  await until((s) => !s.out, 'back on the shelf')
  await knows(true)
  await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.start({ manual: true, hasDiscs: true, blocked: false }))
  await guided(/← →/)
  const before = phone.index
  phone.move({ index: before + 1, at: 0 })
  await page.waitForFunction((id) => /** @type {any} */ (window).cds.now.trackId === id, {}, phone.songs[before + 1].id)
  await guided(/← →/)
  await tellPage({ event: 'back' })
  await page.waitForFunction(() => /** @type {HTMLElement} */ (document.getElementById('tutorial')).hidden)
  ok('the guide waits for the person, whatever the music does')

  assert.deepEqual(wrong, [])
} finally {
  await close()
}
