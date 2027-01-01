import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['node_modules/', 'shots/', 'stages/', 'dist/', 'web/dist/', 'android/app/', 'android/build/', 'public/brand/', '.skills/', 'server/library/comics/vendor/'] },
  js.configs.recommended,
  { files: ['src/**', 'tools/reader/*.js', 'tools/volume/*.js', 'web/app/**', 'android/web/*.js', 'android/web/node/**'], languageOptions: { globals: { ...globals.browser, ...globals.worker, SHELFWORN_STAGES: 'readonly', SHELFWORN_VERSION: 'readonly' } } },
  { files: ['web/mine/*.js'], languageOptions: { globals: { ...globals.browser, ...globals.worker, SHELFWORN_VERSION: 'readonly' } } },
  { files: ['android/web/**'], languageOptions: { globals: { android: 'readonly', SHELFWORN_VERSION: 'readonly' } } },
  { files: ['server/**', 'desktop/**', 'test/**', 'tools/**', 'web/tools/**', 'web/build.mjs', 'web/mine/*.mjs', 'android/web/*.mjs', '*.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } }
]
