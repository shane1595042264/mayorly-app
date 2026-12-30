import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { cookieOf, googleSignsIn, makeUser } = await import('./test/flow.js')
const { app } = await import('./app.js')
const { google, PUBLIC_URL } = await import('./connector/oauth.js')
const { ourOrigin, webUrl } = await import('./hosts.js')

beforeAll(() => { google.configured = () => true })
afterEach(() => { delete process.env.WEB_URL })

const WEB = 'https://web.mayorly.test'

describe('two addresses of one server', () => {
  it('has the one it always had while there is no other, wherever it is run', async () => {
    expect(webUrl()).toBe(PUBLIC_URL)
    googleSignsIn(await makeUser())
    // A computer of a developer's: nothing goes off to the real server.
    const start = await app.request('http://127.0.0.1:8080/app/signin')
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!
    const back = await app.request(`http://127.0.0.1:8080/oauth/google/callback?${new URLSearchParams({ code: 'g', state })}`, { headers: { cookie: cookieOf(start) } })
    expect(back.headers.get('location')).toMatch(/^\/app\/#code=/)
  })

  it('hands a sign-in on to the address it began at, where the cookie is, and Google hears of one alone', async () => {
    process.env.WEB_URL = `${WEB}/`
    googleSignsIn(await makeUser())
    const start = await app.request(`${WEB}/app/signin`)
    const to = new URL(start.headers.get('location')!)
    expect(to.searchParams.get('redirect_uri')).toBe(`${PUBLIC_URL}/oauth/google/callback`)
    const query = new URLSearchParams({ code: 'g-code', state: to.searchParams.get('state')! })
    // Google comes back to the address it knows, where this browser has no cookie.
    const passed = await app.request(`${PUBLIC_URL}/oauth/google/callback?${query}`)
    expect(passed.status).toBe(302)
    expect(passed.headers.get('location')).toBe(`${WEB}/oauth/google/callback?${query}`)
    const home = await app.request(passed.headers.get('location')!, { headers: { cookie: cookieOf(start) } })
    expect(home.headers.get('location')).toMatch(/^\/app\/#code=/)
    // Somebody else's browser gets nowhere with it there either.
    expect((await app.request(passed.headers.get('location')!)).headers.get('location')).toBe('/app/#signin=again')
  })

  it('goes on as ever for one that began at the old address, and hands nothing on to one it does not know', async () => {
    process.env.WEB_URL = WEB
    googleSignsIn(await makeUser())
    const start = await app.request(`${PUBLIC_URL}/app/signin`)
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!
    const back = await app.request(`${PUBLIC_URL}/oauth/google/callback?${new URLSearchParams({ code: 'g-code', state })}`, { headers: { cookie: cookieOf(start) } })
    expect(back.headers.get('location')).toMatch(/^\/app\/#code=/)
    // The address is in what was signed: with another one written into it, it is nobody's.
    const [h, , s] = state.split('.')
    const forged = `${h}.${Buffer.from(JSON.stringify({ iss: PUBLIC_URL, aud: 'web-signin', at: 'https://evil.test', n: 'x', b: 'y' })).toString('base64url')}.${s}`
    expect((await app.request(`${PUBLIC_URL}/oauth/google/callback?${new URLSearchParams({ code: 'g', state: forged })}`)).headers.get('location')).toBe('/app/#signin=again')
  })

  it('sends www on to the plain address with all that was asked for, and leaves any other alone', async () => {
    process.env.WEB_URL = 'https://mayorly.test'
    const to = await app.request('https://www.mayorly.test/app/?tab=calendar')
    expect([to.status, to.headers.get('location')]).toEqual([308, 'https://mayorly.test/app/?tab=calendar'])
    // Two slashes stay a path of ours, and are no way to somebody else's address.
    expect((await app.request('https://www.mayorly.test//evil.test/x')).headers.get('location')).toBe('https://mayorly.test//evil.test/x')
    expect((await app.request('https://mayorly.test/privacy')).status).toBe(200)
    expect((await app.request(`${PUBLIC_URL}/privacy`)).status).toBe(200)
  })

  it('knows its own pages at both', () => {
    process.env.WEB_URL = WEB
    expect([ourOrigin(WEB), ourOrigin(new URL(PUBLIC_URL).origin), ourOrigin('https://evil.test'), ourOrigin(undefined)]).toEqual([true, true, false, false])
  })
})
