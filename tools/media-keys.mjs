// What the system is told of the music on the PC, which is what its panel shows and where the keys for music and the
// buttons of a headset go: the song, the artist, the disc and its cover, and what each of those keys does. In a hidden and
// muted browser with no graphics card, over made-up discs whose songs are pure silence. The keys themselves are Windows'
// and the browser's, and are not pressed here.
//
//   node tools/media-keys.mjs
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const SECONDS = 30
const wav = Buffer.alloc(44 + 8000 * SECONDS, 128)
wav.write('RIFF', 0)
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
for (const [at, value] of [[16, 16], [24, 8000], [28, 8000], [40, wav.length - 44]]) wav.writeUInt32LE(value, at)
for (const [at, value] of [[20, 1], [22, 1], [32, 1], [34, 8]]) wav.writeUInt16LE(value, at)
wav.write('data', 36)

const folder = await mkdtemp(join(tmpdir(), 'shelfworn-media-keys-'))
const song = join(folder, 'silence.wav')
await writeFile(song, wav)
const made = pretendCollection(4)
const disc = made.albums[0]
const collection = /** @type {any} */ ({
  ...made,
  tracks: (/** @type {string} */ id) => ['One', 'Two', 'Three'].map((word, i) => ({ id: `${id}-${i}`, title: `Silence ${word}`, seconds: SECONDS, disc: 1, number: i + 1 })),
  audio: async () => ({ path: song, size: wav.length, missing: null, type: 'audio/wav' })
})

/** Keeps what the page hands to the system, and how often it has a media element play: from the first of those on, the keys are its own. @param {import('puppeteer-core').Page} page */
const listens = (page) => page.evaluateOnNewDocument(() => {
  const told = { does: /** @type {Record<string, () => void>} */ ({}), plays: 0, player: /** @type {HTMLMediaElement | null} */ (null) }
  Object.assign(window, { told })
  const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession)
  navigator.mediaSession.setActionHandler = (what, then) => {
    if (then) told.does[what] = () => then({ action: what })
    set(what, then)
  }
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () {
    told.plays++
    told.player = this
    return play.call(this)
  }
})
const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const open = (/** @type {string} */ output) => openPage({ width: 900, height: 600, gpu: false, query: 'light', collection, output, before: listens })

try {
  const { page, close } = await open('direct')
  try {
    const told = () => page.evaluate(() => {
      const { metadata, playbackState } = navigator.mediaSession
      const { told } = /** @type {any} */ (window)
      return { state: playbackState, title: metadata?.title ?? null, artist: metadata?.artist ?? null, album: metadata?.album ?? null, covers: metadata?.artwork.length ?? 0, plays: told.plays }
    })
    /** @param {Partial<Awaited<ReturnType<typeof told>>>} wanted */
    const hears = async (wanted) => {
      const end = Date.now() + 20000
      for (;;) {
        const is = await told()
        const not = Object.entries(wanted).filter(([what, value]) => is[/** @type {keyof typeof is} */ (what)] !== value)
        if (!not.length) return
        if (Date.now() > end) assert.fail(`the system was not told ${JSON.stringify(wanted)}, but ${JSON.stringify(is)}`)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
    const press = (/** @type {string} */ what) => page.evaluate((what) => {
      const does = /** @type {any} */ (window).told.does[what]
      if (!does) throw new Error(`nothing was given to the system for ${what}`)
      does()
    }, what)

    await hears({ state: 'none', title: null, plays: 0 })
    ok('before anything sounds, nothing is taken from the system')

    await page.evaluate((id) => void /** @type {any} */ (window).cds.player.play(id), disc.id)
    await hears({ state: 'playing', title: 'Silence One', artist: disc.artist, album: disc.title, covers: 1 })
    assert.ok((await told()).plays > 0, 'no media element plays: the system neither shows the song nor sends its keys')
    const cover = await page.evaluate(async () => (await fetch(/** @type {MediaMetadata} */ (navigator.mediaSession.metadata).artwork[0].src)).status)
    assert.equal(cover, 200, 'the cover that the system is given does not come')
    ok('playing, the system has the song, the artist, the disc and its cover')

    await press('nexttrack')
    await hears({ state: 'playing', title: 'Silence Two' })
    await press('previoustrack')
    await hears({ state: 'playing', title: 'Silence One' })
    await press('pause')
    await hears({ state: 'paused', title: 'Silence One' })
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.now.playing), false)
    await press('play')
    await hears({ state: 'playing' })
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.now.playing), true)
    ok('next, previous, pause and play of the system do what they say')

    // As Windows gives one press to a page that is in front: the key, and what its panel asks for.
    await page.keyboard.press('MediaTrackNext')
    await press('nexttrack')
    await hears({ state: 'playing', title: 'Silence Two' })
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await hears({ title: 'Silence Two' })
    ok('a key for music that comes to the page too goes on one song, not two')

    await page.evaluate(async (id) => {
      const { player } = /** @type {any} */ (window).cds
      await player.play(id, `${id}-2`)
    }, disc.id)
    await hears({ state: 'playing', title: 'Silence Three' })
    await page.evaluate((at) => void /** @type {any} */ (window).cds.player.seek(at), SECONDS - 1)
    await hears({ state: 'none', title: null })
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).told.player.readyState), 0, 'the player of the system still has something in it: its buttons stay, and do nothing')
    ok('when the disc is over, the system is told of no song, and is left with no player')

    await page.keyboard.press('MediaPlayPause')
    await hears({ state: 'playing', title: 'Silence One' })
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).told.player.paused), false)
    ok('then the key is the page’s own again, and puts a disc on, and the system has a player again')

    // Started again, the bar offers the song that was left halfway. The system has no player yet, so the key is the page's.
    await page.evaluate(() => void /** @type {any} */ (window).cds.player.seek(15))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.player.position()?.at > 16, { timeout: 20000 })
    await page.reload()
    await page.waitForSelector('#close-up.of-left', { timeout: 30000 })
    await hears({ state: 'none', title: null, plays: 0 })
    await page.keyboard.press('MediaPlayPause')
    await hears({ state: 'playing', title: 'Silence One' })
    const at = await page.evaluate(() => /** @type {any} */ (window).cds.player.position().at)
    assert.ok(at > 15, `it did not go on from where it was left, but from second ${at}`)
    ok('started again, the key goes on with the song that was left halfway')
  } finally { await close() }

  const aimp = await open('aimp')
  try {
    assert.deepEqual(await aimp.page.evaluate(() => Object.keys(/** @type {any} */ (window).told.does)), [])
    ok('when AIMP makes the sound, the keys are left to it')
  } finally { await aimp.close() }
} finally {
  await rm(folder, { recursive: true, force: true })
}
