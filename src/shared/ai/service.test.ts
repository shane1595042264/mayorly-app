import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Seal } from '../../main/seal'
import { sealedClerkStore } from '../../main/ai/store'
import type { Room } from '../meaning'
import { AiClerk } from './service'

vi.mock('electron', () => ({ safeStorage: {} }))
const dirs: string[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('checking a clerk key', () => {
  it.each([true, false])('only accepts a model with an actual answer (fallback answers: %s)', async (answers) => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const clerk = new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
    const attempted: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/models?')) return Response.json({ models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'].map(id => ({ name: `models/${id}`, supportedGenerationMethods: ['generateContent'] })) })
      const model = new URL(url).pathname.split('/').at(-1)!.split(':')[0]
      attempted.push(model)
      return Response.json({ candidates: [{ content: { parts: model === 'gemini-3.1-flash-lite' && answers ? [{ text: 'ok' }] : [{ thought: true, text: 'Thinking without an answer.' }] } }] })
    }))
    const result = clerk.addKey(`AQ.${'dummy_'.repeat(8)}`)
    if (answers) {
      const pub = await result
      expect(pub.keys[0]).toMatchObject({ provider: 'gemini', defaultModel: 'gemini-3.1-flash-lite', status: 'ok' })
    } else {
      await expect(result).rejects.toMatchObject({ code: 'no_models' })
      expect(clerk.public().keys).toEqual([])
    }
    expect(attempted).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
  })
})

describe('filing when a model is busy', () => {
  const ledgers = [{ id: 'l1', code: 'CAR', name: 'Applications', criterion: 'Job applications and interview prep' }] as never
  const setup = async (busy: (model: string) => boolean) => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const clerk = new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
    let checking = true
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/models?')) return Response.json({ models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'].map(id => ({ name: `models/${id}`, supportedGenerationMethods: ['generateContent'] })) })
      const model = new URL(url).pathname.split('/').at(-1)!.split(':')[0]
      if (checking) return Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
      asked.push(model)
      if (busy(model)) return Response.json({ error: { code: 503, message: 'This model is currently experiencing high demand. Please try again later.' } }, { status: 503 })
      return Response.json({ candidates: [{ content: { parts: [{ text: '{"ledgerCode":"CAR","confidence":0.9,"title":"prep for JBATA phone interview","estimateMin":null}' }] } }] })
    }))
    await clerk.addKey(`AQ.${'dummy_'.repeat(8)}`)
    checking = false
    return { clerk, asked }
  }

  it('hands a busy model over to the next one', async () => {
    const { clerk, asked } = await setup((m) => m === 'gemini-3.5-flash-lite')
    const f = await clerk.fileEntry('prep for JBATA phone interview', ledgers)
    expect(f).toMatchObject({ ledgerId: 'l1', model: 'gemini-3.1-flash-lite' })
    expect(asked).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
    expect(clerk.public().keys[0].status).toBe('ok')
  })

  it('hands an answer that is not a filing over to the next model', async () => {
    const { clerk, asked } = await setup(() => false)
    let first = true
    const real = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (first) {
        first = false
        asked.push('garbled')
        return Response.json({ candidates: [{ content: { parts: [{ text: 'I think this is work.' }] } }] })
      }
      return real(url, init)
    }))
    const f = await clerk.fileEntry('prep for JBATA phone interview', ledgers)
    expect(f).toMatchObject({ ledgerId: 'l1', model: 'gemini-3.1-flash-lite' })
    expect(asked).toEqual(['garbled', 'gemini-3.1-flash-lite'])
  })

  it('says so when no model answers, rather than looking undecided', async () => {
    const { clerk } = await setup(() => true)
    await expect(clerk.fileEntry('prep for JBATA phone interview', ledgers)).rejects.toThrow(/high demand/)
    await expect(clerk.fileMany([{ id: 'e1', title: 'prep for JBATA phone interview' }], ledgers)).rejects.toThrow(/high demand/)
  })
})

