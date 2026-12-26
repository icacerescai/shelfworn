import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['node_modules/', 'shots/', 'stages/', 'dist/', 'web/dist/', 'android/app/', 'android/build/', 'public/brand/', '.skills/', 'orca/panel/panel.js', 'orca/panel/local.js', 'orca/panel/feeder-worker.js', 'orca/panel/reel-worklet.js', 'orca/panel/assets/', 'orca/native/', 'orca/test/fixtures/'] },
  js.configs.recommended,
  { files: ['src/**', 'tools/reader/*.js', 'tools/volume/*.js', 'web/app/**', 'android/web/*.js', 'android/web/node/**', 'orca/panel/src/**'], languageOptions: { globals: { ...globals.browser, ...globals.worker, SHELFWORN_STAGES: 'readonly' } } },
  { files: ['android/web/**'], languageOptions: { globals: { android: 'readonly', SHELFWORN_VERSION: 'readonly' } } },
  { files: ['server/**', 'desktop/**', 'test/**', 'tools/**', 'web/tools/**', 'web/build.mjs', 'android/web/*.mjs', 'orca/worker/**', 'orca/tools/**', 'orca/test/**', 'orca/build.mjs', '*.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } }
]
