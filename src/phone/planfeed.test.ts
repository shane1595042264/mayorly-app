import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const here = vi.hoisted(() => ({ token: 'made-up' as string | null }))
vi.mock('./account', () => ({ sessionToken: () => here.token }))
vi.mock('./platform', () => ({ API_URL: 'https://api.example.com', native: false, web: false, thisDevice: 'this iPhone' }))
import { door, feed, feedAt } from './planfeed'

const asked: { url: string; method?: string; auth?: string }[] = []
const answer = (body: unknown, status = 200) => vi.stubGlobal('fetch', async (url: string, o: RequestInit) => {
  asked.push({ url, method: o.method, auth: (o.headers as Record<string, string>).Authorization })
  return { ok: status < 400, status, json: async () => body }
})
beforeEach(() => { asked.length = 0; here.token = 'made-up' })
afterEach(() => vi.unstubAllGlobals())

describe("the plan's address for another calendar", () => {
  it('is asked for, made, made anew and taken away', async () => {
    answer({ token: null })
    expect(await feed('get')).toBeNull()
    answer({ token: 'abc' })
    expect([await feed('create'), await feed('rotate')]).toEqual(['https://api.example.com/cal/abc.ics', 'https://api.example.com/cal/abc.ics'])
    answer({ ok: true })
    expect(await feed('drop')).toBeNull()
    expect(asked.map((a) => `${a.method} ${a.url.replace('https://api.example.com', '')}`)).toEqual(['GET /cal/feed', 'POST /cal/feed', 'POST /cal/feed/rotate', 'DELETE /cal/feed'])
    expect(new Set(asked.map((a) => a.auth))).toEqual(new Set(['Bearer made-up']))
    expect(feedAt(null)).toBeNull()
  })
  it('and so is the one that adds a task', async () => {
    answer({ token: 'abc' })
    expect([await door('get'), await door('create'), await door('rotate')]).toEqual(Array(3).fill('https://api.example.com/add/abc'))
    answer({ ok: true })
    expect(await door('drop')).toBeNull()
    expect(asked.map((a) => `${a.method} ${a.url.replace('https://api.example.com', '')}`)).toEqual(['GET /add/address', 'POST /add/address', 'POST /add/address/rotate', 'DELETE /add/address'])
  })
  it('says why there is none', async () => {
    answer({}, 401)
    await expect(feed('get')).rejects.toThrow('The sign-in on this iPhone has ended')
    answer({}, 503)
    await expect(feed('get')).rejects.toThrow('The server answered 503')
    vi.stubGlobal('fetch', async () => { throw new TypeError('no network') })
    await expect(feed('get')).rejects.toThrow('could not be reached')
    here.token = null
    await expect(feed('get')).rejects.toThrow('This phone is signed out.')
  })
})
