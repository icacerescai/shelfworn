import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { onMain, passed } from '../tools/checked-on-main.mjs'
import { PARTS } from '../tools/page-checks.mjs'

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

test('no release without the checks: run on the tag, or already passed on main', () => {
  const installer = read('.github/workflows/installer.yml')
  assert.match(installer, /needs\.checks\.result == 'success' \|\| needs\.checks\.result == 'skipped' && needs\.checked\.outputs\.reuse == 'true'/)
  // Every other job of the installer has to be right too, the update from inside among them.
  const jobs = [...installer.replaceAll('\r', '').split('\njobs:')[1].matchAll(/^ {2}([a-z]+):$/gm)].map((m) => m[1]).filter((name) => name !== 'draft')
  assert.deepEqual(/needs: \[(checked, [^\]]+)\]/.exec(installer)?.[1].split(', ').sort(), jobs.sort())
  for (const name of jobs.filter((name) => name !== 'checked')) assert.match(installer, new RegExp(`needs\\.${name}\\.result == 'success'`), name)
})
