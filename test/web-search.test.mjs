import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import sharp from 'sharp'
import { FIND } from '../web/find/says.js'
import { SAYS } from '../web/app/words.js'
import { serve } from '../web/tools/serve.mjs'

const { links } = JSON.parse(await readFile(new URL('../web/data/support.json', import.meta.url), 'utf8'))

const SAID = {
  '/': { heading: 'Music player, comic and manga reader and EPUB reader, on a 3D shelf', title: 'Music player, comic reader and EPUB reader', brand: 'Shelfworn: music player, comic and manga reader, EPUB reader', says: 'Free on Windows and Android, and in your browser on Mac, Linux, iPhone and iPad. Your music, comics and books on a 3D shelf.', tagline: 'Your collection, back on the shelf' },
  '/es/': { heading: 'Reproductor de música, lector de cómics y manga y lector de EPUB, en un estante 3D', title: 'Reproductor de música, lector de cómics y EPUB', brand: 'Shelfworn: reproductor de música, lector de cómics, manga y EPUB', says: 'Gratis en Windows y Android, y en el navegador en Mac, Linux, iPhone y iPad. Tu música, cómics y libros en un estante 3D.', tagline: 'Tu colección, de vuelta en el estante' },
  '/ja/': { heading: '3D の棚で使う音楽プレーヤー、マンガとコミックのビューアー、EPUB リーダー', title: '音楽プレーヤー、マンガ ビューアー、EPUB リーダー', brand: 'Shelfworn: 音楽プレーヤー、マンガとコミックのビューアー、EPUB リーダー', says: 'Windows と Android ではアプリで、Mac、Linux、iPhone、iPad ではブラウザーで、無料で使えます。手元にある音楽、マンガ、本が 3D の棚に並びます。', tagline: 'コレクションを、もう一度棚に' }
}

