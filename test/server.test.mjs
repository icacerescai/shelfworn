import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { request } from 'node:http'
import { connect } from 'node:net'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { brotliDecompressSync, crc32, deflateSync } from 'node:zlib'
import sharp from 'sharp'
import { createApp, fileFor, KEY, pick, rangeOf } from '../server/app.mjs'
import { askDj, djCall } from '../server/dj.mjs'
import { imageType } from '../server/images.mjs'
import { shrink } from '../server/shrink.mjs'

const TONE = fileURLToPath(new URL('tone.flac', import.meta.url))
const albums = ['a1 A', 'a2 A', 'a3 A', 'b1 B', 'c1 C', 'c2 C'].map((s) => ({ id: s.split(' ')[0], artist: s.split(' ')[1], title: s, year: null, tracks: 1, hasCover: true }))
/** @type {any[]} */
const asked = []
/** @type {number[]} */
const counts = []
const server = createApp(
  {
    tracks: (id) => (id === 'a1' ? [{ id: 't1', title: 'One', seconds: 1 }] : []),
    audio: async (id) => {
      if (id === 'cloud') return { path: '', size: 0, missing: 'cloud_only' }
      return id === 't1' ? { path: TONE, size: statSync(TONE).size, missing: null } : null
    },
    albums, cover: async (id) => (id === 'a1' ? { bytes: Buffer.from([0xff, 0xd8, 1]), type: 'image/jpeg' } : null)
  },
  { ask: async (call) => (asked.push(call), { status: 200, body: { data: {} } }), card: async () => 1234, onWindows: (n) => counts.push(n) }
)
let port = 0
before(() => new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
  port = /** @type {import('node:net').AddressInfo} */ (server.address()).port
  resolve(undefined)
})))
after(() => (server.close(), server.closeAllConnections()))

/** @param {string} path @param {{ method?: string, headers?: Record<string, string>, body?: string }} [options] @returns {Promise<any>} */
const get = (path, { method = 'GET', headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      /** @type {Buffer[]} */
      const parts = []
      res.on('data', (d) => parts.push(d))
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], range: res.headers['content-range'], tag: res.headers.etag, policy: res.headers['content-security-policy'], bytes: Buffer.concat(parts) }))
    })
    req.on('error', reject)
    req.end(body)
  })

test('few albums still show every artist', () => {
  assert.deepEqual(pick(albums, 3).map((a) => a.id), ['a1', 'b1', 'c1'])
  assert.deepEqual(pick(albums, 4).map((a) => a.id), ['a1', 'a2', 'b1', 'c1'])
  assert.equal(pick(albums, 99).length, 6)
})

test('a picture is known by its bytes', () => {
  assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff])), 'image/jpeg')
  assert.equal(imageType(Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')), 'image/png')
  assert.equal(imageType(Buffer.from('RIFF1234WEBP')), 'image/webp')
  // A drawing in words that says it is another thing where somebody could look.
  for (const not of ['<svg onload=x>', '<!--    WEBP--><svg/>', 'xPNG<svg/>', '\x89PNG\r\n', '\xff\xd8<svg/>', '']) assert.equal(imageType(Buffer.from(not, 'latin1')), null, not)
})

