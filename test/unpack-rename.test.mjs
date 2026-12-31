import assert from 'node:assert/strict'
import { mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createDiskBackend } from '../server/library/comics/unpack-cache.mjs'

test('a briefly held unpack folder is renamed again, and a persistent lock is reported', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-cache-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  let attempts = 0
  /** @type {number[]} */
  const waits = []
  const locked = Object.assign(new Error('held'), { code: 'EPERM' })
  const store = createDiskBackend(root, async (from, to) => {
    if (++attempts < 3) throw locked
    await rename(from, to)
  }, async (ms) => { waits.push(ms) })
  const staged = await store.stage('book')
  await staged.write('p0', Buffer.from('page'))
  await staged.commit(4)
  assert.equal(await readFile(join(root, 'book', 'p0'), 'utf8'), 'page')
  assert.equal(attempts, 3)
  assert.ok(waits.length === 2 && waits.every((ms) => ms > 0))

  attempts = 0
  const stuck = createDiskBackend(root, async () => { attempts++; throw locked }, async () => {})
  const other = await stuck.stage('other')
  await assert.rejects(other.commit(0), (error) => error === locked)
  assert.ok(attempts > 1 && attempts <= 6)
  await other.abort()

  attempts = 0
  const full = Object.assign(new Error('full'), { code: 'ENOSPC' })
  const noSpace = createDiskBackend(root, async () => { attempts++; throw full }, async () => { throw new Error('unexpected wait') })
  const last = await noSpace.stage('last')
  await assert.rejects(last.commit(0), (error) => error === full)
  assert.equal(attempts, 1)
  await last.abort()
})
