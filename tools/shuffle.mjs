// Shuffle and the pick without looking, as a person does them: the real page and the real player, with silent songs of
// six seconds, with a mouse, keys and a pad on a PC and a finger on a telephone. A hidden browser and no sound.
//
//   node tools/shuffle.mjs [--gpu | --integrated] [--shots folder] [--only pc,few,big,phone,comics]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { openApp, settled } from './comics/app.mjs'
import { pretendCollection } from './pretend.mjs'
import { addFolder } from './folders.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, integrated: { type: 'boolean' }, shots: { type: 'string' }, only: { type: 'string' } } })
const gpu = values.integrated ? /** @type {const} */ ('integrated') : Boolean(values.gpu)
const only = values.only?.split(',')
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
if (values.shots) await mkdir(values.shots, { recursive: true })

const SECONDS = 6
const root = await mkdtemp(join(tmpdir(), 'shelfworn-shuffle-'))
const silence = Buffer.alloc(44 + 8000 * SECONDS * 2)
silence.write('RIFF', 0)
silence.writeUInt32LE(silence.length - 8, 4)
silence.write('WAVEfmt ', 8)
for (const [at, value] of [[16, 16], [24, 8000], [28, 16000], [40, silence.length - 44]]) silence.writeUInt32LE(value, at)
for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) silence.writeUInt16LE(value, at)
silence.write('data', 36)
const file = join(root, 'silence.wav')
await writeFile(file, silence)
// Building a thousand-disc line takes longer than a two-second track. Keep the
// current song playing through that measurement, as a normal album would.
const longSilence = Buffer.alloc(44 + 8000 * 180 * 2)
silence.copy(longSilence, 0, 0, 44)
longSilence.writeUInt32LE(longSilence.length - 8, 4)
longSilence.writeUInt32LE(longSilence.length - 44, 40)
const longFile = join(root, 'long-silence.wav')
await writeFile(longFile, longSilence)

/** Discs of a few songs that can be heard. @param {number} discs @param {number} songs @param {string[]} [broken] songs that cannot be read @param {boolean} [long] */
function collection(discs, songs, broken = [], long = false) {
  const made = pretendCollection(discs)
  return /** @type {typeof made} */ ({
    ...made,
    albums: made.albums.map((a) => ({ ...a, tracks: songs })),
    tracks: (id) => Array.from({ length: songs }, (_, i) => {
      const track = `t${id.slice(1)}-${i}`
      return { id: track, title: `Song ${i + 1}`, seconds: long ? 180 : SECONDS, disc: 1, number: i + 1, ...(broken.includes(track) ? { trouble: 'file_gone' } : {}) }
    }),
    audio: async () => ({ path: long ? longFile : file, size: long ? longSilence.length : silence.length, missing: null, type: 'audio/wav' })
  })
}

