// The page of the Android app in a hidden browser, as on a telephone, with a made-up Android half: the same bridge,
// over a made-up collection, and a player that only counts the time.
import { cp, mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'
import { buildPage, version } from '../android/web/build.mjs'
import { CHROME, FAST_CARD, ofTheMachine, onlyHere, waitFromOutside, wasThere, withoutPads } from './browser.mjs'
import { flacFile, wordsFile } from './made.mjs'

export const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
export const FOLDER = '/Internal storage/Music'
/** Where its comics are, when it has them. */
export const COMICS = '/Internal storage/Books'
/** And a third one, when its books are apart. */
export const NOVELS = '/Internal storage/Novels'

/** What Chrome itself writes when its sound fails. It has come with no device in use, and this telephone's music does not go through the page. */
const SOUND_FAILED = 'The AudioContext encountered an error from the audio device or the WebAudio renderer.'

/** @param {{ gpu?: boolean | 'integrated', discs?: number, scale?: number, more?: string[], given?: string, cover?: number, reading?: number, internet?: number, comics?: string, books?: string, songs?: string, beside?: string, profile?: string, names?: (i: number) => string[] }} [how] `comics`, `books`: folders of this PC that the telephone has too; `songs`: one that is its music, instead of a made-up one; `beside`: one whose contents are put beside the discs, inside the music's folder; `profile`: a browser's from before, kept; `internet`: milliseconds that each lookup takes to answer that nothing is known, instead of having no connection; `reading`: milliseconds that each answer about the files takes, as Android's do; `cover`: how many pixels wide its covers are, instead of as they were drawn; `given`: a page already made, instead of this one's; `names`: each disc's artist and title; `scale`: the screen's pixels for each of the page's */
export async function openPhone({ gpu = false, discs = 40, scale = gpu ? 2.75 : 1, more = [], given, cover = 0, reading = 0, internet = 0, comics, books, songs, beside, profile: before, names = (/** @type {number} */ i) => [`Artist ${i % 17}`, `Album ${i}`] } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-android-'))
  const [web, music, profile] = ['web', 'Music', 'profile'].map((name) => (name === 'profile' && before) || (name === 'Music' && songs) || join(root, name))
  if (songs) discs = 0

  // --- A collection ------------------------------------------------------------------------------------------
  const drawn = fileURLToPath(new URL('../web/discs/covers/', import.meta.url))
  const covers = await readdir(drawn)
  /** @type {Buffer[]} */
  const large = cover ? await Promise.all(covers.map((name) => sharp(join(drawn, name)).resize(cover, cover).jpeg({ quality: 90 }).toBuffer())) : []
  if (beside) await cp(beside, music, { recursive: true })
  await Promise.all([given ? cp(given, web, { recursive: true }) : buildPage(web), ...Array.from({ length: discs }, async (_, i) => {
    const dir = join(music, `Artist ${String(i % 17).padStart(2, '0')}`, `${1970 + (i % 50)} - Album ${i}`)
    await mkdir(dir, { recursive: true })
    if (cover) await writeFile(join(dir, 'cover.jpg'), large[i % large.length])
    else await cp(join(drawn, covers[i % covers.length]), join(dir, 'cover.webp'))
    await writeFile(join(dir, '01.lrc'), wordsFile(true))
    await writeFile(join(dir, '02.lrc'), wordsFile(false))
    for (let n = 1; n <= 9; n++) await writeFile(join(dir, `0${n}.flac`), flacFile({ artist: names(i)[0], album: names(i)[1], title: `Song ${n}`, number: n, year: 1970 + (i % 50) }, { seconds: 180 }))
  })])

  // --- The Android half, made up -----------------------------------------------------------------------------
  /** @type {Record<string, string>} */
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' }
  /** What the page asked of the internet. @type {string[]} */
  const lookups = []
  /** How many bytes of each file were read, by where the page has it. @type {Map<string, number>} */
  const reads = new Map()
  const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://here')
    const send = (/** @type {number} */ status, /** @type {string | Uint8Array} */ body, type = 'application/json', more = {}) => void res.writeHead(status, { 'content-type': type, ...more }).end(body)
    const path = searchParams.get('path') ?? ''
    const [, dir, folder] = /** @type {[string, string, string][]} */ ([['', music, FOLDER], ...(comics ? [['', comics, COMICS]] : []), ...(books ? [['', books, NOVELS]] : [])]).find(([, , at]) => path === at || path.startsWith(`${at}/`)) ?? []
    const inside = Boolean(folder)
    const file = folder ? join(String(dir), path.slice(folder.length)) : music
    const says = async (/** @type {string} */ at) => {
      const s = await stat(at)
      return s.isDirectory() ? { dir: true, size: 0, mtime: 0 } : { dir: false, size: s.size, mtime: Math.round(s.mtimeMs) }
    }
    try {
      if (pathname === '/native/ask') {
        const url = searchParams.get('url') ?? ''
        lookups.push(url)
        if (internet) {
          await new Promise((resolve) => setTimeout(resolve, internet))
          return send(200, url.includes('lrclib') ? '[]' : '{"releases":[],"count":0}', 'application/json', { 'x-status': '200' })
        }
        return send(503, '{"error":"away"}')
      }
      if (pathname.startsWith('/native/')) {
        if (!inside || path.includes('..')) return send(403, '{"error":"closed"}')
        if (reading) await new Promise((resolve) => setTimeout(resolve, reading))
        if (pathname === '/native/list') return send(200, JSON.stringify({ entries: await Promise.all((await readdir(file)).map(async (name) => ({ name, ...await says(join(file, name)) }))) }))
        if (pathname === '/native/stat') return send(200, JSON.stringify(await says(file)))
        if ((comics && path.startsWith(`${COMICS}/`)) || /\.(?:cb[rz7]|epub|pdf)$/i.test(path)) await phone.files
        const handle = await open(file)
        try {
          const { size } = await handle.stat()
          const from = Number(searchParams.get('from'))
          const bytes = Buffer.alloc(Math.max(0, Math.min(Number(searchParams.get('length')), size - from)))
          // As in MusicFiles.read, a short read is not the end of a song. Never
          // send the unused part of the buffer as if it belonged to the header.
          let done = 0
          while (done < bytes.length) {
            const { bytesRead } = await handle.read(bytes, done, bytes.length - done, from + done)
            if (!bytesRead) break
            done += bytesRead
          }
          reads.set(path, (reads.get(path) ?? 0) + done)
          return send(200, bytes.subarray(0, done), 'application/octet-stream', { 'x-size': size })
        } finally {
          await handle.close()
        }
      }
      if (pathname === '/favicon.ico') return send(204, '', 'image/x-icon')
      const own = join(web, pathname === '/' ? 'index.html' : pathname)
      if (!own.startsWith(web + sep)) return send(403, '')
      send(200, await readFile(own), TYPES[extname(own)] ?? 'application/octet-stream')
    } catch {
      send(404, '{"error":"gone"}')
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())

  /** @typedef {import('../android/web/bridge.js').Song} Song */
  const phone = {
    /** The way out of the numbers of its use, with what was sent through it; null is an app that has none, as today's. @type {{ country: string, sent: unknown[][], stopped: number } | null} */
    usage: null,
    /** Every order, in turn. @type {string[]} */
    heard: [],
    /** Whether the next page is there because Android ended the last one. */
    returned: false,
    full: false,
    /** What makes it vibrate, and each time it was asked to. @type {'strength' | 'length' | null} */
    motor: 'strength',
    felt: /** @type {{ ms: number, strength?: number }[]} */ ([]),
    backVibrates: true,
    still: false,
    /** What the page last asked of the screen. */
    awake: { reading: false, disc: false },
    /** While set, an order to play is done only once it says so: the real one gets the songs ready first, and what comes meanwhile finds what was there before. @type {Promise<unknown> | null} */
    ready: null,
    /** While set, what is asked of the comics' files is only given once it is done: a slow telephone, or a large file. @type {Promise<unknown> | null} */
    files: null,
    /** Milliseconds until the page is told of what changed: the real one answers an order first. */
    late: 0,
    /** The sound is on its way: what Android says between taking an order and being heard. */
    loading: false,
    /** An order to play is taken and then comes to nothing: its song cannot be read, or Android does not let it sound. @type {'unreadable' | 'refused' | null} */
    fails: null,
    /** How long the person takes to choose a folder in Android's window, in ms. */
    choosing: 0,
    kept: /** @type {string[]} */ ([]), picker: true, picks: FOLDER, opened: /** @type {string[]} */ ([]), artwork: '', volume: 0.5,
    albumId: /** @type {string | null} */ (null), songs: /** @type {Song[]} */ ([]), index: 0, playing: false, at: 0, since: 0,
    /** The disc: whether it can be reached, whether it is held, and the seconds each movement of the hand was. */
    reached: false, held: false, tape: 100, turns: /** @type {number[]} */ ([]),
    place: () => phone.held ? phone.at : phone.at + (phone.playing ? (performance.now() - phone.since) / 1000 : 0),
    now: () => ({ playing: phone.playing, loading: phone.loading, albumId: phone.songs[phone.index]?.albumId ?? phone.albumId, trackId: phone.songs[phone.index]?.id ?? null, at: phone.place(), of: phone.songs[phone.index]?.seconds ?? 0 }),
    /** @param {Partial<{ index: number, playing: boolean, loading: boolean, at: number }>} to @param {boolean} [answers] whether it answers an order first, as Android does with a press */
    move(to, answers = false) {
      Object.assign(phone, { at: phone.place(), ...to, since: performance.now() })
      const says = { event: 'now', ...phone.now() }
      if (phone.late || answers) setTimeout(() => void tellPage(says), phone.late)
      else void tellPage(says)
    }
  }
  /** @param {any} how @returns {unknown} */
  function obey(how) {
    phone.heard.push(how.do)
    if (how.do === 'hello') return { version, android: '15 (API 35)', formats: ['FLAC', 'MP3', 'AAC', 'Vorbis', 'Opus', 'WAV'], now: phone.now(), volume: phone.volume, full: phone.full, motor: phone.motor, returned: phone.returned, stillAvailable: true, stillOn: phone.still }
    if (how.do === 'still') { phone.still = how.on; return { on: phone.still } }
    if (how.do === 'usage' && phone.usage) {
      if (how.what === 'hello') return { country: phone.usage.country, fell: false }
      if (how.what === 'stop') phone.usage.stopped++
      else phone.usage.sent.push(how.notices)
      return how.what === 'send' ? { how: 'sent' } : {}
    }
    if (how.do === 'full') phone.full = how.on
    if (how.do === 'vibrate') phone.felt.push({ ms: how.ms, ...(how.strength ? { strength: how.strength } : {}) })
    if (how.do === 'backVibrates') phone.backVibrates = how.on
    if (how.do === 'awake') phone.awake = { reading: how.reading, disc: how.disc }
    if (how.do === 'choose') return new Promise((resolve) => setTimeout(resolve, phone.choosing, phone.picker ? { path: phone.picks } : { path: null, picker: false }))
    if (how.do === 'keep') phone.kept = how.paths
    if (how.do === 'play') {
      const start = () => {
        const { fails } = phone
        Object.assign(phone, { albumId: how.album.id, songs: how.tracks, playing: false })
        phone.move({ index: how.index, at: how.at, playing: !how.paused && !fails, loading: !how.paused && Boolean(fails) })
        if (fails) setTimeout(() => {
          phone.move({ loading: false })
          if (fails === 'unreadable') void tellPage({ event: 'trouble', what: 'failed', trackId: how.tracks[how.index].id })
        }, 150)
        return {}
      }
      return phone.ready ? phone.ready.then(start) : start()
    }
    // A new order around the song that sounds, which goes on.
    if (how.do === 'line' && phone.songs[phone.index]?.id === how.tracks[how.index]?.id) Object.assign(phone, { songs: how.tracks, index: how.index })
    if (how.do === 'artwork') phone.artwork = how.jpeg
    if (how.do === 'pause') phone.move({ playing: false, loading: false }, true)
    if (how.do === 'resume') phone.move({ playing: true, loading: false }, true)
    if (how.do === 'skip') phone.move({ index: Math.max(0, Math.min(phone.songs.length - 1, phone.index + how.by)), at: 0 })
    if (how.do === 'seek') phone.move({ at: how.at })
    if (how.do === 'ready') phone.reached = how.on
    // Without the glide of the real one: let go, the music is at once as before.
    if (how.do === 'grab') Object.assign(phone, { at: phone.place(), held: true, turns: [] })
    if (how.do === 'turn' && phone.held) {
      phone.turns.push(how.by)
      phone.at += how.by
      phone.tape += how.by
      if (phone.at < 0 && phone.index > 0) phone.at += phone.songs[--phone.index].seconds
      else if (phone.at > phone.songs[phone.index].seconds) phone.at -= phone.songs[phone.index++].seconds
    }
    if (how.do === 'release') Object.assign(phone, { held: false, since: performance.now() })
    if (['grab', 'turn', 'release'].includes(how.do)) void tellPage({ event: 'scratch', trackId: phone.songs[phone.index].id, at: phone.at, tape: phone.held ? phone.tape : null, rate: phone.held ? 0 : 1, held: phone.held, on: phone.held })
    if (how.do === 'volume') phone.volume = how.level
    if (how.do === 'open') phone.opened.push(how.url)
    return {}
  }

  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, userDataDir: profile,
    defaultViewport: { width: 393, height: 851, deviceScaleFactor: scale, isMobile: true, hasTouch: true },
    // Muted, it still plays to the device of the machine, and when a runner's failed the page was blamed for it. This one plays
    // to none, at the same pace.
    args: [...more, onlyHere(), '--lang=en-US', '--mute-audio', '--disable-audio-output', '--autoplay-policy=no-user-gesture-required', ...(gpu ? FAST_CARD.map((a) => (gpu === 'integrated' ? a.replace('high_performance', 'low_power') : a)) : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'])]
  })
  const page = await browser.newPage()
  waitFromOutside(page)
  await withoutPads(page)
  await wasThere(page)
  /** @type {string[]} */
  const wrong = []
  page.on('pageerror', (e) => wrong.push(e instanceof Error ? e.stack ?? String(e) : String(e)))
  page.on('console', (m) => {
    if (m.type() !== 'error' || ofTheMachine(m.text())) return
    if (m.text() === SOUND_FAILED) console.log(`let pass, as it is of the browser's sound and not of the page: ${m.text()}`)
    else wrong.push(m.text())
  })
  await page.exposeFunction('orderOfThePage', async (/** @type {string} */ text) => {
    const how = JSON.parse(text)
    // As a trial one, it does not update from inside.
    await tellPage(how.do === 'update' ? { id: how.id, error: 'bad' } : { id: how.id, ok: await obey(how) })
  })
  await page.evaluateOnNewDocument(() => {
    sessionStorage.setItem('signed', '1')
    const w = /** @type {any} */ (window)
    w.android = { postMessage: (/** @type {string} */ text) => void w.orderOfThePage(text), onmessage: null }
  })
  const tellPage = (/** @type {unknown} */ what) => page.evaluate((text) => /** @type {any} */ (window).android?.onmessage?.({ data: text }), JSON.stringify(what)).catch(() => {})

  const close = async () => {
    await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 4000))])
    browser.process()?.kill()
    server.close()
    server.closeAllConnections()
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
  return { page, phone, port, lookups, reads, wrong, tellPage, close, pid: Number(browser.process()?.pid) }
}
