// The sound output fails (its device went, or the browser's audio process ended): the page does not go on saying that
// it plays with nothing to be heard. It is paused where it was, it says so, and Play goes on. In a hidden and muted
// browser with no graphics card, over made-up discs whose songs are pure silence. The failure is the browser's own:
// its audio process is ended.
//
//   node tools/sound-lost.mjs
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WORDS } from '../src/words.js'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const SOON = 20000

/** Silence, as a WAV file. @param {number} seconds */
function silence(seconds, rate = 8000) {
  const wav = Buffer.alloc(44 + seconds * rate * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  return wav
}

const folder = await mkdtemp(join(tmpdir(), 'shelfworn-sound-lost-'))
const song = join(folder, 'silence.wav')
const wav = silence(180)
await writeFile(song, wav)
const collection = /** @type {any} */ ({
  ...pretendCollection(4),
  tracks: (/** @type {string} */ id) => [{ id: `of-${id}`, title: 'Nothing', seconds: 180, disc: 1, number: 1 }],
  audio: async () => ({ path: song, size: wav.length, missing: null, type: 'audio/wav' })
})

const { page, close } = await openPage({ width: 900, height: 600, gpu: false, query: 'light', collection })
try {
  const chrome = await page.browser().target().createCDPSession()
  /** Ends the browser's audio process, which it starts again when something asks for sound. */
  const fail = async () => {
    const { processInfo } = await chrome.send('SystemInfo.getProcessInfo')
    const audio = processInfo.filter(({ type }) => /audio/i.test(type))
    assert.ok(audio.length, 'the browser has no audio process to end')
    for (const { id } of audio) process.kill(id)
  }
  const now = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    return { says: Boolean(cds.now.playing), at: cds.player.position()?.at ?? 0, note: document.querySelector('#note.on #note-says')?.textContent ?? '' }
  })
  /** @param {(it: Awaited<ReturnType<typeof now>>) => boolean} good @param {string} what */
  const until = async (good, what) => {
    for (const end = performance.now() + SOON; ; await wait(60)) {
      const it = await now()
      if (good(it)) return it
      if (performance.now() > end) throw new Error(`${what}: ${JSON.stringify(it)}`)
    }
  }
  /** The music really goes on, beyond a place. @param {number} from @param {string} when */
  const sounds = (from, when) => until((it) => it.says && it.at > from + 0.5, `${when}, it does not play`)
  const act = (/** @type {'pause' | 'resume' | 'grab'} */ what) => page.evaluate((what) => void /** @type {any} */ (window).cds.player[what](), what)
  const lost = WORDS.en.sound_lost
  /** It stopped, that is said, and Play goes on from the same place. @param {number} from @param {string} when */
  const stopsAndGoesOn = async (from, when) => {
    const it = await until(({ says, note }) => !says && note.includes(lost), `${when}, the output failed and the page does not say so`)
    assert.ok(it.at >= from && it.at < from + 5, `${when}, the place was lost: from ${from} to ${it.at}`)
    await wait(600)
    assert.equal((await now()).at, it.at, `${when}, it went on by itself`)
    await act('resume')
    await sounds(it.at, `${when}, after Play`)
    await until(({ note }) => !note.includes(lost), `${when}, it plays again and the notice stays`)
    console.log(`ok: ${when}, it is paused at ${it.at.toFixed(1)} s, it says so, and Play goes on`)
  }

  // A key wakes the small sounds, so there is an audio process before there is any music.
  await page.keyboard.press('Shift')
  await wait(500)
  await fail()
  await wait(500)
  await page.evaluate(() => { const { cds } = /** @type {any} */ (window); void cds.player.play(cds.albums[1].id) })
  await sounds(0, 'failed before the first song')
  assert.equal((await now()).note.includes(lost), false, 'nothing was playing, and it says that it stopped')
  console.log('ok: before the first song nothing is lost: it plays')

  const { at } = await now()
  await fail()
  await stopsAndGoesOn(at, 'while a song sounds')

  const { at: held } = await now()
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.player.grab()), true, 'the disc cannot be held')
  await fail()
  await stopsAndGoesOn(held, 'with the disc in a hand')

  await act('pause')
  await wait(400)
  const paused = await now()
  await fail()
  await wait(1500)
  assert.equal((await now()).note.includes(lost), false, 'it was paused already, and it says that it stopped')
  await act('resume')
  await sounds(paused.at, 'failed while paused, after Play')
  console.log('ok: paused already, there is nothing to say, and Play goes on')
} finally {
  await close()
  await rm(folder, { recursive: true, force: true })
}
process.exit() // the browser may not have let go of everything
