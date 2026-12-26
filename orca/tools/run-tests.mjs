// Convenience runner for the Shelfworn Orca test suite.
// SPDX-License-Identifier: GPL-3.0-or-later
// Usage: node orca/tools/run-tests.mjs

import { spawnSync } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ORCA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TEST_DIR = join(ORCA_DIR, 'test')

/** @param {string} dir @returns {Promise<string[]>} */
async function collectTests(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  /** @type {string[]} */
  const out = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await collectTests(full)))
    else if (entry.isFile() && entry.name.endsWith('.test.mjs')) out.push(full)
  }
  return out.sort()
}

const files = await collectTests(TEST_DIR)
const result = spawnSync(process.execPath, ['--test', ...files], {
  stdio: 'inherit',
  cwd: resolve(ORCA_DIR, '..')
})
process.exit(result.status ?? 1)
