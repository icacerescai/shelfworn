// Which checks a change needs, by the files it touches: what nothing below knows needs all of them.
//
//   git diff --name-only --no-renames HEAD^1 HEAD | node tools/what-changed.mjs
//   node tools/what-changed.mjs --all
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PARTS } from './page-checks.mjs'

/**
 * page: the shelf in a browser. program: the same in Electron. site: the website. upgrade: the installer over a published
 * version. android: the app for Android. The types, the style and the unit tests are not here: they run for every change.
 */
export const GROUPS = /** @type {const} */ (['page', 'program', 'site', 'upgrade', 'android'])
/** @typedef {(typeof GROUPS)[number]} Group */
/** @typedef {{ groups: Group[], parts: string[] }} Plan the parts are those of tools/page-checks.mjs */

/**
 * The first line that fits a file says what it can break. The page is also inside the installer and the app for Android, but
 * those are put to the test by their own files, and by the complete run.
 * @type {[RegExp, Group[]][]}
 */
const BREAKS = [
  [/^docs\/|^(README|README\.es|SECURITY|CONTRIBUTING|AGENTS)\.md$|^\.github\/(PULL_REQUEST_TEMPLATE\.md|ISSUE_TEMPLATE\/)/, []],
  [/^test\/[^/]+\.test\.mjs$/, []],
  // Only the style reads this one, and only git the other. tsconfig.json is not here: esbuild reads it too.
  [/^(eslint\.config\.js|\.gitignore)$/, []],
  // Which version is the latest: no build has it inside.
  [/^updates\/latest\.json$/, []],
  // Workflows that check.yml does not call. installer.yml proves itself on a tag or by hand.
  [/^\.github\/workflows\/(installer|nightly|published|zoom-cost)\.yml$/, []],
  // What is only run here, with the tests of this very file.
  [/^tools\/(what-changed|changed)\.mjs$/, []],
  [/^\.github\/workflows\/check\.yml$/, ['page', 'program', 'site', 'upgrade']],
  [/^\.github\/workflows\/android\.yml$/, ['android']],
  [/^(src|public|server)\//, ['page', 'program', 'site']],
  // Those covers are also the ones of the made-up discs.
  [/^web\/(?!discs\/)/, ['site']],
  [/^android\/web\//, ['page', 'android']],
  [/^android\//, ['android']],
  [/^desktop\/|^electron-builder\.yml$/, ['program', 'upgrade']],
  [/^tools\/upgrade[^/]*$/, ['upgrade']],
  [/^tools\/page-checks\.mjs$/, ['page']]
]

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\\', '/')

/** @type {Map<string, string[]>} */
const known = new Map()
/** The tools that a file imports or starts, which it names from its own folder or from the root. What only a comment names is not one. @param {string} file */
function uses(file) {
  let found = known.get(file)
  if (!found) {
    const code = read(file).replace(/^\s*(?:\/\/|\/?\*).*$|\s\/\/ .*$/gm, '')
    const names = [...code.matchAll(/['"`\s(]([\w./-]+\.(?:mjs|js|ps1))\b/g)].flatMap(([, name]) => [posix.join(posix.dirname(file), name), posix.normalize(name)])
    known.set(file, found = [...new Set(names)].filter((name) => /^(tools|web)\//.test(name) && existsSync(new URL(`../${name}`, import.meta.url))))
  }
  return found
}

/** Those files and every tool that they use, and so on. @param {Iterable<string>} from */
function reach(from) {
  const seen = new Set(from)
  // It grows while it is gone through.
  for (const file of seen) if (/\.(mjs|js|ps1)$/.test(file)) for (const used of uses(file)) seen.add(used)
  return seen
}

/** What some commands start, be they of a job or of a part of the page. @param {string} text */
const files = (text) => [...text.replace(/^\s*#.*$/gm, '').matchAll(/\b(?:tools|web)\/[\w./-]+\.(?:mjs|ps1)\b/g)].map(([file]) => file)

/** What each check reaches: the parts of the page, and the jobs of the workflows with the group that asks for them. */
function checks() {
  const jobs = Object.fromEntries(read('.github/workflows/check.yml').split(/^ {2}(?=[\w-]+:$)/m).map((job) => [job.split(':')[0], job]))
  /** @type {[Group, Set<string>][]} */
  const groups = [
    ['program', reach(files(jobs.program))],
    ['site', reach(['web/build.mjs', ...files(jobs.site)])],
    ['upgrade', reach([...files(jobs.upgrade), ...files(jobs.portable), 'tools/published.json'])],
    ['android', reach([...files(read('.github/workflows/android.yml')), 'tools/published.json'])]
  ]
  return { groups, parts: Object.entries(PARTS).map(([part, commands]) => /** @type {const} */ ([part, reach(commands.flatMap(files))])) }
}

/** @param {string[]} changed @returns {Plan} */
export function planFor(changed) {
  /** @type {Set<Group>} */
  const groups = new Set()
  /** @type {Set<string>} */
  const parts = new Set()
  const { groups: jobs, parts: pages } = checks()
  // A change of nothing is one that could not be read.
  for (const file of changed.length ? changed : ['']) {
    let needs = BREAKS.find(([which]) => which.test(file))?.[1]
    // A tool is part of the checks that reach it, and most of the others are only run by hand.
    if (!needs && /^tools\/.+\.(mjs|js|ps1)$|^tools\/published\.json$/.test(file)) {
      needs = jobs.filter(([, reached]) => reached.has(file)).map(([group]) => group)
      for (const [part, reached] of pages) if (reached.has(file)) parts.add(part)
    } else if (!needs || needs.includes('page')) for (const [part] of pages) parts.add(part)
    for (const group of needs ?? GROUPS) groups.add(group)
  }
  if (parts.size) groups.add('page')
  return { groups: GROUPS.filter((group) => groups.has(group)), parts: Object.keys(PARTS).filter((part) => parts.has(part)) }
}

/** A change being prepared for 0.5.4: leave the other checks for the full run after it is merged.
 * Unknown, deleted, and new files take the full run. @param {string[]} changed @returns {Plan} */
export function workingPlanFor(changed) {
  if (!changed.length) return planFor([])
  const parts = new Set()
  const pages = checks().parts
  for (const file of changed) {
    if (/^docs\/|^(README|README\.es|SECURITY|CONTRIBUTING|AGENTS)\.md$|^test\/[^/]+\.test\.mjs$/.test(file)) continue
    if (!existsSync(new URL(`../${file}`, import.meta.url))) return planFor([])
    if (file === 'src/search-panel.js') {
      parts.add('working-search')
    } else if (/^src\/(main|stage|comics|layouts|quality)\.js$/.test(file)) {
      parts.add('working-pc')
      parts.add('working-phone')
    } else if (/^tools\/.+\.(mjs|js|ps1)$/.test(file)) {
      const reached = pages.filter(([, files]) => files.has(file)).map(([part]) => part)
      if (!reached.length) return planFor([])
      for (const part of reached) parts.add(part)
    } else return planFor([])
  }
  return { groups: parts.size ? ['page'] : [], parts: [...parts] }
}

/** Where changes come together: main, and the branch of a version. */
const TOGETHER = /^(main|icacerescai\/shelfworn-\d{3})$/

/**
 * Whether a pull request leaves its checks for later, so that a change is not put to the same test three times: one on top of
 * another change has them when it comes into a version, and a version on top of the one before when its complete run is asked for.
 * @param {string} base @param {string} head
 */
export const waits = (base, head) => !TOGETHER.test(base) || (base !== 'main' && TOGETHER.test(head))

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { BASE = 'main', HEAD = '', GITHUB_OUTPUT } = process.env
  const changed = process.argv.includes('--all') ? [] : readFileSync(0, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean)
  const working = process.argv.includes('--working')
  const later = !working && changed.length > 0 && waits(BASE, HEAD)
  const { groups, parts } = working ? workingPlanFor(changed) : later ? { groups: [], parts: [] } : planFor(changed)
  console.log(`${changed.length ? `${changed.length} files changed` : 'Everything'}: ${groups.join(', ') || 'only what runs for every change'}`)
  if (parts.length) console.log(`Of the page: ${parts.join(', ')}`)
  if (working) console.log(`Left for the full run: ${Object.keys(PARTS).filter((part) => !parts.includes(part)).join(', ') || 'nothing'}`)
  if (later) console.log(`NOT the rest: ${TOGETHER.test(HEAD) ? `the complete run is asked for once, with: gh workflow run check.yml --ref ${HEAD}` : `it is checked when it comes into a version, and this goes on top of ${BASE}`}`)
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, [...GROUPS.map((group) => `${group}=${groups.includes(group)}\n`), `parts=${JSON.stringify(parts)}\n`].join(''))
}
