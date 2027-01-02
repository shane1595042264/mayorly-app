import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { epochOf } from '@core/index'
import { Seal } from '../../main/seal'
import { sealedClerkStore } from '../../main/ai/store'
import type { Room } from '../meaning'
import { claude, clerkWith, no, says, sse, stream } from './pretend.fixtures'
import { ProviderError } from './providers'
import { AiClerk, dayRead } from './service'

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
      if (url.includes('/models?')) return Response.json({ models: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'].map(id => ({ name: `models/${id}`, supportedGenerationMethods: ['generateContent'] })) })
      const model = new URL(url).pathname.split('/').at(-1)!.split(':')[0]
      attempted.push(model)
      return Response.json({ candidates: [{ content: { parts: model === 'gemini-3.5-flash-lite' && answers ? [{ text: 'ok' }] : [{ thought: true, text: 'Thinking without an answer.' }] } }] })
    }))
    const result = clerk.addKey(`AQ.${'dummy_'.repeat(8)}`)
    if (answers) {
      const pub = await result
      expect(pub.keys[0]).toMatchObject({ provider: 'gemini', defaultModel: 'gemini-3.5-flash-lite', status: 'ok' })
    } else {
      await expect(result).rejects.toMatchObject({ code: 'no_models' })
      expect(clerk.public().keys).toEqual([])
    }
    expect(attempted).toEqual(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'])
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
      if (url.includes('/models?')) return Response.json({ models: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'].map(id => ({ name: `models/${id}`, supportedGenerationMethods: ['generateContent'] })) })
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
    const { clerk, asked } = await setup((m) => m === 'gemini-3.1-flash-lite')
    const f = await clerk.fileEntry('prep for JBATA phone interview', ledgers)
    expect(f).toMatchObject({ ledgerId: 'l1', model: 'gemini-3.5-flash-lite' })
    expect(asked).toEqual(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'])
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
    expect(f).toMatchObject({ ledgerId: 'l1', model: 'gemini-3.5-flash-lite' })
    expect(asked).toEqual(['garbled', 'gemini-3.5-flash-lite'])
  })

  it('says so when no model answers, rather than looking undecided', async () => {
    const { clerk } = await setup(() => true)
    await expect(clerk.fileEntry('prep for JBATA phone interview', ledgers)).rejects.toThrow(/high demand/)
    await expect(clerk.fileMany([{ id: 'e1', title: 'prep for JBATA phone interview' }], ledgers)).rejects.toThrow(/high demand/)
  })
})

describe('whose account it is', () => {
  it('asks again on a computer that started before its network, and then goes by what it heard', async () => {
    vi.useFakeTimers()
    let server: () => Response = () => { throw new TypeError('fetch failed') }
    let asked = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!url.includes('/ai/allowance')) return Response.json({})
      asked++
      return server()
    }))
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const clerk = new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
    clerk.setAccount({ apiUrl: 'https://api.test', token: () => 'session' })
    await vi.advanceTimersByTimeAsync(0)
    expect([asked, clerk.public().admin ?? false]).toEqual([1, false])
    // A server on its way up is no answer either.
    server = () => new Response('', { status: 502 })
    await vi.advanceTimersByTimeAsync(60_000)
    server = () => Response.json({ used: 0, limit: 0, available: true, unlimited: true, admin: true })
    await vi.advanceTimersByTimeAsync(60_000)
    expect([asked, clerk.public().admin]).toEqual([3, true])
    server = () => { throw new TypeError('fetch failed') }
    await clerk.refreshAccount()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect([asked, clerk.public().admin]).toEqual([4, true])
    // An older server still counts out free filings. Nobody takes one.
    expect(clerk.enabled()).toBe(false)
    vi.useRealTimers()
  })
})

