// node web/tools/music.mjs: brings the samples' music from where it was published and makes it small for
// mobile data, into web/discs/audio. It is not kept in git. Needs ffmpeg. What is already there is not asked for again.
// A track much quieter than the rest is raised as far as its peaks allow, in the file's own header: the sound is not encoded again.
import '../../tools/own-folder.mjs'
import { execFile } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { AIM } from '../app/loudness.js'

const run = promisify(execFile)
const WEB = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(WEB, 'discs/audio')
const LIST = join(WEB, 'data/discs.json')
const discs = JSON.parse(await readFile(LIST, 'utf8'))
await mkdir(OUT, { recursive: true })
const there = new Set(await readdir(OUT))
const passing = await mkdtemp(join(tmpdir(), 'shelfworn-music-'))
/** @type {{ file: string, source: string, seconds?: number, lufs?: number }[]} */
const tracks = discs.flatMap((/** @type {any} */ d) => d.tracks).filter((/** @type {any} */ t) => t.source)
const waiting = tracks.filter((t) => !there.has(t.file))
/** @param {{ file: string, source: string, seconds?: number }} track */
async function bring({ file, source }) {
  const raw = join(passing, `${file}.source`)
  const made = join(passing, file)
  const res = await fetch(source)
  if (!res.ok) throw new Error(`${source}: ${res.status}`)
  await writeFile(raw, new Uint8Array(await res.arrayBuffer()))
  await run('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-map', '0:a:0', '-map_metadata', '-1', '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-cues_to_front', '1', made])
  await rm(raw)
  await rename(made, join(OUT, file))
  console.log(file)
}
const PEAK = -1 // decibels, the highest a raised track gets
/** @param {string} file */
async function listen(file) {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'])
  return { lufs: Number(stderr.match(/I:\s+(-?[\d.]+) LUFS/)?.[1]), peak: Number(stderr.match(/Peak:\s+(-?[\d.]+)/)?.[1]) }
}
/** How loud it is, once raised if it was too quiet. @param {string} name */
async function even(name) {
  const file = join(OUT, name)
  const { lufs, peak } = await listen(file)
  const more = Math.min(AIM - lufs, PEAK - peak)
  if (more < 0.3) return lufs
  const raised = join(passing, name)
  await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-c', 'copy', '-bsf:a', `opus_metadata=gain=${Math.round(more * 256)}`, '-cues_to_front', '1', raised])
  const now = (await listen(raised)).lufs
  if (Math.abs(now - lufs - more) > 0.3) throw new Error(`${name} was not raised: ${lufs} and then ${now}`)
  await copyFile(raised, file)
  console.log(`${name}: ${lufs} LUFS, raised ${more.toFixed(1)}`)
  return now
}
try {
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let t = waiting.shift(); t; t = waiting.shift()) await bring(t)
  }))
  const unheard = [...tracks]
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
    for (let t = unheard.shift(); t; t = unheard.shift()) t.lufs = await even(t.file)
  }))
  for (const t of tracks) t.seconds = Math.round(Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(OUT, t.file)])).stdout) * 10) / 10
  await writeFile(LIST, `${JSON.stringify(discs, null, 2)}\n`)
} finally {
  await rm(passing, { recursive: true, force: true })
}
