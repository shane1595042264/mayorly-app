import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { createServer, type Http2Server, type IncomingHttpHeaders, type ServerHttp2Session } from 'node:http2'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apnsOf, type Push } from './apns.js'

const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const KEY = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const TOKEN = 'ab'.repeat(32)
const wake: Push = { token: TOKEN, built: true, kind: 'background', body: { aps: { 'content-available': 1 } }, until: Date.UTC(2026, 11, 28, 18), topic: 'desk' }

/** Apple, as far as this goes: it writes down what came and answers as told. */
async function apple(answer: (n: number, h: IncomingHttpHeaders) => { status: number; reason?: string } | null = () => ({ status: 200 })) {
  const heard: { headers: IncomingHttpHeaders; body: unknown }[] = []
  const lines = new Set<ServerHttp2Session>()
  const server: Http2Server = createServer()
  server.on('session', (s) => lines.add(s))
  server.on('stream', (stream, headers) => {
    let text = ''
    stream.setEncoding('utf8')
    stream.on('error', () => {})
    stream.on('data', (d) => { text += d })
    stream.on('end', () => {
      heard.push({ headers, body: JSON.parse(text) })
      const a = answer(heard.length, headers)
      if (!a) return stream.session?.destroy()
      stream.respond({ ':status': a.status })
      stream.end(a.reason ? JSON.stringify({ reason: a.reason }) : '')
    })
  })
  await new Promise<void>((up) => server.listen(0, '127.0.0.1', up))
  const host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const apns = apnsOf({ APNS_KEY: KEY, APNS_KEY_ID: 'KEY1234567', APNS_TEAM_ID: 'TEAM123456', APNS_HOST: host })!
  open.push(() => { apns.close(); server.close() })
  return { heard, lines, apns, host }
}
const open: (() => void)[] = []
afterEach(() => { for (const f of open.splice(0)) f() })

describe('what is said to Apple', () => {
  it('is that there is something new, as this server, over one connection', async () => {
    const { heard, lines, apns } = await apple()
    expect(await Promise.all([apns.send(wake), apns.send(wake)])).toEqual(['sent', 'sent'])
    expect(await apns.send({ ...wake, kind: 'liveactivity', body: { aps: { event: 'update' } }, topic: undefined })).toBe('sent')
    expect(lines.size).toBe(1)
    const { headers, body } = heard[0]
    expect(body).toEqual({ aps: { 'content-available': 1 } })
    expect(headers).toMatchObject({ ':path': `/3/device/${TOKEN}`, 'apns-topic': 'app.mayorly', 'apns-push-type': 'background', 'apns-priority': '5', 'apns-expiration': String(Date.UTC(2026, 11, 28, 18) / 1000), 'apns-collapse-id': 'desk' })
    expect(heard[2].headers).toMatchObject({ 'apns-topic': 'app.mayorly.push-type.liveactivity', 'apns-push-type': 'liveactivity', 'apns-priority': '10' })
    const [head, claims, signature] = String(headers.authorization).replace('bearer ', '').split('.')
    const read = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString()) as Record<string, unknown>
    expect(read(head)).toEqual({ alg: 'ES256', kid: 'KEY1234567' })
    expect(read(claims)).toEqual({ iss: 'TEAM123456', iat: expect.any(Number) })
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: createPublicKey(pair.publicKey.export({ type: 'spki', format: 'pem' })), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true)
    // Apple refuses a server that makes itself a new token for each.
    expect(new Set(heard.map((x) => x.headers.authorization)).size).toBe(1)
  })

  it('is said again on a new connection where the one kept had died, and with a new token where ours had run out', async () => {
    const dies = await apple((n) => (n === 2 ? null : { status: 200 }))
    await dies.apns.send(wake)
    expect(await dies.apns.send(wake)).toBe('sent')
    expect([dies.heard.length, dies.lines.size]).toEqual([3, 2])
    const old = await apple((n) => (n === 1 ? { status: 403, reason: 'ExpiredProviderToken' } : { status: 200 }))
    expect(await old.apns.send(wake)).toBe('sent')
  })

  it('goes to the other of Apple\'s two where the phone was wrong about who installed it', async () => {
    const [store, built] = [await apple(), await apple(() => ({ status: 400, reason: 'BadDeviceToken' }))]
    const apns = apnsOf({ APNS_KEY: KEY, APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T' }, { store: store.host, built: built.host })!
    open.push(() => apns.close())
    expect(await apns.send(wake)).toBe('other')
    expect(await apns.send({ ...wake, built: false })).toBe('sent')
    expect([store.heard.length, built.heard.length]).toEqual([2, 1])
  })

  it('ends for a token its own server does not know, where the key is not good for the other one', async () => {
    const [store, built] = [await apple(() => ({ status: 403, reason: 'BadEnvironmentKeyIdInToken' })), await apple(() => ({ status: 400, reason: 'BadDeviceToken' }))]
    const apns = apnsOf({ APNS_KEY: KEY, APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T' }, { store: store.host, built: built.host })!
    open.push(() => apns.close())
    expect(await apns.send(wake)).toBe('gone')
    // One the key was never good for is no word on the token.
    await expect(apns.send({ ...wake, built: false })).rejects.toThrow('Apple answered 403 BadEnvironmentKeyIdInToken')
  })

  it('ends for a phone that is gone, and is an error where Apple would not have it', async () => {
    for (const [status, reason] of [[410, 'Unregistered'], [410, 'ExpiredToken'], [400, 'BadDeviceToken']] as const) expect(await (await apple(() => ({ status, reason }))).apns.send(wake)).toBe('gone')
    for (const [status, reason] of [[403, 'InvalidProviderToken'], [429, 'TooManyRequests'], [503, 'Shutdown'], [400, 'DeviceTokenNotForTopic']] as const) {
      const err = await (await apple(() => ({ status, reason }))).apns.send(wake).then(() => null, (e: Error) => e.message)
      expect(err).toBe(`Apple answered ${status} ${reason}`)
      expect(err).not.toContain(TOKEN)
    }
  })
})

describe('without a key', () => {
  it('nothing is there to send with, and a wrong one says so without saying what it is', () => {
    expect(apnsOf({})).toBeNull()
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(apnsOf({ APNS_KEY: 'no key at all', APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T' })).toBeNull()
    expect(apnsOf({ APNS_KEY: KEY, APNS_TEAM_ID: 'T' })).toBeNull()
    expect(said.mock.calls.flat().join(' ')).not.toMatch(/no key at all|BEGIN/)
    said.mockRestore()
    const flat = apnsOf({ APNS_KEY: KEY.replaceAll('\n', '\\n'), APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T' })
    expect(flat).not.toBeNull()
  })
})
