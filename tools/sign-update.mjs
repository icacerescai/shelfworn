// The list of a version, signed: what a Shelfworn that looks for a newer one believes. For whoever publishes it, on their
// own PC: the key is never on GitHub.
//
//   node tools/sign-update.mjs --new-key <key.pem>                     makes a key, with the password in SHELFWORN_KEY_PASSWORD
//   node tools/sign-update.mjs --key <key.pem> --code 9 <folder>       signs what is in the folder: the installer, the portable and the APK
//
// It writes updates/latest.json here, with the version of package.json, to be put on main once those files are published:
// docs/building.md has the steps. It is not a file of the release, because GitHub counts in public who downloads those.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { NAMES, openList, SIGNED_AS } from '../desktop/update-list.mjs'

/** @param {import('node:crypto').KeyObject} key a private one @returns {string} its public half, as the program has it */
export const publicOf = (key) => createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64')

/** @param {import('../desktop/update-list.mjs').List} list @param {import('node:crypto').KeyObject} key @returns {string} the file */
export function sealed(list, key) {
  const bytes = Buffer.from(JSON.stringify(list))
  return `${JSON.stringify({ list: bytes.toString('base64'), signature: sign('sha256', Buffer.concat([Buffer.from(SIGNED_AS), bytes]), key).toString('base64') })}\n`
}

/** What a folder has of a version. @param {string} folder @param {string} version @param {number} [code] Android's number of it @returns {Promise<import('../desktop/update-list.mjs').List>} */
export async function listOf(folder, version, code) {
  /** @type {import('../desktop/update-list.mjs').List} */
  const list = { version, date: new Date().toISOString().slice(0, 10), files: {} }
  for (const [kind, name] of /** @type {[import('../desktop/update-list.mjs').Kind, string][]} */ (Object.entries(NAMES))) {
    if (!existsSync(join(folder, name))) continue
    const bytes = await readFile(join(folder, name))
    list.files[kind] = { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...(kind === 'android' ? { code } : {}) }
  }
  if (!Object.keys(list.files).length) throw new Error(`${folder} has none of ${Object.values(NAMES).join(', ')}`)
  if (list.files.android && !Number.isSafeInteger(code)) throw new Error('--code: the versionCode of the APK')
  return list
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values, positionals: [folder] } = parseArgs({ allowPositionals: true, options: { 'new-key': { type: 'string' }, key: { type: 'string' }, code: { type: 'string' } } })
  const passphrase = process.env.SHELFWORN_KEY_PASSWORD
  if (!passphrase) throw new Error('SHELFWORN_KEY_PASSWORD is not there: the key is never without a password')
  if (values['new-key']) {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    await writeFile(values['new-key'], privateKey.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase }), { flag: 'wx' })
    console.log(`${values['new-key']}\nIts public half, for the program:\n${publicOf(privateKey)}`)
  } else {
    if (!values.key || !folder) throw new Error('which key, and which folder?')
    const key = createPrivateKey({ key: await readFile(values.key), passphrase })
    const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    const text = sealed(await listOf(folder, version, values.code ? Number(values.code) : undefined), key)
    openList(text, [publicOf(key)])
    const to = new URL('../updates/latest.json', import.meta.url)
    await mkdir(new URL('.', to), { recursive: true })
    await writeFile(to, text)
    console.log(Buffer.from(JSON.parse(text).list, 'base64').toString('utf8'))
  }
}
