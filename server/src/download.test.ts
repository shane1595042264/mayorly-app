import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { Hono } from 'hono'
import { expect, it, vi } from 'vitest'
import { mountDownloads } from './download.js'
import { mountSite } from './site.js'

const releases = 'https://github.com/shane1595042264/mayorly-app/releases'
const file = (name: string) => ({ name, browser_download_url: releases + '/download/v1.2.3/' + name })
const names = {
  mac: 'Mayorly-1.2.3-arm64.dmg', 'mac-intel': 'Mayorly-1.2.3-x64.dmg', windows: 'Mayorly-Setup-1.2.3.exe',
  'windows-portable': 'Mayorly-1.2.3-portable.exe',
  linux: 'Mayorly-1.2.3-x64.AppImage', 'linux-deb': 'Mayorly-1.2.3-x64.deb', 'linux-arm': 'Mayorly-1.2.3-arm64.AppImage',
  'linux-arm-deb': 'Mayorly-1.2.3-arm64.deb', extension: 'mayorly-chrome-extension.zip',
}
function server() {
  const app = new Hono()
  let now = 0
  const ask = vi.fn<typeof fetch>()
  mountDownloads(app, ask, () => now)
  return { ask, at: (value: number) => { now = value }, get: (which: string) => app.request('/download/' + which) }
}

it('only knows those nine files, and concurrent requests ask GitHub once', async () => {
  const { ask, get } = server()
  for (const name of ['unknown', 'toString', 'mac/other']) expect((await get(name)).status).toBe(404)
  expect(ask).not.toHaveBeenCalled()
  ask.mockResolvedValueOnce(Response.json({ assets: [file('Mayorly-1.2.3.exe'), ...Object.values(names).map(file)] }))
  await Promise.all(Object.entries(names).map(async ([which, name]) => {
    const res = await get(which)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(file(name).browser_download_url)
  }))
  expect(ask).toHaveBeenCalledOnce()
  expect(ask.mock.calls[0][0]).toBe('https://api.github.com/repos/shane1595042264/mayorly-app/releases/latest')
})

it('waits ten minutes after failure too and keeps the last good answer until the next release', async () => {
  const { ask, get, at } = server()
  const target = async () => (await get('mac')).headers.get('location')
  ask.mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ assets: [file(names.mac)] }))
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce(Response.json({ assets: [file('Mayorly-2.0.0-arm64.dmg')] }))
  expect(await target()).toBe(releases)
  at(599_999)
  expect(await target()).toBe(releases)
  expect(ask).toHaveBeenCalledOnce()
  for (const t of [600_000, 1_199_999, 1_200_000, 1_800_000]) {
    at(t)
    expect(await target()).toBe(file(names.mac).browser_download_url)
    expect((await get('windows')).headers.get('location')).toBe(releases)
  }
  at(2_400_000)
  expect(await target()).toBe(file('Mayorly-2.0.0-arm64.dmg').browser_download_url)
  expect(ask).toHaveBeenCalledTimes(5)
})

it('cannot send a visitor to another repository or to a similarly named file', async () => {
  const { ask, get } = server()
  ask.mockResolvedValueOnce(Response.json({ assets: [
    { name: names.mac, browser_download_url: 'https://example.invalid/' + names.mac },
    { name: names['windows-portable'], browser_download_url: 'https://example.invalid/' + names['windows-portable'] },
    file(names.mac + '.blockmap'), file(names['windows-portable'] + '.blockmap'),
  ] }))
  expect((await get('mac')).headers.get('location')).toBe(releases)
  expect((await get('windows-portable')).headers.get('location')).toBe(releases)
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