describe('Premium', () => {
  const ledgers = [{ id: 'l1', code: 'CAR', name: 'Applications', criterion: 'Job applications and interview prep' }] as never
  const HAS = { sells: true, on: true, via: 'paid', until: '2027-01-28T00:00:00.000Z', ends: false, late: false, price: '$5 a month', ai: { ready: true, used: 10, limit: 100 } }
  /** A clerk, its server and one plan of the person's own; what each was asked. */
  const world = async (premium: unknown, token: string | null = 'session') => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    const at = { premium, token, down: false, trial: () => new Response('Not found', { status: 404 }), asked: [] as string[], refuses: false, lines: ['{"kind":"by","model":"gemini-3.8-flash"}', '{"kind":"text","text":"About 150 "}', '{"kind":"text","text":"million km."}', '{"kind":"end","end":"whole","inputTokens":9,"outputTokens":3,"searches":0}'] }
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace('https://api.test', '')
      if (at.down) throw new Error('offline')
      if (path === '/premium') return at.premium === 404 ? new Response('Not found', { status: 404 }) : Response.json(!(init?.headers as Record<string, string>)?.authorization && at.premium ? { ...(at.premium as object), on: false } : at.premium)
      if (path === '/ai/allowance') return Response.json({ used: 0, limit: 0, available: true })
      if (path === '/premium/trial') return at.trial()
      at.asked.push(path)
      if (path === '/ai/generate') return at.refuses ? Response.json({ error: 'This month is used up' }, { status: 402 }) : Response.json({ text: '{"ledgerCode":"CAR","confidence":0.9,"title":"prep for the onsite","estimateMin":null}', model: 'gemini-3.8-flash', inputTokens: 5, outputTokens: 5 })
      // In pieces that end in the middle of a line.
      const text = at.lines.join('\n') + '\n'
      return new Response(new ReadableStream({ start(c) { for (let i = 0; i < text.length; i += 17) c.enqueue(new TextEncoder().encode(text.slice(i, i + 17))); c.close() } }))
    }))
    const store = sealedClerkStore(dir, new Seal(dir, true))
    const make = async () => {
      const clerk = new AiClerk(store, () => {})
      clerk.setAccount({ apiUrl: 'https://api.test', token: () => at.token })
      await clerk.refreshPremium()
      return clerk
    }
    return { at, make, clerk: await make() }
  }
  const plan = (asked: string[]) => () => [{ id: 'claude', provider: 'anthropic' as const, name: 'your Claude plan', model: 'claude-haiku', ask: async () => (asked.push('plan'), { text: '{"ledgerCode":"CAR","confidence":0.9,"title":"prep","estimateMin":null}', inputTokens: 1, outputTokens: 1 }) }]
  const question = { system: () => 'Answer.', before: [], question: 'How far is the sun?', web: false }

  it('leaves everybody what they have where nothing is sold, or the server is an older one', async () => {
    for (const says of [{ ...HAS, sells: false, on: false, via: null }, 404]) {
      const { clerk, at } = await world(says)
      clerk.setPlans(plan(at.asked))
      expect(clerk.locked).toBe(false)
      expect((await clerk.fileEntry('prep for the onsite', ledgers))?.ledgerId).toBe('l1')
      expect(at.asked).toEqual(['plan'])
    }
  })

  it('needs none where the person has an AI of their own: a plan or a key does all of it for free', async () => {
    const { clerk, at } = await world({ ...HAS, on: false, via: null })
    clerk.setPlans(plan(at.asked))
    expect([clerk.locked, clerk.enabled(), clerk.ours]).toEqual([false, true, false])
    expect(clerk.waitsFor('orders')).toBeNull()
    expect((await clerk.fileEntry('prep for the onsite', ledgers))?.ledgerId).toBe('l1')
    expect(clerk.readers().names).toEqual(['claude-haiku (your Claude plan)'])
    expect(at.asked).toEqual(['plan'])
    // At its limit for the moment, it is still theirs: nothing turns grey for it, and nobody else is asked.
    clerk.setPlans(() => [], () => true)
    expect([clerk.locked, clerk.enabled()]).toEqual([false, false])
    expect(clerk.waitsFor('orders')).toMatch(/at its limit just now/)
    // A phone runs none of them: what it lacks is not theirs coming back.
    clerk.away = true
    expect(clerk.waitsFor('orders')).toBeNull()
    expect(await clerk.fileEntry('prep for the onsite', ledgers)).toBeNull()
    expect(at.asked).toEqual(['plan'])
  })

  it('leaves nobody to ask who has neither, and says both ways to one', async () => {
    const { clerk, at } = await world({ ...HAS, on: false, via: null })
    expect([clerk.locked, clerk.enabled()]).toEqual([true, false])
    expect(await clerk.fileEntry('prep for the onsite', ledgers)).toBeNull()
    expect(clerk.readers().names).toEqual([])
    expect(clerk.models()).toEqual([])
    expect(clerk.public()).toMatchObject({ locked: true, reads: null })
    await expect(clerk.answer(question, 'quick', () => {}, new AbortController().signal)).rejects.toThrow(/sign in to an AI of yours on the AI tab, or get Premium/)
    expect(clerk.waitsFor('orders')).toMatch(/^Ask in your own words: needs an AI\. Your own Claude or ChatGPT does it for free, or Premium\. /)
    // Mayorly's own was asked for nothing.
    expect(at.asked).toEqual([])
    // Gemini's plan answers a question and reads nothing for the clerk, so only the rest waits.
    expect(clerk.public()).toMatchObject({ locked: true, askLocked: true })
    clerk.setPlans(() => [], () => false, () => true)
    expect(clerk.public()).toMatchObject({ locked: true, askLocked: false })
    clerk.setPlans(() => [])
    // Bought: the same clerk goes on at once.
    at.premium = HAS
    await clerk.refreshPremium()
    expect(clerk.waitsFor('orders')).toBeNull()
    expect((await clerk.fileEntry('prep for the onsite', ledgers))?.ledgerId).toBe('l1')
    expect(at.asked).toEqual(['/ai/generate'])
  })

  it('is tried by a press, and says why not where it cannot be', async () => {
    const { clerk, at } = await world({ ...HAS, on: false, via: null, trial: { days: 14 } })
    expect(clerk.premium()?.trial).toEqual({ days: 14 })
    const trial = { ...HAS, via: 'trial', until: new Date(Date.now() + 14 * 86_400_000).toISOString(), ai: { ready: true, used: 0, limit: 250_000 }, trial: null }
    at.trial = () => Response.json({ error: 'This account has tried it already.' }, { status: 403 })
    await expect(clerk.tryPremium()).rejects.toThrow('This account has tried it already.')
    expect(clerk.premium()?.on).toBe(false)
    at.trial = () => Response.json(trial)
    await clerk.tryPremium()
    expect([clerk.premium()?.via, clerk.locked, clerk.ours]).toEqual(['trial', false, true])
    // It looks nothing up, and whoever answers is told so; nor is any of the little there is spent on lines nobody wrote.
    const said: unknown[] = []
    await clerk.answer({ ...question, system: (web) => { said.push(web); return 'Answer.' }, web: true }, 'better', (b) => { if (b.kind === 'by') said.push(b.by) }, new AbortController().signal)
    expect(said).toEqual(['with Premium', false])
    clerk.ensureTuned()
    expect(clerk.public().tuningNow).toBe(false)
  })

  it('tells the screens that a trial is over as it is, by the clock or by its share, and offers none to whoever signed out', async () => {
    const trial = (ms: number, used = 0) => ({ ...HAS, via: 'trial', until: new Date(Date.now() + ms).toISOString(), ai: { ready: true, used, limit: 250_000 }, trial: null })
    const { clerk, at } = await world(trial(60))
    expect([clerk.ours, clerk.locked]).toEqual([true, false])
    const told = vi.spyOn(clerk as unknown as { onChange: (p: object) => void }, 'onChange')
    at.down = true
    await vi.waitFor(() => expect(told).toHaveBeenCalledWith(expect.objectContaining({ locked: true, reads: null, premium: expect.objectContaining({ on: false, via: 'trial' }) })), { timeout: 3000 })
    at.down = false
    at.premium = trial(86_400_000, 250_000)
    await clerk.refreshPremium()
    expect([clerk.premium()?.on, clerk.ours, clerk.locked]).toEqual([false, false, true])
    at.premium = { ...HAS, on: false, via: null, trial: { days: 14 } }
    await clerk.refreshPremium()
    at.token = null
    at.down = true
    await clerk.refreshPremium()
    expect(clerk.premium()).toMatchObject({ on: false, via: null, trial: null })
  })

  it('has Mayorly\'s own AI for who has nothing else, until the month\'s share is used up', async () => {
    const { clerk, at } = await world(HAS)
    expect(clerk.public().reads).toEqual({ model: '', by: 'Mayorly\'s AI', kind: 'house' })
    expect((await clerk.fileEntry('prep for the onsite', ledgers))?.ledgerId).toBe('l1')
    expect(clerk.readers().names).toEqual(['Mayorly\'s AI'])
    const heard: string[] = []
    const r = await clerk.answer(question, 'better', (b) => { if (b.kind === 'text') heard.push(b.text) }, new AbortController().signal)
    expect([heard.join(''), r.end, r.model]).toEqual(['About 150 million km.', 'whole', 'Mayorly\'s AI'])
    expect(at.asked).toEqual(['/ai/generate', '/ai/ask'])
    // Nothing of it is a cost of theirs.
    expect(clerk.public().usage.costMicroUsd).toBe(0)
    // The server says no: it is asked how it stands, and then nobody is left.
    at.refuses = true
    at.premium = { ...HAS, ai: { ready: true, used: 100, limit: 100 } }
    await expect(clerk.fileEntry('prep for the onsite', ledgers)).rejects.toThrow(/used up/)
    await vi.waitFor(() => expect(clerk.enabled()).toBe(false))
    expect(clerk.locked).toBe(false)
    expect(clerk.waitsFor('orders')).toMatch(/^This month's share of Mayorly's own AI is used up\./)
  })

  it('asks what is left of the share a little after some of it was used, once for all that was asked meanwhile', async () => {
    const { clerk } = await world(HAS)
    const asked = vi.spyOn(clerk, 'refreshPremium')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await clerk.fileEntry('prep for the onsite', ledgers)
      await clerk.fileEntry('prep for the onsite', ledgers)
      expect(asked).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(20_000)
      expect(asked).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks what they pay for elsewhere first', async () => {
    const { clerk, at } = await world(HAS)
    clerk.setPlans(plan(at.asked))
    await clerk.fileEntry('prep for the onsite', ledgers)
    expect(at.asked).toEqual(['plan'])
  })

  it('goes by what was said last while the server is out of reach, for a month', async () => {
    const { clerk, at, make } = await world(HAS)
    expect(clerk.premium()?.on).toBe(true)
    at.down = true
    const again = await make()
    expect([again.premium()?.on, again.locked]).toEqual([true, false])
    vi.useFakeTimers({ now: Date.now() + 31 * 86_400_000, toFake: ['Date'] })
    expect(again.locked).toBe(true)
    vi.useRealTimers()
    // Signed out there, it is no longer theirs, server or none.
    at.token = null
    await again.refreshPremium()
    expect([again.premium()?.on, again.locked]).toEqual([false, true])
  })

  it('waits for the payment also where a trial runs out while the page to pay on is open', async () => {
    const trial = { ...HAS, via: 'trial', until: new Date(Date.now() + 86_400_000).toISOString() }
    const { clerk, at } = await world(trial)
    const seen = clerk.watchPremium(5_000, 10)
    setTimeout(() => { at.premium = { ...trial, on: false } }, 40)
    setTimeout(() => { at.premium = HAS }, 120)
    expect(await seen).toMatchObject({ on: true, via: 'paid' })
  })

  it('tunes by the one it is for alone: at its limit in the middle, nobody else is asked at their own cost', async () => {
    const { clerk, at } = await world({ ...HAS, via: 'trial', until: new Date(Date.now() + 86_400_000).toISOString() })
    let left = 2
    clerk.setPlans(() => (left > 0 ? plan(at.asked)().map((p) => ({ ...p, ask: async () => { left--; return p.ask() } })) : []), () => true)
    clerk.pace = { gapMs: 0, retryMs: 0 }
    await clerk.calibrate()
    expect(at.asked).toEqual(['plan', 'plan'])
  })

  it('notices that it was bought, and stops asking then', async () => {
    const { clerk, at } = await world({ ...HAS, on: false, via: null })
    const seen = clerk.watchPremium(5_000, 10)
    setTimeout(() => { at.premium = HAS }, 40)
    expect((await seen)?.on).toBe(true)
  })
})

