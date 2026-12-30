import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { print } from './src/site/print'

export default defineConfig({
  root: resolve('src/site'),
  base: '/site/',
  cacheDir: resolve('.scratch/site-vite'),
  resolve: { preserveSymlinks: true },
  server: { port: 5202, strictPort: true },
  build: { outDir: resolve('server/home'), emptyOutDir: true, target: 'safari16', assetsInlineLimit: 0 },
  plugins: [{
    name: 'mayorly-home',
    // The HTML shares three pictures outside the site root. Keep the originals in one place.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.match(/^\/site\/art\/(icon\.tomato|icon\.coin|pet\.tomato\.couch)\.png$/)?.[1]
        if (!name) return next()
        res.setHeader('Content-Type', 'image/png')
        res.end(readFileSync(resolve('src/renderer/src/assets/art', name + '.png')))
      })
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        return print(ctx.server ? html : html.replaceAll('/art/', '../renderer/src/assets/art/'))
      },
    },
  }],
})
