import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { test } from 'node:test'

test('both READMEs reference images that exist in the repository', async () => {
  for (const name of ['README.md', 'README.es.md']) {
    const text = await readFile(new URL(`../${name}`, import.meta.url), 'utf8')
    const images = [...text.matchAll(/(?:src|srcset)="(docs\/readme\/[^"]+\.svg)"/g)].map((match) => match[1])
    assert.ok(images.length > 0)
    for (const image of images) await access(new URL(`../${image}`, import.meta.url))
  }
})
