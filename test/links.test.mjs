import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CREDIT, GITHUB, opensOutside, PRIVACY } from '../src/links.js'
import { ISSUES } from '../src/report.js'

test('the links of Help, and a new issue, open in the browser; nothing else does', () => {
  for (const url of [GITHUB, PRIVACY, CREDIT, `${ISSUES}?title=Problem`]) assert.ok(opensOutside(url), url)
  assert.equal(PRIVACY, 'https://github.com/icacerescai/shelfworn/blob/main/docs/privacy.md')
  for (const url of [ISSUES, `${GITHUB}/blob/main/docs/privacy.md?x`, `${PRIVACY}.evil`, 'https://example.com', 'file:///C:/Windows']) assert.ok(!opensOutside(url), url)
})
