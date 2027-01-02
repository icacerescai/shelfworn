import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { commandsOf, PARTS, WORKING } from '../tools/page-checks.mjs'
import { AREAS, GROUPS, planFor, waits, workingPlanFor } from '../tools/what-changed.mjs'

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const groupsFor = (/** @type {string[]} */ files) => planFor(files).groups

test('a change being prepared runs the short cases of what it touches', () => {
  const engine = ['working-pc', 'working-phone', 'working-menu-pc', 'working-menu-phone']
  assert.deepEqual(workingPlanFor(['src/main.js']), { groups: ['page'], parts: engine })
  assert.deepEqual(workingPlanFor(['src/search-panel.js', 'docs/guide.md', 'test/hud.test.mjs']), { groups: ['page'], parts: ['working-search'] })
  assert.deepEqual(workingPlanFor(['web/app/site.css']), { groups: ['page'], parts: ['working-site'] })
  assert.deepEqual(workingPlanFor(['web/mine/mine.js', 'web/index.html']), { groups: ['page'], parts: ['working-mine', 'working-site'] })
  assert.deepEqual(workingPlanFor(['test/hud.test.mjs']), { groups: [], parts: [] })
  // A check runs by itself, with what it needs before it; a helper of the checks runs the engine's set.
  const [one] = workingPlanFor(['tools/rim.mjs']).parts
  assert.deepEqual(commandsOf(one), ['git fetch --depth 1 origin tag v0.3.2', 'node tools/rim.mjs'])
  assert.deepEqual(workingPlanFor(['tools/comics/app.mjs']).parts, engine)
  assert.deepEqual(workingPlanFor(['tools/page-checks.mjs']), { groups: ['page'], parts: engine })
  assert.deepEqual(workingPlanFor(['tools/legible.mjs']), { groups: [], parts: [] })
  for (const file of ['src/a-new-file.js', 'android/web/a-new-file.js', '.github/workflows/check.yml', '']) {
    assert.deepEqual(workingPlanFor(file ? [file] : []), { groups: GROUPS, parts: Object.keys(PARTS) }, file)
  }
})

test('every file of the page is in one area, and every short case is part of a whole one', () => {
  const files = ['src', 'public', 'android/web', 'web/app'].flatMap((folder) => readdirSync(new URL(`../${folder}`, import.meta.url), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath.replaceAll('\\', '/').split(`/${folder}`).at(-1)}/${entry.name}`.replace(/^/, folder)))
  assert.deepEqual(files.filter((file) => AREAS.filter(([, matches]) => matches.test(file)).length !== 1), [], 'put each file in one area of tools/what-changed.mjs')
  for (const [area, , parts] of AREAS) for (const part of parts) assert.ok(WORKING[part], `${area}: no short case is called ${part}`)
  const script = (/** @type {string} */ command) => command.split(' ')[1]
  const whole = [...Object.values(PARTS).flat().map(script), 'web/build.mjs', 'web/tools/smoke.mjs', 'web/mine/check.mjs']
  for (const command of Object.values(WORKING).flat()) assert.ok(whole.includes(script(command)), command)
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
  assert.deepEqual(groupsFor(['tools/repeat.mjs']), [], 'nobody runs it here')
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