/** A clerk with one key, whose model says this to every line. */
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

describe('a line for the calendar', () => {
  const ledgers = [{ id: 'l1', code: 'HLT', name: 'Health', criterion: 'Doctors, dentists and staying well' }] as never
  const TZ = 'America/Chicago'
  const NOW = Date.UTC(2026, 11, 21, 15, 0)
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

describe('a day no reader here knows', () => {
  const ledgers = [{ id: 'l1', code: 'HOM', name: 'Home', criterion: 'The flat, and what it needs' }] as never
  const TZ = 'America/Chicago'
  /** Monday, December 21, 2026, 9 AM. */
  const days = { now: Date.UTC(2026, 11, 21, 15, 0), tz: TZ }
  const line = 'send the form before the end of the quarter'
  const said = (when: object | null, text = line) => dayRead(when, text, days)
  const day = (d: string, min: number | null = null, whole: 'start' | 'end' = 'end') => epochOf({ day: d, min }, TZ, whole)

  it('counts only with its words in the line, as a real day from today on', () => {
    const words = 'before the end of the quarter'
    expect(said({ words, due: '2026-12-31' })).toEqual({ due: day('2026-12-31'), words })
    expect(said({ words: 'Before the end of the quarter.', due: '2026-12-31', from: null, time: '17:00' })?.due).toBe(day('2026-12-31', 17 * 60))
    expect(said({ words, due: '2027-01-10', from: '2027-01-09' })).toEqual({ due: day('2027-01-10'), notBefore: day('2027-01-09', null, 'start'), words })
    expect(said({ words, due: null, from: '2027-01-09' })).toEqual({ notBefore: day('2027-01-09', null, 'start'), words })
    for (const no of [
      null, {}, 'friday', { due: '2026-12-31' }, { words: 'by friday', due: '2026-12-25' }, { words: line, due: '2026-12-31' }, { words, due: '2026-02-30' }, { words, due: '2026-12-20' }, { words, due: 'soon' }, { words, due: '2126-12-31' },
      { words, due: null, from: null }, { words, due: '2026-12-21', time: '08:00' }, { words, due: null, from: '2026-12-21' },
    ]) expect(said(no as object)).toBeNull()
    // Said to begin after it is due: the due counts.
    expect(dayRead({ words: 'soon', due: '2026-12-23' }, 'answer the landlord soon', days)).toBeNull()
    expect(said({ words, due: '2026-12-31', from: '2027-01-05' })).toEqual({ due: day('2026-12-31'), words })
  })

  it('comes with the filing, out of the title, and is asked for only where it is wanted', async () => {
    const answer = (title: string, when: object | null) => JSON.stringify({ ledgerCode: 'HOM', confidence: 0.9, title, estimateMin: null, when })
    const words = 'before the end of the quarter'
    const { clerk, bodies } = await answering(answer(line, { words, due: '2026-12-31', from: null, time: null }))
    const f = await clerk.fileEntry(line, ledgers, [], { days })
    expect(f).toMatchObject({ title: 'send the form', due: day('2026-12-31'), ledgerId: 'l1' })
    expect(f?.log).toContain('due 2026-12-31 23:59')
    expect(bodies[0]).toContain('Now: Mon 2026-12-21 09:00 (America/Chicago)')
    expect(bodies[0]).toContain('Tue 12-22, Wed 12-23')
    expect((await clerk.fileEntry(line, ledgers))?.due).toBeUndefined()
    expect(bodies[1]).not.toContain('The days ahead')
    // One that does not hold leaves the line as it was written, also where the title came without the words.
    const wrong = await (await answering(answer('Send the form', { words, due: '2025-12-31' }))).clerk.fileEntry(`#home ${line}`, ledgers, [], { days })
    expect([wrong?.title, wrong?.due]).toEqual([line, undefined])
  })

  it('is a chore\'s day where the line is one', async () => {
    const { clerk } = await answering(JSON.stringify({ ledgerCode: 'CHORE', confidence: 0.9, title: 'Oil the hinges', estimateMin: null, chore: { repeat: 'once', addsUp: false }, when: { words: 'over the long weekend', due: '2027-01-03', from: '2027-01-01' } }))
    expect((await clerk.fileEntry('oil the hinges over the long weekend', ledgers, [], { days, chores: { today: '2026-12-21', list: [] } }))?.chore).toEqual({ repeat: null, due: '2027-01-01', adds: false })
    // A rhythm it makes up gives way to the day the line says; one the line says stays.
    const often = (when: string) => answering(JSON.stringify({ ledgerCode: 'CHORE', confidence: 0.9, title: 'Test the smoke alarm', estimateMin: null, chore: { repeat: 'every month', addsUp: false }, when: { words: when, due: '2027-02-28' } }))
    const file = async (line: string, when: string) => (await (await often(when)).clerk.fileEntry(line, ledgers, [], { days, chores: { today: '2026-12-21', list: [] } }))?.chore
    expect(await file('test the smoke alarm on the last day of february', 'on the last day of february')).toEqual({ repeat: null, due: '2027-02-28', adds: false })
    expect((await file('test the smoke alarm monthly until the last day of february', 'until the last day of february'))?.repeat).toMatchObject({ every: 'month' })
  })

  it('comes to a line in the tray, whose title stays', async () => {
    const { clerk } = await answering(JSON.stringify([{ n: 1, ledgerCode: 'HOM', confidence: 0.9, estimateMin: null, when: { words: 'before the end of the quarter', due: '2026-12-31' } }, { n: 2, ledgerCode: 'HOM', confidence: 0.9, estimateMin: null, when: null }]))
    const out = await clerk.fileMany([{ id: 'a', title: line }, { id: 'b', title: 'new curtains' }], ledgers, [], { days })
    expect([out.get('a')?.due, out.get('b')?.due]).toEqual([day('2026-12-31'), undefined])
  })

  it('and how long such tasks took stands behind the line, where it picks a sitting', async () => {
    const { clerk, bodies } = await answering(JSON.stringify({ ledgerCode: 'HOM', confidence: 0.9, title: 'Water the ferns', estimateMin: null, sessionMin: 25 }))
    const usual = new Map([['water the ferns', { min: 25, n: 6 }]])
    await clerk.fileEntry('water the ferns', ledgers, [], { usual, sessions: { min: 10, max: 120 } })
    await clerk.fileEntry('water the ferns', ledgers, [], { usual })
    expect(bodies.map((b) => b.includes('6 done like it took about 25 minutes each'))).toEqual([true, false])
  })
})

describe('a line that is a chore', () => {
  const ledgers = [{ id: 'l1', code: 'HOM', name: 'Home', criterion: 'The flat, and what it needs' }] as never
  const chores = { today: '2026-12-21', list: ['Water the ferns: every week'] }
  const row = (chore: object | null, title: string) => ({ ledgerCode: 'CHORE', confidence: 0.9, title, estimateMin: null, chore })

  it('goes on the chore list, with how often and whether missed ones add up', async () => {
    for (const [chore, is] of [
      [{ repeat: 'every week', addsUp: false }, { repeat: { every: 'week', n: 1, days: [1] }, adds: false }], [{ repeat: 'every Sunday', addsUp: true }, { repeat: { every: 'week', n: 1, days: [0] }, adds: true }],
      [{ repeat: 'once', addsUp: true }, { repeat: null, due: null, adds: false }], [{ repeat: 'tomorrow' }, { repeat: null, due: '2026-12-22', adds: false }],
      // Words nobody can read, and none at all, are once.
      [{ repeat: 'when the moon is full', addsUp: true }, { repeat: null, due: null, adds: false }], [null, { repeat: null, due: null, adds: false }],
    ] as [object | null, object][]) {
      const { clerk, bodies } = await answering(JSON.stringify(row(chore, 'Do the laundry')))
      const f = await clerk.fileEntry('do the laundry', ledgers, [], { chores })
      expect(f, JSON.stringify(chore)).toMatchObject({ title: 'Do the laundry', ledgerId: null, chore: is })
      expect(bodies[0]).toContain('Water the ferns: every week')
    }
  })

  it('is only offered where there is a chore list', async () => {
    const { clerk, bodies } = await answering(JSON.stringify(row({ repeat: 'every week' }, 'Do the laundry')))
    const f = await clerk.fileEntry('do the laundry', ledgers)
    expect(bodies[0]).not.toContain('CHORE')
    expect([f?.chore, f?.confidence]).toEqual([undefined, 'unsure'])
  })

  it('in a tray sweep, as a row', async () => {
    const { clerk } = await answering(JSON.stringify([{ n: 1, ...row({ repeat: 'every month', addsUp: false }, 'Descale the kettle') }, { n: 2, ledgerCode: 'HOM', confidence: 0.9, estimateMin: null }]))
    const out = await clerk.fileMany([{ id: 'a', title: 'descale the kettle' }, { id: 'b', title: 'new curtains' }], ledgers, [], { chores })
    expect(out.get('a')).toMatchObject({ ledgerId: null, title: 'Descale the kettle', chore: { repeat: { every: 'month', n: 1 }, adds: false } })
    expect(out.get('b')).toMatchObject({ ledgerId: 'l1' })
  })
})

describe('a tray answer that is not whole', () => {
  const ledgers = [{ id: 'l1', code: 'HOM', name: 'Home', criterion: 'the household' }, { id: 'l2', code: 'GRD', name: 'Garden', criterion: 'plants' }] as never
  const tray = ['new curtains', 'water the ferns', 'fix the "old" [back] gate', 'sweep the yard'].map((title, i) => ({ id: 'abcd'[i], title }))
  const row = (n: number, ledgerCode: string, more: object = {}) => JSON.stringify({ n, ledgerCode, confidence: 0.9, estimateMin: null, ...more })
  const got = async (text: string) => [...(await (await answering(text)).clerk.fileMany(tray, ledgers))].map(([id, f]) => [id, f.ledgerId])

  it('gives the rows before the place it was cut', async () => {
    expect(await got(`[${row(1, 'HOM')}, ${row(2, 'GRD', { newLedger: { name: 'a "}" in it' } })},\n ${row(3, 'HOM').slice(0, 25)}`)).toEqual([['a', 'l1'], ['b', 'l2']])
    expect(await got(`\`\`\`json\n{"entries": [${row(1, 'HOM')}, ${row(2, 'GRD')}, {"n": 3`)).toEqual([['a', 'l1'], ['b', 'l2']])
  })
  it('and all of them when something was written behind it', async () => {
    expect(await got(`[${row(1, 'HOM')}, ${row(4, 'GRD')}]\nThat is all {of them}.`)).toEqual([['a', 'l1'], ['d', 'l2']])
  })
  it('and none of an answer in words', async () => {
    await expect(got('They all look like [household] things to me.')).rejects.toThrow(/not a filing/)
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

describe('a question of the person\'s own', () => {
  const Q = { system: (web: boolean) => (web ? 'Look it up.' : 'You cannot look it up.'), before: [], question: 'How far is the sun?', web: true }
  const asking = async (...a: Parameters<typeof clerkWith>) => {
    const x = await clerkWith(...a)
    const bits: string[] = []
    const ask = (how: 'quick' | 'better' = 'better') => x.clerk.answer(Q, how, (b) => bits.push(b.kind === 'text' ? b.text : b.kind === 'by' ? `<${b.model}>` : b.kind), new AbortController().signal)
    return { ...x, bits, ask, status: () => x.clerk.public().keys.map((k) => k.status) }
  }
  afterEach(() => vi.useRealTimers())

  it('goes to the bigger model, or to the quick one, and is counted', async () => {
    const x = await asking(['gemini'], () => says('gemini', 'About 150', ' million km.'))
    expect(await x.ask()).toMatchObject({ model: 'gemini-3.8-flash', end: 'whole' })
    expect([x.asked(), x.bits]).toEqual([['gemini-3.8-flash web'], ['<gemini-3.8-flash>', 'About 150', ' million km.']])
    expect(await x.ask('quick')).toMatchObject({ model: 'gemini-3.5-flash-lite' })
    // No line filed, and nothing heard in the room.
    expect(x.clerk.public().usage).toMatchObject({ calls: 0, heard: 0, asked: 2 })
  })

  it('is asked without the web where that is refused, is told so, and not tried again at every question', async () => {
    const x = await asking(['anthropic'], (c) => (c.web ? no('anthropic', 400, 'Web search is not enabled for this organization.') : says('anthropic', 'Far.')))
    await x.ask()
    expect(x.asked()).toEqual(['claude-sonnet-5-6 web', 'claude-sonnet-5-6'])
    expect(x.calls.map((c) => c.body.system)).toEqual(['Look it up.', 'You cannot look it up.'])
    await x.ask()
    await x.ask('quick')
    expect(x.asked().slice(2)).toEqual(['claude-sonnet-5-6', 'claude-haiku-5-5'])
  })

  it('goes on to the quick model, then to another key, where the bigger one is at its limit, and voice keeps its key', async () => {
    for (const [status, message] of [[429, 'This request would exceed your rate limit'], [529, 'Overloaded'], [404, 'model: claude-sonnet-5-6']] as const) {
      const x = await asking(['anthropic', 'gemini'], (c) => (c.model === 'claude-sonnet-5-6' ? no('anthropic', status, message, 'x') : says(c.who, 'Far.')))
      expect([message, (await x.ask()).model]).toEqual([message, 'claude-haiku-5-5'])
      expect([x.status(), x.clerk.readers().names.length]).toEqual([['ok', 'ok'], 2])
    }
    const x = await asking(['anthropic', 'gemini'], (c) => (c.who === 'anthropic' ? no('anthropic', 429, 'Rate limited', 'rate_limit_error') : says('gemini', 'Far.')))
    expect((await x.ask()).model).toBe('gemini-3.8-flash')
    expect(x.asked()).toHaveLength(5)
    // Not again within the minute, and then it is.
    await x.ask()
    expect(x.asked()).toHaveLength(6)
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ['Date'] })
    await x.ask()
    expect(x.asked()[6]).toBe('claude-sonnet-5-6 web')
    expect(x.clerk.readers().limited).toBe(false)
  })

  it('asks all the same where every way of asking is at its limit, since somebody waits', async () => {
    let busy = true
    const x = await asking(['gemini'], () => (busy ? no('gemini', 429, 'You exceeded your current quota') : says('gemini', 'Far.')))
    await expect(x.ask()).rejects.toThrow('You exceeded your current quota')
    expect(x.asked()).toHaveLength(4)
    busy = false
    expect(await x.ask()).toMatchObject({ end: 'whole' })
    expect(x.asked()).toHaveLength(5)
  })

  it('a key that may not do this is no broken key', async () => {
    // One restricted to what the clerk needs.
    const x = await asking(['openai', 'gemini'], (c) => (c.who === 'openai' ? no('openai', 403, 'You have insufficient permissions for this operation. Missing scopes: api.responses.write') : says('gemini', 'Far.')))
    expect((await x.ask()).model).toBe('gemini-3.8-flash')
    expect([x.status(), x.checks]).toEqual([['ok', 'ok'], []])
    // One that is no key any more is asked nothing further, and checked the way the clerk goes.
    const y = await asking(['openai', 'gemini'], (c) => (c.who === 'openai' ? no('openai', 401, 'Incorrect API key provided: sk-proj-xx.') : says('gemini', 'Far.')), (c) => (c.who === 'openai' ? no('openai', 401, 'Incorrect API key provided: sk-proj-xx.') : null))
    expect((await y.ask()).model).toBe('gemini-3.8-flash')
    expect(y.asked()).toEqual(['gpt-6.2-sol web', 'gemini-3.8-flash web'])
    await vi.waitFor(() => expect(y.status()).toEqual(['failing', 'ok']))
    // Without credit there is none for its other models either.
    const z = await asking(['anthropic', 'gemini'], (c) => (c.who === 'anthropic' ? no('anthropic', 400, 'Your credit balance is too low to access the Anthropic API.') : says('gemini', 'Far.')))
    await z.ask()
    await z.ask()
    expect(z.asked()).toEqual(['claude-sonnet-5-6 web', 'gemini-3.8-flash web', 'gemini-3.8-flash web'])
  })

  it('is not asked again once an answer has begun, but "Let me check" is none', async () => {
    const half = await asking(['anthropic', 'gemini'], (c) => (c.who === 'anthropic' ? stream(claude.start, claude.text(0, 'It is'), claude.error('api_error', 'Internal error')) : says('gemini', 'Far.')))
    await expect(half.ask()).rejects.toThrow('Internal error')
    expect([half.asked().length, half.bits.at(-1)]).toEqual([1, 'It is'])
    for (const then of [claude.error('overloaded_error', 'Overloaded'), claude.end(), claude.end('max_tokens')]) {
      const x = await asking(['anthropic', 'gemini'], (c) => (c.who === 'anthropic' ? stream(claude.start, claude.text(0, 'Let me check.'), claude.search(1), then) : says('gemini', 'Far.')))
      expect((await x.ask()).model).toBe('gemini-3.8-flash')
      expect(x.bits.slice(-2)).toEqual(['<gemini-3.8-flash>', 'Far.'])
    }
  })

  it('does not carry what an AI would not answer on to the next one', async () => {
    const x = await asking(['anthropic', 'gemini'], (c) => (c.who === 'anthropic' ? stream(claude.start, claude.end('refusal')) : says('gemini', 'Far.')))
    await expect(x.ask()).rejects.toThrow('It would not answer that')
    expect(x.asked()).toHaveLength(1)
    const y = await asking(['gemini'], () => stream(sse({ promptFeedback: { blockReason: 'SAFETY' } })))
    await expect(y.ask()).rejects.toThrow('It would not answer that')
    expect(y.asked()).toHaveLength(1)
  })

  it('says what is missing where there is nobody to ask', async () => {
    const x = await asking([], () => says('gemini', ''))
    await expect(x.ask()).rejects.toThrow('Nobody can answer yet: sign in to an AI of yours on the AI tab')
    const y = await asking(['gemini'], () => says('gemini', ''))
    await expect(y.ask()).rejects.toThrow('gave no answer')
    expect(y.asked()).toHaveLength(4)
  })
})

describe('the plans the person pays for (MAYOR-131)', () => {
  const ledgers = [{ id: 'l1', code: 'HOM', name: 'Home', criterion: 'The flat and everything in it' }] as never
  const line = '{"ledgerCode":"HOM","confidence":0.9,"title":"descale the kettle","estimateMin":10}'
  type Ask = (input: { system: string; prompt: string }, signal: AbortSignal) => Promise<{ text: string; inputTokens: number; outputTokens: number }>
  const plan = (id: string, ask: Ask) => ({ id, provider: id === 'claude' ? ('anthropic' as const) : ('openai' as const), name: `your ${id} plan`, model: `${id}-small`, ask: vi.fn(ask) })
  const say = (text: string): Ask => async () => ({ text, inputTokens: 900, outputTokens: 20 })
  const bare = () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-ai-test-'))
    dirs.push(dir)
    return new AiClerk(sealedClerkStore(dir, new Seal(dir, true)), () => {})
  }

  it('file a line with no key at all, and cost nothing beyond the plan', async () => {
    const clerk = bare()
    expect(clerk.enabled()).toBe(false)
    expect(clerk.public().reads).toBeNull()
    const claude = plan('claude', say(line))
    clerk.setPlans(() => [claude])
    expect(clerk.enabled()).toBe(true)
    expect(clerk.public().reads).toEqual({ model: 'claude-small', by: 'your claude plan', kind: 'plan' })
    expect(await clerk.fileEntry('descale the kettle', ledgers)).toMatchObject({ ledgerId: 'l1', estimateMin: 10, model: 'claude-small' })
    expect(clerk.public()).toMatchObject({ keys: [], usage: { calls: 1, costMicroUsd: 0 } })
  })

  it('come before a key, one after the other, and the key when neither answers', async () => {
    const { clerk, bodies } = await answering(line)
    const tired: Ask = async () => { throw new ProviderError('quota', 429, 'at its limit') }
    const chatgpt = plan('chatgpt', tired)
    const claude = plan('claude', say(line))
    clerk.setPlans(() => [chatgpt, claude])
    expect(await clerk.fileEntry('descale the kettle', ledgers)).toMatchObject({ model: 'claude-small' })
    expect(chatgpt.ask).toHaveBeenCalledTimes(1)
    expect(bodies).toHaveLength(0)
    clerk.setPlans(() => [chatgpt])
    expect(await clerk.fileEntry('descale the kettle', ledgers)).toMatchObject({ model: 'gemini-3.1-flash-lite' })
    expect(bodies).toHaveLength(1)
    // What went wrong with a plan says nothing of the key.
    expect(clerk.public().keys[0].status).toBe('ok')
  })

  it('leave the keys their time when a program never comes up, and are told to stop', async () => {
    const { clerk } = await answering(line)
    vi.useFakeTimers()
    try {
      let stopped = 0
      const stuck: Ask = (_, signal) => new Promise((_yes, no) => signal.addEventListener('abort', () => (stopped++, no(new Error('stopped')))))
      clerk.setPlans(() => [plan('chatgpt', stuck), plan('claude', stuck)])
      const filed = clerk.fileEntry('descale the kettle', ledgers)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await filed).toMatchObject({ model: 'gemini-3.1-flash-lite' })
      expect(stopped).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('read what is said in the room only where no key does', async () => {
    const clerk = bare()
    const claude = plan('claude', say('nothing'))
    clerk.setPlans(() => [claude])
    expect(clerk.readers()).toEqual({ names: ['claude-small (your claude plan)'], limited: false })
    const more = await clerk.more({ system: 's', prompt: 'p' }, (t) => t)
    expect(more).toMatchObject({ answer: 'nothing', model: 'claude-small' })
    const keyed = await answering(line)
    keyed.clerk.setPlans(() => [claude])
    expect(keyed.clerk.readers().names).toEqual(['gemini-3.1-flash-lite (Google Gemini)'])
    // And a question of the person's own never comes here: those go to the plans by themselves (plans.ts).
    expect(clerk.models()).toEqual([])
  })
})

describe('what a line leaves out (settings.clerk.fill)', () => {
  const ledgers = [
    { id: 'l1', code: 'HOM', name: 'Home', criterion: 'The flat, and what it needs', sections: [{ id: 's1', name: 'Garden' }, { id: 's2', name: 'Repairs' }] },
    { id: 'l2', code: 'WRK', name: 'Work', criterion: 'The job' },
  ] as never
  const fill = { what: ['level', 'section', 'tags', 'estimate', 'steps'] as const, tags: ['phone', 'errand'] }
  const said = (more: object) => JSON.stringify({ ledgerCode: 'HOM', confidence: 0.9, title: 'Fix the fence', estimateMin: null, ...more })

  it('is asked for with the headings, the tags in use and nothing else, and read back', async () => {
    const { clerk, bodies } = await answering(said({ level: 2, heading: 'repairs', tags: ['#Phone', 'plumbing'], takesMin: 47, steps: ['1. Measure it', '- Buy a board', 'Put it up'] }))
    const f = await clerk.fileEntry('fix the fence', ledgers, [], { fill })
    expect(f?.fill).toEqual({ level: 2, sectionId: 's2', tags: ['phone'], estimateMin: 45, steps: ['Measure it', 'Buy a board', 'Put it up'] })
    expect(f?.log).toMatch(/\(p2, under Repairs, #phone, about 45m, 3 steps\)$/)
    expect(bodies[0]).toContain('Headings: Garden; Repairs.')
    expect(bodies[0]).toContain("The user's tags: phone, errand")
  })

  it('costs nobody a word who wants none of it, or has none to give', async () => {
    const off = await answering(said({ level: 1, tags: ['phone'], takesMin: 30 }))
    const f = await off.clerk.fileEntry('fix the fence', ledgers)
    expect(f).not.toHaveProperty('fill')
    for (const w of ['heading', 'takesMin', 'Headings', "user's tags"]) expect(off.bodies[0]).not.toContain(w)
    const some = await answering(said({ level: 1, heading: 'Garden', tags: ['phone'], takesMin: 30 }))
    // No tag in use and no section on the shelf: neither is spoken of, and what comes back of them all the same is not taken.
    expect((await some.clerk.fileEntry('fix the fence', [(ledgers as unknown as object[])[1]] as never, [], { fill: { what: ['level', 'section', 'tags'], tags: [] } }))?.fill).toEqual({ level: 1 })
    expect(some.bodies[0]).not.toContain('heading')
    expect(some.bodies[0]).not.toContain('tags:')
  })

  it('is no more than what it is told of: nonsense counts for nothing', async () => {
    const { clerk } = await answering(said({ level: '9', heading: 'Attic', tags: 'phone', takesMin: 'long', steps: ['One thing'] }))
    expect(await clerk.fileEntry('fix the fence', ledgers, [], { fill })).not.toHaveProperty('fill')
  })

  it('comes with each line of the tray, in the ledger that line goes to', async () => {
    const { clerk } = await answering(JSON.stringify([
      { n: 1, ledgerCode: 'WRK', confidence: 0.9, estimateMin: null, level: 1, heading: 'Garden', tags: [], takesMin: null },
      { n: 2, ledgerCode: 'HOM', confidence: 0.9, estimateMin: null, level: null, heading: 'Garden', tags: ['errand'], takesMin: 20 },
    ]))
    const out = await clerk.fileMany([{ id: 'a', title: 'send the invoice' }, { id: 'b', title: 'buy soil' }], ledgers, [], { fill })
    expect(out.get('a')?.fill).toEqual({ level: 1 })
    expect(out.get('b')?.fill).toEqual({ sectionId: 's1', tags: ['errand'], estimateMin: 20 })
  })

  it('is asked by itself of tasks somebody put into a ledger, told how long the like of them took', async () => {
    const { clerk, bodies } = await answering('[{"n":1,"level":3,"heading":null,"tags":[],"takesMin":60},{"n":2,"level":null,"heading":null,"tags":[],"takesMin":null}]')
    const out = await clerk.fillMany([{ id: 'a', title: 'mow the lawn', ledgerId: 'l1' }, { id: 'b', title: 'oil the hinges', ledgerId: 'l1' }], ledgers, ['Entries like "mow the lawn" are p3.'], { fill, usual: new Map([['mow the lawn', { min: 60, n: 5 }]]) })
    expect([...out]).toEqual([['a', { fill: { level: 3, estimateMin: 60 }, log: "filled in 'mow the lawn' (clerk, gemini-3.1-flash-lite) (p3, about 60m)" }]])
    expect(bodies[0]).toContain('- 1: HOM: mow the lawn (5 done like it took about 60 minutes each: takesMin is that)')
    expect(bodies[0]).toContain('are p3.')
    // Only their own ledgers are told of, and nobody is asked for nothing.
    expect(bodies[0]).not.toContain('The job')
    expect((await clerk.fillMany([], ledgers, [], { fill })).size).toBe(0)
    expect((await clerk.fillMany([{ id: 'a', title: 'x', ledgerId: 'l1' }], ledgers, [], {})).size).toBe(0)
    expect(bodies).toHaveLength(1)
  })
})
