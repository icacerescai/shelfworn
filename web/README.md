# The site

Opening it is using Shelfworn: the signature falls, becomes five cases and those go to the collection. Support and Download are two more cases of it. It is the app's own engine (`src/`), built as plain files.

```
node web/tools/music.mjs    # once: brings the music of the samples (84 MB) and evens it out, needs ffmpeg
npm run web                 # makes web/dist
npm run web:serve           # http://127.0.0.1:47900, with the headers below
npm run web:check           # nothing from outside, no errors, no cookies, the first view's weight
npm run web:flow            # the whole way through by touch, as a telephone, with its frame times
node web/tools/passage.mjs  # the frames from the signature to the discs, in a window like a 4K television's
node web/tools/edge.mjs     # the words at the top in full screen, in a real Edge nobody sees; needs Windows and Python
```

The three before the last open the installed Chrome, hidden and muted, and refuse to start while a game has the graphics card. With `SOFT=1` before `web:check` the processor draws instead and the card is not touched: it takes a few minutes. A laptop has two cards: the tools take the fast one, and `CARD=low` the other, which is the one many browsers get.

## What to edit

- `data/support.json`: the goals and the links. `goals` has what works `today`, what comes `next` and what is `further` on: when one moves, its name moves from a list to another. `sponsors` is the GitHub Sponsors address and `links` the downloads; `windows` is the big button. While one is `null` its button says "Coming soon". The page reads the file each time, so it can be changed in `dist/support.json`, on the server, without building. A new goal also needs its words in `app/words.js`, its drawing in `app/drawings.js` and its line in `data/pages.json`, the track list of its disc, which is in the same order.
- `data/discs.json`: the samples. One with music needs its `licence` and its `page`, and a line in `CREDITS.md`; a test looks at that.
- `app/words.js`: every text, in English and Spanish.

- `static/share.jpg`: what is seen when the address is shared. `node web/tools/share.mjs` draws it from the real collection.

## Sound and vibration

`src/feedback.js` has what each thing done sounds like and, on a telephone that can, how long it vibrates: taking a disc, coming to the next one, opening, closing, a button. It is one or both, never vibration alone, and neither over the music. There is no vibration for who asks for less movement. The app uses the same file.

## How loud things are

The signature is at -18 LUFS. `tools/music.mjs` measures each track, raises in its header the ones under -20, and writes what it found as `lufs` in `data/discs.json`. The player takes the loud ones down, so with the volume untouched every track is heard at about -20. The sound of a case opening or closing is a little under that. The numbers are in `app/loudness.js`.

## Serving it

Caddy, for `web/dist`:

```
root * /srv/shelfworn
encode zstd gzip
handle_errors {
	@missing expression `{http.error.status_code} == 404`
	rewrite @missing /404.html
	file_server
}
file_server {
	precompressed br gzip
}
header {
	Content-Security-Policy "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self'; font-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
	X-Content-Type-Options nosniff
	Referrer-Policy no-referrer
	Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"
	Cross-Origin-Opener-Policy same-origin
	Cache-Control "no-cache"
}
@named path_regexp \.[A-Z0-9]{8}\.\w+$
header @named Cache-Control "public, max-age=31536000, immutable"
@answers path /api/*
header @answers ?Content-Type application/json
```

Cloudflare has browsers keep scripts, styles, fonts and music for hours whatever the server says. So everything the page asks for by a fixed address has its content in its name, the worker and the 3D model too, and `web:check` fails if something does not. The page, `404.html`, `support.json`, `credits.txt` and `/api/` keep their names: Cloudflare does not store those kinds unless told to. The model is a `.bin` because Cloudflare stores those and not `.glb`.

In Cloudflare, leave off what adds its own script to the page (Web Analytics, Rocket Loader, Email Obfuscation): the policy above blocks it, and the page promises nobody else is asked for anything.

`style-src-attr 'unsafe-inline'` is there because the signature and the app place things with `style` attributes. No inline script is allowed.

## How it wraps the app

`build.mjs` gives the engine the files of `app/engine/` in place of some of its own. Each wraps or replaces one: the sound (compressed files, nothing before a disc is played), the lens (a telephone held upright), the quality (light on a telephone, full on a computer), the views (the pile the signature becomes) and the words.
