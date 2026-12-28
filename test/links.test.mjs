import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { CREDIT, GITHUB, opensOutside, PRIVACY, SUPPORT } from '../src/links.js'
import { WORDS } from '../src/words.js'
import { ISSUES } from '../src/report.js'

test('the links of Help, and a new issue, open in the browser; nothing else does', () => {
  for (const url of [GITHUB, PRIVACY, CREDIT, SUPPORT.en, SUPPORT.es, `${ISSUES}?title=Problem`]) assert.ok(opensOutside(url), url)
  assert.equal(PRIVACY, 'https://github.com/icacerescai/shelfworn/blob/main/docs/privacy.md')
  for (const url of [ISSUES, `${GITHUB}/blob/main/docs/privacy.md?x`, `${PRIVACY}.evil`, 'https://example.com', 'file:///C:/Windows', 'https://shelfworn.dev', 'https://shelfworn.dev/', 'https://shelfworn.dev/es/', 'https://shelfworn.dev/#download', 'http://shelfworn.dev/#support', `${SUPPORT.en}x`, 'https://shelfworn.dev/?to=x#support', 'https://shelfworn.dev.evil.example/#support', 'https://github.com/sponsors/icacerescai', 'https://shelfworn-shop.fourthwall.com/']) assert.ok(!opensOutside(url), url)
})

test('the app for Android opens the same ones', () => {
  const kotlin = readFileSync(new URL('../android/app/src/main/java/dev/shelfworn/android/Links.kt', import.meta.url), 'utf8')
  const rule = kotlin.slice(kotlin.indexOf('fun opensOutside'), kotlin.indexOf('fun lookupUrl'))
  assert.deepEqual([...rule.matchAll(/"(https:[^"]*)"/g)].map((m) => m[1]).sort(), [GITHUB, PRIVACY, CREDIT, SUPPORT.en, SUPPORT.es, `${ISSUES}?`].sort())
})

test('the support line and address in every language', () => {
  // The site's own tab, where every way to give is: a change of them asks for no new version of the app.
  assert.deepEqual(SUPPORT, { en: 'https://shelfworn.dev/#support', es: 'https://shelfworn.dev/es/#support' })
  assert.deepEqual(Object.keys(WORDS).sort(), ['en', 'es'])
  for (const [language, before, link] of /** @type {[import('../src/words.js').Language, string, string][]} */ ([
    ['en', 'Shelfworn is free. If it keeps you company, ', 'you can support it'],
    ['es', 'Shelfworn es gratis. Si te acompaña, ', 'podés apoyarla']
  ])) {
    assert.equal(WORDS[language].menu_support_before, before)
    assert.equal(WORDS[language].menu_support_link, link)
    assert.ok(opensOutside(SUPPORT[language]))
  }
})
