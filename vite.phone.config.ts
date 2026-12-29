import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { buildInfo } from './build-info'
import { icons } from './vite.icons'

// The phone app's web layer: src/phone, built into mobile/www, which Capacitor wraps for iOS
// and Android. `npm run phone` serves it at localhost:5200 for a browser (?demo for
// sample data); `npm run ship:ios` builds it into the app on the phone.
/** The app's own native code: plugins that live in the iOS project rather than in a package. */
const NATIVE_FILES = ['mobile/ios/App/App/WatchPlugin.swift', 'mobile/ios/App/App/AuthSession.swift', 'mobile/ios/App/App/Dictation.swift', 'mobile/ios/App/App/SceneDelegate.swift', 'mobile/ios/App/App/Info.plist', 'mobile/ios/App/App/LiveActivity.swift', 'mobile/ios/App/App/Screenshot.swift', 'mobile/ios/App/App/AppleSignIn.swift', 'mobile/ios/App/App/BirthdaysPlugin.swift', 'mobile/ios/App/App/DatesPlugin.swift', 'mobile/ios/App/App/SiriPlugin.swift', 'mobile/ios/App/App/SiriDesk.swift', 'mobile/ios/App/App/SiriIntents.swift', 'mobile/ios/App/App/DeskActivity.swift', 'mobile/ios/App/App/DeskAttributes.swift', 'mobile/ios/App/DeskWidget/DeskWidget.swift', 'mobile/ios/App/App/App.entitlements',
  // What the app, its widgets and its share sheet have between them, and those two.
  'mobile/ios/App/App/Kept.swift', 'mobile/ios/App/App/Shown.swift', 'mobile/ios/App/App/SiriServer.swift', 'mobile/ios/App/App/KeptPlugin.swift', 'mobile/ios/App/App/DeskButtons.swift', 'mobile/ios/App/App/DeskPress.swift',
  'mobile/ios/App/DeskWidget/HomeWidgets.swift', 'mobile/ios/App/DeskWidget/Info.plist', 'mobile/ios/App/DeskWidget/DeskWidget.entitlements',
  'mobile/ios/App/ShareTask/ShareTask.swift', 'mobile/ios/App/ShareTask/SharedText.swift', 'mobile/ios/App/ShareTask/Info.plist', 'mobile/ios/App/ShareTask/ShareTask.entitlements',
  // What goes on while the page is closed, and what of Mayorly is in Control Center and in the phone's search.
  'mobile/ios/App/App/AppDelegate.swift', 'mobile/ios/App/App/Refresh.swift', 'mobile/ios/App/App/PushToken.swift', 'mobile/ios/App/App/Found.swift', 'mobile/ios/App/App/PocketPlugin.swift', 'mobile/ios/App/App/DeskControls.swift', 'mobile/ios/App/DeskWidget/Controls.swift',
  // A task's alarm, and what rings at a place.
  'mobile/ios/App/App/AlarmPlugin.swift', 'mobile/ios/App/App/PlacePlugin.swift',
  'src/phone/public/focus-done.wav',
]

/**
 * Which native shell this web layer needs: the Capacitor packages and their versions, and the
 * app's own native code. A bundle sent over the air only goes to a phone whose installed app has
 * the same; anything else waits for an install (npm run ship:ios).
 */
const packages: Record<string, string> = JSON.parse(readFileSync('package.json', 'utf8')).devDependencies

function androidFiles() {
  const root = 'mobile/android'
  const main = 'app/src/main'
  // cap sync copies the page and generates its own settings. Neither belongs in the id.
  const files = readdirSync(join(root, main), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).replaceAll('\\', '/'))
    .filter((f) => !/\/main\/assets\/(public\/|capacitor\.(config|plugins)\.json$)/.test(f) && !f.endsWith('/res/xml/config.xml') && !f.endsWith('/.DS_Store'))
  const gradle = [root, root + '/app'].flatMap((dir) => readdirSync(dir)
    .filter((name) => name.endsWith('.gradle') && !name.startsWith('capacitor.')).map((name) => dir + '/' + name))
  return [...files, ...gradle, root + '/gradle.properties', root + '/gradle/wrapper/gradle-wrapper.properties',
    'capacitor.config.json', ...readdirSync('src/phone/public').filter((f) => f.endsWith('.wav')).map((f) => 'src/phone/public/' + f)].sort()
}