test('a small file with a picture of a million millions is not opened', async () => {
  // A PNG's head, with its size and its sum, and nothing after it.
  const huge = (/** @type {number} */ side) => {
    const head = Buffer.from([0, 0, 0, 13, ...Buffer.from('IHDR'), 0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0, 0, 0, 0, 0])
    head.writeUInt32BE(side, 8)
    head.writeUInt32BE(side, 12)
    head.writeUInt32BE(crc32(head.subarray(4, 21)), 21)
    const body = deflateSync(Buffer.alloc(1000))
    const data = Buffer.concat([Buffer.alloc(4), Buffer.from('IDAT'), body, Buffer.alloc(4)])
    data.writeUInt32BE(body.length, 0)
    data.writeUInt32BE(crc32(data.subarray(4, 8 + body.length)), 8 + body.length)
    return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), head, data, Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])])
  }
  await assert.rejects(shrink(huge(10000), 512), /pixel limit/)
  assert.ok((await shrink(await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#234' } }).png().toBuffer(), 512)).bytes.length > 0, 'a large scan is')
})

test('the page is told how much of the card is free', async () => {
  assert.deepEqual(JSON.parse(String((await get('/api/card')).bytes)), { free: 1234 })
})

test('the page can only play, pause and ask', () => {
  assert.deepEqual(djCall('now', {}), { tool: 'now_playing', args: {} })
  assert.deepEqual(djCall('play', { albumId: 'x1', volume: 3 }), { tool: 'play', args: { albumId: 'x1' } })
  assert.deepEqual(djCall('play', { albumId: 'x1', trackId: 't2' }), { tool: 'play', args: { albumId: 'x1', trackId: 't2' } })
  assert.deepEqual(djCall('volume', { level: 40 }), { tool: 'set_volume', args: { level: 40 } })
  assert.deepEqual(djCall('control', { action: 'pause' }), { tool: 'control', args: { action: 'pause' } })
  for (const [name, input] of /** @type {[string, any][]} */ ([['play', {}], ['play', { albumId: '../x' }], ['play', { albumId: 'x1', trackId: '../x' }], ['control', { action: 'stop' }], ['set_volume', { level: 100 }], ['volume', { level: 101 }], ['volume', { level: '5' }], ['constructor', {}]])) assert.equal(djCall(name, input), null)
})

test('a closed B-Side is an answer, not a crash', async () => {
  const out = await askDj({ tool: 'now_playing', args: {} }, async () => { throw new Error('refused') })
  assert.equal(out.status, 503)
})

test('files stay inside their folders', () => {
  assert.ok(fileFor('/'))
  assert.ok(fileFor('/src/main.js'))
  for (const path of ['/../package.json', '/src/../../x', ...(process.platform === 'win32' ? ['/src/..\\..\\x'] : []), '/vendor/three/../../package.json']) assert.equal(fileFor(path), null, path)
})

test('albums and covers', async () => {
  assert.equal(JSON.parse((await get('/api/albums?n=2')).bytes).length, 2)
  assert.equal(JSON.parse((await get('/api/albums?n=all')).bytes).length, 6)
  assert.equal((await get('/api/cover/a1')).type, 'image/jpeg')
  assert.equal((await get('/api/cover/zz')).status, 404)
})

test('a range is what is asked for, inside the file', () => {
  assert.deepEqual(rangeOf(undefined, 10), { from: 0, to: 9 })
  assert.deepEqual(rangeOf('bytes=2-4', 10), { from: 2, to: 4 })
  assert.deepEqual(rangeOf('bytes=7-99', 10), { from: 7, to: 9 })
  assert.deepEqual(rangeOf('bytes=-3', 10), { from: 7, to: 9 })
  for (const bad of ['bytes=10-', 'bytes=5-2', 'bytes=-', 'lines=1-2', 'bytes=1-2,4-5']) assert.equal(rangeOf(bad, 10), null, bad)
})

test('a track is served by parts, and only a track of the collection', async () => {
  const file = readFileSync(TONE)
  const part = await get('/api/audio/t1', { headers: { range: 'bytes=10-19' } })
  assert.equal(part.status, 206)
  assert.equal(part.range, `bytes 10-19/${file.length}`)
  assert.deepEqual(part.bytes, file.subarray(10, 20))
  assert.equal((await get('/api/audio/t1')).bytes.length, file.length)
  assert.equal((await get('/api/audio/t1', { headers: { range: 'bytes=99999999-' } })).status, 416)
  for (const id of ['nope', '..%2F..%2Fpackage.json', 'C:%5Cx.flac']) assert.equal((await get(`/api/audio/${id}`)).status, 404, id)
  const cloud = await get('/api/audio/cloud')
  assert.equal(cloud.status, 409)
  assert.match(JSON.parse(cloud.bytes).error, /cloud_only/)
  assert.equal((await get('/api/audio/t1', { method: 'DELETE' })).status, 405)
})

test('other sites and other names are turned away', async () => {
  const body = JSON.stringify({ albumId: 'a1' })
  assert.equal((await get('/api/albums', { headers: { host: 'evil.example:80' } })).status, 403)
  assert.equal((await get('/api/dj/play', { method: 'POST', headers: { origin: 'https://evil.example' }, body })).status, 403)
  assert.equal(asked.length, 0)
  assert.equal((await get('/api/dj/play', { method: 'POST', headers: { origin: `http://127.0.0.1:${port}` }, body })).status, 200)
  assert.deepEqual(asked, [{ tool: 'play', args: { albumId: 'a1' } }])
})

test('what a page of another site asks for is refused, also where it brings no origin', async () => {
  const from = (/** @type {string} */ site, mode = 'no-cors') => ({ 'sec-fetch-site': site, 'sec-fetch-mode': mode })
  for (const site of ['cross-site', 'same-site']) {
    for (const path of ['/api/albums', '/api/card', '/api/cover/a1', '/api/audio/t1', '/api/alive', '/src/main.js']) assert.equal((await get(path, { headers: from(site) })).status, 403, `${path} ${site}`)
    assert.equal((await get('/api/albums', { headers: from(site, 'navigate') })).status, 403)
    assert.equal((await get('/', { headers: from(site, 'navigate') })).status, 200, 'a link somewhere else opens the page')
  }
  for (const site of ['same-origin', 'none']) assert.equal((await get('/api/albums', { headers: from(site) })).status, 200)
})

test('with a key, nothing is for who does not show it, whatever else they say', async () => {
  const key = 'k'.repeat(43)
  await withServer([nothing, { key, library: /** @type {any} */ ({ status: () => ({}) }) }], async () => {
    const page = { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' }
    /** @type {Record<string, string>[]} */
    const wrong = [{}, { [KEY]: '' }, { [KEY]: 'k' }, { [KEY]: 'j'.repeat(43) }]
    for (const path of ['/', '/src/main.js', '/api/albums', '/api/config', '/api/card']) {
      for (const shown of wrong) assert.equal((await get(path, { headers: { ...page, ...shown } })).status, 403, path)
    }
    assert.equal((await get('/api/library', { method: 'POST', headers: page })).status, 403)
    assert.equal((await get('/', { headers: { [KEY]: key } })).status, 200)
    assert.equal((await get('/api/library', { method: 'POST', headers: { ...page, [KEY]: key } })).status, 200)
  })
})

test('the server knows when its last window closes', async () => {
  const req = request({ host: '127.0.0.1', port, path: '/api/alive' })
  await new Promise((resolve) => req.on('response', (res) => res.once('data', resolve)).end())
  assert.deepEqual(counts, [1])
  req.destroy()
  while (counts.length < 2) await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(counts, [1, 0])
})

test('outside it answers to one name, over HTTPS, and only to look and listen', async () => {
  const name = 'the-pc.example.ts.net'
  /** @type {number[]} */
  const sides = []
  const away = createApp(
    { albums, tracks: () => [], audio: async () => ({ path: TONE, size: statSync(TONE).size, missing: null }), cover: async (id) => (id === 'a1' ? { bytes: Buffer.from('whole'), type: 'image/jpeg' } : null) },
    { output: 'aimp', outside: name, ask: async (call) => (asked.push(call), { status: 200, body: {} }), card: async () => 1234, onWindows: (n) => counts.push(n), shrink: async (bytes, side) => (sides.push(side), { bytes: Buffer.from(`small ${bytes}`), type: 'image/webp' }) }
  )
  await new Promise((resolve) => away.listen(0, '127.0.0.1', () => resolve(undefined)))
  const was = port
  port = /** @type {import('node:net').AddressInfo} */ (away.address()).port
  const [orders, windows] = [asked.length, counts.length]
  const from = { host: name }
  try {
    assert.equal((await get('/', { headers: from })).status, 200)
    assert.equal((await get('/', { headers: { ...from, origin: `https://${name}` } })).status, 200)
    for (const headers of [{ host: 'other.example.ts.net' }, { host: `${name}.evil.test` }, { host: `${name}:8443` }, { host: `x${name}` }, { ...from, origin: `http://${name}` }, { ...from, origin: 'https://evil.test' }, { ...from, origin: `http://127.0.0.1:${port}` }]) {
      assert.equal((await get('/', { headers })).status, 403, JSON.stringify(headers))
    }
    for (const path of ['/api/card', '/api/alive', '/api/dj/now', '/api/%64j/now', '/api/dj/control', '/api/library', '/api/library/find', '/api/library/folders']) {
      for (const method of ['GET', 'POST']) assert.equal((await get(path, { method, headers: from, body: method === 'POST' ? '{}' : undefined })).status, 403, path)
    }
    assert.deepEqual([asked.length, counts.length], [orders, windows], 'nothing was asked of AIMP and no window was counted')
    assert.deepEqual(JSON.parse((await get('/api/config', { headers: from })).bytes), { output: 'direct', away: true, library: false, comics: false, lyrics: false })
    assert.equal((await get('/api/config')).status, 403, 'this PC has its own port')
    for (let i = 0; i < 2; i++) assert.equal(String((await get('/api/cover/a1?size=512', { headers: from })).bytes), 'small whole')
    assert.deepEqual(sides, [512], 'made small once')
    assert.equal((await get('/api/cover/a1?size=513', { headers: from })).status, 400)
    assert.equal((await get('/api/cover/b1?size=512', { headers: from })).status, 404)
    const page = { ...from, 'accept-encoding': 'gzip, br' }
    assert.ok((await get('/src/main.js', { headers: page })).bytes.length < 0.4 * (await get('/src/main.js', { headers: from })).bytes.length)
    assert.deepEqual(JSON.parse(String(brotliDecompressSync((await get('/api/albums', { headers: page })).bytes))), albums)
  } finally {
    port = was
    away.close()
    away.closeAllConnections()
  }
})

test('nothing runs in the page but its own files, nor in what it starts', async () => {
  const page = await get('/')
  const rules = new Map(String(page.policy).split(';').map((rule) => rule.trim().split(/\s+/)).map(([what, ...from]) => [what, from]))
  assert.deepEqual(rules.get('default-src'), ["'none'"])
  // What is written in the page itself is let in by what it says, word for word.
  const own = [...String(page.bytes).matchAll(/<script(?![^>]*\ssrc=)[^>]*>([^]*?)<\/script>/g)].map(([, text]) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`)
  assert.deepEqual(rules.get('script-src'), ["'self'", "'wasm-unsafe-eval'", ...own])
  // How the signature's drawing is placed is written on it. That runs nothing; 'wasm-unsafe-eval' allows WebAssembly only, never JS eval.
  assert.ok(!/unsafe|https?:|\*/.test(String(page.policy).replace("style-src-attr 'unsafe-inline'", '').replace(" 'wasm-unsafe-eval'", '')), page.policy)
  for (const what of ['base-uri', 'form-action', 'frame-ancestors']) assert.deepEqual(rules.get(what), ["'none'"], what)
  for (const worker of ['/src/painter.js', '/src/players/feeder.js']) assert.equal((await get(worker)).policy, page.policy, worker)
})

test('a page the browser kept from before this policy is sent again, with it', async () => {
  const { size, mtimeMs } = statSync(new URL('../public/index.html', import.meta.url))
  const again = await get('/', { headers: { 'if-none-match': `"/_${size}_${Math.round(mtimeMs)}"` } })
  assert.equal(again.status, 200)
  assert.ok(again.policy)
})

test('a file that has not changed is not sent again', async () => {
  const first = await get('/src/main.js')
  assert.equal((await get('/src/main.js', { headers: { 'if-none-match': first.tag } })).status, 304)
  assert.equal((await get('/src/main.js', { headers: { 'if-none-match': '"old"' } })).status, 200)
})

test('unless it is asked for, no name is let in from outside', async () => {
  assert.equal((await get('/', { headers: { host: 'the-pc.example.ts.net' } })).status, 403)
  // Written by hand: node's own client fills in a name that is left empty.
  for (const line of ['Host: ', 'Host: undefined', `Host: evil.test\r\nHost: 127.0.0.1:${port}`]) {
    const said = await new Promise((resolve) => {
      const to = connect(port, '127.0.0.1', () => to.write(`GET / HTTP/1.1\r\n${line}\r\nConnection: close\r\n\r\n`))
      to.once('data', (d) => (to.destroy(), resolve(String(d).slice(0, 12))))
    })
    assert.equal(said, 'HTTP/1.1 403', line)
  }
})

/** Another server for a while, asked at its own port. @param {Parameters<typeof createApp>} how @param {() => Promise<void>} then */
async function withServer(how, then) {
  const other = createApp(...how)
  await new Promise((resolve) => other.listen(0, '127.0.0.1', () => resolve(undefined)))
  const was = port
  port = /** @type {import('node:net').AddressInfo} */ (other.address()).port
  try {
    await then()
  } finally {
    port = was
    other.close()
    other.closeAllConnections()
  }
}
const nothing = { albums, tracks: () => [], audio: async () => null, cover: async () => null }

test('who comes from outside does not become this PC by saying so', async () => {
  /** @type {any[]} */
  const done = []
  const library = /** @type {any} */ ({ status: () => ({ folders: ['secret'] }), find: async () => done.push('find'), refresh: async () => done.push('refresh'), setFolders: async () => done.push('folders'), setOnline: async () => done.push('online') })
  await withServer([nothing, { outside: 'the-pc.example.ts.net', library, ask: async (call) => (done.push(call), { status: 200, body: {} }) }], async () => {
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, 'localhost:47800', 'the-pc.example.ts.net']) {
      for (const path of ['/api/library', '/api/library/folders', '/api/library/refresh', '/api/dj/play', '/api/card', '/api/something-new']) {
        for (const method of ['GET', 'POST']) assert.equal((await get(path, { method, headers: { host }, body: method === 'POST' ? '{}' : undefined })).status, 403, `${method} ${path} as ${host}`)
      }
    }
    assert.deepEqual(done, [])
    assert.equal((await get('/api/albums', { headers: { host: 'the-pc.example.ts.net' } })).status, 200)
  })
})

test('the folders and AIMP are only for the page this very server sent', async () => {
  /** @type {any[]} */
  const done = []
  const library = /** @type {any} */ ({ status: () => ({ folders: ['secret'] }), find: async () => (done.push('find'), []), refresh: async () => done.push('refresh'), setFolders: async () => done.push('folders'), setOnline: async () => done.push('online') })
  await withServer([nothing, { library, ask: async (call) => (done.push(call.tool), { status: 200, body: {} }) }], async () => {
    const here = `127.0.0.1:${port}`
    const ask = async (/** @type {Record<string, string>} */ headers) => {
      const all = []
      for (const path of ['/api/library', '/api/library/find', '/api/library/folders', '/api/library/refresh', '/api/library/online', '/api/dj/now', '/api/%64j/now']) {
        for (const method of ['GET', 'POST']) all.push(await get(path, { method, headers, body: method === 'POST' ? '{}' : undefined }))
      }
      return all
    }
    // What `tailscale serve` adds to all it brings, and nobody who comes through it can take away.
    const brought = { 'x-forwarded-host': 'localhost:47800', 'x-forwarded-proto': 'https', 'x-forwarded-for': '100.64.0.7' }
    for (const headers of /** @type {Record<string, string>[]} */ ([
      { host: here }, { host: `localhost:${port}` }, // nothing says it is the page
      { host: 'localhost:47800' }, { host: 'localhost:47800', origin: 'http://localhost:47800' }, { host: '127.0.0.1:1', origin: 'http://127.0.0.1:1' }, // another port's name
      { host: here, origin: 'null' }, { host: here, origin: `http://localhost:${port}` }, { host: here, origin: `https://${here}` },
      { host: here, origin: `http://${here}`, ...brought }, { host: `localhost:${port}`, origin: `http://localhost:${port}`, ...brought },
      { host: here, origin: `http://${here}`, forwarded: 'for=100.64.0.7' }
    ])) for (const said of await ask(headers)) assert.equal(said.status, 403, JSON.stringify(headers))
    assert.deepEqual(done, [])
    assert.equal((await get('/', { headers: { host: here, ...brought } })).status, 403, 'nor is the rest for who was brought here')
    assert.equal((await get('/', { headers: { host: 'localhost:47800' } })).status, 403)

    for (const host of [here, `localhost:${port}`]) {
      const said = await get('/api/library', { method: 'POST', headers: { host, origin: `http://${host}` } })
      assert.deepEqual([said.status, JSON.parse(said.bytes)], [200, { folders: ['secret'] }])
      assert.equal((await get('/api/library/find', { method: 'POST', headers: { host, origin: `http://${host}` } })).status, 200)
    }
    assert.deepEqual(done, ['find', 'find'])
  })
})

