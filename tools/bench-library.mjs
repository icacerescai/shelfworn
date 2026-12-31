// Repeatable scan benchmark: generated files contain tags but no copyrighted audio.
import './own-folder.mjs'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLibrary } from '../server/library/library.mjs'
import { flacFile } from './made.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-bench-'))
try {
  const music = join(root, 'music')
  // Some at a time: one after another, writing them takes longer than the scan that is measured.
  for (let i = 0; i < 2000; i += 50) await Promise.all(Array.from({ length: 50 }, async (_, k) => {
    const album = `Album ${i + k}`
    const dir = join(music, album)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, '01.flac'), flacFile({ artist: 'Fixture', album, title: 'Track', number: 1 }))
  }))
  const library = await openLibrary({ data: join(root, 'data') })
  const start = performance.now()
  await library.setFolders([music])
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 10))
  if (library.albums.length !== 2000) throw new Error(`Expected 2000 albums, got ${library.albums.length}`)
  console.log(`2000 albums: ${(performance.now() - start).toFixed(0)} ms`)
} finally {
  await rm(root, { recursive: true, force: true })
}
