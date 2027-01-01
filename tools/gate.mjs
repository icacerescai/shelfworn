// Whether it can be given to everybody: the built program, used as a person does, against a limit for each thing.
// Each part stands alone and takes about a minute; `views` and `rest` say how it is with a card or without one.
//
//   node tools/gate.mjs open|views|rest --card fast|integrated
//   node tools/gate.mjs size --discs 2000 [--card fast|integrated]
//   node tools/gate.mjs stay [--rounds 60] [--card fast|integrated]
//
// --program another than dist/win-unpacked/Shelfworn.exe; --keep the folder of the made-up music (stages/gate);
// --hz 60 as on a screen of 60 pictures a second, whatever this PC's is (views and rest).
import { execFile, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { openProgram } from './app.mjs'
import { atPaceOf } from './browser.mjs'
import { waitForCard } from './card.mjs'
import { manyDiscs } from './many.mjs'

const { values, positionals: [part] } = parseArgs({ allowPositionals: true, options: { card: { type: 'string', default: 'integrated' }, discs: { type: 'string', default: '55' }, rounds: { type: 'string', default: '60' }, program: { type: 'string' }, hz: { type: 'string' }, keep: { type: 'string', default: 'stages/gate' } } })
const fast = values.card === 'fast'
const SCREEN = fast ? { width: 1280, height: 720, deviceScaleFactor: 3 } : { width: 1536, height: 864, deviceScaleFactor: 1.25 }

/**
 * What it has to keep to. Pictures: a screen shows 60 a second, and a wait of three of them is seen.
 * Memory, in MB: a laptop of 8 GB has some 3 to 4 free once Windows and a browser are open.
 * At rest: what a person sees as nothing in the Task Manager, so that a battery lasts as without it.
 */
const LIMITS = {
  mean: 57, late: 0.02, worst: 50,
  first: 3500, ready: 8000,
  memory: 900, shared: 500,
  still: { cpu: 3, card: 2 }, minimised: { cpu: 2, card: 0.5 }, music: { cpu: 12, card: 25 }, hidden: { cpu: 8, card: 1 },
  reading: 20, again: 5000, growth: 60
}

const wait = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms))
/** @type {string[]} */
const bad = []
/** @param {boolean} good @param {string} text */
const say = (good, text) => {
  console.log(`${good ? 'ok ' : 'BAD'} ${text}`)
  if (!good) bad.push(text)
}

/**
 * What the program and all its processes use for some seconds. `cpu`: per cent of one core; `card`: per cent of the
 * busiest part of the cards; `ram`: what the Task Manager shows; `own`: what they asked Windows for; `shared`: the PC's
 * memory lent to the processor's graphics; `card MB`: the memory of a card.
 * @param {number} pid @param {number} seconds
 * @returns {Promise<{ cpu: number, card: number, ram: number, own: number, shared: number, dedicated: number, parts: string }>}
 */