export function shell(platform: 'ios' | 'android' = 'ios', deps = packages): string {
  const omit = platform === 'ios' ? '@capacitor/android' : '@capacitor/ios'
  const native = Object.entries(deps).filter(([name]) => name.startsWith('@capacitor/') && name !== '@capacitor/cli' && name !== omit).sort().map(([n, v]) => `${n}@${v}`).join(',')
  const h = createHash('sha256').update(native)
  for (const f of platform === 'ios' ? NATIVE_FILES : androidFiles()) {
    if (platform === 'android') h.update(f + '\0')
    h.update(readFileSync(f))
  }
  return h.digest('hex').slice(0, 12)
}

/**
 * MAYORLY_WEB=1: the same page for a browser, which mayorly-api serves at /app/ (server/src/webapp.ts, made by
 * server/scripts/deploy.mjs): it talks to where it came from, may be installed, and opens with no network (src/phone/sw.js).
 */
const WEB = !!process.env.MAYORLY_WEB
const MANIFEST = {
  id: '/app/', name: 'Mayorly', short_name: 'Mayorly', description: 'The only to-do app you will ever need: your tasks, your day and one timer.',
  start_url: './', scope: './', display: 'standalone', background_color: '#0e0d0c', theme_color: '#0e0d0c', categories: ['productivity'],
  icons: [
    { src: './icon-192.png', sizes: '192x192', type: 'image/png' }, { src: './icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: './maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  shortcuts: [{ name: 'New task', url: './?capture=1' }, { name: 'Calendar', url: './?tab=calendar' }],
  // On Android and a Chromebook, Mayorly is where any app shares to: the words wait in the box.
  share_target: { action: './', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
}
const ICONS = ['icon-192.png', 'icon-512.png', 'maskable-512.png', 'touch-180.png']

/** What a browser needs beside the page itself. */
const forWeb = (commit: string): Plugin => ({
  name: 'phone-web',
  enforce: 'post',
  transformIndexHtml: (html) => ({
    // A browser's page may be made bigger by hand.
    html: html.replace(', user-scalable=no', '').replace('<title>Mayorly</title>', '<title>Mayorly</title>\n    <meta name="description" content="Your tasks, your day and one timer, in any browser." />'),
    tags: [
      { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'icon', href: './icon-192.png' }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'apple-touch-icon', href: './touch-180.png' }, injectTo: 'head' },
      { tag: 'meta', attrs: { name: 'apple-mobile-web-app-capable', content: 'yes' }, injectTo: 'head' },
      { tag: 'meta', attrs: { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' }, injectTo: 'head' },
    ],
  }),
  generateBundle(_, bundle) {
    this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: JSON.stringify(MANIFEST) })
    for (const f of ICONS) this.emitFile({ type: 'asset', fileName: f, source: readFileSync(`build/web/${f}`) })
    // Kept from the first visit: all it takes to open. The search's table of words comes as somebody searches, and Anthropic's
    // library never, since no AI key is ever in a browser.
    const sdk = (f: string) => ((c) => c.type === 'chunk' && Object.keys(c.modules).some((m) => m.includes('/@anthropic-ai/sdk/')))(bundle[f])
    const files = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !/settings-words|\.woff$|\.map$/.test(f) && !sdk(f))
    const all = ['./', 'manifest.webmanifest', ...ICONS, ...files]
    const version = createHash('sha256').update(commit + all.join()).digest('hex').slice(0, 12)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync('src/phone/sw.js', 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(all)) })
  },
})

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const build = buildInfo(true)
  const id = shell()
  const android = WEB ? '' : shell('android')
  return {
    root: resolve('src/phone'),
    base: './',
    // phone.json beside index.html says what this bundle is; the release workflow makes the
    // over-the-air manifest from it.
    plugins: [react(), icons(), ...(WEB ? [forWeb(build.commit)] : []), {
      name: 'phone-meta',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'phone.json', source: JSON.stringify({ version: build.version, commit: build.commit, builtAt: build.builtAt, shell: id, android }) })
      },
    }],
    resolve: { alias: { '@core': resolve('src/core') } },
    define: {
      __MAYORLY_BUILD__: JSON.stringify(build),
      __API_URL__: WEB ? 'location.origin' : JSON.stringify(env.MAIN_VITE_API_URL ?? ''),
      __WEB__: JSON.stringify(WEB),
      __PHONE_SHELL__: JSON.stringify(id),
      __ANDROID_SHELL__: JSON.stringify(android),
    },
    build: { outDir: resolve('mobile/www'), emptyOutDir: true, target: 'safari16', assetsInlineLimit: 0 },
    server: { port: 5200, host: true },
  }
})