describe('when the person\'s own key fails', () => {
  const ledgers = [{ id: 'l1', code: 'CAR', name: 'Applications', criterion: 'Job applications and interview prep' }] as never
  it('files a line they typed on a free use, and never a tray sweep', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const clerk = new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
    let checking = true
    const free: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.startsWith('https://api.test/ai/allowance')) return Response.json({ used: 2, limit: 10, available: true })
      if (url.startsWith('https://api.test/ai/generate')) {
        free.push(url)
        return Response.json({ text: '{"ledgerCode":"CAR","confidence":0.9,"title":"prep for the onsite","estimateMin":null}', model: 'gemini-2.5-flash-lite', used: 3, limit: 10 })
      }
      if (url.includes('/models?')) return Response.json({ models: [{ name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'] }] })
      if (checking) return Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
      return Response.json({ error: { code: 503, message: 'This model is currently experiencing high demand.' } }, { status: 503 })
    }))
    await clerk.addKey(`AQ.${'dummy_'.repeat(8)}`)
    checking = false
    clerk.setFreeLink({ apiUrl: 'https://api.test', token: () => 'session' })
    await clerk.refreshFree()
    const f = await clerk.fileEntry('prep for the onsite', ledgers)
    expect(f).toMatchObject({ ledgerId: 'l1', model: 'gemini-2.5-flash-lite' })
    expect(free).toHaveLength(1)
    expect(clerk.public().free).toMatchObject({ used: 3, limit: 10 })
    await expect(clerk.fileMany([{ id: 'e1', title: 'prep for the onsite' }], ledgers)).rejects.toThrow(/high demand/)
    expect(free).toHaveLength(1)
  })
})

describe('a line for the calendar', () => {
  const ledgers = [{ id: 'l1', code: 'HLT', name: 'Health', criterion: 'Doctors, dentists and staying well' }] as never
  const TZ = 'America/Chicago'
  const NOW = Date.UTC(2026, 11, 21, 15, 0)
  const answering = async (text: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const clerk = new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
    let checking = true
    const bodies: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/models?')) return Response.json({ models: [{ name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'] }] })
      if (checking) return Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
      bodies.push(String(init?.body ?? ''))
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] })
    }))
    await clerk.addKey(`AQ.${'dummy_'.repeat(8)}`)
    checking = false
    return { clerk, bodies }
  }

  it('is an event at its time in the calendar\'s zone, never an entry', async () => {
    const { clerk, bodies } = await answering('{"ledgerCode":"CALENDAR","confidence":0.9,"title":"Dentist","estimateMin":null,"event":{"date":"2026-12-22","time":"15:00","minutes":30}}')
    const f = await clerk.fileEntry('dentist tomorrow at 3 for half an hour', ledgers, [], { calendar: { now: NOW, tz: TZ } })
    const start = Date.UTC(2026, 11, 22, 21, 0)
    expect(f).toMatchObject({ title: 'Dentist', ledgerId: null, event: { start, end: start + 30 * 60_000 } })
    expect(f?.log).toContain("calendar 'Dentist' at 2026-12-22 15:00 for 30m")
    expect(bodies[0]).toContain('CALENDAR')
    expect(bodies[0]).toContain('Now: Mon 2026-12-21 09:00 (America/Chicago)')
  })

  it('with a day and no time, waits for one', async () => {
    const { clerk } = await answering('{"ledgerCode":"CALENDAR","confidence":0.9,"title":"Haircut","estimateMin":null,"event":{"date":"2026-12-24","time":null,"minutes":null}}')
    const f = await clerk.fileEntry('add a haircut to the calendar on thursday', ledgers, [], { calendar: { now: NOW, tz: TZ } })
    expect(f).toMatchObject({ title: 'Haircut', ledgerId: null, eventAsk: { day: '2026-12-24', minutes: 60 } })
    expect(f?.event).toBeUndefined()
  })

  it('is only offered when the calendar\'s clock is given, and a day it cannot read files it as a task', async () => {
    const { clerk, bodies } = await answering('{"ledgerCode":"CALENDAR","confidence":0.9,"title":"Dentist","estimateMin":null,"event":{"date":"soon"}}')
    const f = await clerk.fileEntry('dentist', ledgers)
    expect(bodies[0]).not.toContain('CALENDAR')
    expect(f).toMatchObject({ ledgerId: 'l1', confidence: 'unsure' })
    expect(f?.event).toBeUndefined()
  })

  it('in a tray sweep, as a row', async () => {
    const { clerk } = await answering('[{"n":1,"ledgerCode":"CALENDAR","confidence":0.9,"estimateMin":null,"event":{"date":"2026-12-22","time":"09:30","minutes":45},"title":"Physio"},{"n":2,"ledgerCode":"CALENDAR","confidence":0.9,"estimateMin":null,"event":{"date":"2026-12-23","time":null}},{"n":3,"ledgerCode":"HLT","confidence":0.9,"estimateMin":null}]')
    const out = await clerk.fileMany([{ id: 'a', title: 'physio tue 9:30' }, { id: 'b', title: 'eye exam wednesday' }, { id: 'c', title: 'refill the prescription' }], ledgers, [], { calendar: { now: NOW, tz: TZ } })
    const start = Date.UTC(2026, 11, 22, 15, 30)
    expect(out.get('a')).toMatchObject({ ledgerId: null, title: 'Physio', event: { start, end: start + 45 * 60_000 } })
    expect(out.get('b')).toMatchObject({ ledgerId: null, eventAsk: { day: '2026-12-23', minutes: 60 } })
    expect(out.get('c')).toMatchObject({ ledgerId: 'l1' })
  })
})

