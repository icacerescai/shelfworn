import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

for (const scenario of ['first', 'query', 'empty-query', 'unknown', 'private']) {
  test(`the shelf starts correctly with ${scenario} view storage`, () => {
    /** @type {NodeJS.ProcessEnv} */
    const env = { ...process.env, SHELFWORN_VIEW_CASE: scenario }
    delete env.NODE_TEST_CONTEXT
    const child = spawnSync(process.execPath, ['--test', fileURLToPath(new URL('./hidden-page.test.mjs', import.meta.url))], {
      env, encoding: 'utf8', timeout: 30000
    })
    assert.equal(child.status, 0, child.stdout + child.stderr)
  })
}
