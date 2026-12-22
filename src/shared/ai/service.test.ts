import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Seal } from '../../main/seal'
import { sealedClerkStore } from '../../main/ai/store'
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
