// Every format, without anybody hearing it: ffmpeg writes the same made-up music in each, a hidden,
// muted browser plays it, and what comes out of the player is compared with what ffmpeg itself gets
// from the file. An album cut in three must sound as one wherever the format allows it.
//
//   node tools/formats.mjs [--only flac24,mp3]      (needs ffmpeg)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { dsfFile } from './made.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' } } })
/** How each is written. `off`: the most a sample may differ, of 1; null where it cannot be played. @type {Record<string, { file: string, how: string[], rate?: number, off: number | null }>} */
const KINDS = {
  flac16: { file: 'flac', how: ['-sample_fmt', 's16'], off: 2e-5 },
  flac96: { file: 'flac', how: ['-sample_fmt', 's32'], rate: 96000, off: 2e-6 },
  flac192: { file: 'flac', how: ['-sample_fmt', 's32'], rate: 192000, off: 2e-6 },
  wav16: { file: 'wav', how: ['-c:a', 'pcm_s16le'], off: 2e-5 },
  wav24: { file: 'wav', how: ['-c:a', 'pcm_s24le'], rate: 96000, off: 2e-6 },
  wav32f: { file: 'wav', how: ['-c:a', 'pcm_f32le'], off: 2e-6 },
  aiff24: { file: 'aiff', how: ['-c:a', 'pcm_s24be', '-write_id3v2', '1'], rate: 96000, off: 2e-6 },
  mp3: { file: 'mp3', how: ['-c:a', 'libmp3lame', '-q:a', '2'], off: 2e-3 },
  mp3cbr: { file: 'mp3', how: ['-c:a', 'libmp3lame', '-b:a', '320k'], off: 2e-3 },
  m4a: { file: 'm4a', how: ['-c:a', 'aac', '-b:a', '256k'], off: 2e-3 },
  aac: { file: 'aac', how: ['-c:a', 'aac', '-b:a', '256k'], off: 2e-3 },
  ogg: { file: 'ogg', how: ['-c:a', 'libvorbis', '-q:a', '7'], off: 2e-3 },
  opus: { file: 'opus', how: ['-c:a', 'libopus', '-b:a', '192k'], rate: 48000, off: 2e-3 },
  alac16: { file: 'm4a', how: ['-c:a', 'alac', '-sample_fmt', 's16p'], off: 2e-5 },
  alac96: { file: 'm4a', how: ['-c:a', 'alac', '-sample_fmt', 's32p'], rate: 96000, off: 2e-6 },
  wavpack: { file: 'wv', how: ['-c:a', 'wavpack'], off: null },
  dsd: { file: 'dsf', how: [], off: null }
}
const names = Object.keys(KINDS).filter((k) => !values.only || values.only.split(',').includes(k))
const PARTS = [0, 1.7, 3.6, 6]
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-formats-'))
const ffmpeg = (/** @type {string[]} */ ...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { windowsHide: true, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] })
const samplesOf = (/** @type {Buffer} */ b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const LENGTH = 6

/** @type {Record<string, Float32Array[]>} what ffmpeg gets from each file, both channels together */
const right = {}
for (const name of names) {
  const { file, how, rate = 44100, off } = KINDS[name]
  const folder = join(dir, 'music', 'Nobody', name)
  await mkdir(folder, { recursive: true })
  const source = join(dir, `${rate}.wav`)
  ffmpeg('-f', 'lavfi', '-i', `aevalsrc=0.4*sin(2*PI*(200+40*t)*t)|0.3*sin(2*PI*317*t)+0.05*sin(2*PI*(900+70*t)*t):s=${rate}:d=${LENGTH}`, '-c:a', 'pcm_s24le', source)
  right[name] = []
  for (let i = 0; i < 3; i++) {
    const path = join(folder, `${i + 1} Part ${i + 1}.${file}`)
    if (file === 'dsf') {
      await writeFile(path, dsfFile({ title: `Part ${i + 1}` }))
      continue
    }
    ffmpeg('-i', source, '-af', off === null ? 'atrim=end=5' : `atrim=start_sample=${Math.round(PARTS[i] * rate)}:end_sample=${Math.round(PARTS[i + 1] * rate)},asetpts=N/SR/TB`, ...how, path)
    if (off === null) continue
    // A bare AAC cannot say what its encoder added; ffmpeg leaves some of it at the end of the others too.
    const long = name === 'aac' ? Infinity : 2 * (Math.round(PARTS[i + 1] * rate) - Math.round(PARTS[i] * rate))
    right[name].push(samplesOf(ffmpeg('-i', path, '-f', 'f32le', '-')).subarray(0, long))
  }
}
// A whole disc in one file, with its cue, against the file itself.
const cueRate = 44100
if (!values.only || values.only.includes('cue')) {
  const folder = join(dir, 'music', 'Nobody', 'cue')
  await mkdir(folder, { recursive: true })
  if (!names.includes('flac16')) ffmpeg('-f', 'lavfi', '-i', `aevalsrc=0.4*sin(2*PI*(200+40*t)*t)|0.3*sin(2*PI*317*t):s=${cueRate}:d=${LENGTH}`, join(dir, `${cueRate}.wav`))
  ffmpeg('-i', join(dir, `${cueRate}.wav`), '-sample_fmt', 's16', join(folder, 'disc.flac'))
  const at = (/** @type {number} */ s) => `00:${String(Math.floor(s)).padStart(2, '0')}:${String(Math.round((s % 1) * 75)).padStart(2, '0')}`
  await writeFile(join(folder, 'disc.cue'), `FILE "disc.wav" WAVE\n${[0, 1.72, 3.6].map((s, i) => `TRACK 0${i + 1} AUDIO\nTITLE "Part ${i + 1}"\nINDEX 01 ${at(s)}\n`).join('')}`)
  const all = samplesOf(ffmpeg('-i', join(folder, 'disc.flac'), '-f', 'f32le', '-'))
  const cuts = [0, 1.72, 3.6, LENGTH].map((s) => 2 * Math.round(s * cueRate))
  right.cue = [0, 1, 2].map((i) => all.subarray(cuts[i], cuts[i + 1]))
  KINDS.cue = { file: 'flac', how: [], off: 2e-5 }
  names.push('cue')
}

const library = await openLibrary({ data: join(dir, 'data') })
await library.setFolders([join(dir, 'music')])
while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 20))
const { page, close } = await openPage({ width: 500, height: 400, gpu: false, collection: library, open: true })
let failed = 0
try {
  await page.evaluate(() => {
    const code = `registerProcessor('tap', class extends AudioWorkletProcessor { process([i]) { if (i[0]) this.port.postMessage(i.map((c) => c.slice())); return true } })`
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    /** Plays, and gives back what came out from the first sound on, for some seconds or to the end. */
    Object.assign(window, { async record(/** @type {string} */ album, /** @type {string} */ track, /** @type {number} */ at, /** @type {number} */ seconds) {
      const { player, now } = /** @type {any} */ (window).cds
      const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
      const until = async (/** @type {() => any} */ f, ms = 30000) => {
        for (const end = performance.now() + ms; !f(); await pause(5)) if (performance.now() > end) throw new Error(`too long: ${f} ${document.getElementById('note')?.textContent}`)
      }
      // Once to have an output at its rate, and again to be recorded.
      await player.play(album, track)
      await until(() => now.playing && now.albumId === album)
      const { context, node } = player.output()
      await context.audioWorklet.addModule(url)
      const tap = new AudioWorkletNode(context, 'tap')
      node.connect(tap).connect(context.destination)
      /** @type {Float32Array[][]} */
      let heard = []
      await player.pause()
      tap.port.onmessage = (e) => heard.push(e.data)
      await player.play(album, track)
      if (at) {
        await until(() => now.playing && player.position()?.at > 0)
        await player.seek(at)
      }
      heard = []
      await until(() => now.playing)
      if (seconds) await pause(seconds * 1000)
      else await until(() => !now.albumId)
      await pause(60)
      await player.pause()
      tap.disconnect()
      return [0, 1].map((c) => {
        const all = new Float32Array(heard.reduce((n, b) => n + b[0].length, 0))
        heard.reduce((n, b) => (all.set(b[c], n), n + b[c].length), 0)
        const bytes = new Uint8Array(all.buffer)
        let text = ''
        for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
        return btoa(text)
      })
    } })
  })
  /** The recording lined up with the original: where it starts in it, and how far apart they are at most. @param {Float32Array[]} heard @param {Float32Array} want @param {number} from sample of `want` to look for @param {number} off */
  const lineUp = (heard, want, from, off) => {
    const K = 600
    const n = want.length / 2
    let [best, apart] = [-1, Infinity]
    for (let s = 0; s + K < heard[0].length; s++) {
      let worst = 0
      for (let k = 0; k < K && worst < apart; k++) worst = Math.max(worst, Math.abs(heard[0][s + k] - want[2 * (from + k)]))
      if (worst < apart) [best, apart] = [s, worst]
      if (apart < off / 4) break
    }
    const count = Math.min(heard[0].length - best, n - from)
    let worst = 0
    for (let k = 0; k < count; k++) for (const c of [0, 1]) worst = Math.max(worst, Math.abs(heard[c][best + k] - want[2 * (from + k) + c]))
    return { at: best, count, worst }
  }
  for (const name of names) {
    const album = library.albums.find((a) => a.title === name)
    assert.ok(album, name)
    const tracks = library.tracks(album.id)
    const { off, rate = 44100 } = KINDS[name]
    try {
      if (off === null) {
        await page.evaluate((id) => /** @type {any} */ (window).cds.player.play(id), album.id)
        await new Promise((resolve) => setTimeout(resolve, 200))
        const note = await page.$eval('#note', (e) => e.textContent)
        assert.match(note ?? '', /Shelfworn cannot play (WavPack|DSD) yet/)
        step(`${name}: ${note}`)
        continue
      }
      const record = async (/** @type {string} */ track, /** @type {number} */ at, /** @type {number} */ seconds) =>
        (await page.evaluate((...a) => /** @type {any} */ (window).record(...a), album.id, track, at, seconds)).map((/** @type {string} */ b) => samplesOf(Buffer.from(b, 'base64')))
      const all = new Float32Array(right[name].reduce((n, p) => n + p.length, 0))
      right[name].reduce((n, p) => (all.set(p, n), n + p.length), 0)
      const heard = await record(tracks[0].id, 0, 0)
      const album1 = lineUp(heard, all, 0, off)
      assert.ok(album1.worst <= off && album1.count === all.length / 2, `the album: ${JSON.stringify(album1)} of ${all.length / 2}`)
      const second = right[name][1]
      const from = Math.round(0.9 * rate)
      const jump = lineUp(await record(tracks[1].id, 0.9, 0.8), second, from, off)
      assert.ok(jump.worst <= off && jump.count > rate / 2, `a jump: ${JSON.stringify(jump)}`)
      step(`${name}: ${all.length / 2} samples in three tracks, as ffmpeg has them (${album1.worst.toExponential(1)} apart at most), and a jump lands on its sample`)
    } catch (error) {
      failed++
      console.log(`--  ${name}: ${/** @type {Error} */ (error).message.split('\n')[0]}`)
    }
  }
} finally {
  await close()
}
process.exit(failed ? 1 : 0)