describe('a spoken name nothing matched', () => {
  const tasks = [{ title: 'Review lease renewal', where: 'Legal' }, { title: "Baldur's Gate 3", where: 'Couch' }]
  const answering = async (text: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const clerk = new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
    let checking = true
    const bodies: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/models?')) return Response.json({ models: [{ name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'] }] })
      if (checking) return Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
      bodies.push(String(init?.body ?? ''))
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] })
    }))
    await clerk.addKey(`AQ.${'dummy_'.repeat(8)}`)
    checking = false
    return { clerk, bodies }
  }

  it('is the task the clerk names by number, with the words and the list in the prompt', async () => {
    const { clerk, bodies } = await answering('2')
    expect(await clerk.pickTask('bg three', tasks)).toBe(1)
    expect(bodies[0]).toContain('Heard: bg three')
    expect(bodies[0]).toContain("2. Baldur's Gate 3 (Couch)")
  })

  it('is none when the clerk says none fits or names one not on the list', async () => {
    expect(await (await answering('0')).clerk.pickTask('the dishes', tasks)).toBeNull()
    expect(await (await answering('7')).clerk.pickTask('the dishes', tasks)).toBeNull()
  })
})

describe('understanding what was said', () => {
  const room: Room = { words: 'learning shan bay', or: null, now: 'Wednesday, 10:47 AM', desk: 'On the desk: task 1, running.', did: null, asking: null, tasks: [{ title: 'Write the report', where: 'Work' }, { title: 'Shanbay vocab', where: 'Learn' }] }
  /** Two keys of the person's own; what each answers, and after how long. */
  async function setup(answers: Record<'gemini' | 'openai', () => Promise<Response>>) {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const clerk = new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
    let checking = true
    const asked: string[] = []
    const bodies: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      const who = url.includes('openai') ? 'openai' : 'gemini'
      if (!init?.body) return Response.json(who === 'openai' ? { data: [{ id: 'gpt-5-nano' }] } : { models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }] })
      if (checking) return says(who, 'ok')
      asked.push(who)
      bodies.push(init.body)
      return answers[who]()
    }))
    expect(clerk.readers()).toEqual({ names: [], limited: false })
    await clerk.addKey(`AQ.${'dummy_'.repeat(8)}`)
    await clerk.addKey(`sk-proj-${'dummy'.repeat(10)}`)
    checking = false
    return { clerk, asked, bodies }
  }
  const says = (who: string, text: string) => Response.json(who === 'openai' ? { choices: [{ message: { content: text } }] } : { candidates: [{ content: { parts: [{ text }] } }] })
  const after = (ms: number, r: () => Response) => () => new Promise<Response>((yes) => setTimeout(() => yes(r()), ms))
  afterEach(() => vi.useRealTimers())

  it('sends the words, the desk and the titles, and reads the answer', async () => {
    const { clerk, asked, bodies } = await setup({ gemini: async () => says('gemini', 'go 2'), openai: async () => says('openai', 'go 1') })
    // Everybody who may be asked is named, not only who is asked first.
    expect(clerk.readers()).toEqual({ names: ['gemini-3.5-flash-lite (Google Gemini)', 'gpt-5-nano (OpenAI)'], limited: false })
    expect(await clerk.understand(room)).toMatchObject({ steps: [{ do: 'go', n: [2] }], model: 'gemini-3.5-flash-lite' })
    expect(asked).toEqual(['gemini'])
    expect(bodies[0]).toContain('learning shan bay')
    expect(bodies[0]).toContain('2. Shanbay vocab (Learn)')
  })

  it('asks the next key when one is slow, takes the first answer, and goes to that one first from then on', async () => {
    const { clerk, asked } = await setup({ gemini: after(4_000, () => says('gemini', 'go 1')), openai: after(400, () => says('openai', 'go 2')) })
    vi.useFakeTimers()
    const answer = clerk.understand(room)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await answer).toMatchObject({ steps: [{ do: 'go', n: [2] }], ms: 1_900 })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(asked).toEqual(['gemini', 'openai'])
    void clerk.understand(room)
    await vi.advanceTimersByTimeAsync(500)
    expect(asked.at(-1)).toBe('openai')
  })

  it('goes on to the next key at once when one refuses or answers no step', async () => {
    const { clerk, asked } = await setup({ gemini: async () => Response.json({ error: { code: 503, message: 'busy' } }, { status: 503 }), openai: async () => says('openai', 'pause') })
    expect(await clerk.understand(room)).toMatchObject({ steps: [{ do: 'pause' }] })
    expect(asked).toEqual(['gemini', 'openai'])
    const odd = await setup({ gemini: async () => says('gemini', 'The person wants to study.'), openai: async () => says('openai', 'none') })
    expect(await odd.clerk.understand(room)).toMatchObject({ steps: [] })
  })

  it('counts what it read apart from what was filed, as one sum a day, and what it cost', async () => {
    const used = { usageMetadata: { promptTokenCount: 1_800, candidatesTokenCount: 10 } }
    const { clerk } = await setup({ gemini: async () => Response.json({ candidates: [{ content: { parts: [{ text: 'none' }] } }], ...used }), openai: async () => says('openai', 'none') })
    const before = clerk.public().usage
    for (let i = 0; i < 30; i++) await clerk.understand(room)
    const after30 = clerk.public().usage
    expect(after30).toMatchObject({ calls: before.calls, heard: 30 })
    expect(after30.costMicroUsd).toBeGreaterThan(before.costMicroUsd)
    // Hundreds a day are one line in what is kept, or they would push out what was filed.
    expect((clerk as unknown as { data: { usage: unknown[] } }).data.usage.length).toBeLessThan(6)
    vi.useFakeTimers({ now: Date.now() + 25 * 3_600_000 })
    await clerk.understand(room)
    expect(clerk.public().usage.heard).toBe(31)
    expect((clerk as unknown as { data: { usage: unknown[] } }).data.usage.length).toBeLessThan(7)
  })

  /** A Claude key that files with the model the person picked, whose list has grown since; `answer` by model. */
  async function claude(answer: (model: string) => Response) {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const clerk = new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
    let list = ['claude-sonnet-5', 'claude-haiku-4-5-20251001']
    let checking = true
    const [asked, listed]: string[][] = [[], []]
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: { body?: string }) => {
      if (!init?.body) {
        listed.push(String(url))
        return Response.json({ data: list.map((id) => ({ id, type: 'model', display_name: id, created_at: '2026-01-01T00:00:00Z' })), has_more: false, first_id: null, last_id: null })
      }
      const { model } = JSON.parse(init.body) as { model: string }
      if (checking) return said(model, 'ok')
      asked.push(model)
      return answer(model)
    }))
    await clerk.addKey(`sk-ant-api03-${'dummy'.repeat(18)}AA`)
    await clerk.setPreferredModel(clerk.public().keys[0].id, 'claude-sonnet-5')
    checking = false
    listed.length = 0
    return { clerk, asked, listed, grow: (id: string) => void (list = [...list, id]) }
  }
  const said = (model: string, text: string) => Response.json({ id: 'm', type: 'message', role: 'assistant', model, stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 1_900, output_tokens: 6 } })

  it('reads with the newest small model of the key, not the one it files with, and hears of a newer one within a day', async () => {
    const { clerk, asked, listed, grow } = await claude((model) => said(model, 'go 2'))
    expect(clerk.readers().names).toEqual(['claude-haiku-4-5-20251001 (Anthropic Claude)'])
    grow('claude-haiku-5-5')
    expect(await clerk.understand(room)).toMatchObject({ model: 'claude-haiku-4-5-20251001' })
    await vi.waitFor(() => expect(clerk.readers().names).toEqual(['claude-haiku-5-5 (Anthropic Claude)']))
    expect(await clerk.understand(room)).toMatchObject({ steps: [{ do: 'go', n: [2] }], model: 'claude-haiku-5-5' })
    expect(asked).toEqual(['claude-haiku-4-5-20251001', 'claude-haiku-5-5'])
    // Listed once, and the model picked for filing is still that.
    expect(listed).toHaveLength(1)
    expect(clerk.public().keys[0]).toMatchObject({ preferredModel: 'claude-sonnet-5', models: ['claude-haiku-5-5', 'claude-haiku-4-5-20251001', 'claude-sonnet-5'] })
  })

  it('goes on to another model of the key at once when one is not for it, and does not ask that one again', async () => {
    const { clerk, asked } = await claude((model) => (model === 'claude-sonnet-5' ? said(model, 'pause') : Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'thinking.type.disabled is not supported for this model' } }, { status: 400 })))
    expect(await clerk.understand(room)).toMatchObject({ steps: [{ do: 'pause' }], model: 'claude-sonnet-5' })
    expect(await clerk.understand(room)).toMatchObject({ model: 'claude-sonnet-5' })
    expect(asked).toEqual(['claude-haiku-4-5-20251001', 'claude-sonnet-5', 'claude-sonnet-5'])
    expect(clerk.public().keys[0].status).toBe('ok')
    const none = await claude(() => Response.json({ type: 'error', error: { type: 'not_found_error', message: 'model not found' } }, { status: 404 }))
    expect(await none.clerk.understand(room)).toBeNull()
    expect(none.asked).toEqual(['claude-haiku-4-5-20251001', 'claude-sonnet-5'])
  })

  it('sends each thing said once: the provider is not asked again behind its back', async () => {
    const { clerk, asked } = await claude(() => Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, { status: 529 }))
    expect(await clerk.understand(room)).toBeNull()
    // Each of its models once: the small one, then the other, as nobody else is there to ask.
    expect(asked).toEqual(['claude-haiku-4-5-20251001', 'claude-sonnet-5'])
    expect(clerk.public().keys[0].status).toBe('ok')
  })

  it('goes on to the next small model of the only key when the first is busy, and back to the first the next time', async () => {
    let busy = true
    const { clerk, asked } = await claude((model) => (busy && model.includes('haiku') ? Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, { status: 529 }) : said(model, 'pause')))
    expect(await clerk.understand(room)).toMatchObject({ steps: [{ do: 'pause' }], model: 'claude-sonnet-5' })
    busy = false
    expect(await clerk.understand(room)).toMatchObject({ model: 'claude-haiku-4-5-20251001' })
    expect(asked).toEqual(['claude-haiku-4-5-20251001', 'claude-sonnet-5', 'claude-haiku-4-5-20251001'])
  })

  it('leaves a key at its limit be for a while, without a mark on it that would stop the clerk', async () => {
    const limit = () => Response.json({ error: { code: 429, message: 'Resource has been exhausted' } }, { status: 429 })
    const { clerk, asked } = await setup({ gemini: async () => limit(), openai: async () => says('openai', 'pause') })
    vi.useFakeTimers({ now: Date.now() })
    expect(await clerk.understand(room)).toMatchObject({ steps: [{ do: 'pause' }], model: 'gpt-5-nano' })
    expect(clerk.public().keys.map((k) => k.status)).toEqual(['ok', 'ok'])
    expect(clerk.readers()).toEqual({ names: ['gpt-5-nano (OpenAI)'], limited: false })
    expect(await clerk.understand(room)).toMatchObject({ model: 'gpt-5-nano' })
    expect(asked).toEqual(['gemini', 'openai', 'openai'])
    vi.setSystemTime(Date.now() + 61_000)
    expect(clerk.readers().names).toHaveLength(2)
    const all = await setup({ gemini: async () => limit(), openai: async () => limit() })
    expect(await all.clerk.understand(room)).toBeNull()
    expect(all.clerk.readers()).toEqual({ names: [], limited: true })
  })

  it('asks the provider picked in Settings first, however quick another is, and forgets a failure after ten minutes', async () => {
    let down = false
    const { clerk, asked } = await setup({ gemini: async () => says('gemini', 'pause'), openai: async () => (down ? Response.json({ error: { message: 'busy' } }, { status: 503 }) : says('openai', 'pause')) })
    await clerk.setPreferredProvider('openai')
    vi.useFakeTimers({ now: Date.now() })
    await clerk.understand(room)
    down = true
    await clerk.understand(room)
    await clerk.understand(room)
    expect(asked).toEqual(['openai', 'openai', 'gemini', 'gemini'])
    down = false
    vi.setSystemTime(Date.now() + 11 * 60_000)
    await clerk.understand(room)
    expect(asked.at(-1)).toBe('openai')
  })

  it('counts an answer that came too late, which is paid for all the same, and what Gemini thinks', async () => {
    const used = { usageMetadata: { promptTokenCount: 1_800, candidatesTokenCount: 4, thoughtsTokenCount: 50 } }
    const { clerk } = await setup({ gemini: after(8_000, () => Response.json({ candidates: [{ content: { parts: [{ text: 'pause' }] } }], ...used })), openai: () => new Promise(() => {}) })
    const before = clerk.public().usage
    vi.useFakeTimers()
    const answer = clerk.understand(room)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await answer).toBeNull()
    await vi.advanceTimersByTimeAsync(5_000)
    const now = clerk.public().usage
    expect(now.heard).toBe(before.heard + 1)
    // 1,800 in at 0.10 and 54 out at 0.40 a million, or whatever the catalogue says of it: more than the four alone.
    expect(now.costMicroUsd - before.costMicroUsd).toBeGreaterThan(0)
  })

  it('lets it go when nobody answers in time', async () => {
    const never = () => new Promise<Response>(() => {})
    const { clerk } = await setup({ gemini: never, openai: never })
    vi.useFakeTimers()
    const answer = clerk.understand(room)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await answer).toBeNull()
  })
})
