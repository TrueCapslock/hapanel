import { defineConfig } from 'vite'
import { automationProxy } from './scripts/vite-automation-proxy.js'

const buildId = Date.now().toString()

export default defineConfig({
  plugins: [automationProxy()],
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(buildId),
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