async function uses(pid, seconds) {
  const script = `$all = Get-CimInstance Win32_Process; $ids = @(${pid}); do { $n = $ids.Count; $ids = @($ids + @($all | ? { $ids -contains $_.ParentProcessId } | % ProcessId) | Select -Unique) } while ($ids.Count -gt $n)
    $cpu = { $s = 0; foreach ($p in Get-Process -Id $ids -ea 0) { $s += $p.TotalProcessorTime.TotalMilliseconds }; $s }
    $a = & $cpu; $t = [Diagnostics.Stopwatch]::StartNew()
    $engines = @{}; $looks = 0
    while ($t.Elapsed.TotalSeconds -lt ${seconds}) { $looks++; foreach ($c in (Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -ea 0).CounterSamples) { if ($c.InstanceName -match '^pid_([0-9]+)_.*(luid_.*)$' -and $ids -contains [int]$Matches[1]) { $engines[$Matches[2]] += $c.CookedValue } } }
    $b = & $cpu; $ms = $t.ElapsedMilliseconds
    $ws = Get-CimInstance Win32_PerfRawData_PerfProc_Process | ? { $ids -contains $_.IDProcess }
    $gpu = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory | ? { $_.Name -match '^pid_([0-9]+)_' -and $ids -contains [int]$Matches[1] }
    $kind = { param($id) $l = ($all | ? ProcessId -eq $id).CommandLine; if ($l -match '--type=([a-z-]+)') { $Matches[1] } else { 'main' } }
    @{ cpu = ($b - $a) / $ms * 100; card = [double]($engines.Values | Measure -Maximum).Maximum / [Math]::Max(1, $looks); ram = ($ws | Measure WorkingSetPrivate -Sum).Sum / 1MB; own = (Get-Process -Id $ids -ea 0 | Measure PrivateMemorySize64 -Sum).Sum / 1MB
       shared = [double]($gpu | Measure SharedUsage -Sum).Sum / 1MB; dedicated = [double]($gpu | Measure DedicatedUsage -Sum).Sum / 1MB
       parts = (@($ws | % { '{0} {1:0}' -f (& $kind $_.IDProcess), ($_.WorkingSetPrivate / 1MB) }) -join ', ') } | ConvertTo-Json -Compress`
  const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-Command', script], { windowsHide: true })
  return JSON.parse(stdout)
}

/** Minimises the program's window, or brings it back without taking the keyboard. @param {number} pid @param {boolean} away */
function minimise(pid, away) {
  const script = `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); public delegate bool F(IntPtr h, IntPtr l); [DllImport("user32.dll")] public static extern bool EnumWindows(F f, IntPtr l);'
    [void][W.U]::EnumWindows({ param($h, $l) $p = 0; [void][W.U]::GetWindowThreadProcessId($h, [ref]$p); if ($p -eq ${pid} -and [W.U]::IsWindowVisible($h)) { [void][W.U]::ShowWindowAsync($h, ${away ? 7 : 4}) }; $true }, [IntPtr]::Zero)`
  execFileSync('powershell', ['-NoProfile', '-Command', script], { windowsHide: true })
}

const root = resolve(values.keep)
await mkdir(root, { recursive: true })
/** Ten minutes that can be played, with their own disc. */
async function sounding() {
  const dir = join(root, 'heard', 'Nobody', '2001 - Heard')
  if (existsSync(join(dir, '01 Long.flac'))) return join(root, 'heard')
  await mkdir(dir, { recursive: true })
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.2:duration=600:sample_rate=44100', '-ac', '2', '-metadata', 'title=Long', '-metadata', 'artist=Nobody', '-metadata', 'album=Heard', join(dir, '01 Long.flac')], { windowsHide: true })
  return join(root, 'heard')
}

/** Opens the program with a collection. @param {number} n @param {boolean} [fresh] as if its folders had just been chosen */
async function open(n, fresh = false) {
  if (fast) await waitForCard()
  const data = join(root, `data-${n}`)
  const folders = [await manyDiscs(root, n, 12), await sounding()]
  if (fresh) await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  await mkdir(data, { recursive: true })
  if (!existsSync(join(data, 'settings.json'))) await writeFile(join(data, 'settings.json'), JSON.stringify({ folders, online: false, lookupConsent: 'answered' }))
  const it = await openProgram({ program: values.program, flags: fast ? [] : ['--force_low_power_gpu'], env: { SHELFWORN_DATA: data, LOCALAPPDATA: join(root, 'local') } })
  return {
    ...it, pid: Number(it.child.pid),
    /** Milliseconds since it was opened until something is so. @param {'shown' | 'ready'} what */
    async until(what) {
      await it.page.waitForFunction((what) => /** @type {any} */ (window).cds?.[what](), { timeout: 120000, polling: 30 }, what)
      return Math.round(performance.now() - it.began)
    },
    play: () => it.page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      return cds.player.play(cds.albums.find((/** @type {any} */ a) => a.title === 'Heard').id)
    })
  }
}
/** The first time of a data folder reads everything and plays the long signature: that is not what is measured. @param {number} n */
async function known(n) {
  if (existsSync(join(root, `data-${n}`, 'library.json'))) return
  const it = await open(n)
  await it.until('ready')
  await wait(1500)
  await it.close()
}

