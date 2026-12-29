import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { buildInfo } from './build-info'
import { icons } from './vite.icons'

/** The browser preview has a photo behind it and a dev websocket; the shipped page has neither. */
const webCsp = (): Plugin => ({
  name: 'mayorly-web-csp',
  // React's refresh begins in a script written into the page, which only a page being written may have.
  transformIndexHtml: (html, { server }) =>
    (server ? html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'") : html)
      .replace("img-src 'self' data:", "img-src 'self' data: https://picsum.photos https://fastly.picsum.photos")
      .replace("connect-src 'self'", "connect-src 'self' ws://localhost:* http://localhost:*"),
})

/**
 * In one file every page is run as it loads, before main.tsx could have put a bridge there, and each reads it at once:
 * so here the bridge makes the browser's own as it is asked for.
 */
const webBridge = (): Plugin => ({
  name: 'mayorly-web-bridge',
  enforce: 'pre',
  transform: (code, id) => (id.endsWith('/renderer/src/bridge/index.ts') ? `import { createWebBridge } from './web'\nwindow.mayorly ??= createWebBridge()\n${code}` : null),
})

// The renderer on its own, in a browser, with the in-memory bridge.
// Used for fast UI iteration and for screenshots; the overlay window is the real target.
export default defineConfig({
  root: 'src/renderer',
  resolve: { alias: { '@core': resolve('src/core') } },
  define: { __MAYORLY_BUILD__: JSON.stringify(buildInfo()) },
  plugins: [react(), icons(), webCsp(), webBridge()],
  server: { port: 5199, strictPort: true },
  // Built, it is one file: the app has its pages in pieces (main.tsx) beside it on the disk, while the smallest of
  // servers, which is what a built preview is looked at through, drops some of thirty asked for at once.
  build: { rollupOptions: { output: { inlineDynamicImports: true } } },
})