test('few covers are read at once, however many are asked for, and all of them come', async () => {
  let [now, most] = [0, 0]
  const cover = async () => {
    most = Math.max(most, ++now)
    await new Promise((resolve) => setTimeout(resolve, 5))
    now--
    return { bytes: Buffer.from([0xff, 0xd8, 1]), type: 'image/jpeg' }
  }
  await withServer([{ ...nothing, cover }, {}], async () => {
    const all = await Promise.all(Array.from({ length: 60 }, (_, i) => get(`/api/cover/a${i}`)))
    assert.ok(all.every((r) => r.status === 200))
    assert.ok(most <= 4, `${most} at once`)
  })
})

test('who leaves before a cover is read does not make room for one more', async () => {
  let [now, most, started] = [0, 0, 0]
  /** @type {(() => void)[]} */
  const reads = []
  const cover = async () => {
    started++
    most = Math.max(most, ++now)
    await new Promise((resolve) => reads.push(() => resolve(undefined)))
    now--
    return { bytes: Buffer.from([0xff, 0xd8, 1]), type: 'image/jpeg' }
  }
  const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
  await withServer([{ ...nothing, cover }, {}], async () => {
    for (let i = 0; i < 5; i++) {
      const gone = Array.from({ length: 4 }, (_, k) => request({ host: '127.0.0.1', port, path: `/api/cover/a${i}${k}` }).on('error', () => {}))
      for (const one of gone) one.end()
      await wait(40)
      for (const one of gone) one.destroy()
      await wait(20)
    }
    assert.equal(most, 4, `${most} read at once`)
    // Once those end, the next one is served: no place was lost.
    const last = get('/api/cover/last')
    for (let i = 0; i < 100 && started < 5; i++) {
      for (const end of reads.splice(0)) end()
      await wait(5)
    }
    for (const end of reads.splice(0)) end()
    const all = setInterval(() => { for (const end of reads.splice(0)) end() }, 5)
    assert.equal((await last).status, 200)
    clearInterval(all)
  })
})

