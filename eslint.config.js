import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['dist/**', '.developer-control-center/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: { globals: { ...globals.browser, __APP_VERSION__: 'readonly', __APP_RELEASE__: 'readonly' } },
  },
  {
    files: ['public/sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ['*.config.js', 'scripts/**/*.js', 'scripts/**/*.mjs', 'test/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    // Component tests run against happy-dom, which installs browser globals.
    files: ['test/ui-*.test.js', 'test/support/dom-env.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
]
