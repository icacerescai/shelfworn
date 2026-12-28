import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { GROUPS, groupsFor } from '../tools/what-changed.mjs'

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('a change runs what it can break', () => {
  assert.deepEqual(groupsFor(['docs/guide.md', 'README.md', 'test/hud.test.mjs', 'updates/latest.json']), [])
  assert.deepEqual(groupsFor(['.github/workflows/installer.yml', 'tools/checked-on-main.mjs', 'tools/zoom-cost.mjs']), [])
  assert.deepEqual(groupsFor(['web/index.html']), ['site'])
  assert.deepEqual(groupsFor(['eslint.config.js', '.gitignore']), [])
  assert.deepEqual(groupsFor(['android/app/src/main/java/dev/shelfworn/android/Deck.kt']), ['android'])
  assert.deepEqual(groupsFor(['android/web/build.mjs']), ['page', 'android'])
  assert.deepEqual(groupsFor(['desktop/main.mjs', 'docs/guide.md']), ['program', 'upgrade'])
})

test('when in doubt it runs everything', () => {
  for (const file of ['src/main.js', 'public/style.css', 'server/app.mjs', 'package.json', 'package-lock.json', 'tsconfig.json', 'electron-builder.yml', '.github/workflows/check.yml', 'web/discs/covers/01.webp', 'tools/browser.mjs', 'test/tone.flac', 'something/new.txt']) assert.deepEqual(groupsFor(['docs/guide.md', file]), GROUPS, file)
  assert.deepEqual(groupsFor([]), GROUPS)
})

test('a change to a check runs that check', () => {
  // Every tool the jobs run, and what each of those is made of.
  for (const [path, ran] of /** @type {const} */ ([['.github/workflows/check.yml', ''], ['.github/workflows/android.yml', 'android']])) {
    /** @type {[string, string][]} */
    const left = []
    let job = ''
    for (const line of read(path).split(/\r?\n/)) {
      job = /^ {2}(\w[\w-]*):$/.exec(line)?.[1] ?? job
      for (const [tool] of line.replaceAll('\\', '/').matchAll(/(?<!web\/)\btools\/[\w-]+\.(?:mjs|ps1)/g)) left.push([tool, ran || job.split('-')[0]])
    }
    assert.ok(left.length > 2, path)
    const seen = new Set()
    for (const [tool, group] of left) {
      if (!GROUPS.includes(/** @type {any} */ (group)) || seen.has(tool + group)) continue
      seen.add(tool + group)
      assert.ok(groupsFor([tool]).includes(/** @type {any} */ (group)), `${tool} is part of ${group}`)
      for (const [, name] of read(tool).matchAll(/['"\s]\.?\/?(?:tools\/)?([\w-]+\.mjs)['"\s]/g)) {
        try { read(`tools/${name}`) } catch { continue }
        left.push([`tools/${name}`, group])
      }
    }
  }
})
