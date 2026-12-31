import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { buildInfo } from './build-info'
import { icons } from './vite.icons'

/** Development only: the Vite dev server talks to the page over a websocket, and React's refresh begins in a script written into it. The shipped CSP allows neither. */
const devCsp = (): Plugin => ({
  name: 'mayorly-dev-csp',
  apply: 'serve',
  transformIndexHtml: (html) => html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' ws://localhost:* http://localhost:*"),
})

const alias = { '@core': resolve('src/core') }
/** The build stamp every bundle carries: version, commit, time, recent sections of NOTES.md. */
const define = { __MAYORLY_BUILD__: JSON.stringify(buildInfo()) }

export default defineConfig({
  main: {
    resolve: { alias },
    define,
    // ear: the voice process, started by the shell (src/main/voice).
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), ear: resolve('src/main/voice/ear.ts'), movein: resolve('src/main/movein.ts') } } },
  },
  preload: {
    resolve: { alias },
    build: {
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts'), mic: resolve('src/preload/mic.ts') },
        // Sandboxed preloads are plain scripts, so keep this one CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias },
    define,
    plugins: [react(), icons(), devCsp()],
    // A crash report is code alone (shared/crash.ts), so it has to say which function that was: 4% more to load, off the disk.
    esbuild: { keepNames: true },
    build: { minify: true, rollupOptions: { input: { index: resolve('src/renderer/index.html'), mic: resolve('src/renderer/mic.html') } } },
  },
})
