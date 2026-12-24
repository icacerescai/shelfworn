import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { CREDIT, GITHUB, opensOutside, PRIVACY } from '../src/links.js'
import { ISSUES } from '../src/report.js'

test('the links of Help, and a new issue, open in the browser; nothing else does', () => {
  for (const url of [GITHUB, PRIVACY, CREDIT, `${ISSUES}?title=Problem`]) assert.ok(opensOutside(url), url)
  assert.equal(PRIVACY, 'https://github.com/icacerescai/shelfworn/blob/main/docs/privacy.md')
  for (const url of [ISSUES, `${GITHUB}/blob/main/docs/privacy.md?x`, `${PRIVACY}.evil`, 'https://example.com', 'file:///C:/Windows']) assert.ok(!opensOutside(url), url)
})

test('the app for Android opens the same ones', () => {
  const kotlin = readFileSync(new URL('../android/app/src/main/java/dev/shelfworn/android/Links.kt', import.meta.url), 'utf8')
  const rule = kotlin.slice(kotlin.indexOf('fun opensOutside'), kotlin.indexOf('fun lookupUrl'))
  assert.deepEqual([...rule.matchAll(/"(https:[^"]*)"/g)].map((m) => m[1]).sort(), [GITHUB, PRIVACY, CREDIT, `${ISSUES}?`].sort())
})