/** @param {import('puppeteer-core').Page} page */
function hands(page) {
  const look = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    return { playing: cds.now.playing, album: cds.now.albumId, track: cds.now.trackId, out: cds.state.chosen?.album.id ?? null, opening: Boolean(cds.state.chosen?.opening), picking: cds.picking, mode: cds.player.shuffle(), front: cds.rows.album(Math.round(cds.state.goal))?.id ?? null }
  })
  return {
    look,
    until: async (/** @type {(s: Awaited<ReturnType<typeof look>>) => boolean} */ good, /** @type {string} */ what, ms = 20000) => {
      for (const end = Date.now() + ms; ; await wait(40)) {
        const s = await look()
        if (good(s)) return s
        if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(s)}`)
      }
    },
    /**
     * Every song that sounds from now on, in order. Each is written down as the player says it: a song that is left as it
     * begins sounds for an instant, and a slow page that is only looked at now and then would never show it.
     */
    record: () => page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.sounded = []
      const began = performance.now()
      const at = () => ((performance.now() - began) / 1000).toFixed(2)
      let was = ''
      if (!w.told) addEventListener('keydown', (e) => w.told.push(`${at()} key ${e.key}`), true)
      w.told = []
      const { now } = w.cds
      let track = now.trackId
      const heard = () => {
        if (now.playing && track && w.sounded.at(-1) !== track) w.sounded.push(track)
      }
      // The page writes the song after whether it plays.
      Object.defineProperty(now, 'trackId', { configurable: true, enumerable: true, get: () => track, set: (to) => { track = to; heard() } })
      heard()
      clearInterval(w.recording)
      w.recording = setInterval(() => {
        const { state, player } = w.cds
        const is = [now.playing ? 'plays' : 'quiet', now.trackId, 'out', state.chosen?.album.id, state.chosen?.opening ? 'open' : 'shut', 'pick', w.cds.picking, player.shuffle()].join(' ')
        if (is !== was) w.told.push(`${at()} ${was = is}, ${player.position()?.at?.toFixed(1)} s into it`)
      }, 25)
    }),
    /** What the player and the case did, moment by moment, with the keys: for whoever reads why it failed. */
    told: () => page.evaluate(() => /** @type {string[]} */ (/** @type {any} */ (window).told ?? []).join('\n')),
    sounded: () => page.evaluate(() => /** @type {string[]} */ ([.../** @type {any} */ (window).sounded])),
    shot: async (/** @type {string} */ name) => {
      if (values.shots) await page.screenshot({ path: join(values.shots, `${name}.png`) })
    },
    /**
     * Presses these keys one after another, each just after a song begins: the first when `nth` songs have sounded, the others at the
     * next one. They are pressed from the page: past the first 3 s of a song "previous" begins it again, as it should, and on a
     * slow machine a key that this process sends after it has seen the song arrives later than that. Gives what had sounded at each key.
     */
    pressAsTheyBegin: (/** @type {string[]} */ keys, /** @type {number} */ nth) => page.evaluate((keys, nth) => /** @type {Promise<string[][]>} */ (new Promise((done, failed) => {
      const { cds, sounded } = /** @type {any} */ (window)
      /** @type {string[][]} */
      const had = []
      let end = performance.now() + 20000
      const each = setInterval(() => {
        const into = cds.now.playing ? cds.player.position()?.at ?? 0 : 0
        if (sounded.length >= nth && into > 0.3 && into < 2) {
          had.push([...sounded])
          nth = sounded.length + 1
          end = performance.now() + 20000
          for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { key: keys[had.length - 1], bubbles: true, cancelable: true }))
        }
        if (had.length < keys.length && performance.now() < end) return
        clearInterval(each)
        if (had.length === keys.length) done(had)
        else failed(new Error(`no song began for the key ${keys[had.length]}: ${sounded}`))
      }, 25)
    })), keys, nth),
    awake: async () => {
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
      await wait(500)
    }
  }
}

/** The disc of a made-up song. */
const discOf = (/** @type {string} */ track) => `l${track.slice(1).split('-')[0]}`

/** @param {string} name @param {() => Promise<void>} run */
async function part(name, run) {
  if (only && !only.includes(name)) return
  console.log(`\n${name}`)
  await run()
}

try {
  await part('pc', async () => {
    const { page, close } = await openPage({ width: 1366, height: 768, gpu, collection: collection(8, 2, ['t000000000005-1']), query: 'auto' })
    const at = hands(page)
    try {
      await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
      await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
      await page.mouse.move(600, 300)
      await at.awake()
      await at.shot('pc-shelf')

      await at.record()

      // 1. One press: a disc nobody named comes off the shelf, opens and sounds.
      const asked = Date.now()
      await page.click('#surprise')
      await wait(250)
      const running = await at.look()
      assert.equal(running.playing, false, 'nothing sounds before the case is out')
      assert.equal(await page.$eval('body', (e) => e.innerText.includes('Record number') && document.querySelector('#notice:not([hidden])') !== null), false, 'no notice names it')
      await at.shot('pc-surprise-running')
      const got = await at.until((s) => s.playing && s.opening && !s.picking, 'the disc is out, open and sounding')
      assert.equal(got.album, got.out, 'the case that came out is the one that sounds')
      step(`surprise by mouse: ${got.album} out, open and sounding ${Date.now() - asked} ms after the press`)
      await at.awake()
      await at.shot('pc-surprise-playing')

      // 2. By the key, it takes another one, not the same.
      await page.keyboard.press('r')
      const other = await at.until((s) => s.playing && s.opening && !s.picking && s.album !== got.album, 'another disc')
      assert.equal(other.album, other.out)
      step(`R takes another: ${other.album}`)

      // 3. A second press while it is running along changes nothing, and Escape leaves the shelf to the person.
      await page.keyboard.press('r')
      await page.keyboard.press('Escape')
      await wait(1500)
      assert.equal((await at.look()).picking, null, 'Escape ends the pick')
      await page.keyboard.press('r')
      await wait(400)
      await page.keyboard.press('Escape')
      await wait(1500)
      assert.equal((await at.look()).picking, null, 'Escape ends a pick half way')
      step('Escape cancels a pick that has not taken its disc out, at once or half way')

      // 4. Shuffle the whole collection, from the menu.
      await page.keyboard.press('r')
      await at.until((s) => s.playing && s.opening && !s.picking && s.album === s.out && s.album !== other.album, 'a disc to start the round')
      await page.keyboard.press('o')
      await page.evaluate(() => [...document.querySelectorAll('#menu .shuffle-row button')].find((b) => b.textContent === 'All music')?.scrollIntoView({ block: 'center' }))
      const all = await page.evaluateHandle(() => [...document.querySelectorAll('#menu .shuffle-row button')].find((b) => b.textContent === 'All music'))
      // What sounded before counts for the round too: from the one that sounds now, nothing of that comes again.
      const before = await at.sounded()
      await /** @type {import('puppeteer-core').ElementHandle<Element>} */ (all).click()
      assert.equal((await at.look()).mode, 'all')
      await at.shot('pc-menu')
      await page.keyboard.press('Escape')
      step('the menu shuffles all the music while a song sounds')

      // The songs end by themselves. After the third, back and on again.
      const [atBack, atNext] = await at.pressAsTheyBegin([',', '.'], before.length + 2)
      const [two, three] = atBack.slice(-2)
      const [beforeBack, beforeNext] = [atBack.length, atNext.length]
      assert.deepEqual(atNext.slice(beforeBack), [two], `previous goes back to what really played, ${two}, from ${three}`)
      await page.waitForFunction((n) => /** @type {any} */ (window).sounded.length > n, { timeout: 5000 }, beforeNext)
      assert.equal((await at.sounded())[beforeNext], three, 'next goes on along the same order')
      step(`previous and next: ${three} → ${two} → ${three}`)

      // Each time the disc changes by itself, the case that is out follows the music.
      let followed = 0
      let last = (await at.look()).album
      for (let end = Date.now() + 15 * SECONDS * 1000 + 30000; ; await wait(40)) {
        const s = await at.look()
        if (!s.track) break // between two songs it is quiet too, and there is one to come
        if (s.album !== last && s.playing) {
          last = s.album
          await at.until((now) => now.album !== s.album || (now.out === s.album && now.opening), 'the case that is out is the one that sounds', 1600)
          followed++
        }
        assert.ok(Date.now() < end, 'the round ends')
      }
      const sounded = await at.sounded()
      // The stretch back and on again is the only repeat there may be.
      const round = sounded.slice(before.length - 1)
      // Going back and on again is the only repeat there may be: two and three, once more each.
      const start = before.length - 1
      const along = round.filter((_, i) => i + start !== beforeBack && i + start !== beforeNext)
      assert.equal(new Set(along).size, along.length, `no song twice: ${round}`)
      assert.ok(!round.slice(1).some((track) => before.slice(0, -1).includes(track)), `nothing from before: ${sounded}`)
      assert.equal(new Set(sounded).size, 15, `every song that can be read, once: ${sounded}`)
      assert.ok(!sounded.includes('t000000000005-1'), 'the one that cannot be read is passed over')
      assert.ok(followed >= 3, `the disc shown changed with the music ${followed} times`)
      assert.ok(new Set(sounded.map(discOf)).size === 8, 'from all eight discs')
      step(`15 readable songs of 16, none twice, the case followed ${followed} changes of disc, and it stopped at the end`)

      // 5. X goes round the three choices and says which; it is remembered.
      await page.keyboard.press('x')
      assert.equal((await at.look()).mode, 'off')
      await page.keyboard.press('x')
      assert.equal((await at.look()).mode, 'disc')
      await at.shot('pc-said')
      await page.reload()
      await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 30000 })
      assert.equal((await at.look()).mode, 'disc', 'the choice is there after starting again')
      step('X cycles off, this disc, all the music; it is kept after a restart')

      // 6. A controller does both through the menu.
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.cds.freeze(false)
        w.fakePad = { id: 'Wireless Controller (Vendor: 054c)', connected: true, index: 0, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        Object.defineProperty(navigator, 'getGamepads', { value: () => [w.fakePad] })
        const e = new Event('gamepadconnected')
        Object.defineProperty(e, 'gamepad', { value: w.fakePad })
        window.dispatchEvent(e)
      })
      const press = async (/** @type {number} */ n) => {
        await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = true }, n)
        await wait(100)
        await page.evaluate((i) => { /** @type {any} */ (window).fakePad.buttons[i].pressed = false }, n)
        await wait(100)
      }
      const focused = () => page.evaluate(() => {
        const e = document.activeElement
        return { text: e?.textContent ?? '', classes: e?.className ?? '', row: e?.parentElement?.parentElement?.className ?? '' }
      })
      /** @param {(f: Awaited<ReturnType<typeof focused>>) => boolean} good @param {string} what */
      const reach = async (good, what) => {
        await press(9)
        const seen = []
        for (const way of [13, 13, 13, 13, 13, 13, 13, 13, 12, 12, 12, 12, 12, 12, 12, 12]) {
          for (const side of [null, 15, 15, 14, 14, 14, 14]) {
            if (side !== null) await press(side)
            const f = await focused()
            if (good(f)) return
            seen.push(`${f.classes}:${f.text}`)
          }
          await press(way)
        }
        assert.fail(`the pad does not reach ${what}: ${[...new Set(seen)].join(' | ')}`)
      }
      await reach((f) => f.row.includes('shuffle-row') && f.text === 'All music', 'All music')
      await press(0)
      assert.equal((await at.look()).mode, 'all')
      await press(1)
      await reach((f) => f.classes.includes('surprise-btn'), 'the surprise')
      await at.shot('pc-pad')
      await press(0)
      await at.until((s) => s.playing && s.opening && !s.picking, 'the pad took a disc')
      step('a controller sets the shuffle and takes a disc')
    } catch (error) {
      console.log(await at.told())
      throw error
    } finally {
      await close()
    }
  })

  await part('few', async () => {
    const one = await openPage({ width: 1024, height: 640, gpu, collection: collection(1, 4), query: 'auto' })
    try {
      const at = hands(one.page)
      await one.page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
      await one.page.keyboard.press('x') // this disc
      await at.record()
      await one.page.keyboard.press('r')
      await at.until((s) => s.playing, 'the only disc comes out')
      await at.until((s) => !s.playing, 'and its round ends', 4 * SECONDS * 1000 + 15000)
      const sounded = await at.sounded()
      assert.equal(new Set(sounded).size, 4)
      assert.equal(sounded.length, 4, `each song once: ${sounded}`)
      await one.page.keyboard.press('r')
      await at.until((s) => s.playing && !s.picking, 'the only disc, again')
      step(`one disc: ${sounded.join(', ')}, then it stops; R still takes it`)
      // With less motion there is no run along the shelf: it comes out at once.
      await one.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
      await one.page.reload()
      await one.page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 30000 })
      await one.page.keyboard.press('r')
      await at.until((s) => s.playing && s.opening, 'with less motion')
      step('with less motion: still out, open and sounding')
    } finally {
      await one.close()
    }

    const none = await openPage({ width: 1024, height: 640, gpu, collection: collection(0, 0), query: 'auto', first: true })
    try {
      /** @type {string[]} */
      const broke = []
      none.page.on('pageerror', (e) => broke.push(String(e)))
      await wait(2500)
      await none.page.keyboard.press('r')
      await none.page.keyboard.press('x')
      await wait(500)
      const button = await none.page.evaluate(() => {
        const e = document.getElementById('surprise')
        const r = e?.getBoundingClientRect()
        return { seen: Boolean(e && r && r.width), picking: /** @type {any} */ (window).cds?.picking ?? null }
      })
      assert.equal(button.picking, null)
      assert.deepEqual(broke, [])
      await hands(none.page).shot('pc-none')
      assert.equal(button.seen, false, 'with nothing on the shelf there is no button to take from it')
      step('no discs: R and X do nothing, nothing breaks, and there is no button')
    } finally {
      await none.close()
    }
  })

  await part('big', async () => {
    const { page, close } = await openPage({ width: 1366, height: 768, gpu, collection: collection(1000, 2, [], true), query: 'auto' })
    const at = hands(page)
    try {
      await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
      const took = []
      for (let i = 0; i < 3; i++) {
        const before = await at.look()
        const asked = Date.now()
        await page.keyboard.press('r')
        const got = await at.until((s) => s.playing && s.opening && !s.picking && s.album !== before.album, 'a disc out of a thousand', 30000)
        assert.equal(got.album, got.out)
        took.push(Date.now() - asked)
      }
      step(`a thousand discs: out and sounding in ${took.join(', ')} ms`)
      // Without a graphics card nearly all of the time went in drawing the shelf meanwhile, between one answer and the next:
      // 20 to 60 seconds of the machine for less than two of the player. What is asked for here is the line.
      await page.evaluate(() => {
        const { stage } = /** @type {any} */ (window).cds
        Object.assign(window, { drawn: stage.draw })
        stage.draw = () => {}
      })
      const asked = Date.now()
      await page.evaluate(() => /** @type {any} */ (window).cds.setShuffle('all'))
      await page.waitForFunction(() => (/** @type {any} */ (window).cds.player.line()?.songs.length ?? 0) > 2, { timeout: 15000 })
      const songs = await page.evaluate(() => new Set(/** @type {any} */ (window).cds.player.line().songs.map((/** @type {any} */ s) => s.id)).size)
      assert.ok(songs >= 1999, `${songs} songs in the line`)
      step(`a thousand discs: ${songs} songs in one line ${Date.now() - asked} ms after choosing it`)
      await page.evaluate(() => void (/** @type {any} */ (window).cds.stage.draw = /** @type {any} */ (window).drawn))
    } finally {
      await close()
    }
  })

  await part('phone', async () => {
    const { page, close } = await openPage({ width: 412, height: 915, scale: 2.625, gpu, mobile: true, collection: collection(24, 1, [], true), query: 'auto' })
    const at = hands(page)
    try {
      await page.evaluate(() => {
        const { cds } = /** @type {any} */ (window)
        cds.freeze(false)
        cds.speak('es')
        cds.tutorial.skip()
      })
      const clear = async (/** @type {string} */ when) => {
        const over = await page.evaluate(() => {
          const box = (/** @type {Element} */ e) => e.getBoundingClientRect()
          const mine = box(/** @type {Element} */ (document.getElementById('surprise')))
          const hit = ['views', 'media', 'close-up', 'fresh', 'more', 'help-button', 'notice', 'note'].filter((id) => {
            const e = document.getElementById(id)
            if (!e || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
            const r = box(e)
            return r.width > 0 && r.left < mine.right && mine.left < r.right && r.top < mine.bottom && mine.top < r.bottom
          })
          return { hit, width: mine.width, height: mine.height, inside: mine.left >= 0 && mine.top >= 0 && mine.right <= innerWidth && mine.bottom <= innerHeight }
        })
        assert.deepEqual(over.hit, [], `${when}: the button is over ${over.hit}`)
        assert.ok(over.inside && over.width >= 40 && over.height >= 40, `${when}: ${JSON.stringify(over)}`)
      }
      await at.awake()
      await clear('on the shelf')
      await at.shot('phone-shelf')
      await page.tap('#surprise')
      await wait(250)
      await at.shot('phone-surprise-running')
      const got = await at.until((s) => s.playing && s.opening && !s.picking, 'a finger takes a disc')
      assert.equal(got.album, got.out)
      await at.awake()
      assert.equal(await page.$eval('#surprise', (e) => e.checkVisibility()), false, 'with a disc out there is nothing to choose')
      await at.shot('phone-surprise-playing')
      // The menu is over the shelf, and not over a disc in the hand.
      await page.evaluate(() => /** @type {any} */ (window).cds.leave())
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen && document.getElementById('more')?.checkVisibility(), { timeout: 20000 })
      // Without the clock it is drawn by while a song sounds: that one can stop between the song that ends and the one that is gone, and the menu has to be told.
      await page.evaluate(() => {
        const { setInterval } = window
        Object.assign(window, { setInterval: (/** @type {() => void} */ act, /** @type {number} */ ms) => (ms === 250 ? 0 : setInterval(act, ms)) })
      })
      await page.tap('#more')
      await page.waitForFunction(() => { const m = /** @type {HTMLDialogElement} */ (document.getElementById('menu')); return m.open && m.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') }, { timeout: 20000 }) // the sheet slides in
      const row = await page.evaluateHandle(() => {
        const e = [...document.querySelectorAll('#menu .shuffle-row button')].find((b) => b.textContent === 'Toda la música')
        e?.scrollIntoView({ block: 'center' })
        return e
      })
      await wait(400)
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.tapped = []
        for (const what of ['touchstart', 'touchend', 'touchcancel', 'click', 'scroll']) addEventListener(what, (e) => w.tapped.push([what, Math.round(e.timeStamp), e.target instanceof Element ? e.target.outerHTML.slice(0, 60) : '']), { capture: true, passive: true })
      })
      // The song ends with the finger on its way: what it aims at stays there.
      const { x, y } = await /** @type {import('puppeteer-core').ElementHandle<Element>} */ (row).clickablePoint()
      assert.ok((await at.look()).playing, 'it sounds until then')
      await page.evaluate(() => void /** @type {any} */ (window).cds.player.seek(179.5))
      // The player says it ended only after it has read what is around the end, and a runner that stops has held one read for 13 s.
      await at.until((s) => !s.track, 'the song ends', 60000)
      await page.waitForFunction(() => !document.querySelector('#menu .now-row')?.checkVisibility({ visibilityProperty: true })) // and the menu has shown it
      await page.touchscreen.tap(x, y)
      await at.until((s) => s.mode === 'all', 'a finger chooses all the music').catch(async (error) => {
        console.error('what the finger did', JSON.stringify(await page.evaluate(() => {
          const row = document.querySelector('#menu .shuffle-row')
          return { events: /** @type {any} */ (window).tapped, open: /** @type {HTMLDialogElement} */ (document.getElementById('menu')).open, box: row?.getBoundingClientRect(), pressed: row?.querySelector('[aria-pressed=true]')?.textContent }
        })))
        throw error
      })
      await wait(300)
      await at.shot('phone-menu')
      step('telephone: a finger takes a disc and shuffles all the music; the button covers no other control')
      // It is for the shelf: the disc goes back first.
      await page.evaluate(() => { /** @type {HTMLDialogElement} */ (document.getElementById('menu')).close(); /** @type {any} */ (window).cds.leave() })
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen && document.getElementById('surprise')?.checkVisibility(), { timeout: 20000 })
      await page.setViewport({ width: 915, height: 412, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true })
      await wait(1200)
      await at.awake()
      await clear('lying down')
      await at.shot('phone-wide')
      step('telephone lying down: clear too')
    } finally {
      await close()
    }
  })

  await part('comics', async () => {
    for (const phone of [false, true]) {
      const where = phone ? 'phone' : 'pc'
      const it = await openApp({ phone, discs: 6, gpu })
      const { page } = it
      const at = hands(page)
      try {
        if (phone) {
          // A telephone starts with no folder of comics: it is chosen from the menu, as a person does.
          await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('general'))
          await wait(300)
          // The panel's buttons are off until the server has said which folders there are, and a click on one that is off is lost.
          const press = async (/** @type {string} */ on) => {
            await page.waitForFunction((on) => { const e = /** @type {HTMLButtonElement | null} */ (document.querySelector(on)); return e?.checkVisibility() && !e.disabled }, { timeout: 20000 }, on)
              .catch(() => assert.fail(`${on} could not be pressed in 20 s`))
            await page.click(on)
          }
          await press('[data-set=folders]')
          await addFolder(page)
        } else {
          await settled(it)
          await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.state().volumes > 0, { timeout: 60000 })
          await page.evaluate(() => {
            const { cds } = /** @type {any} */ (window)
            cds.freeze(false)
            cds.showCollection('comics')
          })
        }
        await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics' && /** @type {any} */ (window).cds.comics.state().ready, { timeout: 60000 })
        await page.evaluate(() => /** @type {any} */ (window).cds.tutorial.skip())
        await wait(800)
        const holds = () => page.evaluate(() => {
          const { comics } = /** @type {any} */ (window).cds
          return { holds: comics.holds(), id: comics.inHand()?.id ?? null }
        })
        const taken = async (/** @type {string | null} */ not) => {
          for (const end = Date.now() + 20000; ; await wait(50)) {
            const s = await holds()
            assert.notEqual(s.holds, 'reading', 'it is not opened')
            if (s.holds === 'hand' && s.id !== not) return s.id
            assert.ok(Date.now() < end, `a volume to the hand: ${JSON.stringify(s)}`)
          }
        }
        if (phone) {
          await at.awake()
          await page.tap('#surprise')
        } else await page.keyboard.press('r')
        const first = await taken(null)
        await wait(1500)
        assert.equal((await holds()).holds, 'hand', 'still closed, in the hand')
        await at.shot(`${where}-comic`)
        // The button is of the shelf, and comes back with it; the key takes another from wherever one is.
        if (phone) {
          await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
          await page.waitForFunction(() => !/** @type {any} */ (window).cds.comics.holds(), { timeout: 20000 })
          await at.awake()
          await page.tap('#surprise')
        } else await page.keyboard.press('r')
        const second = await taken(first)
        step(`${where}: a volume to the hand, closed; again gives another (${first !== second})`)
      } finally {
        await it.close()
      }
    }
  })
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
