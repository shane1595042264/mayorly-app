import { afterEach, describe, expect, it, vi } from 'vitest'

const token = vi.hoisted(() => ({ is: 'made-up' as string | null }))
vi.mock('./account', () => ({ sessionToken: () => token.is }))
vi.mock('./platform', () => ({ web: false, API_URL: 'https://api.test', native: true }))

import { endSession, readSignedIn, signedInRows } from './signedin'

const NOW = Date.parse('2026-12-22T16:00:00Z')
afterEach(() => { vi.unstubAllGlobals(); token.is = 'made-up' })

describe('who is signed in', () => {
  it('has this phone first and says what each is and when it was seen', () => {
    const at = '2026-10-01T00:00:00Z'
    expect(signedInRows({
      devices: [
        { id: 'b', name: 'MacBook', system: 'mac', since: at, seen: '2026-12-22T15:40:00Z', here: false },
        { id: 'a', name: 'My iPhone', system: 'ios', since: at, seen: '2026-12-22T15:59:00Z', here: true },
        { id: 'c', name: null, system: 'windows', since: at, seen: '2026-12-22T11:00:00Z', here: false },
        { id: 'd', name: null, system: null, since: at, seen: '2026-12-21T15:00:00Z', here: false },
      ],
      assistants: [{ id: 'm', name: 'Claude', since: at, seen: '2026-12-12T16:00:00Z' }],
    }, NOW).map((r) => `${r.name}: ${r.what}`)).toEqual([
      'My iPhone: iPhone, this phone', 'MacBook: Mac, seen within the hour', 'Windows PC: seen 5 h ago', 'A device: seen 1 day ago', 'Claude: connected assistant, seen 10 days ago',
    ])
  })
  it('is read and ended with this phone’s own session', async () => {
    const asked: [string, string | undefined, string][] = []
    vi.stubGlobal('fetch', async (url: string, o: { method: string; headers: { Authorization: string } }) => {
      asked.push([url, o.method, o.headers.Authorization])
      return o.method === 'GET' ? new Response(JSON.stringify({ devices: [] })) : new Response('{}', { status: 404 })
    })
    expect(await readSignedIn()).toEqual({ devices: [], assistants: [] })
    // One that is gone already is no failure.
    await endSession('a/b')
    expect(asked).toEqual([['https://api.test/auth/sessions', 'GET', 'Bearer made-up'], ['https://api.test/auth/sessions/a%2Fb', 'DELETE', 'Bearer made-up']])
  })
  it('says in words what went wrong', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    await expect(readSignedIn()).rejects.toThrow('The server answered 503. Try again in a moment.')
    vi.stubGlobal('fetch', async () => { throw new TypeError('Load failed') })
    await expect(endSession('a')).rejects.toThrow('Mayorly could not be reached. Try again with a connection.')
    token.is = null
    await expect(readSignedIn()).rejects.toThrow('This phone is signed out.')
  })
})
