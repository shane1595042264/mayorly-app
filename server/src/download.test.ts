import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { Hono } from 'hono'
import { beforeEach, expect, it, vi } from 'vitest'
import { FILES, makeDownloads } from './download.js'
import { mountSite } from './site.js'

const releases = 'https://github.com/shane1595042264/mayorly-app/releases'
const API = 'https://api.github.com/repos/shane1595042264/mayorly-app/releases/latest'
const names = {
  mac: 'Mayorly-1.2.3-arm64.dmg', 'mac-intel': 'Mayorly-1.2.3-x64.dmg', windows: 'Mayorly-Setup-1.2.3.exe',
  'windows-portable': 'Mayorly-1.2.3-portable.exe',
  linux: 'Mayorly-1.2.3-x64.AppImage', 'linux-deb': 'Mayorly-1.2.3-x64.deb', 'linux-arm': 'Mayorly-1.2.3-arm64.AppImage',
  'linux-arm-deb': 'Mayorly-1.2.3-arm64.deb', extension: 'mayorly-chrome-extension.zip',
}
const led = (location: string) => new Response(null, { status: 302, headers: { location } })

/** GitHub: the newest release by its version, what is missing in it, and which of its two ways answer. */
function server() {
  const app = new Hono()
  let now = 0
  const git = { version: '1.2.3', without: [] as string[], pages: 'ok' as 'ok' | 'busy' | 'off', api: 'ok' as 'ok' | 'busy' | 'off', slow: null as Promise<void> | null }
  const ask = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input)
    await git.slow
    const how = url === API ? git.api : git.pages
    if (how === 'off') throw new Error('offline')
    if (how === 'busy') return new Response('', { status: url === API ? 403 : 429 })
    if (url === API) return Response.json({ tag_name: `v${git.version}` })
    // As GitHub does: on to that file under the version, there or not.
    if (url.startsWith(`${releases}/latest/download/`)) return led(url.replace('/latest/download/', `/download/v${git.version}/`))
    const name = url.replace(`${releases}/download/v${git.version}/`, '')
    return git.without.includes(name) || !Object.values(FILES).some((f) => f(git.version) === name) ? new Response('', { status: 404 }) : led('https://release-assets.githubusercontent.com/x')
  })
  const d = makeDownloads(ask as unknown as typeof fetch, () => now)
  d.mount(app)
  const get = async (which: string) => { const r = await app.request('/download/' + which); return r.status === 302 ? r.headers.get('location') : r.status }
  return { git, ask, d, at: (value: number) => { now = value }, get, settled: () => new Promise((done) => setTimeout(done, 5)) }
}
const file = (name: string, v = '1.2.3') => `${releases}/download/v${v}/${name}`
beforeEach(() => void vi.spyOn(console, 'log').mockImplementation(() => {}))

it('knows nine files and nothing else, and whoever comes together waits for one look', async () => {
  const { ask, get } = server()
  for (const name of ['unknown', 'toString', 'mac/other']) expect(await get(name)).toBe(404)
  expect(ask).not.toHaveBeenCalled()
  await Promise.all(Object.entries(names).map(async ([which, name]) => expect(await get(which)).toBe(file(name))))
  // Which one is the newest, and whether each of its files is there; the API not once.
  expect(ask).toHaveBeenCalledTimes(10)
  expect(ask.mock.calls.some(([url]) => url === API)).toBe(false)
})

it('goes by the API where the other way says nothing', async () => {
  const { git, ask, get } = server()
  git.pages = 'busy'
  const says = ask.getMockImplementation()!
  // Busy for the question which is the newest alone.
  ask.mockImplementation(async (url) => { git.pages = String(url).includes('/latest/') ? 'busy' : 'ok'; return says(url) })
  expect(await get('mac')).toBe(file(names.mac))
  expect(ask.mock.calls.filter(([url]) => url === API)).toHaveLength(1)
})

it('leads to the list of releases only while nobody says anything at all, and asks again after a minute', async () => {
  const { git, ask, get, at } = server()
  git.pages = 'busy'
  git.api = 'busy'
  expect(await get('mac')).toBe(releases)
  at(59_999)
  expect(await get('mac')).toBe(releases)
  expect(ask).toHaveBeenCalledTimes(2)
  git.pages = 'ok'
  at(60_000)
  expect(await get('mac')).toBe(file(names.mac))
})

it('has the new release within ten minutes, and nobody waits for that', async () => {
  const { git, ask, get, at, settled } = server()
  await get('mac')
  ask.mockClear()
  git.version = '2.0.0'
  at(599_999)
  expect(await get('mac')).toBe(file(names.mac))
  expect(ask).not.toHaveBeenCalled()
  at(600_000)
  let go = () => {}
  git.slow = new Promise((done) => { go = done })
  expect(await get('mac')).toBe(file(names.mac))
  go()
  await settled()
  expect(await get('mac')).toBe(file('Mayorly-2.0.0-arm64.dmg', '2.0.0'))
  // The same one again is one question.
  ask.mockClear()
  at(1_200_000)
  await get('mac')
  await settled()
  expect(ask).toHaveBeenCalledTimes(1)
})

