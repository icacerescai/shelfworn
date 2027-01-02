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

const ENGINE = ['working-pc', 'working-phone', 'working-menu-pc', 'working-menu-phone']
const MENUS = ['working-menu-pc', 'working-menu-phone']
const LOOK = ['working-look-pc', 'working-look-phone', 'working-framing-pc', 'working-framing-phone']
const CONTROLS = [...MENUS, 'working-settings-pc', 'working-settings-phone', 'working-bar-pc', 'working-bar-phone']

/**
 * The areas of the page and of the site: their files, and the short cases that look at them (tools/page-checks.mjs). A new file of the page
 * has to be put in one: until then it runs everything, and its test fails.
 * @type {[string, RegExp, string[]][]}
 */
export const AREAS = [
  ['search', /^src\/(search|search-panel)\.js$/, ['working-search']],
  ['keys and controller', /^src\/(controller-input|feedback|keys)\.js$/, [...MENUS, 'working-keys']],
  ['controls', /^src\/(bar|bars|clear|hud|menu|parts|settings|settings-list|standing|strip|tutorial|waits)\.js$/, CONTROLS],
  ['reading', /^src\/(book-cover|book-open|comics-folders|reading-side|reopen)\.js$|^src\/(reader|volume)\/[^/]+\.(js|css)$/, [...ENGINE, 'working-reading', 'working-reader']],
  ['sound', /^src\/(browse-sounds|dj-feel|effects|loudness|lyrics|scratch|touches|vibration|tracklist)\.js$|^src\/(players|sounds)\/[^/]+\.(js|d\.ts)$/, [...MENUS, 'working-sound']],
  ['shuffle', /^src\/shuffle\.js$/, [...MENUS, 'working-shuffle']],
  ['shelf', /^src\/(discs|frame|gestures|layers|media|order|places|pull|rows|serpent|slide|spring|stir|touch-gestures|tray|turning|zoom)\.js$|^src\/views\/[^/]+\.js$/, [...ENGINE, 'working-framing-pc', 'working-framing-phone', 'working-shelf']],
  ['the Shelf', /^src\/(footing|front-name|shelf-line|shelf-rows|title-painter|titles)\.js$/, [...ENGINE, 'working-framing-pc', 'working-framing-phone', 'working-shelf']],
  ['appearance', /^src\/(art|backdrop|beams|bevels|case-display|glass|inks|lettering|painter|painters|room-lights|shaders|skin|theme|video|wall|worn)\.js$/, LOOK],
  ['start', /^src\/(glimpses|meanwhile|signature|signature-painter|signature-play|stages|start|waking)\.js$/, ['working-start']],
  ['library and saved state', /^src\/(forget|kept|library|links|notices|report|resume|updates|uses|verses)\.js$/, ['working-library', 'working-search']],
  ['usage', /^src\/(usage|usage-here|usage-list)\.js$/, ['working-usage']],
  ['words', /^src\/words\.js$/, [...LOOK, ...CONTROLS, 'working-search']],
  ['shared engine', /^src\/(main|stage|comics|layouts|quality)\.js$/, ENGINE],
  ['page and styles', /^public\/(index\.html|style\.css|theme-start\.js|icon\.svg|turn\.svg)$/, [...ENGINE, ...LOOK, ...CONTROLS, 'working-site']],
  ['type and shapes', /^public\/(font|models|backdrops)\/[^/]+$/, [...LOOK, 'working-site']],
  ['signature art', /^public\/brand\/[^/]+$/, ['working-start', 'working-site']],
  ['paper sound', /^public\/paper\/[^/]+$/, ['working-reader']],
  ['Android page', /^android\/web\/(android\.css|bridge\.d\.ts|build\.mjs|calls\.js|fetch\.js|gestures\.js|globals\.d\.ts|hello\.js|library\.js|main\.js|native\.js|once\.js|player\.js|quality\.js|remote\.js|scratch\.js|shell\.js|store\.js|updates\.js|usage\.js|words\.js)$|^android\/web\/node\/[^/]+\.js$/, ['working-android', 'working-phone', 'working-menu-phone']],
  ['site page', /^web\/app\/(beat\.css|choice\.js|discord\.js|drawings\.js|entrance\.js|first-view\.js|foot\.css|frame\.js|loudness\.js|main\.js|measure\.js|opening\.js|own\.js|pages\.js|plain\.js|site\.css|straight\.js|strip\.js|watch\.js|words\.js)$|^web\/app\/engine\/[^/]+\.js$/, ['working-site']],
  ['own shelf on the site', /^web\/mine\//, ['working-mine']],
  ['rest of the site', /^web\/(?!app\/|mine\/|discs\/)/, ['working-site']]
]

/**
 * A change being prepared for the version. A file of an area runs its short cases, a check that changed runs by itself, and
 * a helper of the checks runs the engine's set. Anything else is as in any request. A file of the page that no area has,
 * and a change to the workflow, run everything.
 * @param {string[]} changed @returns {Plan}
 */
export function workingPlanFor(changed) {
  if (!changed.length || changed.includes('.github/workflows/check.yml')) return planFor([])
  /** @type {Set<string>} */
  const parts = new Set()
  /** @type {Set<Group>} */
  const groups = new Set()
  const rest = []
  for (const file of changed) {
    const area = AREAS.find(([, files]) => files.test(file))
    if (area) for (const part of area[2]) parts.add(part)
    else if (/^(src|public|android\/web|web\/app)\//.test(file)) return planFor([])
    else if (/^tools\/.+\.(mjs|js|ps1)$/.test(file)) {
      const own = Object.entries(PARTS).flatMap(([part, commands]) => commands.flatMap((command, i) => (command.split(' ')[1] === file ? [`one-${part}-${i}`] : [])))
      const reached = planFor([file])
      for (const part of own.length ? own : reached.parts.length ? ENGINE : []) parts.add(part)
      // The site's job is too long to wait for: its short case stands in for it.
      for (const group of reached.groups) if (group === 'site') parts.add('working-site')
      else if (group !== 'page') groups.add(group)
    } else rest.push(file)
  }
  if (rest.length) {
    const plan = planFor(rest)
    for (const part of plan.parts) parts.add(part)
    for (const group of plan.groups) groups.add(group)
  }
  if (parts.size) groups.add('page')
  return { groups: GROUPS.filter((group) => groups.has(group)), parts: [...parts] }
}

/** The branch of a version, by its three digits: icacerescai/shelfworn-054 is that of 0.5.4. */
const BRANCH = String.raw`icacerescai/shelfworn-(\d)(\d)(\d)`

/** The version a branch is that of, or nothing. Requests into it run the short cases of what they touch, and each merge into it runs everything. @param {string} branch */
const versionOf = (branch) => new RegExp(`^${BRANCH}$`).exec(branch)?.slice(1).join('.') ?? ''

/** Where changes come together: main, and the branch of a version. */
export const TOGETHER = new RegExp(`^(main|${BRANCH})$`)

/**
 * Whether a pull request leaves its checks for later, so that a change is not put to the same test three times: one on top of
 * another change has them when it comes into a version, and a version on top of the one before when its complete run is asked for.
 * @param {string} base @param {string} head
 */
export const waits = (base, head) => !TOGETHER.test(base) || (base !== 'main' && TOGETHER.test(head))

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { BASE = 'main', HEAD = '', GITHUB_OUTPUT, GITHUB_REF_NAME = '', GITHUB_REF_TYPE } = process.env
  const changed = process.argv.includes('--all') ? [] : readFileSync(0, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean)
  const working = changed.length > 0 && versionOf(BASE) !== ''
  const later = !working && changed.length > 0 && waits(BASE, HEAD)
  const { groups, parts } = working ? workingPlanFor(changed) : later ? { groups: [], parts: [] } : planFor(changed)
  console.log(`${changed.length ? `${changed.length} files changed` : 'Everything'}: ${groups.join(', ') || 'only what runs for every change'}`)
  if (parts.length) console.log(`Of the page: ${parts.join(', ')}`)
  if (working) console.log(`Left for the run after the merge: ${[...Object.keys(PARTS), ...GROUPS].filter((it) => it !== 'page' && !parts.includes(it) && !groups.some((group) => group === it)).join(', ') || 'nothing'}`)
  if (later) console.log(`NOT the rest: ${TOGETHER.test(HEAD) ? `the complete run is asked for once, with: gh workflow run check.yml --ref ${HEAD}` : `it is checked when it comes into a version, and this goes on top of ${BASE}`}`)
  // The version of the branch this is run on, which the trials say.
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, [...GROUPS.map((group) => `${group}=${groups.includes(group)}\n`), `parts=${JSON.stringify(parts)}\n`, `version=${GITHUB_REF_TYPE === 'branch' ? versionOf(GITHUB_REF_NAME) : ''}\n`].join(''))
}
