import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { automationProxy } from './scripts/vite-automation-proxy.js'

const buildId = Date.now().toString()
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

// dist/version.json tells the Home Assistant update script which release is installed.
function versionFile() {
  return {
    name: 'hapanel-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version, build: buildId }) + '\n' })
    },
  }
}

export default defineConfig({
  plugins: [automationProxy(), versionFile()],
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(buildId),
    __APP_RELEASE__: JSON.stringify(version),
  },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        entryFileNames: `assets/[name]-${buildId}-[hash].js`,
        chunkFileNames: `assets/[name]-${buildId}-[hash].js`,
        assetFileNames: `assets/[name]-${buildId}-[hash][extname]`,
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
})
