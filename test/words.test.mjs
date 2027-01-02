import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { VIEWS } from '../src/views/index.js'
import { GROUPS } from '../src/keys.js'
import { KEYS, languageFor, LANGUAGES, WORDS } from '../src/words.js'

test('no language lacks a text', () => {
  assert.deepEqual(Object.keys(WORDS).sort(), Object.keys(LANGUAGES).sort())
  const all = new Set(Object.values(WORDS).flatMap((w) => Object.keys(w)))
  for (const [language, words] of Object.entries(WORDS)) for (const key of all) assert.ok(/** @type {Record<string, string>} */ (words)[key]?.trim(), `${language} lacks «${key}»`)
})

test('everything the page names has its text, and the page brings none of its own', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  const named = [...html.matchAll(/data-(?:word|label)="(\w+)"/g)].map((m) => m[1])
  assert.ok(named.length > 5)
  for (const key of [...named, ...VIEWS.map((v) => v.id), ...KEYS.map(([, what]) => what)]) assert.ok(key in WORDS.en, key)
  // The name of the thing is the same in every language.
  const body = html.slice(html.indexOf('<body>')).replace('<h1>Shelfworn</h1>', '').replace(/<script.*?<\/script>/gs, '').replace(/<[^>]*>/g, '')
  assert.doesNotMatch(body, /\p{L}/u)
})

test('each key is in one group of the keys screen', () => {
  assert.deepEqual(GROUPS.flatMap((g) => g.of).sort(), KEYS.map(([, what]) => what).sort())
  for (const { name } of GROUPS) assert.ok(!name || name in WORDS.es)
})

test('the browser’s language decides, and English is for everyone else', () => {
  assert.deepEqual(['es', 'es-AR', 'ES-es,en;q=0.5', 'en-US', 'pt-BR', 'est', '', undefined].map(languageFor), ['es', 'es', 'es', 'en', 'en', 'en', 'en', 'en'])
  assert.deepEqual(['ja', 'ja-JP', 'JA-jp,en;q=0.5', 'jav', 'zh-TW'].map(languageFor), ['ja', 'ja', 'ja', 'en', 'en'])
})

// The Spanish of the app is neutral, for everybody who reads it: elige and not elegí, tarjeta gráfica and not placa de video.
test('the Spanish is of no one country', () => {
  const regional = /(?<!\p{L})(?:vos|sos|acá|placas? de video|celular(?:es)?|pendrives?|notebooks?|apr[ie]*t[aeo]\w*|(?:ten|pod|quer|hac|prefer|eleg|segu|cerr|us|toc|mir|necesit|confi)[áéí]s|(?:abr|actualiz|agreg|apret|arrastr|busc|cerr|conect|descarg|eleg|escrib|esper|gir|hac|instal|le|manten|mir|prob|recorr|reintent|revis|sac|toc|us|volv)[áéí](?:l[aeo]s?)?|(?:abri|descarga|elegi|escribi|gira|lee|move|pone|saca|toca)l[ao]s?)(?!\p{L})/giu
  for (const file of ['src/words.js', 'src/updates.js', 'src/reader/words.js', 'android/web/words.js', 'android/app/src/main/res/values-es/strings.xml', 'desktop/installer.nsh', 'desktop/portable.nsi', 'docs/guide.es.md', 'docs/code-signing-policy.md']) {
    // The line breaks of the installer are written as letters.
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\$\\[rn]/g, ' ')
    assert.deepEqual(text.match(regional) ?? [], [], file)
  }
})

/** Every text written in Japanese, wherever it is. @returns {[string, string][]} */
function japanese() {
  const said = ['src/words.js', 'src/updates.js', 'src/book-open.js', 'src/reader/words.js', 'src/reader/reader.js', 'src/reader/options.js', 'src/reader/text-reader.js', 'src/reader/text-tastes.js', 'android/web/words.js', 'web/mine/says.js', 'web/app/words.js', 'web/app/engine/words.js', 'web/build.mjs', 'desktop/fallen.mjs', 'desktop/installer.nsh', 'desktop/portable.nsi'].flatMap((file) => [...readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}](?:(?!\1)[^\\\n]|\\.)*)\1/gu)].map((m) => /** @type {[string, string]} */ ([file, m[2].replace(/\$?\\[rn]/g, '\n').replaceAll('\\u00a0', ' ')])))
  const phone = readFileSync(new URL('../android/app/src/main/res/values-ja/strings.xml', import.meta.url), 'utf8')
  return [...said, ...[...phone.matchAll(/<string[^>]*>(.*?)<\/string>/gs)].map((m) => /** @type {[string, string]} */ (['values-ja/strings.xml', m[1]]))]
}

// How docs/japanese.md says it is written.
test('the Japanese is written one way: half-width signs and figures, and a space between both widths', () => {
  const all = japanese()
  assert.ok(all.length > 450, String(all.length))
  const wide = '\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Han}ー'
  const wrong = new RegExp(`[？！（）：％…０-９Ａ-Ｚａ-ｚ]|[${wide}][A-Za-z0-9{]|[A-Za-z0-9}][${wide}]|[、。」] | [、。]`, 'gu')
  for (const [file, text] of all) assert.deepEqual(text.match(wrong) ?? [], [], `${file}: ${text}`)
})

test('what is filled in is the same in every language', () => {
  const holes = (/** @type {string} */ text) => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const [language, words] of Object.entries(WORDS)) for (const [key, text] of Object.entries(words)) assert.deepEqual(holes(text), holes(/** @type {Record<string, string>} */ (WORDS.en)[key]), `${language} ${key}`)
})

test('the installer and the portable say each thing in every language', () => {
  for (const file of ['desktop/installer.nsh', 'desktop/portable.nsi']) {
    const said = Object.groupBy(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').matchAll(/^LangString (\w+) (\d+) "/gm), ([, name]) => name)
    assert.ok(Object.keys(said).length, file)
    for (const [name, all] of Object.entries(said)) assert.deepEqual(all?.map(([, , language]) => language).sort(), ['1033', '1041', '3082'], `${file} ${name}`)
  }
})
