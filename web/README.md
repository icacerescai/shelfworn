# The site

Opening it is using Shelfworn: the app's signature falls, its word slides out, and the collection is there. Support and Download are two more cases of it. It is the app's own engine (`src/`), built as plain files.

```
node web/tools/music.mjs    # once: brings the music of the samples (84 MB) and evens it out, needs ffmpeg
npm run web                 # makes web/dist
SOFT=1 node web/tools/smoke.mjs # 3D entrance on /, /es/ and /ja/, desktop and phone, using software rendering
npm run web:serve           # http://127.0.0.1:47900, with the headers below
npm run web:check           # nothing from outside, no errors, no cookies, the first view's weight
npm run web:flow            # the whole way through by touch, as a telephone, with its frame times
node web/tools/edge.mjs     # the words at the top in full screen, in a real Edge nobody sees; needs Windows and Python
```

The two before the last open the installed Chrome, hidden and muted, and refuse to start while a game has the graphics card. With `SOFT=1` before `web:check` the processor draws instead and the card is not touched: it takes a few minutes. A laptop has two cards: the tools take the fast one, and `CARD=low` the other, which is the one many browsers get.

## What to edit

- `data/support.json`: the goals and the links. `goals.today` names what works; the page promises nothing that is not there. `sponsors` is the GitHub Sponsors address and `links` the downloads. `windows`, `portable` and `android` are the three buttons, the visitor's own system first and the installer before the portable. On a Mac, Linux, an iPhone or an iPad there is no app, so the version in the browser goes before the three. While one is `null` its button says "Coming soon". An address under `releases/latest/` is always of the latest version and never has to be changed; one with a version in it says that version on the page. The three are of the first kind, so the latest release always has to carry `Shelfworn-Setup.exe`, `Shelfworn-Portable.exe` and `Shelfworn-Android.apk`. A version for Android only never is the latest: until the next release for both, `android` has to be the address of that version. The page reads the file each time, so it can be changed in `dist/support.json`, on the server, without building; the links without JavaScript and the structured data change with the next build. A new goal also needs its words in `app/words.js`, its drawing in `app/drawings.js` and its line in `data/pages.json`, the track list of its disc, which is in the same order.
- `data/discs.json`: the samples. One with music needs its `licence` and its `page`, and a line in `CREDITS.md`; a test looks at that.
- `app/words.js`: every text, in English, Spanish and Japanese. How the Japanese is written is in [docs/japanese.md](../docs/japanese.md). The privacy page is not in Japanese, and its link says so.