/** Puts the page on the screen that is asked for. @param {import('puppeteer-core').Page} page */
async function onScreen(page) {
  if (values.hz) {
    await page.waitForFunction(() => /** @type {any} */ (window).cds, { timeout: 60000, polling: 50 })
    await page.evaluate(atPaceOf, Number(values.hz))
  }
  await page.setViewport(SCREEN) // another size, so it looks again at how fast the screen is
}

/** Pictures of a scene. @param {import('puppeteer-core').Page} page @param {string} scene */
const pictures = (page, scene) => page.evaluate(async (scene) => {
  const { cds } = /** @type {any} */ (window)
  const pause = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms))
  const views = [...document.querySelectorAll('#views button')].map((b) => /** @type {HTMLElement} */ (b).dataset.view)
  const [what, view] = scene.split(' ')
  if (view) cds.show(view)
  await pause(900)
  /** @type {number[]} */
  const gaps = []
  let [last, go] = [0, true]
  const tick = (/** @type {number} */ t) => {
    if (last) gaps.push(t - last)
    last = t
    if (go) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  if (what === 'run') for (let i = 0; i < 18; i++) {
    cds.state.goal += 1
    cds.wake()
    await pause(90)
  }
  else if (what === 'views') for (let i = 0; i < 12; i++) {
    cds.show(views[(i * 5) % views.length])
    await pause(i % 3 ? 160 : 420)
  }
  else for (let i = 0; i < 2; i++) {
    cds.choose(Math.round(cds.state.goal) + i)
    await pause(650)
    cds.toggleLid()
    await pause(700)
    cds.leave()
    await pause(400)
  }
  go = false
  const sum = gaps.reduce((a, b) => a + b, 0)
  return { mean: (1000 * gaps.length) / sum, worst: Math.max(...gaps), late: gaps.filter((ms) => ms > 25).length / gaps.length, level: cds.quality.level(), drawn: [cds.stage.size.x, cds.stage.size.y].join('x') }
}, scene)

/** @param {Awaited<ReturnType<typeof uses>>} u @param {string} when */
function tellMemory(u, when) {
  say(u.ram <= LIMITS.memory && (fast || u.shared <= LIMITS.shared), `memory ${when}: ${u.ram.toFixed(0)} MB (${u.parts}); ${u.own.toFixed(0)} asked for; ${fast ? `${u.dedicated.toFixed(0)} MB of the card` : `${u.shared.toFixed(0)} MB lent to the graphics`}`)
}

