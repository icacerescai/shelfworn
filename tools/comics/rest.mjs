// A shelf where nothing moves draws nothing, also when what was left behind had not come yet: comics or books are shown, and
// before their covers are there the person goes to the music, or takes a disc out in front of them. The covers come then, and
// after them the shelf has to rest. It counts pictures, so how fast the machine is does not matter.
//
//   node tools/comics/rest.mjs [pc|phone] [1-4]     the last: only one of what is done
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { SHOW_CHOSEN } from '../made-phone.mjs'
import { zipOf } from '../reader/zip.mjs'
import { openApp, wait } from './app.mjs'
import { makeComics } from './made.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-rest-'))
await cp(await makeComics(), root, { recursive: true })
const cover = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#486' } }).jpeg().toBuffer()
const entry = (/** @type {string} */ name, /** @type {string} */ body) => /** @type {[string, Buffer]} */ ([name, Buffer.from(body)])
for (let i = 1; i <= 8; i++) await writeFile(join(root, `Book ${i}.epub`), zipOf([
  entry('mimetype', 'application/epub+zip'),
  entry('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),
  entry('book.opf', `<package><metadata><title>Book ${i}</title></metadata><manifest><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>`),
  ['cover.jpg', cover],
  entry('one.xhtml', '<html><body><p>Written for this.</p></body></html>')
]))
/** @type {string[]} */
const bad = []
try {
  for (const where of process.argv[2] ? [process.argv[2]] : ['pc', 'phone']) {
    for (const [name, to, then] of /** @type {const} */ ([
      ['comics, and back to the music', 'comics', 'music'],
      ['books, and back to the music', 'books', 'music'],
      ['everything, and a disc taken out', 'all', 'disc'],
      ['comics, and on to the books', 'comics', 'books']
    ]).filter((_, i) => !process.argv[3] || i === Number(process.argv[3]) - 1)) {
      const app = await openApp({ phone: where === 'phone', discs: 8, folders: [root] })
      const { page } = app
      const until = (/** @type {string} */ what) => page.waitForFunction(`(() => { const { cds } = window; return ${what} })()`, { timeout: 12000, polling: 50 })
      try {
        if (where === 'pc') await page.reload()
        // No cover comes until it is let through, whoever asks for it.
        await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 60000 })
        await page.evaluate(() => {
          const w = /** @type {any} */ (window)
          const give = Worker.prototype.postMessage
          w.asked = 0
          /** @type {(() => void)[]} */
          let held = []
          let open = false
          w.letThrough = () => {
            open = true
            for (const go of held) go()
            held = []
          }
          Worker.prototype.postMessage = function (/** @type {any[]} */ ...what) {
            const go = () => give.apply(this, /** @type {any} */ (what))
            if (open || !what[0]?.cover || !what[0].data) return go()
            w.asked++
            held.push(go)
          }
          w.pictures = 0
          const { stage, tutorial } = w.cds
          const { draw } = stage
          stage.draw = (/** @type {any[]} */ ...a) => {
            w.pictures++
            draw(...a)
          }
          tutorial?.skip()
          w.cds.freeze(false)
        })
        if (where === 'phone') {
          await page.evaluate(() => { /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]')).click() })
          await page.waitForSelector('#comics .choose:enabled')
          await page.click('#comics .choose')
          await page.waitForSelector(SHOW_CHOSEN)
          await page.click(SHOW_CHOSEN)
        }
        // GitHub's machines can take long to list a folder: of 200 times, 198 were under 6 s and two took 20 and 24.
        await page.waitForFunction(() => /** @type {any} */ (window).cds.comics?.items.length > 20, { timeout: 60000, polling: 50 }).catch(async (error) => {
          const got = await page.evaluate(() => JSON.stringify({ volumes: /** @type {any} */ (window).cds.comics?.items.length ?? null, says: document.querySelector('#comics .says')?.textContent, open: [...document.querySelectorAll('dialog[open]')].map((d) => d.id) }))
          throw new Error(`${where}: ${name}: its volumes did not come: ${got}`, { cause: error })
        })
        await page.evaluate((to) => /** @type {any} */ (window).cds.showCollection(to), to)
        await until(`cds.collection === '${to}' && cds.comics.state().coming > 0 && window.asked > 0`)
        if (then === 'disc') {
          await until('cds.placed().some((p) => !p.book)')
          await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(cds.slots()[cds.placed().findIndex((/** @type {any} */ p) => !p.book)]) })
          await until('cds.state.chosen && !cds.state.then')
        } else {
          await page.evaluate((then) => /** @type {any} */ (window).cds.showCollection(then), then)
          await until(`cds.collection === '${then}'`)
        }
        await page.evaluate(() => /** @type {any} */ (window).letThrough())
        // Here each picture takes the processor a while: what matters is that they end.
        let still = 0
        const end = performance.now() + 9000
        for (let was = -1; still < 3 && performance.now() < end;) {
          await wait(400)
          const now = Number(await page.evaluate(() => /** @type {any} */ (window).pictures))
          still = now === was ? still + 1 : 0
          was = now
        }
        const left = await page.evaluate(() => { const { coming, objects } = /** @type {any} */ (window).cds.comics.state(); return { coming, objects } })
        const good = still === 3 && (then !== 'music' || left.coming === 0)
        if (!good) bad.push(`${where}: ${name}`)
        console.log(`${good ? '  ok ' : 'BAD  '}${where}: ${name}: ${still === 3 ? 'it rests' : 'it never stops drawing'}, ${left.coming} covers on their way or waiting, ${left.objects} volumes made`)
        assert.deepEqual(app.wrong, [])
      } finally { await app.close() }
    }
  }
} finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) }
assert.deepEqual(bad, [], 'the shelf goes on drawing with nothing moving')
process.exit()
