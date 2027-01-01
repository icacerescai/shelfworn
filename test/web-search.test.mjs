import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import sharp from 'sharp'
import { serve } from '../web/tools/serve.mjs'

const { links } = JSON.parse(await readFile(new URL('../web/data/support.json', import.meta.url), 'utf8'))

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
    for (const path of ['/', '/es/']) {
      const url = `https://shelfworn.dev${path}`
      assert.ok(xml.includes(`<loc>${url}</loc>`))
      const response = await fetch(`${origin}${path}`)
      assert.equal(response.status, 200)
      const html = await response.text()
      assert.ok(!html.includes(proof))
      assert.ok(html.includes(`<link rel="canonical" href="${url}" />`))
      for (const lang of ['en', 'es', 'x-default']) assert.ok(html.includes(`hreflang="${lang}"`))
      assert.match(html, /<noscript><main class="no-script">\s*<p>[^<]+<\/p>/)
      assert.deepEqual([...html.matchAll(/<h1[^>]*>([^<]*)/g)].map(([, says]) => says), [path === '/' ? 'Music player, comic and manga reader and EPUB reader, on a 3D shelf' : 'Reproductor de música, lector de cómics y manga y lector de EPUB, en un estante 3D'], 'one main heading, and it says what this is')
      const brand = path === '/' ? 'Shelfworn: music player, comic and manga reader, EPUB reader' : 'Shelfworn: reproductor de música, lector de cómics, manga y EPUB'
      assert.ok(html.includes(`<title>${path === '/' ? 'Music player, comic reader and EPUB reader' : 'Reproductor de música, lector de cómics y EPUB'} | Shelfworn</title>`))
      for (const card of ['property="og:title"', 'name="twitter:title"']) assert.ok(html.includes(`<meta ${card} content="${brand}" />`), card)
      assert.match(html, /<meta property="og:image" content="https:\/\/shelfworn\.dev\/static\/share\.[A-Z0-9]{8}\.jpg"/)
      assert.match(html, /<meta name="twitter:card" content="summary_large_image"/)
      const structured = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(html)?.[1] ?? '')
      const says = path === '/' ? 'Try it in your browser, or get it free for Windows and Android. Your music, comics and books on a 3D shelf.' : 'Pruébalo en tu navegador, o descárgalo gratis para Windows y Android. Tu música, cómics y libros en un estante 3D.'
      for (const meta of ['name="description"', 'property="og:description"', 'name="twitter:description"']) assert.ok(html.includes(`<meta ${meta} content="${says}" />`), meta)
      assert.equal(structured.description, says)
      assert.equal(structured['@type'], 'SoftwareApplication')
      assert.equal(structured.name, 'Shelfworn')
      assert.equal(structured.operatingSystem, 'Windows 10, Windows 11, Android 8 or newer')
      assert.equal(structured.offers.price, '0')
      assert.equal(structured.url, url)
      assert.equal(structured.sameAs, 'https://github.com/icacerescai/shelfworn')
      assert.deepEqual(structured.downloadUrl, [links.windows, links.portable, links.android])
      const image = /property="og:image" content="https:\/\/shelfworn\.dev([^"]+)"/.exec(html)?.[1]
      assert.ok(image)
      assert.ok((await readFile(new URL(`../web/dist${image}`, import.meta.url))).length > 0)
      assert.ok(html.includes(path === '/' ? 'Your collection, back on the shelf' : 'Tu colección, de vuelta en el estante'))
      assert.ok(html.includes('<a id="discord" class="web-round brand" href="/discord/"'))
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
    const cards = [...invitation.matchAll(/(?:og|twitter):image" content="https:\/\/shelfworn\.dev(\/static\/discord\.[A-Z0-9]{8}\.jpg)"/g)].map(([, at]) => at)
    assert.equal(cards.length, 2)
    assert.equal(cards[0], cards[1])
    const { width, height, format } = await sharp(Buffer.from(await (await fetch(`${origin}${cards[0]}`)).arrayBuffer())).metadata()
    assert.deepEqual({ width, height, format }, { width: 1200, height: 630, format: 'jpeg' })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})
