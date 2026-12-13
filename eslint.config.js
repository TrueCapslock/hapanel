import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['dist/**', '.developer-control-center/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: { globals: { ...globals.browser, __APP_VERSION__: 'readonly' } },
  },
  {
    files: ['public/sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ['*.config.js', 'scripts/**/*.js', 'test/**/*.js'],
    languageOptions: { globals: globals.node },
  },
]
