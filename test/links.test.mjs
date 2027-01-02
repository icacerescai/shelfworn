import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { CREDIT, DISCORD, GITHUB, opensOutside, PRIVACY, SUPPORT } from '../src/links.js'
import { WORDS } from '../src/words.js'
import { ISSUES } from '../src/report.js'

test('the links of Settings, and a new issue, open in the browser; nothing else does', () => {
  for (const url of [GITHUB, DISCORD, PRIVACY, CREDIT, SUPPORT, `${ISSUES}?title=Problem`]) assert.ok(opensOutside(url), url)
  assert.equal(DISCORD, 'https://shelfworn.dev/discord')
  assert.equal(PRIVACY, 'https://github.com/icacerescai/shelfworn/blob/main/docs/privacy.md')
  for (const url of [ISSUES, `${GITHUB}/blob/main/docs/privacy.md?x`, `${PRIVACY}.evil`, 'https://example.com', 'file:///C:/Windows', 'http://shelfworn-shop.fourthwall.com/', `${SUPPORT}admin`, `${SUPPORT}?to=x`, 'https://shelfworn-shop.fourthwall.com.evil.example/', 'https://fourthwall.com/', 'https://shelfworn.dev/#support', `${DISCORD}/`, `${DISCORD}.evil`, 'https://discord.gg/', 'https://github.com/sponsors/icacerescai']) assert.ok(!opensOutside(url), url)
})

test('the app for Android opens the same ones', () => {
  const kotlin = readFileSync(new URL('../android/app/src/main/java/dev/shelfworn/android/Links.kt', import.meta.url), 'utf8')
  const rule = kotlin.slice(kotlin.indexOf('fun opensOutside'), kotlin.indexOf('fun lookupUrl'))
  assert.deepEqual([...rule.matchAll(/"(https:[^"]*)"/g)].map((m) => m[1]).sort(), [GITHUB, DISCORD, PRIVACY, CREDIT, SUPPORT, `${ISSUES}?`].sort())
})

test('the support address and its row in every language', () => {
  assert.equal(SUPPORT, 'https://shelfworn-shop.fourthwall.com/')
  assert.deepEqual(Object.keys(WORDS).sort(), ['en', 'es', 'ja'])
  for (const [language, link] of /** @type {[import('../src/words.js').Language, string][]} */ ([
    ['en', 'Support Shelfworn'],
    ['es', 'Apoyar Shelfworn'],
    ['ja', 'Shelfworn を支援する']
  ])) {
    assert.equal(WORDS[language].menu_support_row, link)
  }
})
