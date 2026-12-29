// The tools are run by hand and by agents on somebody's own PC. None of them may open that person's
// music unless its folder was named.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { toolsCollection } from '../tools/collection.mjs'
import { flacFile } from '../tools/made.mjs'

test('without a named folder the tools have a made-up collection that sounds, and a real one only when it is named', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-tools-'))
  const was = { LOCALAPPDATA: process.env.LOCALAPPDATA, SHELFWORN_DATA: process.env.SHELFWORN_DATA, SHELFWORN_MUSIC: process.env.SHELFWORN_MUSIC }
  try {
    // A PC whose person has music, known to B-Side and to Shelfworn.
    const music = join(dir, 'music')
    await mkdir(join(music, 'Own', 'Album'), { recursive: true })
    await writeFile(join(music, 'Own', 'Album', '1.flac'), flacFile({ artist: 'Somebody real', album: 'Their own', title: 'One', number: 1 }))
    await mkdir(join(dir, 'B-Side', 'cache'), { recursive: true })
    await writeFile(join(dir, 'B-Side', 'cache', 'library.json'), JSON.stringify({ folders: [music] }))
    await mkdir(join(dir, 'Shelfworn'))
    await writeFile(join(dir, 'Shelfworn', 'settings.json'), JSON.stringify({ folders: [music], online: false }))
    Object.assign(process.env, { LOCALAPPDATA: dir, SHELFWORN_DATA: join(dir, 'Shelfworn') })
    delete process.env.SHELFWORN_MUSIC

    const { collection, library } = await toolsCollection()
    assert.equal(library, undefined)
    assert.ok(collection.albums.length >= 72 && collection.albums.every((a) => a.artist.endsWith(' Nobody')), 'only made-up discs')
    const sound = await collection.audio(collection.tracks(collection.albums[0].id)?.[0].id ?? '')
    assert.equal((await readFile(sound?.path ?? '')).length, sound?.size)

    const named = await toolsCollection(music, join(dir, 'index'))
    assert.deepEqual(named.collection.albums.map((a) => a.title), ['Their own'])
    await assert.rejects(toolsCollection(join(dir, 'nowhere'), join(dir, 'index')), /no such folder/)
  } finally {
    for (const [name, value] of Object.entries(was)) value === undefined ? delete process.env[name] : (process.env[name] = value)
    await rm(dir, { recursive: true, force: true })
  }
})

test('no tool finds its own way to a person’s collection', async () => {
  /** @type {string[]} */
  const wrong = []
  for (const root of ['tools', 'web/tools']) for (const name of await readdir(root, { recursive: true })) {
    if (!name.endsWith('.mjs')) continue
    const file = `${root}/${name.replaceAll('\\', '/')}`
    const text = await readFile(file, 'utf8')
    // A library without a data folder takes the person's, and `before` is the list of another program of theirs.
    for (const [call] of text.matchAll(/\bopen(?:Library|Comics)\((?!\)).*/g)) {
      if (!/\bdata\b/.test(call) || /\bbefore: (?!'')/.test(call)) wrong.push(`${file}: ${call.slice(0, 90)}`)
    }
    if (/\bdataFolder\(/.test(text)) wrong.push(`${file}: dataFolder`)
    if (/stages\/library/.test(text) && file !== 'tools/collection.mjs') wrong.push(`${file}: the index of a named folder`)
    // The whole program opens the data of whoever runs it, unless it is told another place or it is a runner's.
    if (/\bopenProgram\(|'server\/index\.mjs'/.test(text) && file !== 'tools/app.mjs' && !/SHELFWORN_DATA|RUNNER_TEMP/.test(text)) wrong.push(`${file}: the program, with the person's data`)
  }
  assert.deepEqual(wrong, [])
})