test('the small covers kept take no more memory than they may', async () => {
  let made = 0
  const how = { outside: 'the-pc.example.ts.net', shrink: async () => (made++, { bytes: Buffer.alloc(1 << 20), type: 'image/webp' }) }
  await withServer([{ ...nothing, cover: async () => ({ bytes: Buffer.from('whole'), type: 'image/jpeg' }) }, how], async () => {
    const ask = (/** @type {number} */ i) => get(`/api/cover/a${i}?size=512`, { headers: { host: 'the-pc.example.ts.net' } })
    for (let i = 0; i < 100; i++) await ask(i)
    await ask(99)
    assert.equal(made, 100, 'the last ones are still there')
    await ask(0)
    assert.equal(made, 101, 'the first ones made room')
  })
})

test('malformed headers, percent-encoding and JSON primitives return 400 or 403, never 500', async () => {
  const key = 'k'.repeat(43)
  const library = /** @type {any} */ ({ status: () => ({}), setOnline: async () => {}, setFolders: async () => {} })
  await withServer([nothing, { key, library }], async () => {
    const auth = { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin', [KEY]: key }
    assert.equal((await get('/api/albums', { headers: { [KEY]: 'é'.repeat(43) } })).status, 403)
    assert.equal((await get('/%ZZ', { headers: { [KEY]: key } })).status, 400)
    for (const primitive of ['null', 'false', '0', '"text"', '[]']) {
      assert.equal((await get('/api/library/online', { method: 'POST', headers: auth, body: primitive })).status, 400, primitive)
    }
  })
})
