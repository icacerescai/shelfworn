// The electron-builder.yml of the test installer: another program, beside Shelfworn and never over it.
import { getWindowsInstallationDirName } from 'app-builder-lib/out/targets/targetUtil.js'
import { sanitizeFileName } from 'builder-util/out/filename.js'

/** What names the test program. `name` is the folder in %LOCALAPPDATA%\Programs: electron-builder takes it from package.json, not from productName. */
export const TEST = {
  name: 'shelfworn-test',
  appId: 'dev.shelfworn.test',
  productName: 'Shelfworn Test',
  artifactName: 'Shelfworn-Test-Setup.exe',
  shortcutName: 'Shelfworn Test',
  include: 'desktop/test-installer.nsh',
}

/**
 * The config of the test installer, made out of the program's own.
 * @param {string} config electron-builder.yml @param {string} commit @param {string} out the folder it writes to
 */
export const testConfig = (config, commit, out) => {
  const change = (/** @type {RegExp} */ from, /** @type {string} */ to) => {
    if (!from.test(config)) throw new Error(`electron-builder.yml has no ${from}`)
    config = config.replace(from, to)
  }
  change(/^appId: .*$/m, `appId: ${TEST.appId}`)
  change(/^productName: .*$/m, `productName: ${TEST.productName}`)
  change(/^directories: .*$/m, `directories: { output: "${out.replaceAll('\\', '/')}", buildResources: desktop }`)
  change(/artifactName: .*/, `artifactName: ${TEST.artifactName}`)
  change(/shortcutName: .*/, `shortcutName: ${TEST.shortcutName}`)
  change(/include: desktop\/installer\.nsh/, `include: ${TEST.include}`)
  if (/^extraMetadata:/m.test(config)) throw new Error('electron-builder.yml has an extraMetadata of its own: add to it instead of writing a second one')
  return `${config}extraMetadata:\n  name: ${TEST.name}\n  shelfwornBuild: ${commit}\n`
}

/** The value of a key of electron-builder.yml, wherever it is. @param {string} config @param {string} key */
const field = (config, key) => new RegExp(`^\\s*${key}: (.+)$`, 'm').exec(config)?.[1].trim()

/**
 * Everything that makes an installed program itself on Windows, worked out as electron-builder does.
 * @param {string} config electron-builder.yml @param {string} name the name in package.json
 */
export const identity = (config, name) => {
  const meta = /^extraMetadata:\n((?: {2}.*\n)*)/m.exec(config)?.[1] ?? ''
  const appName = field(meta, 'name') ?? name
  const productName = field(config, 'productName') ?? appName
  const perUser = field(config, 'oneClick') === 'true' && field(config, 'perMachine') === 'false'
  /** @type {any} */
  const info = { sanitizedName: sanitizeFileName(appName), productFilename: sanitizeFileName(productName) }
  return {
    // The folder in %LOCALAPPDATA%\Programs, which its uninstaller deletes whole.
    folder: getWindowsInstallationDirName(info, !perUser),
    // The key of Apps and of the uninstaller, and the program's own .exe.
    appId: field(config, 'appId'),
    exe: info.productFilename,
    // The shortcuts on the desktop and in the Start menu.
    shortcut: field(config, 'shortcutName'),
    artifact: field(config, 'artifactName'),
    // What runs when it is uninstalled.
    include: field(config, 'include'),
  }
}

/**
 * What the test installer would share with Shelfworn: it has to be nothing.
 * @param {string} config electron-builder.yml @param {string} tested its test config @param {string} name the name in package.json
 */
export const shared = (config, tested, name) => {
  const [a, b] = [identity(config, name), identity(tested, name)]
  return /** @type {(keyof typeof a)[]} */ (Object.keys(a)).filter((key) => !a[key] || !b[key] || a[key] === b[key]).map((key) => `${key} ${b[key] ?? '(none)'}`)
}
