// Whether main already ran every check on this very commit and all of them passed, which spares a tag from running them
// again. A run of main still under way is waited for. Anything it cannot be sure of is a no, and installer.yml then runs
// them itself.
//
//   GITHUB_REF_TYPE=tag GITHUB_REPOSITORY=owner/name GITHUB_SHA=… GITHUB_TOKEN=… node tools/checked-on-main.mjs
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** @typedef {{ id: number, head_sha: string, head_branch: string, event: string, status: string, conclusion: string | null, run_number: number, html_url: string }} Run */
/** @typedef {{ name: string, conclusion: string | null }} Job */

/**
 * The last run that a push to main made of this commit. A pull request's does not count: it runs only what its files can break.
 * @param {Run[]} runs @param {string} sha
 */
export const onMain = (runs, sha) =>
  runs.filter((r) => r.head_sha === sha && r.head_branch === 'main' && r.event === 'push').sort((a, b) => b.run_number - a.run_number)[0]

/** What no push to main runs: what is only started by hand on a telephone, and the trial of a pull request. GitHub lists them as skipped. */
export const NOT_ON_MAIN = new Set(['android / folder', 'android / folder-11', 'android / qa', 'trial-gate', 'trial-windows', 'trial-android'])

/**
 * Every job of it passed, none left out but those that never run there, down to the last two: the one that answers for all and the one after it.
 * @param {Run} run @param {Job[]} jobs @param {number} total how many GitHub says there are
 */
export const passed = (run, jobs, total) =>
  run.status === 'completed' && run.conclusion === 'success' && jobs.length === total &&
  jobs.every((job) => job.conclusion === 'success' || (job.conclusion === 'skipped' && NOT_ON_MAIN.has(job.name))) && ['all', 'apk'].every((name) => jobs.some((job) => job.name === name))

/** @returns {Promise<[boolean, string]>} */
async function ask() {
  const { GITHUB_REF_TYPE, GITHUB_REPOSITORY, GITHUB_SHA = '', GITHUB_TOKEN, GITHUB_API_URL = 'https://api.github.com' } = process.env
  if (GITHUB_REF_TYPE !== 'tag') return [false, 'only a tag takes the result of main']
  const get = async (/** @type {string} */ path) => {
    const answer = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/${path}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${GITHUB_TOKEN}` }
    })
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status} to ${path}`)
    return /** @type {any} */ (await answer.json())
  }
  for (const end = Date.now() + 20 * 60_000; ; await new Promise((resolve) => setTimeout(resolve, 30_000))) {
    const run = onMain((await get(`workflows/check.yml/runs?head_sha=${GITHUB_SHA}&branch=main&event=push&per_page=100`)).workflow_runs, GITHUB_SHA)
    if (!run) return [false, `main has no run of ${GITHUB_SHA}`]
    if (run.status === 'completed') {
      const { jobs, total_count } = await get(`runs/${run.id}/jobs?filter=latest&per_page=100`)
      return passed(run, jobs, total_count) ? [true, `all of it passed on main: ${run.html_url}`] : [false, `the run of main did not pass whole: ${run.html_url}`]
    }
    if (Date.now() > end) return [false, `the run of main has not ended: ${run.html_url}`]
    console.log(`waiting for ${run.html_url}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [reuse, why] = await ask().catch((error) => /** @type {[boolean, string]} */ ([false, String(error)]))
  const line = `${reuse ? 'Not running the checks again' : 'Running the checks here'}: ${why}`
  console.log(line)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `reuse=${reuse}\n`)
}
