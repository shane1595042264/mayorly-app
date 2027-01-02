import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Room } from '../../src/shared/meaning'

vi.mock('./db.js', () => import('./test/db.js'))

const { makeUser } = await import('./test/flow.js')
const { addKey, removeKey, listKeys, openKeys } = await import('./connector/keys.js')
const { understand } = await import('./reader.js')

// The server reading for Siri (MAYOR-83): the account's own keys out of its vault, the small model of each, one call.

const room: Room = { words: 'kitchen duty', or: null, now: 'Monday, 10:00 AM', desk: 'On the desk: task 1, running.', did: null, asking: null, tasks: [{ title: 'write the report', where: 'Tray' }, { title: 'do the dishes', where: 'Tray' }], told: true }
let n = 0
const claudeKey = () => `sk-ant-api03-${String(++n).padStart(4, '0')}${'k'.repeat(86)}AA`
const geminiKey = () => `AQ.${String(++n).padStart(4, '0')}${'dummy_'.repeat(8)}`

/** The providers: what each lists, and what each model answers. */
function providers(o: { claude?: (model: string, key: string) => Response | Promise<Response>; gemini?: () => Response | Promise<Response>; lists?: (key: string) => Response | Promise<Response> | null }) {
  const [asked, listed, keys]: string[][] = [[], [], []]
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: { body?: string; headers?: ConstructorParameters<typeof Headers>[0] }) => {
    const at = String(url)
    const google = at.includes('googleapis')
    const h = new Headers(init?.headers)
    keys.push((google ? h.get('x-goog-api-key') : (h.get('authorization')?.replace(/^Bearer /, '') ?? h.get('x-api-key'))) ?? '')
    if (!init?.body) {
      listed.push(google ? 'gemini' : 'claude')
      const other = o.lists?.(keys.at(-1)!)
      if (other) return other
      return google
        ? Response.json({ models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'].map((id) => ({ name: `models/${id}`, supportedGenerationMethods: ['generateContent'] })) })
        : Response.json({ data: ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-haiku-4-5'].map((id) => ({ id, type: 'model', display_name: id, created_at: '2026-01-01T00:00:00Z' })), has_more: false, first_id: null, last_id: null })
    }
    const model = google ? new URL(at).pathname.split('/').at(-1)!.split(':')[0] : (JSON.parse(init.body) as { model: string }).model
    asked.push(model)
    return google ? o.gemini!() : o.claude!(model, keys.at(-1)!)
  }))
  return { asked, listed, keys }
}
const claude = (text: string) => Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'm', stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 } })
const gemini = (text: string) => Response.json({ candidates: [{ content: { parts: [{ text }] } }] })

