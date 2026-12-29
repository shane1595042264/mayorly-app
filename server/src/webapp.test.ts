import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const dir = mkdtempSync(join(tmpdir(), 'mayorly-web-'))
mkdirSync(join(dir, 'assets'))
writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Mayorly</title>')
writeFileSync(join(dir, 'assets/index-abc.js'), 'console.log(1)\n'.repeat(400))
writeFileSync(join(dir, 'sw.js'), 'self.skipWaiting()')
writeFileSync(join(dir, 'icon-192.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
process.env.MAYORLY_WEB_DIR = dir

const { cookieOf, googleSignsIn, makeUser, req, codeFor, pkce, register } = await import('./test/flow.js')
const { google } = await import('./connector/oauth.js')

beforeAll(() => { google.configured = () => true })

/** From the button to where Google sends the browser back, as one browser does it. */
async function throughGoogle(userId: string, back: Record<string, string> = { code: 'g-code' }, cookie?: string) {
  googleSignsIn(userId)
  const start = await req('/app/signin')
  const state = new URL(start.headers.get('location')!).searchParams.get('state')!
  const mine = cookieOf(start)
  const res = await req(`/oauth/google/callback?${new URLSearchParams({ ...back, state })}`, { headers: { cookie: cookie ?? mine } })
  return { start, res, cookie: mine, to: res.headers.get('location') ?? '' }
}
const claim = (code: string, cookie: string) => req('/app/claim', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ code }) })
const codeIn = (to: string) => new URLSearchParams(to.split('#')[1]).get('code') ?? ''

describe('the page', () => {
  it('is served with a policy that lets it talk to nobody else, and is asked about each time', async () => {
    const res = await req('/app/')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('<title>Mayorly</title>')
    expect(res.headers.get('content-security-policy')).toContain("connect-src 'self'")
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(res.headers.get('cache-control')).toBe('no-cache')
    const again = await req('/app/', { headers: { 'if-none-match': res.headers.get('etag')! } })
    expect(again.status).toBe(304)
  })

  it('packs what is worth it, and keeps for good what never changes', async () => {
    for (const [how, unpack] of [['br', brotliDecompressSync], ['gzip', gunzipSync]] as const) {
      const res = await req('/app/assets/index-abc.js', { headers: { 'accept-encoding': how } })
      expect(res.headers.get('content-encoding')).toBe(how)
      expect(res.headers.get('cache-control')).toContain('immutable')
      const body = Buffer.from(await res.arrayBuffer())
      expect(body.length).toBeLessThan(400)
      expect(unpack(body).toString()).toBe('console.log(1)\n'.repeat(400))
    }
  })

  it('has its icon on every page of the server, also one that says nothing of it', async () => {
    const res = await req('/favicon.ico')
    expect([res.status, res.headers.get('content-type')]).toEqual([200, 'image/png'])
    for (const p of ['/', '/privacy', '/terms']) expect(await (await req(p)).text(), p).toContain('href="/favicon.ico"')
  })

  it('gives the app for a place in it, and nothing for a file there is none of or one outside', async () => {
    expect(await (await req('/app/calendar')).text()).toContain('Mayorly')
    expect((await req('/app/assets/gone.js')).status).toBe(404)
    for (const p of ['/app/../package.json', '/app/%2e%2e/package.json', '/app/..%2fpackage.json']) expect(await (await req(p)).text()).not.toContain('mayorly-api')
    expect((await req('/app?capture=1')).headers.get('location')).toBe('/app/?capture=1')
  })
})

describe('signing in from it', () => {
  it('ends in a code in the address, which the same browser trades once for a session', async () => {
    const id = await makeUser()
    const { to, cookie, start } = await throughGoogle(id)
    expect(start.headers.get('set-cookie')).toMatch(/HttpOnly/i)
    expect(to).toMatch(/^\/app\/#code=/)
    const res = await claim(codeIn(to), cookie)
    expect(res.status).toBe(200)
    const { token, user } = (await res.json()) as { token: string; user: { id: string } }
    expect(user.id).toBe(id)
    expect((await req('/auth/me', { headers: { authorization: `Bearer ${token}` } })).status).toBe(200)
    // Again, it is worth nothing.
    expect((await claim(codeIn(to), cookie)).status).toBe(400)
  })

  it('gives nothing to another browser, neither for the answer nor for the code', async () => {
    const id = await makeUser()
    const other = cookieOf(await req('/app/signin'))
    expect((await throughGoogle(id, { code: 'g-code' }, other)).to).toBe('/app/#signin=again')
    const mine = await throughGoogle(id)
    expect((await claim(codeIn(mine.to), other)).status).toBe(400)
    expect((await claim(codeIn(mine.to), '')).status).toBe(400)
    expect((await claim('nonsense', mine.cookie)).status).toBe(400)
  })

  it('says it when it was cancelled', async () => {
    expect((await throughGoogle(await makeUser(), { error: 'access_denied' })).to).toBe('/app/#signin=cancelled')
  })

  it("leaves the agents' own sign-in through the same address as it was", async () => {
    const id = await makeUser()
    const client = (await register()).body
    const { to, code } = await codeFor(id, client.client_id, pkce().challenge)
    expect(to.origin).toBe('https://claude.ai')
    expect(code).toMatch(/^myc_/)
  })
})

describe('Android in the system browser', () => {
  const trade = (code: string, verifier: string) => req('/phone/claim', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, verifier }),
  })
  async function phone() {
    const id = await makeUser()
    googleSignsIn(id)
    const { challenge, verifier } = pkce()
    const start = await req(`/phone/signin?challenge=${challenge}`)
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!
    const res = await req(`/oauth/google/callback?code=g-code&state=${state}`)
    const url = new URL(res.headers.get('location')!)
    expect(url.href).toMatch(/^mayorly:\/\/signed-in\?code=[\w-]{43}$/)
    return { code: url.searchParams.get('code')!, verifier, id }
  }

  it('requires the original verifier and consumes the code once', async () => {
    const { code, verifier, id } = await phone()
    expect((await trade(code, pkce().verifier)).status).toBe(400)
    const both = await Promise.all([trade(code, verifier), trade(code, verifier)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 400])
    const session = await both.find((r) => r.ok)!.json() as { token: string; user: { id: string } }
    expect(session.user.id).toBe(id)
    expect((await req('/auth/me', { headers: { authorization: `Bearer ${session.token}` } })).status).toBe(200)
  })

  it('expires at one minute', async () => {
    const { code, verifier } = await phone()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
    try {
      expect((await trade(code, verifier)).status).toBe(400)
    } finally {
      clock.mockRestore()
    }
  })

  it('refuses a missing challenge and never returns an app code for a browser state', async () => {
    expect((await req('/phone/signin')).status).toBe(400)
    const { to } = await throughGoogle(await makeUser())
    expect(to).toMatch(/^\/app\/#code=/)
    expect((await trade(codeIn(to), pkce().verifier)).status).toBe(400)
  })
})
