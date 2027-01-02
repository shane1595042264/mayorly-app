import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Filing } from '@core/index'

// Lines typed one after the other, faster than the clerk reads them: each is known by what became of it.
const asked = vi.hoisted(() => ({ lines: new Map<string, (f: (Partial<Filing> & { eventAsk?: { day: string; minutes: number } }) | null) => void>(), left: new Set<string>(), over: [] as { text: string; asIs?: string[] }[] }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./platform', () => ({ deviceName: 'Phone', API_URL: '', native: false, web: false, readJson: async () => null, writeJson: async () => {} }))
vi.mock('./feel', () => ({ afterAct: () => {}, afterEvents: () => {}, beginAct: () => {} }))
vi.mock('./account', () => ({ onSessionToken: () => {}, sessionToken: () => null, freshAccount: async () => {} }))
vi.mock('./toast', () => ({ showToast: () => {}, holdToast: () => {} }))
vi.mock('./ais', () => ({ computerHasOne: () => false, computersSaid: () => false, onAis: () => () => {} }))
vi.mock('./typed', () => ({ leftOver: () => asked.over.splice(0), reading: (t: string) => { asked.left.add(t); return () => void asked.left.delete(t) } }))
vi.mock('../shared/ai/keysync', () => ({ KeySync: class {} }))
vi.mock('../shared/ai/service', async (real) => ({
  ...(await real<object>()),
  AiClerk: class {
    setPlans = () => {}
    enabled = () => true
    tuned = () => null
    public = () => ({ keys: [] })
    heal = async () => {}
    fileEntry = (text: string) => new Promise((yes) => { asked.lines.set(text, (f) => yes(f && { title: text, ledgerId: null, estimateMin: null, log: 'x', ...f })) })
  },
}))

import { captureLine, keepAsTask, startClerk } from './ai'
import { PhoneEngine } from './engine'
import { act, current, setEngine } from './store'

let engine: PhoneEngine
beforeEach(async () => {
  vi.stubGlobal('location', { search: '?fresh' })
  asked.lines.clear()
  asked.left.clear()
  engine = await PhoneEngine.boot()
  setEngine(engine)
  act({ type: 'ledger/create', name: 'Garden', criterion: '', glyph: 'leaf' })
})
const titled = (ids: string[]) => ids.map((id) => (current().entries.find((e) => e.id === id) ?? current().leisure.find((x) => x.id === id))?.title)

describe('lines captured while the clerk is still reading', () => {
  it('each say what they became, whichever is answered first', async () => {
    await startClerk(engine)
    const ferns = captureLine('water the ferns')
    const film = captureLine('a long film')
    expect([...asked.left]).toEqual(['water the ferns', 'a long film'])
    asked.lines.get('a long film')!({ leisure: true })
    expect(titled(await film)).toEqual(['a long film'])
    expect([...asked.left]).toEqual(['water the ferns'])
    asked.lines.get('water the ferns')!({ ledgerId: current().ledgers.find((l) => l.name === 'Garden')!.id })
    const [id] = await ferns
    expect(current().entries.find((e) => e.id === id)).toMatchObject({ title: 'water the ferns', ledgerId: current().ledgers.find((l) => l.name === 'Garden')!.id })
    expect(asked.left.size).toBe(0)
  })
  it('one whose time is asked for is held until it has one, or is a task', async () => {
    await startClerk(engine)
    const line = captureLine('dentist on friday')
    asked.lines.get('dentist on friday')!({ title: 'Dentist', eventAsk: { day: '2026-12-25', minutes: 30 } })
    expect(await line).toEqual([])
    expect([...asked.left]).toEqual(['dentist on friday'])
    keepAsTask()
    expect([asked.left.size, current().entries.filter((e) => /dentist/i.test(e.title)).length]).toEqual([0, 1])
  })
  it('those it never answered before the page was ended are in as Mayorly starts', async () => {
    asked.over = [{ text: 'garden: mend the fence' }, { text: 'call the plumber' }]
    await startClerk(engine)
    expect(current().entries.slice(-2).map((e) => [e.title, current().ledgers.find((l) => l.id === e.ledgerId)?.name ?? null])).toEqual([['mend the fence', 'Garden'], ['call the plumber', null]])
    asked.over = [{ text: 'mend the friday fence friday', asIs: ['friday'] }]
    await startClerk(engine)
    expect(((e) => [e.title, e.due ?? null])(current().entries.at(-1)!)).toEqual(['mend the friday fence friday', null])
  })
})
