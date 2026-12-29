import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openComics } from '../server/library/comics/shelf.mjs'

test('a large shelf of image folders does not rescan all folders for each volume', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'shelfworn-scale-'))
  try {
    const times = []
    for (const n of [1000, 6000]) {
      const home = join(temp, 'books').replaceAll('\\', '/'), data = join(temp, `data${n}`)
      await mkdir(data)
      /** @type {import('../server/library/model.mjs').FileRecord[]} */ const files = []
      /** @type {Record<string, object>} */ const known = {}
      for (let i = 0; i < n; i++) {
        const dir = `${home}/Volume ${i}`
        files.push({ path: `${dir}/ComicInfo.xml`, root: home, size: 1, mtime: 1, kind: 'cue' }, { path: `${dir}/1.jpg`, root: home, size: 1, mtime: 1, kind: 'cue' })
        known[dir] = { size: 2, mtime: 2001, series: `Volume ${i}`, number: null, title: '', pages: 1, rtl: null, kind: 'comic' }
      }
      await writeFile(join(data, 'comics.json'), JSON.stringify({ folders: [home] }))
      await writeFile(join(data, 'comics-index.json'), JSON.stringify({ reader: 8, files: known }))
      const shelf = await openComics({ data, scan: async () => ({ files, closed: [], away: false }) })
      const start = process.cpuUsage()
      await shelf.refresh()
      const cpu = process.cpuUsage(start)
      times.push((cpu.user + cpu.system) / 1000)
      assert.equal(shelf.volumes.length, n)
    }
    assert.ok(times[1] < times[0] * 8 + 1000, `1000 folders: ${times[0].toFixed(0)} ms; 6000: ${times[1].toFixed(0)} ms`)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
})