- `find/says.js`: the pages for who looks in a search for one thing that Shelfworn does: PDFs like a book, CBZ and CBR comics, and music as in Cover Flow. Each has its address, its title and its words in English and in Spanish, and its picture in `find/pictures/`, taken from the app with a made-up collection. `find/build.mjs` makes them and puts them in the sitemap and on the download page. They say only what the app does, and have no script of their own. There are none in Japanese.
- `static/share.jpg`: what is seen when the address is shared. `share.ja.jpg` is that of the Japanese page. `node web/tools/clean-brand.mjs --share` draws both from the app's real 3D stage with made-up covers.
- `discord.html`: shelfworn.dev/discord, the short address of the Discord. Discord gives no picture for an invitation, so this page has its own card, `static/discord.jpg`, and `app/discord.js` takes whoever opens it to the invitation at once. It is a script and not a refresh in the page, because some of what reads cards follows a refresh and would end at Discord. Without scripts there is the button. `--share` draws that picture too, and `--only=discord` only that one. If the invitation changes, it is only in the button.
- `static/google7450c9bd884d9220.html`: Google's proof that the site is ours, for Search Console. It goes to the root as it is, and it is public. Do not change it, rename it or take it out: Google looks again from time to time.
- `docs/launch-screenshots/`: the page without 3D and its 404, on a computer and on a telephone. `node web/tools/launch.mjs` draws them.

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
@own path /mine/ /mine/index.html /es/mine/ /es/mine/index.html /ja/mine/ /ja/mine/index.html
header @own {
	Content-Security-Policy "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self'; font-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'self'"
	defer
}
@ownapp path_regexp ^/mine/[0-9A-F]{8}/app\.html$
header @ownapp {
	Content-Security-Policy "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self'; font-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
	defer
}
@ownwasm path_regexp ^/mine/[0-9A-F]{8}/(library\.js|vendor/pdfjs/build/pdf\.worker\.min\.mjs)$
header @ownwasm {
	Content-Security-Policy "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self'; font-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
	defer
}
@ownfiles path_regexp ^/mine/[0-9A-F]{8}/
header @ownfiles Cache-Control "public, max-age=31536000, immutable"
@answers path /api/*
header @answers ?Content-Type application/json
```

The `defer` of the three `/mine/` policies is what lets them win over the one of every page. Without it that one is put over them, and `/mine/` does not open.

Cloudflare has browsers keep scripts, styles, fonts and music for hours whatever the server says. So everything the page asks for by a fixed address has its content in its name, the worker and the 3D model too, and `web:check` fails if something does not. The page, `404.html`, `support.json`, `credits.txt` and `/api/` keep their names: Cloudflare does not store those kinds unless told to. The model is a `.bin` because Cloudflare stores those and not `.glb`.

In Cloudflare, leave off what adds its own script to the page (Web Analytics, Rocket Loader, Email Obfuscation): the policy above blocks it, and the page promises nobody else is asked for anything.

`style-src-attr 'unsafe-inline'` is there because the signature and the app place things with `style` attributes. No inline script is allowed.

## A person's own shelf

`/mine/`, `/es/mine/` and `/ja/mine/` (`web/mine/`) are the version of Shelfworn that runs in the browser, what Try Shelfworn opens. It opens a folder of whoever visits. Nothing of it leaves the page: there is no server for it, and the policy above lets it ask only this site for its own files.

It is not a third version of the app. The page is `src/`, the library is `server/library/` as the app for Android already runs it in a worker, and `web/mine/files.js` answers that worker with the chosen folder in the place of Android. The page around them (`mine.js`) keeps the folder, because the app may start again and most browsers give a folder once: so the app is in a frame. It opens when all the music is read, because the app takes in new comics and books by itself but new discs only when it starts again; a collection that is still being read after six seconds opens with the discs there are, and the app's own button brings the rest.

Chrome and Edge keep the folder for the next time and may ask again. Firefox and Safari do not: the same folder is chosen again, and what was read of it is still there. Safari deletes that after seven days of use without a visit. An iPhone or an iPad can choose a folder from iOS 18.4, and Safari lends what plays MP3, AAC, FLAC and the others from its version 26: before it the page says that music does not play. Its files are in a folder named after their content, for the reason above. Until the `@own` rules are in Caddy, the page says that it could not open the shelf.

`npm run mine` builds the site and serves it here. `node web/mine/made.mjs 50` makes a folder that is nobody's to try it with. `node web/mine/check.mjs` uses it as a person would; `node web/mine/measure.mjs 1000` says how long it takes and how much memory. Both need `npm run web` first.

## Deploying shelfworn.dev

The site is published with each version, as the last of the steps in [docs/building.md](../docs/building.md#updating-from-inside).

The site lives in container 202 on `aie-pve-01`. Use the SSH host and key in `~/.ssh/config`; these steps require access to Proxmox and the container. Deploy a clean checkout of merged `main`, after its checks pass. Run the following from a POSIX shell at the repository root. The music command needs ffmpeg and downloads the samples; verify it succeeds before building.

```sh
node web/tools/music.mjs
npm run web
SOFT=1 node web/tools/smoke.mjs
tar -C web/dist -cf shelfworn-site.tar .
scp shelfworn-site.tar aie-pve-01:/tmp/shelfworn-site.tar
ssh aie-pve-01 'pct push 202 /tmp/shelfworn-site.tar /tmp/shelfworn-site.tar'
```

**Before the new site goes in: the rules for `/mine/`.** The front page leads there. Without the `@own`, `@ownapp`, `@ownwasm` and `@ownfiles` rules of [Serving it](#serving-it), whoever presses Try Shelfworn is told that the shelf could not be opened. They speak of `/mine/` alone and change nothing of the site that is there, so they go in first. Look at what the server has, keep a copy of it, add the rules inside the site's block (or the snippet it imports), and reload only what is valid.

```sh
ssh aie-pve-01 'pct exec 202 -- cat /etc/caddy/Caddyfile'
ssh aie-pve-01 'pct exec 202 -- cp -n /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-mine'
ssh -t aie-pve-01 'pct exec 202 -- nano /etc/caddy/Caddyfile'
ssh aie-pve-01 'pct exec 202 -- caddy validate --config /etc/caddy/Caddyfile'
ssh aie-pve-01 'pct exec 202 -- systemctl reload caddy'
```

To go back to the rules of before:

```sh
ssh aie-pve-01 'pct exec 202 -- cp /etc/caddy/Caddyfile.before-mine /etc/caddy/Caddyfile'
ssh aie-pve-01 'pct exec 202 -- systemctl reload caddy'
```

**After the swap below, try `/mine/` on the live site** before telling anybody. Each line says what it has to show:

```sh
for p in /mine/ /es/mine/ /ja/mine/; do curl -s -o /dev/null -w "%{http_code} $p\n" https://shelfworn.dev$p; done  # 200 all
curl -sI https://shelfworn.dev/mine/ | grep -i content-security-policy              # frame-src 'self'
app=$(curl -s https://shelfworn.dev/mine/ | grep -o '/mine/[0-9A-F]\{8\}/' | head -1)
curl -sI "https://shelfworn.dev${app}app.html" | grep -i content-security-policy     # frame-ancestors 'self'
curl -sI "https://shelfworn.dev${app}library.js" | grep -i content-security-policy   # wasm-unsafe-eval
```

Then open `https://shelfworn.dev/mine/` in Chrome, choose a folder made with `node web/mine/made.mjs 50`, and see its shelf. If any of this fails, go back to the site of before, as below: its front page does not lead to `/mine/`.

Extract into a new directory and retain the current site for rollback. This refuses to overwrite either an existing staging directory or a previous backup; investigate either before continuing.

```sh
ssh aie-pve-01 'pct exec 202 -- sh -eu' <<'EOF'
test ! -e /srv/shelfworn.new
test ! -e /srv/shelfworn.old
mkdir /srv/shelfworn.new
tar --no-same-owner -xf /tmp/shelfworn-site.tar -C /srv/shelfworn.new
find /srv/shelfworn.new -type d -exec chmod 755 {} +
find /srv/shelfworn.new -type f -exec chmod 644 {} +
mv /srv/shelfworn /srv/shelfworn.old
mv /srv/shelfworn.new /srv/shelfworn
EOF
```

The permission commands ensure that archives created on Windows do not leave site files writable by everyone. If the music download is unavailable, build anyway and preserve **both** `api/tracks` and `audio` from the current site in the new directory after extraction and before the two `mv` commands. Remove only the new build's empty or incomplete copies, then copy the existing directories:

```sh
rm -rf /srv/shelfworn.new/api/tracks /srv/shelfworn.new/audio
cp -a /srv/shelfworn/api/tracks /srv/shelfworn.new/api/tracks
cp -a /srv/shelfworn/audio /srv/shelfworn.new/audio
```

These fallback commands run inside container 202 as part of the preceding shell, before the swap. After the swap, verify the live site: `robots.txt` and `sitemap.xml` return HTTP 200; validate the live JSON-LD with the [Schema.org validator](https://validator.schema.org/); check the Open Graph and Twitter share metadata and image; and confirm an `/api/tracks/<disc>` response contains a file whose `/audio/...` URL returns HTTP 200. Also open the site and check that it works. If verification fails, retain `/srv/shelfworn.old` and restore it before trying again.

Keep `/srv/shelfworn.old` until the new version has been accepted as good, even after initial site verification. If rollback is needed, first confirm both paths and restore the saved site without deleting it:

```sh
ssh aie-pve-01 'pct exec 202 -- sh -eu' <<'EOF'
test -d /srv/shelfworn
test -d /srv/shelfworn.old
test ! -e /srv/shelfworn.failed
mv /srv/shelfworn /srv/shelfworn.failed
mv /srv/shelfworn.old /srv/shelfworn
EOF
```

Verify the restored site. Only once the new version is accepted as good, remove the backup and the archives created by this deployment:

```sh
ssh aie-pve-01 'pct exec 202 -- rm -rf /srv/shelfworn.old'
ssh aie-pve-01 'pct exec 202 -- rm -f /tmp/shelfworn-site.tar && rm -f /tmp/shelfworn-site.tar'
rm -f shelfworn-site.tar
```

## How it wraps the app

`build.mjs` gives the engine the files of `app/engine/` in place of some of its own. Each wraps or replaces one: the sound (compressed files, nothing before a disc is played), the lens (a telephone held upright), the framing of the app for Android (left out: the page has its own), the quality (light on a telephone, full on a computer), the views (the pile the signature becomes) and the words. The menu, Settings' pages, the bar of the views and the buttons under what is in the hand are the app's: `test/web-shares.test.mjs` fails when the site gets a menu of its own, leaves a view out, or one of those files stops giving something the app's gives. It does not see how things look: a rule in `app/site.css` can still make the site differ.
