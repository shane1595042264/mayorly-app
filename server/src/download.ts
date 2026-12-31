import type { Hono } from 'hono'

// What the download buttons lead to (MAYOR-196): the file itself, out of the newest release. Which release that is GitHub
// says here as it says it to an installer: the address of a file of "the latest release" leads on to that file under its
// version. Its API says it too, but only sixty times an hour to an address without an account, and this server shares its
// own with others at Railway: on 31 December 2026, minutes after a start, every button led to the list of releases
// instead. So the API is asked only where the other way says nothing.

const repo = 'shane1595042264/mayorly-app'
const releases = `https://github.com/${repo}/releases`
const VERSION = new RegExp(`^${releases.replaceAll('.', '\\.')}/download/v(\\d+\\.\\d+\\.\\d+)/`)
/** What a release calls each (electron-builder.yml, scripts/extension-zip.mts). */
export const FILES: Record<string, (v: string) => string> = {
  mac: (v) => `Mayorly-${v}-arm64.dmg`,
  'mac-intel': (v) => `Mayorly-${v}-x64.dmg`,
  windows: (v) => `Mayorly-Setup-${v}.exe`,
  'windows-portable': (v) => `Mayorly-${v}-portable.exe`,
  linux: (v) => `Mayorly-${v}-x64.AppImage`,
  'linux-deb': (v) => `Mayorly-${v}-x64.deb`,
  'linux-arm': (v) => `Mayorly-${v}-arm64.AppImage`,
  'linux-arm-deb': (v) => `Mayorly-${v}-arm64.deb`,
  extension: () => 'mayorly-chrome-extension.zip',
}
/** So long the newest release is taken for the newest, and so long after a look that came to nothing it is looked for again. */
const FRESH_MS = 10 * 60_000
const AGAIN_MS = 60_000

export function makeDownloads(ask = fetch, now = Date.now) {
  let next = -Infinity
  let version = ''
  /** One that the newest release has not (nothing holds a release back but the Mac, Windows and the phone's page) stays what it was. */
  const latest = new Map<string, string>()
  let pending: Promise<void> | undefined
  let said = ''
  const say = (text: string) => {
    if (text !== said) console.log(`[download] ${text}`)
    said = text
  }

  /** Where an address leads, without going there. */
  const head = (url: string) => ask(url, { method: 'HEAD', redirect: 'manual', headers: { 'User-Agent': 'Mayorly' }, signal: AbortSignal.timeout(5_000) })
  const why = (x: unknown) => (x instanceof Error ? x.message : String(x))
  async function newest(): Promise<string> {
    const led = await head(`${releases}/latest/download/latest.yml`).then((r) => VERSION.exec(r.headers.get('location') ?? '')?.[1] ?? r.status, why)
    if (typeof led === 'string' && /^\d+\.\d+\.\d+$/.test(led)) return led
    const r = await ask(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { 'User-Agent': 'Mayorly', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(5_000) })
    const tag = r.ok ? /^v(\d+\.\d+\.\d+)$/.exec(String(((await r.json()) as { tag_name?: unknown }).tag_name))?.[1] : undefined
    if (tag) return tag
    throw new Error(`GitHub does not say which release is the newest: ${led}, and its API ${r.status}`)
  }
  async function look(): Promise<void> {
    next = now() + AGAIN_MS
    const v = await newest()
    if (v !== version) {
      const all = await Promise.all(Object.entries(FILES).map(async ([which, name]) => {
        const url = `${releases}/download/v${v}/${name(v)}`
        const status = await head(url).then((r) => r.status, () => 0)
        if (status === 302 || status === 200) latest.set(which, url)
        return { which, status }
      }))
      const unsure = all.filter((x) => ![200, 302, 404].includes(x.status))
      if (unsure.length) return say(`v${v} is the newest; GitHub says nothing of ${unsure.map((x) => `${x.which} (${x.status})`).join(', ')}`)
      version = v
      const none = all.filter((x) => x.status === 404).map((x) => x.which)
      say(`v${v} is the newest${none.length ? `, without ${none.join(', ')}` : ''}`)
    }
    next = now() + FRESH_MS
  }
  /** Looked for again where that was a while ago. Whoever comes meanwhile waits for the same look. */
  function fresh(): Promise<void> {
    if (!pending && now() >= next) pending = look().catch((err) => say(why(err))).finally(() => { pending = undefined })
    return pending ?? Promise.resolve()
  }

  return {
    mount(app: Hono<any>) {
      app.get('/download/:which', async (c) => {
        const which = c.req.param('which')
        if (!Object.hasOwn(FILES, which)) return c.notFound()
        const looks = fresh()
        // What is known does at once: a release out for a few seconds is no reason to wait.
        if (!latest.has(which)) await looks
        c.header('Cache-Control', 'no-store')
        return c.redirect(latest.get(which) ?? releases, 302)
      })
    },
    /** As the server starts, so that the first to come need not wait for it, and until it is known. */
    async start(): Promise<void> {
      await fresh()
      if (!version) setTimeout(() => void this.start(), AGAIN_MS).unref()
    },
  }
}

/** This server's. */
const ours = makeDownloads()
export const mountDownloads = (app: Hono<any>) => ours.mount(app)
export const startDownloads = () => ours.start()
