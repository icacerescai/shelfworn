// What the APK for people is, before anybody signs it: whose, which version, and whether it has all that the debug one has.
//
//   node tools/android-apk.mjs <release.apk> [debug.apk]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sameAnywhere } from './ships.mjs'

const [release, debug] = process.argv.slice(2)
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const aapt = (/** @type {string[]} */ ...args) => execFileSync(join(process.env.ANDROID_HOME ?? '', 'build-tools/37.0.0', process.platform === 'win32' ? 'aapt2.exe' : 'aapt2'), args, { encoding: 'utf8', maxBuffer: 1 << 28 })

const is = aapt('dump', 'badging', release)
const [, id, code, name] = /package: name='([^']*)' versionCode='([^']*)' versionName='([^']*)'/.exec(is) ?? []
assert.equal(id, 'dev.shelfworn.app')
assert.equal(name, version)
assert.ok(!is.includes('application-debuggable'), 'it is open for debugging')
assert.ok(is.includes('REQUEST_INSTALL_PACKAGES'), 'it cannot update itself')
assert.match(is, /^leanback-launchable-activity:/m, 'the home screen of an Android TV would not show it')
assert.match(is, /^application: .*banner='res\//m, 'it has no picture for the home screen of an Android TV')
assert.match(is, /uses-feature-not-required: name='android\.hardware\.touchscreen'/, 'it asks for a touch screen, and a TV has none')

/** The files of an APK and how long each is, out of the list at its end. @param {string} apk @returns {Map<string, number>} */
function filesOf(apk) {
  const b = readFileSync(apk)
  const end = b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  const files = new Map()
  for (let at = b.readUInt32LE(end + 16), n = b.readUInt16LE(end + 10); n > 0; n--) {
    const [long, extra, note] = [28, 30, 32].map((k) => b.readUInt16LE(at + k))
    files.set(b.toString('utf8', at + 46, at + 46 + long), b.readUInt32LE(at + 24))
    at += 46 + long + extra + note
  }
  return files
}
const page = (/** @type {string} */ apk) => [...filesOf(apk)].filter(([path]) => path.startsWith('assets/web/')).sort(([a], [b]) => (a < b ? -1 : 1))
const pages = page(release)
assert.ok(pages.length > 10 && pages.some(([path]) => path === 'assets/web/index.html'), 'it has no page')
if (debug) assert.deepEqual(pages, page(debug), 'its page is not the one of the debug build')
assert.ok(![...filesOf(release).keys()].some((path) => /^META-INF\/.*\.(RSA|EC|DSA)$/.test(path)), 'it is signed')
await sameAnywhere([release])
console.log(`ok  ${id} ${name} (${code}), unsigned, not for debugging, with the ${pages.length} files of its page`)
