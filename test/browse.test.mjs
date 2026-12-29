import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { browseFolders } from '../server/library/scan.mjs'

test('the folders of one place are listed in order, with the way up and no files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-browse-'))
  try {
    for (const name of ['b', 'a10', 'a2', 'node_modules', '.hidden']) await mkdir(join(root, name))
    await writeFile(join(root, 'file.txt'), 'x')
    const got = await browseFolders(root)
    assert.deepEqual(got.folders.map((f) => f.name), ['a2', 'a10', 'b'])
    assert.equal(got.path, root)
    assert.ok(got.parent)
    assert.equal((await browseFolders(join(root, 'a2'))).parent, root)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('a place that is not whole, or is not there, is refused, and the drives need no place', async () => {
  await assert.rejects(browseFolders('music'))
  await assert.rejects(browseFolders('Z:\\no\\such\\place\\here'))
  const drives = await browseFolders('')
  assert.equal(drives.parent, null)
  if (process.platform === 'win32') assert.ok(drives.folders.every((f) => /^[A-Z]:\\$/.test(f.path)))
  else assert.equal(drives.folders.at(-1)?.path, '/')
})