describe('an AI of the account\'s own reads what was said to Siri', () => {
  let user = ''
  beforeEach(async () => {
    user = await makeUser()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('asks nobody without a key', async () => {
    const p = providers({})
    expect(await understand(user, room)).toBeNull()
    expect(p.keys).toEqual([])
  })

  it('uses a personal key while Premium is on sale to a free account', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'rk_test_reader')
    try {
      const key = geminiKey()
      await addKey(user, key)
      const p = providers({ gemini: () => gemini('go 2') })
      expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
      expect(p.keys).toEqual([key, key])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('opens the vault, asks the newest small model, and lists the models of a key once', async () => {
    const key = claudeKey()
    await addKey(user, key)
    const p = providers({ claude: () => claude('go 2') })
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
    expect(p).toEqual({ asked: ['claude-haiku-5-5', 'claude-haiku-5-5'], listed: ['claude'], keys: [key, key, key] })
  })

  /** Keys in the order they are asked, the last added first. */
  const keep = async (...keys: string[]) => {
    for (const k of [...keys].reverse()) {
      await addKey(user, k)
      await new Promise((r) => setTimeout(r, 3))
    }
  }
  const slow = (r: () => Response, ms: number) => new Promise<Response>((done) => setTimeout(() => done(r()), ms))
  const refusal = (status: number, type: string, message: string) => () => Response.json({ type: 'error', error: { type, message } }, { status })

  it('asks one key, and another only when that one is slow, whose answer may still come first', async () => {
    await keep(claudeKey(), geminiKey())
    const p = providers({ claude: () => slow(() => claude('go 1'), 300), gemini: () => gemini('go 2') })
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [1] }])
    expect([p.asked, p.listed]).toEqual([['claude-haiku-5-5'], ['claude']])
    const late = providers({ claude: () => slow(() => claude('go 1'), 2_500), gemini: () => gemini('go 2') })
    const at = Date.now()
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
    expect(Date.now() - at).toBeGreaterThan(1_100)
    expect(Date.now() - at).toBeLessThan(2_300)
    expect(late.asked).toEqual(['claude-haiku-5-5', 'gemini-3.5-flash-lite'])
  })

  it('goes on at once from a key that is refused, to a third as well, and asks that one last next time', async () => {
    const [none, spent, good] = [claudeKey(), claudeKey(), claudeKey()]
    await keep(none, spent, good)
    const answer = (_: string, key: string) => key === none ? refusal(401, 'authentication_error', 'invalid x-api-key')() : key === spent ? refusal(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.')() : claude('go 2')
    const p = providers({ claude: answer })
    const at = Date.now()
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
    expect(Date.now() - at).toBeLessThan(1_000)
    // A refused key is asked for one model of its own, not for every one of them.
    expect(p.asked).toHaveLength(3)
    const next = providers({ claude: answer })
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
    expect([next.asked, next.keys]).toEqual([['claude-haiku-5-5'], [good]])
  })

  it('asks the provider put first on the phone before the others', async () => {
    await keep(claudeKey(), geminiKey())
    const p = providers({ claude: () => claude('go 1'), gemini: () => gemini('go 2') })
    expect(await understand(user, room, 'gemini')).toEqual([{ do: 'go', n: [2] }])
    expect(p.asked).toEqual(['gemini-3.5-flash-lite'])
    // Anything else a phone may send changes nothing.
    for (const odd of [undefined, null, 7, {}, 'nobody']) expect(await understand(user, room, odd)).toEqual([{ do: 'go', n: [1] }])
  })

  it('is not held up by a list of models that hangs, nor for longer than she waits', async () => {
    const [hangs, good] = [claudeKey(), claudeKey()]
    await keep(hangs, good)
    const lists = (key: string) => (key === hangs ? new Promise<Response>(() => {}) : null)
    providers({ claude: () => claude('go 2'), lists })
    const at = Date.now()
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
    expect(Date.now() - at).toBeLessThan(2_300)
    const other = await makeUser()
    const all = claudeKey()
    await addKey(other, all)
    providers({ claude: () => claude('go 2'), lists: () => new Promise<Response>(() => {}) })
    const from = Date.now()
    expect(await understand(other, room)).toBeNull()
    expect(Date.now() - from).toBeLessThan(4_200)
  })

  it('takes one sentence a model would not have for the sentence, and not for the model', async () => {
    const key = claudeKey()
    await keep(key)
    let filtered = true
    const p = providers({ claude: () => (filtered ? refusal(400, 'invalid_request_error', 'Output blocked by content filtering policy')() : claude('go 2')) })
    expect(await understand(user, room)).toBeNull()
    filtered = false
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
    expect(p.asked.length).toBeLessThanOrEqual(4)
  })

  it('goes on to another model where one is refused, and gives up on a key that is', async () => {
    await addKey(user, claudeKey())
    const p = providers({ claude: (m) => (m === 'claude-haiku-4-5' ? claude('pause') : Response.json({ type: 'error', error: { type: 'not_found_error', message: 'model not found' } }, { status: 404 })) })
    expect(await understand(user, room)).toEqual([{ do: 'pause' }])
    expect(p.asked).toEqual(['claude-haiku-5-5', 'claude-haiku-4-5'])
    const other = await makeUser()
    await addKey(other, claudeKey())
    providers({ claude: () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 }) })
    expect(await understand(other, room)).toBeNull()
  })

  it('asks once more where the only one is busy, and not a third time', async () => {
    await addKey(user, claudeKey())
    let busy = 1
    const p = providers({ claude: () => (busy-- > 0 ? Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, { status: 529 }) : claude('go 2')) })
    expect(await understand(user, room)).toEqual([{ do: 'go', n: [2] }])
    expect(p.asked).toHaveLength(2)
    busy = 9
    expect(await understand(user, room)).toBeNull()
    expect(p.asked).toHaveLength(4)
  })

  it('uses no key that was removed, the last added first, and logs nothing of one', async () => {
    const [old, last] = [claudeKey(), geminiKey()]
    await addKey(user, old)
    await new Promise((r) => setTimeout(r, 3))
    await addKey(user, last)
    expect((await openKeys(user)).map((k) => k.key)).toEqual([last, old])
    await removeKey(user, (await listKeys(user)).keys.find((k) => k.provider.includes('Claude'))!.id)
    expect((await openKeys(user)).map((k) => k.key)).toEqual([last])
    providers({ gemini: () => Response.json({ error: { code: 400, message: `API key not valid: ${last}` } }, { status: 400 }) })
    expect(await understand(user, room)).toBeNull()
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(last.slice(0, 12))
  })
})
