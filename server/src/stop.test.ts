import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, get } from 'node:http'
import type { AddressInfo } from 'node:net'
import { goDown, STOP_MS } from './stop.js'

/** A server with one request in flight, answered by `letGo`, as one held for news is. */
async function held() {
  const did: string[] = []
  let answer = () => {}
  const server = createServer((_q, r) => { answer = () => (did.push('answered'), r.end('ok')) })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const ask = () => new Promise<string>((done) => get(at, (r) => r.resume().on('end', () => done(String(r.statusCode)))).on('error', (e) => done((e as NodeJS.ErrnoException).code ?? 'error')))
  const first = ask()
  await vi.waitFor(() => expect(String(answer)).toContain('answered'))
  return { did, server, ask, first, letGo: () => (did.push('let go'), answer()) }
}

describe('going down', () => {
  beforeEach(() => void vi.spyOn(globalThis, 'setInterval'))
  afterEach(() => void vi.restoreAllMocks())

  it('takes no more, answers who waits, lets work in hand finish, and only then lets go of the database', async () => {
    const h = await held()
    const code = await new Promise<number>((exit) => goDown({
      server: h.server,
      letGo: () => { void h.ask().then((x) => h.did.push(`a new one: ${x}`)); setTimeout(h.letGo, 30) },
      settle: async () => { await new Promise((r) => setTimeout(r, 60)); h.did.push('settled') },
      pool: { end: async () => void h.did.push('pool ended') },
      exit,
    }, 0))
    expect(await h.first).toBe('200')
    expect(code).toBe(0)
    expect(h.did).toEqual(['a new one: ECONNREFUSED', 'let go', 'answered', 'settled', 'pool ended'])
  })

  it('goes all the same when something will not end, and says that it failed when it did', async () => {
    const h = await held()
    const t = Date.now()
    const code = await new Promise<number>((exit) => goDown({ server: h.server, letGo: () => {}, settle: async () => { throw new Error('no') }, pool: { end: async () => {} }, exit }, 1, 80))
    expect([code, Date.now() - t < STOP_MS]).toEqual([1, true])
    h.letGo()
    await h.first
  })

  it('goes at once while it is still waiting for the database', () => {
    const exit = vi.fn()
    goDown({ server: null, letGo: () => {}, settle: async () => {}, pool: { end: async () => {} }, exit }, 0)
    expect(exit).toHaveBeenCalledWith(0)
  })
})
