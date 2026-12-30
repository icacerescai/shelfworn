import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import test from 'node:test'
import { NOT_ON_MAIN, onMain, passed } from '../tools/checked-on-main.mjs'
import { check, PARTS } from '../tools/page-checks.mjs'

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

test('every part of the page checks has its runner, and every command its file', () => {
  const [, listed = ''] = /^ {8}part: \[([^\]]+)\]$/m.exec(read('.github/workflows/check.yml')) ?? []
  assert.deepEqual(listed.split(', '), Object.keys(PARTS))
  for (const command of Object.values(PARTS).flat()) {
    const [program, file] = command.split(' ')
    if (program === 'node') assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), command)
  }
})

test('a check that is split among parts is run whole', () => {
  const media = read('tools/media.mjs')
  const parts = [...media.matchAll(/^await part\('(\w+)'/gm)].map(([, name]) => name)
  const [, who = ''] = /for \(const who of [^[]*\[([^\]]+)\]/.exec(media) ?? []
  parts.push(...who.replaceAll("'", '').split(', '))
  assert.ok(parts.length > 4, String(parts))
  const ran = Object.values(PARTS).flat().flatMap((command) => /tools\/media\.mjs --only (\S+)/.exec(command)?.[1].split(',') ?? [])
  assert.deepEqual(ran.sort(), parts.sort())

  const [, checks = ''] = /^const CHECKS = \{\n([\s\S]+?)^\}/m.exec(read('tools/long-list.mjs')) ?? []
  const listed = [...checks.matchAll(/^ {2}(?:async )?(\w+)[(:]/gm)].map(([, name]) => name)
  assert.ok(listed.length > 4, String(listed))
  const listRan = Object.values(PARTS).flat().flatMap((command) => /tools\/long-list\.mjs --only (\S+)/.exec(command)?.[1].split(',') ?? [])
  assert.deepEqual(listRan.sort(), listed.sort())
})

const run = { id: 1, head_sha: 'abc', head_branch: 'main', event: 'push', status: 'completed', conclusion: 'success', run_number: 4, html_url: '' }
const jobs = ['quick', 'all', 'apk'].map((name) => ({ name, conclusion: 'success' }))

test('a tag takes only what a push to main ran on its very commit', () => {
  assert.equal(onMain([run], 'abc'), run)
  for (const other of [{ head_sha: 'def' }, { head_branch: 'work' }, { event: 'pull_request' }, { event: 'workflow_dispatch' }]) assert.equal(onMain([{ ...run, ...other }], 'abc'), undefined, JSON.stringify(other))
  const later = { ...run, run_number: 5, conclusion: 'failure' }
  assert.equal(onMain([run, later], 'abc'), later)
})

test('and only when the whole of it passed', () => {
  assert.ok(passed(run, jobs, 3))
  assert.ok(!passed({ ...run, status: 'in_progress', conclusion: null }, jobs, 3))
  assert.ok(!passed({ ...run, conclusion: 'cancelled' }, jobs, 3))
  assert.ok(!passed(run, jobs, 4), 'a job was not listed')
  for (const conclusion of ['failure', 'skipped', 'cancelled', null]) assert.ok(!passed(run, [...jobs, { name: 'page', conclusion }], 4), String(conclusion))
  assert.ok(!passed(run, jobs.slice(0, 2), 2), 'apk did not run')
  assert.ok(!passed(run, [], 0))
})

test('what never runs on main is not missed there, and nothing else is let go', () => {
  // The run of main that 0.5.2 was made of: 35 passed and these three were skipped, and it was taken for a no.
  const byHand = ['android / folder', 'android / folder-11', 'android / qa'].map((name) => ({ name, conclusion: 'skipped' }))
  assert.ok(passed(run, [...jobs, ...byHand], 6))
  assert.ok(!passed(run, [...jobs, ...byHand, { name: 'android / inside', conclusion: 'skipped' }], 7))
  assert.ok(!passed(run, [...jobs, { name: 'android / qa', conclusion: 'failure' }], 4), 'one that did run has to pass')
  // Each one is there, and what it waits for never happens in a push to main.
  const [check, android] = ['check', 'android'].map((name) => read(`.github/workflows/${name}.yml`))
  const when = (/** @type {string} */ yml, /** @type {string} */ job) => new RegExp(`^ {2}${job}:\\n(?: {4}.*\\n)*? {4}if: (.+)$`, 'm').exec(yml)?.[1] ?? ''
  for (const name of NOT_ON_MAIN) {
    const [, job] = /^android \/ (.+)$/.exec(name) ?? []
    if (job) assert.match(when(android, job), /^\$\{\{ inputs\.(folder|qa) \}\}$/, name)
    else assert.match(when(check, name), /^github\.event_name == 'pull_request' && |^needs\.trial-gate\.result == 'success'$/, name)
  }
  assert.doesNotMatch(/^ {2}android:\n(?: {4}.*\n)+/m.exec(check)?.[0] ?? 'with:', /with:/, 'they are asked for by nobody there')
})

test('no release without the checks: run on the tag, or already passed on main', () => {
  const installer = read('.github/workflows/installer.yml')
  assert.match(installer, /needs\.checks\.result == 'success' \|\| needs\.checks\.result == 'skipped' && needs\.checked\.outputs\.reuse == 'true'/)
  // Every other job of the installer has to be right too, the update from inside among them.
  const jobs = [...installer.replaceAll('\r', '').split('\njobs:')[1].matchAll(/^ {2}([a-z]+):$/gm)].map((m) => m[1]).filter((name) => name !== 'draft')
  assert.deepEqual(/needs: \[(checked, [^\]]+)\]/.exec(installer)?.[1].split(', ').sort(), jobs.sort())
  for (const name of jobs.filter((name) => name !== 'checked')) assert.match(installer, new RegExp(`needs\\.${name}\\.result == 'success'`), name)
})

test('a check is run again only when it failed and the machine lost something of the page, and only once', () => {
  /** @param {[number, boolean][]} times how each time ends, and whether something was lost in it */
  const run = (times) => {
    let n = 0
    const status = check('node tools/x.mjs', () => {
      const [end, lost] = times[n++]
      if (lost) writeFileSync(/** @type {string} */ (process.env.NO_ROOM_SEEN), 'http://127.0.0.1/api/tracks/x\n')
      return end
    })
    return [status, n]
  }
  assert.deepEqual(run([[1, true], [0, false]]), [0, 2])
  assert.deepEqual(run([[1, false], [0, false]]), [1, 1], 'a failure of the page is one at once')
  assert.deepEqual(run([[0, true], [1, false]]), [0, 1])
  assert.deepEqual(run([[1, true], [1, true], [0, false]]), [1, 2], 'and twice is all')
  assert.deepEqual(run([[1, true], [1, false]]), [1, 2])
  assert.deepEqual(run([[1, false]]), [1, 1], 'what was lost in one is not of the next')
})
