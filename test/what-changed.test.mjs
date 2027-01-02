import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PARTS, WORKING } from '../tools/page-checks.mjs'
import { GROUPS, planFor, waits, workingPlanFor } from '../tools/what-changed.mjs'

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const groupsFor = (/** @type {string[]} */ files) => planFor(files).groups

test('a change being prepared runs its page checks, and unknown files run everything', () => {
  assert.deepEqual(workingPlanFor(['src/search-panel.js']), { groups: ['page'], parts: ['working-search'] })
  assert.deepEqual(workingPlanFor(['src/main.js']), { groups: ['page'], parts: ['working-pc', 'working-phone'] })
  assert.deepEqual(workingPlanFor(['src/search-panel.js', 'src/main.js']), { groups: ['page'], parts: ['working-search', 'working-pc', 'working-phone'] })
  assert.deepEqual(workingPlanFor(['test/search.test.mjs']), { groups: [], parts: [] })
  assert.deepEqual(workingPlanFor(['tools/comics/kept.mjs']), { groups: ['page'], parts: ['memory'] })
  for (const file of ['package.json', 'src/menu.js', 'src/not-a-file.js', 'tools/not-a-file.mjs', 'public/style.css']) {
    assert.deepEqual(workingPlanFor([file]), { groups: GROUPS, parts: Object.keys(PARTS) }, file)
  }
  assert.deepEqual(workingPlanFor([]), { groups: GROUPS, parts: Object.keys(PARTS) })
  const full = Object.values(PARTS).flat().map((command) => command.split(' ').slice(0, 2).join(' '))
  for (const command of Object.values(WORKING).flat()) assert.ok(full.includes(command.split(' ').slice(0, 2).join(' ')), command)
})

test('a change runs what it can break', () => {
  assert.deepEqual(groupsFor(['docs/guide.md', 'README.md', 'CONTRIBUTING.md', 'test/hud.test.mjs', 'updates/latest.json']), [])
  assert.deepEqual(groupsFor(['.github/workflows/installer.yml', 'tools/checked-on-main.mjs', 'tools/zoom-cost.mjs']), [])
  assert.deepEqual(groupsFor(['web/index.html']), ['site'])
  assert.deepEqual(groupsFor(['eslint.config.js', '.gitignore']), [])
  assert.deepEqual(groupsFor(['android/app/src/main/java/dev/shelfworn/android/Deck.kt']), ['android'])
  assert.deepEqual(groupsFor(['android/web/build.mjs']), ['page', 'android'])
  assert.deepEqual(groupsFor(['desktop/main.mjs', 'docs/guide.md']), ['program', 'upgrade'])
  for (const file of ['src/main.js', 'public/style.css', 'server/app.mjs']) assert.deepEqual(planFor([file]), { groups: ['page', 'program', 'site'], parts: Object.keys(PARTS) }, file)
})

test('when in doubt it runs everything', () => {
  for (const file of ['package.json', 'package-lock.json', 'tsconfig.json', '.github/actions/ready/action.yml', 'web/discs/covers/01.webp', 'test/tone.flac', 'something/new.txt']) assert.deepEqual(planFor(['docs/guide.md', file]), { groups: GROUPS, parts: Object.keys(PARTS) }, file)
  assert.deepEqual(planFor([]), { groups: GROUPS, parts: Object.keys(PARTS) })
})

test('a change to a check runs that check', () => {
  assert.deepEqual(planFor(['tools/comics/kept.mjs']), { groups: ['page'], parts: ['memory'] })
  assert.deepEqual(planFor(['tools/zoom.mjs', 'tools/trouble.mjs']).parts, ['zoom', 'trouble'])
  assert.deepEqual(planFor(['tools/browser.mjs']).parts, Object.keys(PARTS), 'what they share is part of each')
  assert.deepEqual(groupsFor(['tools/portable-corrupt.mjs']), ['upgrade'])
  assert.deepEqual(groupsFor(['tools/published.json']), ['upgrade', 'android'])
  assert.deepEqual(groupsFor(['tools/shoot.mjs']), [], 'nobody runs it here')
  // Every tool that a job names, whatever the job.
  for (const [path, of] of /** @type {const} */ ([['check', { site: 'site', program: 'program', upgrade: 'upgrade', portable: 'upgrade' }], ['android', { build: 'android', inside: 'android', native: 'android', walk: 'android', qa: 'android' }]])) {
    let job = ''
    const seen = new Set()
    for (const line of read(`.github/workflows/${path}.yml`).split(/\r?\n/).filter((line) => !/^\s*#/.test(line))) {
      job = /^ {2}(\w[\w-]*):$/.exec(line)?.[1] ?? job
      const group = /** @type {Record<string, any>} */ (of)[job]
      for (const [tool] of line.replaceAll('\\', '/').matchAll(/\b(?:tools|web)\/[\w./-]+\.(?:mjs|ps1)/g)) if (group) {
        seen.add(job)
        assert.ok(groupsFor([tool]).includes(group), `${tool} is part of ${group}`)
      }
    }
    assert.deepEqual([...seen], Object.keys(of), path)
  }
})

test('a change is not put to the same test in its own pull request, in the one that joins it and in that of the version', () => {
  const version = 'icacerescai/shelfworn-053'
  assert.ok(!waits(version, 'icacerescai/shelfworn-053-con-176'), 'it comes into the version')
  assert.ok(!waits('main', 'somebody/fix'))
  assert.ok(!waits('main', 'icacerescai/shelfworn-052'), 'nothing goes into main without its checks')
  assert.ok(waits('icacerescai/shelfworn-053-tapas', 'icacerescai/shelfworn-053-cancion'), 'it goes on top of another change')
  assert.ok(waits('icacerescai/shelfworn-052', version), 'its complete run is asked for')
})
