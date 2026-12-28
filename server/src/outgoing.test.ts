import { execFileSync } from 'node:child_process'
import { createServer, type Server } from 'node:https'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isPublic, mayCall, onlyPublic, refusalOf, send } from './outgoing.js'

const why = (url: string) => { const x = mayCall(url, 'api.mayorly.example.com'); return 'why' in x ? x.why : null }

describe('an address somebody typed', () => {
  it('is a name on the internet, over https, on its usual port', () => {
    expect(mayCall(' https://Hooks.Example.com/in?key=1#x ', 'x')).toEqual({ url: 'https://hooks.example.com/in?key=1' })
    for (const [url, words] of [
      ['hooks.example.com', 'begins with https://'], ['http://example.com/in', 'https://'], ['ftp://example.com', 'https://'], ['https://a:b@example.com', 'password'], ['https://example.com:8443/in', 'usual port'],
      ['https://api.mayorly.example.com/v1', 'Mayorly itself'], [`https://example.com/${'x'.repeat(600)}`, 'too long'],
    ]) expect(why(url), url).toContain(words)
  })

  it('is never a number, however it is written', () => {
    for (const host of ['127.0.0.1', '8.8.8.8', '2130706433', '0x7f.1', '0177.0.0.1', '127.1', '[::1]', '[::ffff:127.0.0.1]', '[fd12::1]', '169.254.169.254']) expect(why(`https://${host}/`), host).toContain('not a number')
  })

  it('nor a name inside a network', () => {
    for (const host of ['localhost', 'localhost.', 'postgres', 'db.internal', 'postgres.railway.internal', 'nas.local', 'router.lan', 'printer.home.arpa', 'a.localhost']) expect(why(`https://${host}/`), host).toContain('inside a network')
  })
})

describe('where a name leads', () => {
  it('is somewhere on the internet, or nowhere', () => {
    for (const a of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '100.63.0.1', '100.128.0.1', '2606:4700:4700::1111', '2a00:1450:4001::1']) expect(isPublic(a), a).toBe(true)
    for (const a of [
      '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
      '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe80::1%en0', 'ff02::1', '2001::1', '2001:db8::1', '2002:7f00:1::', '3fff::1', 'example.com', '',
    ]) expect(isPublic(a), a).toBe(false)
  })

  it('is looked at in whole: one address inside among them, and none is taken', async () => {
    const look = (found: string[], all: boolean) => new Promise((done) =>
      onlyPublic((_h, _o, said) => said(null, found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))))('example.com', { all }, (err, address, family) => done(err ? err.code : all ? address : [address, family])))
    expect(await look(['8.8.8.8', '2606:4700::1'], true)).toEqual([{ address: '8.8.8.8', family: 4 }, { address: '2606:4700::1', family: 6 }])
    expect(await look(['8.8.8.8'], false)).toEqual(['8.8.8.8', 4])
    for (const bad of [['8.8.8.8', '10.0.0.1'], ['127.0.0.1'], ['fd12::1'], []]) for (const all of [true, false]) expect(await look(bad, all)).toBe('NOT_PUBLIC')
  })
})

describe('a request', () => {
  let server: Server
  let ca = ''
  const heard: { url: string; headers: Record<string, unknown>; body: string }[] = []
  // The name leads to this very computer, as no name may but in here.
  const lookup: NonNullable<Parameters<typeof send>[3]>['lookup'] = (_h, o, done) => (o.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4))
  let port = 0
  const to = (path: string, more: Parameters<typeof send>[3] = {}) => send(`https://hooks.example.com:${port}${path}`, { 'Content-Type': 'application/json' }, '{"a":"洗碗"}', { lookup, ca, ...more })

  beforeAll(async () => {
    const made = execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=hooks.example.com', '-addext', 'subjectAltName=DNS:hooks.example.com', '-keyout', '-', '-out', '-'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()
    const part = (what: RegExp) => what.exec(made)![0]
    ca = part(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)
    server = createServer({ key: part(/-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/), cert: ca }, (q, r) => {
      let body = ''
      q.on('data', (x) => (body += x)).on('end', () => {
        heard.push({ url: q.url!, headers: q.headers, body })
        if (q.url === '/slow') return
        if (q.url === '/away') return void r.writeHead(302, { location: 'https://hooks.example.com/other' }).end()
        if (q.url === '/endless') { r.writeHead(200); const t = setInterval(() => r.write('x'.repeat(10_000)), 5); return void r.on('close', () => clearInterval(t)) }
        r.writeHead(q.url === '/no' ? 500 : 204).end()
      })
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => { server.closeAllConnections(); server.close() })

  it('says what it was answered, and reads no more of that than its number', async () => {
    expect(await to('/ok')).toEqual({ status: 204 })
    expect(heard[0]).toMatchObject({ url: '/ok', headers: { host: `hooks.example.com:${port}`, 'content-type': 'application/json' }, body: '{"a":"洗碗"}' })
    expect(refusalOf(await to('/no'))).toBe('It answered 500.')
    expect(await to('/endless')).toEqual({ status: 200 })
  })

  it('goes nowhere it is sent on to', async () => {
    const n = heard.length
    expect(refusalOf(await to('/away'))).toContain('sends on to another address')
    expect(heard.length).toBe(n + 1)
  })

  it('gives up, and trusts no certificate but a good one', async () => {
    expect(await to('/slow', { ms: 150 })).toEqual({ why: 'It did not answer within 10 seconds.' })
    expect(await to('/ok', { ca: undefined })).toEqual({ why: 'Its certificate is not one that can be trusted.' })
  })

  it('never reaches this computer by a name that leads here', async () => {
    const n = heard.length
    const home = onlyPublic((_h, _o, said) => said(null, [{ address: '127.0.0.1', family: 4 }]))
    expect(refusalOf(await to('/ok', { lookup: home }))).toContain('inside a network')
    expect(heard.length).toBe(n)
    expect(await to('/ok', { lookup: onlyPublic((_h, _o, said) => said(Object.assign(new Error(), { code: 'ENOTFOUND' }), [])) })).toEqual({ why: 'Nobody knows that name.' })
  })
})
