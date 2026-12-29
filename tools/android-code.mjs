// Whether a telephone can tell the Android app from the last one published: Android refuses a lower code, Updates.kt offers only
// a higher one, and it is written by hand. Asked only once package.json has another version than the one that is out.
//
//   GITHUB_REPOSITORY=owner/name GITHUB_TOKEN=… node tools/android-code.mjs
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

/** @typedef {{ version: string, code: number }} App */
const GRADLE = 'android/app/build.gradle'

/** @param {string} gradle what is in build.gradle */
export function codeIn(gradle) {
  const [, plain, own] = /^\s*versionCode(?:\s+(\d+)|\(\(findProperty\('trialCode'\) \?: (\d+)\) as int\))/m.exec(gradle) ?? []
  if (!plain && !own) throw new Error(`${GRADLE} has no versionCode that can be read`)
  return Number(plain ?? own)
}

/** @param {App} now @param {App} last */
export const goesOver = (now, last) => now.version === last.version || now.code > last.code

/** @param {string} path @param {string} accept */
async function ask(path, accept) {
  const { GITHUB_REPOSITORY = 'icacerescai/shelfworn', GITHUB_TOKEN, GITHUB_API_URL = 'https://api.github.com' } = process.env
  for (let tries = 0; ; tries++) {
    const answer = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
      headers: { accept, ...(GITHUB_TOKEN ? { authorization: `Bearer ${GITHUB_TOKEN}` } : {}) }
    }).catch(() => null)
    if (answer?.ok) return answer
    if (tries === 3) throw new Error(`GitHub answered ${answer?.status ?? 'nothing'} to ${path}`)
    await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** tries))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const here = (/** @type {string} */ file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')
  const now = { version: JSON.parse(await here('package.json')).version, code: codeIn(await here(GRADLE)) }
  // The latest release leaves drafts out: a version is not published while it is one.
  const { tag_name: tag } = /** @type {any} */ (await (await ask('releases/latest', 'application/vnd.github+json')).json())
  const last = { version: tag.replace(/^v/, ''), code: codeIn(await (await ask(`contents/${GRADLE}?ref=${encodeURIComponent(tag)}`, 'application/vnd.github.raw+json')).text()) }
  const say = `Android: ${now.version} has the code ${now.code}; ${last.version}, the last published, has ${last.code}`
  if (!goesOver(now, last)) {
    console.error(`${say}. A telephone would not see it as a newer one: put versionCode above ${last.code} in ${GRADLE}`)
    process.exit(1)
  }
  console.log(say)
}
