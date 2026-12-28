import { createDecipheriv, createECDH, createHmac, randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { pool } = await import('./db.js')
const { makeUser, req } = await import('./test/flow.js')
const { issueToken } = await import('./auth.js')
const { areKeys, isService, PUSH_KEY, seal } = await import('./webpush.js')
const { lookNow, waitingFor } = await import('./push.js')
const { emptyState, reduce } = await import('../../src/core/index')
type Action = import('../../src/core/index').Action
type State = import('../../src/core/index').MayorlyState

const un64 = (s: string) => Buffer.from(s, 'base64url')
const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, n: number) => createHmac('sha256', createHmac('sha256', salt).update(ikm).digest()).update(info).update(Buffer.from([1])).digest().subarray(0, n)

/** A browser: its keys, and what it reads of a push. */
function browser() {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const auth = randomBytes(16)
  const keys = { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') }
  const open = (b: Buffer) => {
    const [salt, theirs, body] = [b.subarray(0, 16), b.subarray(21, 86), b.subarray(86)]
    const ikm = hkdf(auth, ecdh.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), theirs]), 32)
    const d = createDecipheriv('aes-128-gcm', hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12))
    d.setAuthTag(body.subarray(-16))
    const out = Buffer.concat([d.update(body.subarray(0, -16)), d.final()])
    expect(out.at(-1)).toBe(2)
    return out.subarray(0, -1).toString()
  }
  return { keys, open, endpoint: `https://fcm.googleapis.com/fcm/send/${randomBytes(8).toString('hex')}` }
}

describe('a push', () => {
  it('is sealed as in the example of RFC 8291', () => {
    const out = seal('When I grow up, I want to be a watermelon', {
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    }, { salt: un64('DGv6ra1nlYgDCS1FRnbzlw'), key: un64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') })
    expect(out.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  })

  it('is read by the browser it is for alone', () => {
    const a = browser()
    expect(a.open(seal('Ring the dentist, 早上好', a.keys))).toBe('Ring the dentist, 早上好')
    expect(() => browser().open(seal('x', a.keys))).toThrow()
  })

  it('goes to the services of browsers and nowhere else', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-by3p.notify.windows.com/w/?token=x']) expect(isService(ok)).toBe(true)
    for (const no of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://localhost/x', 'https://evilnotify.windows.com/x', 'https://169.254.169.254/', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 7, 'x']) expect(isService(no)).toBe(false)
    expect(un64(PUSH_KEY)).toHaveLength(65)
    expect(areKeys(browser().keys)).toBe(true)
    expect(areKeys({ p256dh: 'x', auth: 'y' })).toBe(false)
  })
})

const DEVICE = 'phone-browser1'
const T0 = Date.UTC(2026, 11, 28, 15)
/** An account's document after these acts, done on `device` at these minutes from T0. */
function doc(acts: [number, Action][], device = DEVICE): State {
  let n = 0
  let s = { ...emptyState(), settings: { ...emptyState().settings, calendar: { ...emptyState().settings.calendar, tz: 'UTC' } } } as State
  for (const [min, a] of acts) s = reduce(s, a, { now: T0 + min * 60_000, newId: () => `id-${n++}`, random: () => 0.5, device }).state
  return s
}
async function account(state: State, at = T0) {
  const id = await makeUser()
  await pool.query('INSERT INTO states (user_id, revision, state, updated_at) VALUES ($1, 1, $2, $3)', [id, JSON.stringify(state), new Date(at)])
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${await issueToken(id, 0)}` }
  const subscribe = (b: { endpoint: string; keys: unknown }, device = DEVICE) => req('/push/subscription', { method: 'PUT', headers, body: JSON.stringify({ endpoint: b.endpoint, keys: b.keys, device, phone: { settings: state.settings } }) })
  return { id, headers, subscribe }
}
const said = (id: string) => waitingFor(id).map((d) => ({ min: (d.at - T0) / 60_000, ...(JSON.parse(d.text) as { title: string; body: string; front: boolean }) }))

describe('what rings in a browser that is closed', () => {
  afterEach(() => vi.useRealTimers())

  it('is told at its time, and forgotten where the browser is gone', async () => {
    vi.useFakeTimers({ now: T0, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const a = await account(doc([[0, { type: 'entry/capture', text: 'call the bank' } as Action]]))
    const s = doc([[0, { type: 'entry/capture', text: 'remind me to call the bank in 20 minutes' } as Action]])
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [a.id, JSON.stringify(s)])
    const b = browser()
    expect((await a.subscribe(b)).status).toBe(200)
    await lookNow(a.id)
    expect(said(a.id)[0]).toMatchObject({ min: 20, title: expect.stringMatching(/call the bank/i), front: true })

    const sent: { url: string; init: RequestInit }[] = []
    let answer = 201
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response(null, { status: answer }) })
    await vi.advanceTimersByTimeAsync(20 * 60_000 - 1000)
    expect(sent).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(2000)
    vi.useRealTimers()
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].url).toBe(b.endpoint)
    expect(JSON.parse(b.open(Buffer.from(sent[0].init.body as Uint8Array)))).toMatchObject({ title: expect.stringMatching(/call the bank/i), act: true, extra: { kind: 'remind' } })
    expect(new Headers(sent[0].init.headers).get('authorization')).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/)
    expect(said(a.id).every((d) => d.min > 20)).toBe(true)

    answer = 410
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [a.id, JSON.stringify(doc([[0, { type: 'entry/capture', text: 'remind me to stretch in 1 minute' } as Action]]))])
    vi.useFakeTimers({ now: T0, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    await lookNow(a.id)
    await vi.advanceTimersByTimeAsync(61_000)
    vi.useRealTimers()
    await vi.waitFor(async () => expect((await pool.query('SELECT 1 FROM push_subs WHERE user_id = $1', [a.id])).rows).toHaveLength(0))
    vi.unstubAllGlobals()
  })

  it('has the block ends of a desk that runs there, never of one elsewhere, and not all night for a timer forgotten', async () => {
    const start: [number, Action][] = [[0, { type: 'desk/claim', deviceId: DEVICE, name: 'Browser', at: T0 } as Action], [0, { type: 'entry/capture', text: 'write the report', start: true } as Action]]
    vi.useFakeTimers({ now: T0 + 60_000, toFake: ['Date'] })
    const a = await account(doc(start))
    await a.subscribe(browser())
    await a.subscribe(browser(), 'phone-another')
    await lookNow(a.id)
    const first = said(a.id)
    expect(first.length).toBeGreaterThan(0)
    expect(first.every((d) => !d.front)).toBe(true)
    // Each end once: the other browser's desk is not this one.
    expect(new Set(first.map((d) => d.min)).size).toBe(first.length)
    const last = Math.max(...first.map((d) => d.min))
    // Hours later, with nothing written since: nothing is added behind the last of them.
    vi.setSystemTime(T0 + 3 * 3_600_000)
    await lookNow(a.id)
    expect(Math.max(0, ...said(a.id).map((d) => d.min))).toBeLessThanOrEqual(last)
  })

  it('takes no address that is no browser, and none from somebody not signed in', async () => {
    const a = await account(doc([]))
    expect((await a.subscribe({ endpoint: 'https://example.com/x', keys: browser().keys })).status).toBe(400)
    expect((await a.subscribe(browser(), 'mac-1')).status).toBe(400)
    expect((await req('/push/subscription', { method: 'PUT', body: '{}' })).status).toBe(401)
    expect(await (await req('/push/key')).json()).toEqual({ key: PUSH_KEY })
  })
})
