// Which checks a change needs, by the files it touches: what no line below knows needs all of them.
//
//   git diff --name-only --no-renames HEAD^1 HEAD | node tools/what-changed.mjs
//   node tools/what-changed.mjs --all
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/**
 * page: the shelf in a browser. program: the same in Electron. site: the website. upgrade: the installer over a published
 * version. android: the app for Android. The types, the style and the unit tests are not here: they run for every change.
 */
export const GROUPS = /** @type {const} */ (['page', 'program', 'site', 'upgrade', 'android'])
/** @typedef {(typeof GROUPS)[number]} Group */

/** The first line that fits a file says what it can break. @type {[RegExp, Group[]][]} */
const BREAKS = [
  [/^docs\/|^(README|README\.es|SECURITY)\.md$/, []],
  [/^test\/[^/]+\.test\.mjs$/, []],
  // Only the style reads this one, and only git the other. tsconfig.json is not here: esbuild reads it too.
  [/^(eslint\.config\.js|\.gitignore)$/, []],
  // Which version is the latest: no build has it inside.
  [/^updates\/latest\.json$/, []],
  // Workflows that check.yml does not call, and what only they run. installer.yml proves itself on a tag or by hand.
  [/^\.github\/workflows\/(installer|linux|nightly|published|zoom-cost)\.yml$|^tools\/(checked-on-main|linux|zoom-cost)\.mjs$/, []],
  // Those covers are also the ones of the made-up discs.
  [/^web\/(?!discs\/)/, ['site']],
  [/^android\/web\//, ['page', 'android']],
  [/^android\//, ['android']],
  [/^desktop\//, ['program', 'upgrade']],
  [/^tools\/android-(apk|device|tones|update)\.mjs$/, ['android']],
  [/^tools\/upgrade[^/]*$/, ['upgrade']],
]

/** @param {string[]} files @returns {Group[]} */
export function groupsFor(files) {
  // A change of nothing is one that could not be read.
  if (!files.length) return [...GROUPS]
  const needed = new Set(files.flatMap((file) => BREAKS.find(([which]) => which.test(file))?.[1] ?? GROUPS))
  return GROUPS.filter((group) => needed.has(group))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.includes('--all') ? [] : readFileSync(0, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean)
  const needed = groupsFor(files)
  console.log(`${files.length ? `${files.length} files changed` : 'Everything'}: ${needed.join(', ') || 'only what runs for every change'}`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, GROUPS.map((group) => `${group}=${needed.includes(group)}\n`).join(''))
}
