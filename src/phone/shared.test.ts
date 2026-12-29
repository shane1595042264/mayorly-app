import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn() } }))
vi.stubGlobal('__API_URL__', '')
const { onOpened, openedBy, secretsOf, widgetWriter } = await import('./shared')

/** The keychain and the folder, and everything that was done to them, in turn. */
function phone(o: { files?: Record<string, string>; kept?: Record<string, string>; plugin?: boolean } = {}) {
  const files = new Map(Object.entries(o.files ?? {}))
  const chain = new Map(Object.entries(o.kept ?? {}))
  const did: string[] = []
  const kept = {
    get: vi.fn(async ({ name }: { name: string }) => (did.push(`get ${name}`), chain.has(name) ? { value: chain.get(name) } : {})),
    put: vi.fn(async ({ name, value }: { name: string; value: string }) => (did.push(`put ${name}`), void chain.set(name, value))),
    remove: vi.fn(async ({ name }: { name: string }) => (did.push(`forget ${name}`), void chain.delete(name))),
  }
  const secrets = secretsOf(() => (o.plugin === false ? null : kept), {
    read: async (name) => files.get(name) ?? null,
    write: async (name, value) => (did.push(`write ${name}`), void files.set(name, JSON.stringify(value))),
    remove: async (name) => (did.push(`delete ${name}`), void files.delete(name)),
  }, async () => void did.push('wait'))
  return { files, chain, did, kept, secrets }
}
const SESSION = { token: 'made-up', user: { email: 'ann@example.com' } }
const TEXT = JSON.stringify(SESSION)

describe('the sign-in and the AI keys', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))

  it('never uses a plain file for an Android secret, even if the plugin fails', async () => {
    const files = { write: vi.fn(), read: vi.fn(), remove: vi.fn() }
    const secrets = secretsOf(() => null, files, async () => {}, true)
    await expect(secrets.write('session', SESSION)).rejects.toThrow()
    expect(await secrets.read('session')).toBeNull()
    expect(files.write).not.toHaveBeenCalled()
    expect(files.read).not.toHaveBeenCalled()
  })

  it('move from their files into the keychain once, and a file goes only after the keychain gave it back', async () => {
    const p = phone({ files: { 'session.json': TEXT } })
    expect(await p.secrets.read('session')).toEqual(SESSION)
    expect(p.did).toEqual(['put session', 'get session', 'delete session.json'])
    expect(p.chain.get('session')).toBe(TEXT)
    p.did.length = 0
    expect(await p.secrets.read('session')).toEqual(SESSION)
    expect(p.did).toEqual(['get session'])
  })

  it('stay in the file while the keychain takes nothing, or gives back something else', async () => {
    for (const break_ of [(p: ReturnType<typeof phone>) => p.kept.put.mockRejectedValue(new Error('no')), (p: ReturnType<typeof phone>) => p.kept.get.mockResolvedValue({ value: 'x' })]) {
      const p = phone({ files: { 'session.json': TEXT } })
      break_(p)
      expect(await p.secrets.read('session')).toEqual(SESSION)
      expect(p.files.get('session.json')).toBe(TEXT)
    }
  })

  it('are the file\'s where both are there, which was written later', async () => {
    const p = phone({ files: { 'ai.json': '{"text":"new"}' }, kept: { ai: '{"text":"old"}' } })
    expect(await p.secrets.read('ai')).toEqual({ text: 'new' })
    expect(p.chain.get('ai')).toBe('{"text":"new"}')
  })

  it('are asked for again while the keychain is still locked, and a file nobody can read hides nothing', async () => {
    const p = phone({ files: { 'session.json': '{"tok' }, kept: { session: TEXT } })
    p.kept.get.mockRejectedValueOnce(new Error('locked')).mockRejectedValueOnce(new Error('locked'))
    expect(await p.secrets.read('session')).toEqual(SESSION)
    expect(p.did.filter((x) => x === 'wait')).toHaveLength(2)
  })

  it('go into the file where the keychain will not have them, and out of both at a sign-out', async () => {
    const p = phone()
    p.kept.put.mockRejectedValueOnce(new Error('no'))
    await p.secrets.write('session', SESSION)
    expect(p.files.get('session.json')).toBe(TEXT)
    // The next time it works, and nothing of it stays in the folder.
    await p.secrets.write('session', SESSION)
    expect([p.files.size, p.chain.get('session')]).toEqual([0, TEXT])
    await p.secrets.remove('session')
    expect([p.files.size, p.chain.size]).toEqual([0, 0])
  })

  it('are written in the order they were given', async () => {
    const p = phone()
    let slow = true
    p.kept.put.mockImplementation(async ({ name, value }) => {
      if (slow) { slow = false; await new Promise((done) => setTimeout(done, 5)) }
      p.chain.set(name, value)
    })
    await Promise.all([p.secrets.write('ai', { text: 'one' }), p.secrets.write('ai', { text: 'two' })])
    expect(p.chain.get('ai')).toBe('{"text":"two"}')
  })

  it('stay files in a browser and in an older app', async () => {
    const p = phone({ files: { 'ai.json': '{"text":"a"}' }, plugin: false })
    expect(await p.secrets.read('ai')).toEqual({ text: 'a' })
    await p.secrets.write('ai', { text: 'b' })
    expect(p.files.get('ai.json')).toBe('{"text":"b"}')
    await p.secrets.remove('ai')
    expect(p.files.size).toBe(0)
  })
})

describe('what the widgets go by', () => {
  it('is written once changes rest, and only when it is another', async () => {
    vi.useFakeTimers()
    let is = 'a'
    const write = vi.fn(async (_json: string) => {})
    let siri = ''
    const w = widgetWriter(() => is, () => siri, write)
    await w.now()
    w.soon()
    is = 'b'
    w.soon()
    is = 'c'
    await vi.advanceTimersByTimeAsync(2_000)
    w.soon()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(write.mock.calls.map((c) => c[0])).toEqual(['a', 'c'])
    // Siri moved the desk behind the page's back and moved it back: the widgets are written again though they say the same.
    siri = 'one'
    await w.now()
    expect(write).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
  })

  it('is tried again after it could not be written', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const write = vi.fn(async (_json: string) => {}).mockRejectedValueOnce(new Error('no'))
    const w = widgetWriter(() => 'a', () => '', write)
    await w.now()
    await w.now()
    expect(write).toHaveBeenCalledTimes(2)
  })
})

describe('a widget that was tapped', () => {
  it('says what to open', () => {
    expect(openedBy('mayorly://capture')).toEqual({ to: 'capture' })
    expect(openedBy('mayorly://desk')).toEqual({ to: 'desk' })
    expect(openedBy('mayorly://task/again%3Ae%2D1%3A2026%2D12%2D28')).toEqual({ to: 'task', id: 'again:e-1:2026-12-28' })
    for (const url of ['mayorly://task', 'mayorly://task/%E0', 'mayorly://elsewhere', 'https://example.com/capture']) expect(openedBy(url)).toBeNull()
  })

  it('is heard by whoever comes to listen', () => {
    const heard = vi.fn()
    onOpened(heard)()
    expect(heard).not.toHaveBeenCalled()
  })
})
