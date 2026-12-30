// The collection a tool works on when it says none: a made-up one, which sounds. Nobody's own music is
// ever opened by default. A real folder is opened only when it is named, with
//
//   SHELFWORN_MUSIC="D:/some folder" node tools/keys.mjs
//
// and test/tools-collection.test.mjs sees that no tool finds its way to one by itself.
import './own-folder.mjs'
import { rmSync } from 'node:fs'
import { mkdtemp, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openLibrary } from '../server/library/library.mjs'
import { wavFile } from './made.mjs'
import { pretendCollection } from './pretend.mjs'

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']

/** Three albums of somebody for every letter, and titles of every letter, so that the letters of the shelf have where to go. Each track lasts what it says. @returns {Promise<Parameters<typeof import('../server/app.mjs').createApp>[0]>} */
async function madeUp() {
  const made = pretendCollection(LETTERS.length * 3, { art: true })
  const sound = wavFile(200)
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-note-'))
  process.once('exit', () => rmSync(dir, { recursive: true, force: true })) // the tools end by themselves, with process.exit
  const path = join(dir, 'note.wav')
  await writeFile(path, sound)
  return {
    ...made,
    albums: made.albums.map((album, i) => ({ ...album, title: `${LETTERS[(i * 7) % LETTERS.length]}ecord number ${i + 1}`, artist: `${LETTERS[Math.floor(i / 3)]}ilo Nobody` })),
    audio: async () => ({ path, size: sound.length, type: 'audio/wav', missing: null })
  }
}

/**
 * @param {string} [named] a folder of music, named on purpose
 * @param {string} [data] where its index is kept: in stages/, which git does not see
 */
export async function toolsCollection(named = process.env.SHELFWORN_MUSIC, data = fileURLToPath(new URL('../stages/library', import.meta.url))) {
  if (!named) return { collection: await madeUp(), library: undefined }
  if (!(await stat(named).catch(() => null))?.isDirectory()) throw new Error(`SHELFWORN_MUSIC names ${named}, and there is no such folder`)
  const library = await openLibrary({ data, before: '', find: async () => [] })
  await library.setOnline(false) // nobody is asked about somebody's discs
  await library.setFolders([named])
  await library.refresh()
  return { collection: library, library }
}
