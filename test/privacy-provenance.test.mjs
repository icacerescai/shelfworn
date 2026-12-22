import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildModel } from '../server/library/model.mjs'
import { identify } from '../server/library/identify.mjs'
import { joined } from '../server/library/same.mjs'

test('an album name from a folder is not sent just because another track has a matching tag', async () => {
  const root = 'D:\\Music'
  const dir = `${root}\\Artist\\Secret Album!`
  /** @type {import('../server/library/model.mjs').FileRecord[]} */
  const files = [
    { path: `${dir}\\01 Song.flac`, root, size: 1, mtime: 0, kind: 'audio', tags: { codec: 'FLAC', durationMs: 100000 } },
    { path: `${dir}\\02 Song.flac`, root, size: 1, mtime: 0, kind: 'audio', tags: { codec: 'FLAC', album: 'Secret Album', durationMs: 100000 } }
  ]
  const disc = buildModel(files)[0]
  assert.equal(disc.title, 'Secret Album!')
  /** @type {string[]} */
  const asked = []
  await identify(disc, async (path) => { asked.push(path); return {} })
  assert.deepEqual(asked, [])
})

test('joining copies does not mark a different folder-derived title as tagged', () => {
  const copy = (/** @type {string} */ title, /** @type {boolean} */ tagged, /** @type {string} */ codec) => {
    const track = { id: codec, title: 'Song', seconds: 100, codec, file: { path: codec, root: 'D:\\Music', size: 1, mtime: 0, kind: /** @type {const} */ ('audio') }, number: 1, disc: 1, named: true }
    return { disc: { id: codec, title, artist: 'Artist', year: null, cover: null, tracks: [track], tagged: { title: tagged, artist: true } }, list: [{ disc: 1, number: 1, track }] }
  }
  const [result] = joined([copy('Secret Album!', false, 'FLAC'), copy('Secret Album', true, 'MP3')])
  assert.equal(result.disc.title, 'Secret Album!')
  assert.equal(result.disc.tagged.title, false)
})

test('joining a better copy does not mark a folder-derived track title as tagged', () => {
  const copy = (/** @type {string} */ title, /** @type {boolean} */ taggedTitle, /** @type {string} */ codec) => {
    const track = { id: codec, title, taggedTitle, seconds: 100, codec, file: { path: codec, root: 'D:\\Music', size: 1, mtime: 0, kind: /** @type {const} */ ('audio') }, number: 1, disc: 1, named: true }
    return { disc: { id: codec, title: 'Album', artist: 'Artist', year: null, cover: null, tracks: [track] }, list: [{ disc: 1, number: 1, track }] }
  }
  const [result] = joined([copy('Private Title!', false, 'MP3'), copy('Private Title', true, 'FLAC')])
  assert.equal(result.disc.tracks[0].title, 'Private Title!')
  assert.equal(Boolean(result.disc.tracks[0].taggedTitle), false)
})

test('a folder artist that loosely matches a tagged guest is not sent as a tag', async () => {
  const root = 'D:\\Music'
  /** @type {import('../server/library/model.mjs').FileRecord[]} */
  const files = ['Artist', 'Guest'].map((artist, i) => ({ path: `${root}\\Artist!\\Album\\0${i + 1}.flac`, root, size: 1, mtime: 0, kind: 'audio', tags: { codec: 'FLAC', durationMs: 100000, artist, album: 'Album' } }))
  const disc = buildModel(files)[0]
  const asked = /** @type {string[]} */ ([])
  await identify(disc, async (path) => { asked.push(decodeURIComponent(path)); return {} })
  assert.ok(asked.every((path) => !path.includes('Artist!')))
})