test('built search pages expose localized content, metadata and crawlable links', async () => {
  execFileSync(process.execPath, ['web/build.mjs'], { cwd: new URL('..', import.meta.url) })
  const server = serve()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)))
  try {
    const address = /** @type {import('node:net').AddressInfo} */ (server.address())
    const origin = `http://127.0.0.1:${address.port}`
    const robots = await (await fetch(`${origin}/robots.txt`)).text()
    assert.match(robots, /Sitemap: https:\/\/shelfworn\.dev\/sitemap\.xml/)
    const sitemap = await fetch(`${origin}/sitemap.xml`)
    assert.equal(sitemap.status, 200)
    assert.match(sitemap.headers.get('content-type') ?? '', /application\/xml/)
    const xml = await sitemap.text()
    const proof = 'google7450c9bd884d9220.html'
    const given = await fetch(`${origin}/${proof}`)
    assert.equal(given.status, 200)
    assert.deepEqual(Buffer.from(await given.arrayBuffer()), Buffer.from(`google-site-verification: ${proof}`), "Google's proof goes as Google gave it, to the byte")
    assert.equal((await fetch(`${origin}/es/${proof}`)).status, 404)
    assert.ok(!xml.includes(proof))
    const cards = new Map()
    for (const path of /** @type {const} */ (['/', '/es/', '/ja/'])) {
      const told = SAID[path]
      const url = `https://shelfworn.dev${path}`
      assert.ok(xml.includes(`<loc>${url}</loc>`))
      const response = await fetch(`${origin}${path}`)
      assert.equal(response.status, 200)
      const html = await response.text()
      assert.ok(!html.includes(proof))
      assert.ok(html.includes(`<link rel="canonical" href="${url}" />`))
      for (const lang of ['en', 'es', 'ja', 'x-default']) assert.ok(html.includes(`hreflang="${lang}"`))
      assert.match(html, /<noscript><main class="no-script">\s*<p>[^<]+<\/p>/)
      assert.equal(html.split(SAYS[/** @type {'en' | 'es' | 'ja'} */ (path.slice(1, 3) || 'en')].elsewhere).length, 2, 'where there is no app, said once without JavaScript')
      assert.deepEqual([...html.matchAll(/<h1[^>]*>([^<]*)/g)].map(([, says]) => says), [told.heading], 'one main heading, and it says what this is')
      assert.ok(html.includes(`<title>${told.title} | Shelfworn</title>`))
      for (const card of ['property="og:title"', 'name="twitter:title"']) assert.ok(html.includes(`<meta ${card} content="${told.brand}" />`), card)
      assert.match(html, /<meta property="og:image" content="https:\/\/shelfworn\.dev\/static\/share(\.ja)?\.[A-Z0-9]{8}\.jpg"/)
      assert.match(html, /<meta name="twitter:card" content="summary_large_image"/)
      const structured = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(html)?.[1] ?? '')
      for (const meta of ['name="description"', 'property="og:description"', 'name="twitter:description"']) assert.ok(html.includes(`<meta ${meta} content="${told.says}" />`), meta)
      assert.equal(structured.description, told.says)
      assert.equal(structured['@type'], 'SoftwareApplication')
      assert.equal(structured.name, 'Shelfworn')
      assert.equal(structured.operatingSystem, 'Windows 10, Windows 11, Android 8 or newer')
      assert.equal(structured.offers.price, '0')
      assert.equal(structured.url, url)
      assert.equal(structured.sameAs, 'https://github.com/icacerescai/shelfworn')
      assert.deepEqual(structured.downloadUrl, [links.windows, links.portable, links.android])
      const image = /property="og:image" content="https:\/\/shelfworn\.dev([^"]+)"/.exec(html)?.[1]
      assert.ok(image)
      cards.set(path, image)
      assert.ok((await readFile(new URL(`../web/dist${image}`, import.meta.url))).length > 0)
      assert.ok(html.includes(told.tagline))
      assert.ok(html.includes('<a id="discord" class="web-round brand" href="/discord/"'))
    }
    assert.equal(cards.get('/'), cards.get('/es/'))
    assert.notEqual(cards.get('/'), cards.get('/ja/'), 'the card of the Japanese page has its own words')
    // The pages for who looks for one thing: each in two languages that know of each other, and the download page leads to them.
    const front = await (await fetch(`${origin}/`)).text()
    for (const page of FIND) for (const lang of /** @type {const} */ (['en', 'es'])) {
      const { at, title, description, heading, lead } = page[lang]
      const url = `https://shelfworn.dev${at}`
      assert.ok(`${title} | Shelfworn`.length <= 64 && description.length <= 160, `${at}: a search cuts what is longer`)
      assert.ok(xml.includes(`<loc>${url}</loc>`), at)
      assert.ok(front.includes(`href="${at}"`), `nothing leads to ${at}`)
      const html = await (await fetch(`${origin}${at}`)).text()
      for (const part of [`<html lang="${lang}"`, `<title>${title} | Shelfworn</title>`, `<meta name="description" content="${description}" />`, `<link rel="canonical" href="${url}" />`, `hreflang="en" href="https://shelfworn.dev${page.en.at}"`, `hreflang="es" href="https://shelfworn.dev${page.es.at}"`, `hreflang="x-default" href="https://shelfworn.dev${page.en.at}"`, `<h1>${heading}</h1>`, `<p id="lead">${lead}</p>`, `href="${lang === 'es' ? '/es/mine/' : '/mine/'}"`, `href="${links.windows}"`, `href="${links.android}"`]) assert.ok(html.includes(part), `${at} has no ${part}`)
      assert.equal(html.split(SAYS[lang].elsewhere).length, 2, `${at}: where there is no app, said once`)
      assert.match(description, /Windows.*Android.*Mac.*Linux.*iPhone.*iPad/, at)
      assert.ok(!html.includes('{{') && !/noindex/.test(html), at)
      const card = /property="og:image" content="https:\/\/shelfworn\.dev([^"]+)"/.exec(html)?.[1]
      const { width, height } = await sharp(Buffer.from(await (await fetch(`${origin}${card}`)).arrayBuffer())).metadata()
      assert.deepEqual({ width, height }, { width: 1200, height: 630 }, at)
    }
    const invitation = await (await fetch(`${origin}/discord/`)).text()
    const to = 'https://discord.gg/RUcyUeeeKd'
    assert.ok(!/http-equiv="refresh"/i.test(invitation), 'what reads the card would follow it to Discord')
    assert.ok(invitation.includes(`<a href="${to}">`))
    const script = /<script src="(\/discord\.[A-Z0-9]{8}\.js)" defer><\/script>/.exec(invitation)?.[1]
    assert.ok(script)
    assert.equal((await fetch(`${origin}${script}`)).status, 200)
    assert.ok(invitation.includes('<title>The Shelfworn Discord</title>'))
    for (const [name, value] of [['property="og:title"', 'The Shelfworn Discord'], ['property="og:description"', 'New versions first, and a say in the next one.'], ['property="og:url"', 'https://shelfworn.dev/discord/'], ['name="twitter:card"', 'summary_large_image']]) assert.ok(invitation.includes(`<meta ${name} content="${value}" />`), name)
    const pictures = [...invitation.matchAll(/(?:og|twitter):image" content="https:\/\/shelfworn\.dev(\/static\/discord\.[A-Z0-9]{8}\.jpg)"/g)].map(([, at]) => at)
    assert.equal(pictures.length, 2)
    assert.equal(pictures[0], pictures[1])
    const { width, height, format } = await sharp(Buffer.from(await (await fetch(`${origin}${pictures[0]}`)).arrayBuffer())).metadata()
    assert.deepEqual({ width, height, format }, { width: 1200, height: 630, format: 'jpeg' })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})