/** @type {Record<string, () => Promise<void>>} */
const PARTS = {
  async open() {
    await known(Number(values.discs))
    /** @type {number[][]} */
    const times = []
    for (let i = 0; i < 3; i++) {
      const it = await open(Number(values.discs))
      times.push([await it.until('shown'), await it.until('ready')])
      if (!i) console.log(`    ${await it.page.evaluate(() => `${/** @type {any} */ (window).cds.stage.card}, ${/** @type {any} */ (window).cds.stage.modest ? 'light' : 'full'} drawing`)}`)
      await it.close()
    }
    const [first, ready] = [0, 1].map((k) => times.map((t) => t[k]).sort((a, b) => a - b)[1])
    say(first <= LIMITS.first && ready <= LIMITS.ready, `from opening it to the first discs ${first} ms, to all ready ${ready} ms (the middle of three: ${times.map((t) => t.join(' and ')).join('; ')})`)
  },

  async views() {
    await known(Number(values.discs))
    const it = await open(Number(values.discs))
    try {
      await onScreen(it.page)
      await it.until('ready')
      await it.play()
      await it.page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 20000 })
      await wait(9000) // the light drawing begins low, and goes up when it can
      const views = await it.page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))
      for (const scene of [...views.map((v) => `run ${v}`), 'views', 'open']) {
        const fits = (/** @type {Awaited<ReturnType<typeof pictures>>} */ r) => r.mean >= LIMITS.mean && r.late <= LIMITS.late && r.worst <= LIMITS.worst
        let r = await pictures(it.page, scene)
        // A wait can be any program's doing: what is ours comes back.
        const before = fits(r) ? null : r
        if (before) r = await pictures(it.page, scene)
        say(fits(r), `${scene.padEnd(11)} ${r.mean.toFixed(0)} pictures a second, ${(r.late * 100).toFixed(1)}% late, longest wait ${r.worst.toFixed(0)} ms, level ${r.level}, ${r.drawn}${before ? ` (the time before: ${before.mean.toFixed(0)}, ${(before.late * 100).toFixed(1)}%, ${before.worst.toFixed(0)} ms)` : ''}`)
      }
      tellMemory(await uses(it.pid, 1), 'after all of it, with music')
    } finally {
      await it.close()
    }
  },

  async rest() {
    await known(Number(values.discs))
    const it = await open(Number(values.discs))
    const look = async (/** @type {string} */ what, /** @type {{ cpu: number, card: number }} */ limit) => {
      const u = await uses(it.pid, 8)
      say(u.cpu <= limit.cpu && u.card <= limit.card, `${what}: ${u.cpu.toFixed(1)}% of one core, ${u.card.toFixed(1)}% of the graphics`)
      return u
    }
    try {
      await onScreen(it.page)
      await it.until('ready')
      await wait(6000)
      tellMemory(await look('nothing moves', LIMITS.still), 'just opened')
      minimise(it.pid, true)
      await wait(1500)
      say(await it.page.evaluate(() => document.hidden), 'minimised, the page knows it')
      await look('minimised', LIMITS.minimised)
      minimise(it.pid, false)
      await wait(800)
      await it.play()
      await wait(3000)
      await look('with music, and its disc turning', LIMITS.music)
      minimise(it.pid, true)
      await wait(1500)
      await look('with music, minimised', LIMITS.hidden)
    } finally {
      await it.close()
    }
  },

  async size() {
    const n = Number(values.discs)
    let it = await open(n, true)
    await it.page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 120000, polling: 50 })
    const seen = performance.now() - it.began
    const status = () => it.page.evaluate(async () => (await fetch('/api/library', { method: 'POST' })).json())
    while ((await status()).phase !== 'ready') await wait(50)
    const read = performance.now() - it.began
    await wait(1500)
    await it.close()
    it = await open(n)
    try {
      const again = await it.until('shown')
      await onScreen(it.page)
      await it.until('ready')
      await wait(4000)
      const albums = await it.page.evaluate(() => /** @type {any} */ (window).cds.albums.length)
      say(read <= LIMITS.reading * 1000 && again <= LIMITS.again, `${albums} discs: all read ${(read / 1000).toFixed(1)} s after opening it for the first time, the first seen at ${(seen / 1000).toFixed(1)}; the next time, first discs after ${again} ms`)
      const far = await it.page.evaluate(async () => {
        const { cds } = /** @type {any} */ (window)
        const key = (/** @type {string} */ k) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
        /** Until nothing is to come and all of it is seen. @param {() => void} act */
        const timed = async (act) => {
          /** @type {number[]} */
          const gaps = []
          let last = 0
          let go = true
          const tick = (/** @type {number} */ t) => {
            if (last) gaps.push(t - last)
            last = t
            if (go) requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
          const from = performance.now()
          act()
          await new Promise((done) => setTimeout(done, 200))
          while (Math.abs(cds.state.scroll - cds.state.goal) > 0.02 || !cds.ready()) {
            if (performance.now() - from > 20000) break
            await new Promise((done) => setTimeout(done, 20))
          }
          go = false
          return { ms: Math.round(performance.now() - from), worst: Math.round(Math.max(...gaps)) }
        }
        const out = [['to the last disc', await timed(() => key('End'))], ['back to the first', await timed(() => key('Home'))], ['to the next letter', await timed(() => key('PageDown'))]]
        for (let i = 0; i < 4 && cds.rows.by() !== 'year'; i++) key('s')
        await new Promise((done) => setTimeout(done, 1500))
        out.push([`by ${cds.rows.by()}, to the next group`, await timed(() => key('PageDown'))])
        return /** @type {[string, { ms: number, worst: number }][]} */ (out)
      })
      for (const [what, { ms, worst }] of far) say(ms < 4000 && worst <= 150, `${what}: there and sharp in ${ms} ms, longest wait ${worst} ms`)
      tellMemory(await uses(it.pid, 1), `with ${albums} discs`)
    } finally {
      await it.close()
    }
  },

  /** An hour of somebody's evening, without the pauses. */
  async stay() {
    await known(Number(values.discs))
    const it = await open(Number(values.discs))
    /** @type {Awaited<ReturnType<typeof uses>>[]} */
    const seen = []
    try {
      await onScreen(it.page)
      await it.until('ready')
      const rounds = Number(values.rounds)
      for (let k = 0; k <= rounds; k++) {
        await it.page.evaluate(async (k) => {
          const { cds } = /** @type {any} */ (window)
          const pause = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms))
          const views = [...document.querySelectorAll('#views button')].map((b) => /** @type {HTMLElement} */ (b).dataset.view)
          for (let i = 0; i < 5; i++) {
            cds.show(views[(k + i) % views.length])
            cds.state.goal += 7
            cds.wake()
            await pause(500)
            cds.choose(Math.round(cds.state.goal))
            await pause(600)
            cds.toggleLid()
            await pause(500)
            cds.leave()
            await pause(350)
          }
          await cds.player.play(cds.albums.find((/** @type {any} */ a) => a.title === 'Heard').id)
        }, k)
        if (k % Math.ceil(rounds / 12) === 0) {
          const u = await uses(it.pid, 0.1)
          seen.push(u)
          console.log(`    after ${(k + 1) * 5} openings: ${u.own.toFixed(0)} MB asked for, ${u.ram.toFixed(0)} in use (${u.parts}); ${(fast ? u.dedicated : u.shared).toFixed(0)} MB of the graphics`)
        }
      }
      // The first rounds fill what is kept on purpose: the covers last seen. What is in use says little: Windows takes it back when others need it.
      const middle = (/** @type {number[]} */ list) => [...list].sort((a, b) => a - b)[list.length >> 1]
      const third = Math.floor(seen.length / 3)
      for (const [name, of] of /** @type {[string, (u: typeof seen[number]) => number][]} */ ([['memory', (u) => u.own], ['the graphics’ memory', (u) => (fast ? u.dedicated : u.shared)]])) {
        const grown = middle(seen.slice(-third).map(of)) - middle(seen.slice(third, 2 * third).map(of))
        say(grown <= LIMITS.growth, `${name} grew ${grown.toFixed(0)} MB between the middle of the stay and its end`)
      }
    } finally {
      await it.close()
    }
  }
}

if (!PARTS[part]) throw new Error(`Which part? ${Object.keys(PARTS).join(', ')}`)
console.log(`== ${part}, ${fast ? 'the fast card at 4K' : 'the processor’s graphics at 1080p'}${values.hz ? `, ${values.hz} a second` : ''}`)
await PARTS[part]()
console.log(bad.length ? `NOT YET: ${bad.length}` : 'it can go')
process.exit(bad.length ? 1 : 0)
