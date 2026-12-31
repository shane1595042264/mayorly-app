import type { Hono } from 'hono'

const repo = 'shane1595042264/mayorly-app'
const releases = `https://github.com/${repo}/releases`
const files = new Map([
  ['mac', /^Mayorly-\d+\.\d+\.\d+-arm64\.dmg$/],
  ['mac-intel', /^Mayorly-\d+\.\d+\.\d+-x64\.dmg$/],
  ['windows', /^Mayorly-Setup-\d+\.\d+\.\d+\.exe$/],
  ['windows-portable', /^Mayorly-\d+\.\d+\.\d+-portable\.exe$/],
  ['linux', /^Mayorly-\d+\.\d+\.\d+-x64\.AppImage$/],
  ['linux-deb', /^Mayorly-\d+\.\d+\.\d+-x64\.deb$/],
  ['linux-arm', /^Mayorly-\d+\.\d+\.\d+-arm64\.AppImage$/],
  ['linux-arm-deb', /^Mayorly-\d+\.\d+\.\d+-arm64\.deb$/],
  ['extension', /^mayorly-chrome-extension\.zip$/],
])

export function mountDownloads(app: Hono<any>, ask = fetch, now = Date.now) {
  let next = 0
  let latest = new Map<string, string>()
  let pending: Promise<void> | undefined

  async function refresh() {
    const response = await ask(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { 'User-Agent': 'Mayorly', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return
    const { assets } = await response.json() as { assets: { name: string; browser_download_url: string }[] }
    const found = new Map<string, string>()
    for (const { name, browser_download_url: url } of assets) {
      if (!url.startsWith(releases + '/download/') || !url.endsWith('/' + name)) continue
      for (const [which, pattern] of files) if (pattern.test(name)) found.set(which, url)
    }
    if (found.size) latest = found
  }

  app.get('/download/:which', async (c) => {
    const which = c.req.param('which')
    if (!files.has(which)) return c.notFound()
    // All platforms wait for the same request. A failed check leaves the last good release in place.
    const at = now()
    if (!pending && at >= next) {
      next = at + 600_000
      pending = refresh().catch(() => {}).finally(() => { pending = undefined })
    }
    await pending
    c.header('Cache-Control', 'no-store')
    return c.redirect(latest.get(which) ?? releases, 302)
  })
}
