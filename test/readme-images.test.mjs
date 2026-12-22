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

test('README privacy summaries do not claim a complete list of lookup fields', async () => {
  const english = await readFile(new URL('../README.md', import.meta.url), 'utf8')
  const spanish = await readFile(new URL('../README.es.md', import.meta.url), 'utf8')
  assert.doesNotMatch(english, /send only artist, title, album and length/)
  assert.doesNotMatch(spanish, /solo mandan artista, título, álbum y duración/)
})
