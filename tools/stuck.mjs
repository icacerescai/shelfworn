// What a page was doing when it stopped answering, asked by Chrome's protocol from outside: a check that only says it waited
// for too long says nothing of why. It changes nothing of what is checked: it looks, writes it down, and the check fails by itself.
import { execFile } from 'node:child_process'
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import { freemem } from 'node:os'
import { join } from 'node:path'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** What it answers, or `late` when it does not in that time. @template T @param {Promise<T>} asked @param {number} ms @returns {Promise<T | 'late' | { error: string }>} */
const within = (asked, ms) => Promise.race([asked.catch((error) => ({ error: String(error) })), wait(ms).then(() => /** @type {const} */ ('late'))])

/** Megabytes that each process of the browser has for itself, by its number. Only Windows is asked. @param {number} pid the browser's @returns {Promise<Record<string, number>>} */
const memoryOf = (pid) => new Promise((resolve) => {
  if (process.platform !== 'win32') return resolve({})
  const script = `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid} or ProcessId=${pid}" | % { "$($_.ProcessId) $([int]($_.PageFileUsage/1024))" }`
  execFile('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 20000 }, (_, out) => resolve(Object.fromEntries(String(out).trim().split(/\r?\n/).map((l) => l.split(' ')).map(([id, mb]) => [id, Number(mb)]))))
})

/** The busiest threads of each process and what they wait for. Only Windows is asked. @param {number[]} ids @returns {Promise<string[]>} */
const threadsOf = (ids) => new Promise((resolve) => {
  if (process.platform !== 'win32' || !ids.length) return resolve([])
  const script = `foreach ($p in Get-Process -Id ${ids.join(',')}) { $p.Threads | sort { $_.TotalProcessorTime } -Descending | select -First 6 | % { "$($p.Id) thread $($_.Id) $([math]::Round($_.TotalProcessorTime.TotalSeconds,2)) s $($_.ThreadState) $($_.WaitReason)" } }`
  execFile('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 20000 }, (_, out) => resolve(String(out).trim().split(/\r?\n/)))
})

/**
 * @param {import('puppeteer-core').Page} page
 * @param {{ pid: number, name: string, after?: number, debug?: boolean, state?: () => unknown }} how `name`: of the file it is written in, in shots/; `after`: milliseconds that a step may take before it is looked at; `debug`: with the debugger on, which tells the stack but changes how the page runs, and so may hide what is looked for; without it, only whether it is a script that holds the page; `state`: run in the page, if it answers
 */
export async function watchStuck(page, { pid, name, after = 20000, debug = true, state = () => null }) {
  // Both from the start: once the page is stuck it is too late to ask for them.
  const spy = await page.createCDPSession()
  const whole = await page.browser().target().createCDPSession()
  if (debug) await spy.send('Debugger.enable')
  /** @type {string[]} */
  const happened = []
  const since = performance.now()
  let [step, began] = ['begins', since]
  const note = (/** @type {string} */ what) => void (happened.push(`${((performance.now() - since) / 1000).toFixed(1)} s ${what}`), happened.length > 40 && happened.shift())
  /** A page whose process is gone does not answer either, and looks as if it were stuck. @type {string | null} */
  let crashed = null
  whole.on('Target.targetCrashed', ({ status, errorCode }) => {
    crashed ??= `${status}, code ${errorCode} (0x${(errorCode >>> 0).toString(16)}), at "${step}", ${Math.round(performance.now() - began)} ms after it began, at ${page.url()}`
    note(`the page's process is gone: ${crashed}`)
    void looks('the page crashed')
  })
  await whole.send('Target.setDiscoverTargets', { discover: true })
  page.on('framenavigated', (frame) => frame === page.mainFrame() && note(`at ${frame.url()}`))
  page.on('console', (m) => note(`console ${m.type()}: ${m.text().slice(0, 200)}`))
  /** @type {((stack: string[]) => void) | null} */
  let stopped = null
  spy.on('Debugger.paused', ({ callFrames }) => {
    stopped?.(callFrames.map((f) => `${f.functionName || '(no name)'} ${f.url.replace(/^.*?\/\/[^/]*/, '')}:${f.location.lineNumber + 1}:${(f.location.columnNumber ?? 0) + 1}`))
    void spy.send('Debugger.resume').catch(() => {})
  })
  /** The seconds of processor of each process, by what it is. @returns {Promise<{ type: string, id: number, cpuTime: number }[]>} */
  const processes = async () => {
    const is = await within(whole.send('SystemInfo.getProcessInfo'), 5000)
    return is === 'late' || 'error' in is ? [] : is.processInfo
  }
  /** @type {Promise<void> | null} */
  let looking = null
  /** @type {NodeJS.Timeout | undefined} */
  let timer

  async function look(/** @type {string} */ why) {
    const at = { why, step, forMs: Math.round(performance.now() - began), time: new Date().toISOString(), freeMB: Math.round(freemem() / 1e6) }
    const before = await processes()
    const answers = await within(page.evaluate(() => performance.now()), 3000)
    const says = typeof answers === 'number' ? await within(page.evaluate(state), 5000) : null
    /** Where it is, more than once: a loop goes on in the same place. @type {(string[] | 'late')[]} */
    const stacks = []
    // A page that rests stops only when something next runs; one inside the browser's own code, as waiting for the card, not at all.
    for (let i = 0; debug && i < 3; i++) {
      const stack = new Promise((/** @type {(s: string[]) => void} */ done) => { stopped = done })
      void spy.send('Debugger.pause').catch(() => {})
      stacks.push(/** @type {string[] | 'late'} */ (await within(stack, 3000)))
      await wait(300)
    }
    stopped = null
    // One that was asked for and did not come must not stop it later.
    if (debug) void spy.send('Debugger.resume').catch(() => {})
    const [later, memory] = await Promise.all([processes(), memoryOf(pid)])
    const all = before.map((p) => {
      const now = later.find((l) => l.id === p.id)
      return { type: p.type, id: p.id, alive: Boolean(now), worked: now ? Number((now.cpuTime - p.cpuTime).toFixed(2)) : null, mb: memory[p.id] ?? null }
    })
    // What each thread waits for, and then the script is ended: if the page answers after that, it was a script that held it.
    const threads = typeof answers === 'number' ? null : await threadsOf(all.filter((p) => /renderer|gpu/i.test(p.type)).map((p) => p.id))
    /** @type {unknown} */
    let ended = null
    if (typeof answers !== 'number' && !crashed) {
      await within(spy.send('Runtime.terminateExecution'), 3000)
      ended = typeof (await within(page.evaluate(() => performance.now()), 5000)) === 'number' ? 'a script held it: it answers once that is ended' : 'it does not answer either once its script is ended'
    }
    const told = { ...at, crashed, answers: typeof answers === 'number', state: says, stacks, processes: all, threads, ended, happened }
    await mkdir('shots', { recursive: true })
    const file = `shots/stuck-${name}-${Date.now()}.json`
    if (crashed) await keepDump(file.replace('.json', '.dmp'))
    await writeFile(file, JSON.stringify(told, null, 2))
    console.log(`stuck at "${step}" for ${at.forMs} ms: ${file}\n${JSON.stringify(told, null, 1)}`)
  }
  /** What Chrome wrote of the process that died is in the profile, which goes with the browser. @param {string} to */
  async function keepDump(to) {
    const profile = page.browser().process()?.spawnargs.find((a) => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
    if (!profile) return
    const at = join(profile, 'Crashpad', 'reports')
    for (let i = 0; i < 20; i++) {
      const dump = (await readdir(at).catch(() => /** @type {string[]} */ ([]))).find((f) => f.endsWith('.dmp'))
      if (dump) return void await copyFile(join(at, dump), to).catch((error) => note(`its dump could not be kept: ${error}`))
      await wait(250)
    }
  }
  const looks = (/** @type {string} */ why) => (looking ??= look(why).catch((error) => console.log('it could not be looked at:', String(error))))
  return {
    /** What is done from here on. @param {string} what */
    step(what) {
      ;[step, began] = [what, performance.now()]
      note(what)
      clearTimeout(timer)
      timer = setTimeout(() => void looks('it takes too long'), after)
    },
    /** The check has failed: looks now, if it did not before. @param {unknown} error */
    async failed(error) {
      clearTimeout(timer)
      await looks(String(error).slice(0, 300))
    },
    /** Nothing more is waited for. What was being looked at is finished first. */
    async end() {
      clearTimeout(timer)
      await looking
    }
  }
}