it('keeps what it knows while GitHub is away, and the last there was of what a release has not', async () => {
  const { git, get, at, settled } = server()
  await get('mac')
  for (const [is, t] of [['off', 600_000], ['busy', 700_000]] as const) {
    git.pages = git.api = is
    at(t)
    expect(await get('windows')).toBe(file(names.windows))
    await settled()
  }
  git.pages = git.api = 'ok'
  git.version = '1.3.0'
  git.without = ['Mayorly-1.3.0-arm64.deb']
  at(800_000)
  await get('mac')
  await settled()
  expect([await get('linux-deb'), await get('linux-arm-deb')]).toEqual([file('Mayorly-1.3.0-x64.deb', '1.3.0'), file(names['linux-arm-deb'])])
})

it('looks again for a file of which nothing was said', async () => {
  const { ask, get, at, settled } = server()
  const says = ask.getMockImplementation()!
  ask.mockImplementation(async (url) => (String(url).endsWith('Setup-1.2.3.exe') ? new Response('', { status: 503 }) : says(url)))
  expect([await get('mac'), await get('windows')]).toEqual([file(names.mac), releases])
  ask.mockImplementation(says)
  at(60_000)
  expect(await get('windows')).toBe(file(names.windows))
  await settled()
})

it('is led nowhere but to this repository', async () => {
  for (const to of ['https://example.invalid/releases/download/v9.9.9/latest.yml', 'https://github.com/someone/mayorly-app/releases/download/v9.9.9/latest.yml', `${releases}/download/v9.9.9-x/latest.yml`]) {
    const { git, ask, get } = server()
    git.api = 'busy'
    const says = ask.getMockImplementation()!
    ask.mockImplementation(async (url) => (String(url).includes('/latest/') ? led(to) : says(url)))
    expect(await get('mac')).toBe(releases)
  }
})

it('knows it from the start on, before anybody asks', async () => {
  vi.useFakeTimers()
  try {
    const { git, ask, d, at } = server()
    git.pages = git.api = 'off'
    await d.start()
    git.pages = 'ok'
    at(60_000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(ask).toHaveBeenCalledTimes(12)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(ask).toHaveBeenCalledTimes(12)
  } finally {
    vi.useRealTimers()
  }
})

it('calls each file what the release calls it', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const built = [...read('../../electron-builder.yml').matchAll(/artifactName: (\S+)/g)].map((m) => m[1])
  for (const [which, name] of Object.entries(FILES)) {
    if (which === 'extension') { expect(read('../../.github/workflows/extension.yml')).toContain(`dist/${name('')}`); continue }
    const as = name('${version}').replace(/-(arm64|x64)\./, '-${arch}.').replace(/\.(dmg|exe|AppImage|deb)$/, '.${ext}')
    expect(built, which).toContain(as)
  }
})

// Exercise the actual head even on a checkout where Vite has never run.
function site(path: string) {
  const app = new Hono()
  mountSite(app, 'https://mayorly.test', undefined, fileURLToPath(new URL(path, import.meta.url)))
  return app
}

it('serves the home page with only the early redirect allowed inline, with or without the build', async () => {
  for (const path of ['../../src/site', '../../src/site/absent']) {
    const app = site(path)
    const root = await app.request('/?about')
    const html = await root.text()
    const policy = root.headers.get('content-security-policy')
    expect(html).toContain(path.endsWith('absent') ? 'Try it with sample tasks' : 'Put it on the timer')
    const inline = html.match(/<script>(.*?)<\/script>/)![1]
    expect(inline).toContain("!location.search && localStorage.getItem('mayorly.welcome')")
    expect(html.indexOf(inline)).toBeLessThan(html.indexOf('<body>'))
    expect(policy).toContain(`script-src 'self' 'sha256-${createHash('sha256').update(inline).digest('base64')}'`)
    expect(policy).toContain("style-src 'self'; font-src 'self'; img-src 'self'")
    expect(policy).not.toContain('unsafe-inline')
    expect(root.headers.has('set-cookie')).toBe(false)
    for (const page of ['/privacy', '/terms']) expect(await (await app.request(page)).text()).toContain('/site/reading.css')
    expect(await (await app.request('/site/reading.css')).text()).toContain('prefers-color-scheme: dark')
  }
})

it('shares compression and validators with the app and only serves known files', async () => {
  const app = site('../../src/site')
  const res = await app.request('/', { headers: { 'Accept-Encoding': 'gzip' } })
  expect(res.headers.get('cache-control')).toBe('no-cache')
  expect(gunzipSync(await res.arrayBuffer()).toString()).toContain('Put it on the timer')
  expect((await app.request('/', { headers: { 'If-None-Match': res.headers.get('etag')! } })).status).toBe(304)
  expect((await app.request('/site/pictures/flow.webp')).headers.get('content-type')).toBe('image/webp')
  expect((await app.request('/site/missing.js')).status).toBe(404)
})
