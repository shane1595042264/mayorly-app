import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ASKERS, type Asker } from '../core/index'
import { planUnknown, type PlanId, type PlanStatus } from '../shared/ai/plans'
import { usageUnknown, WEEK, type PlanUsage } from '../shared/usage'

vi.mock('./log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('electron', () => ({ app: { isPackaged: false }, systemPreferences: {}, shell: {} }))
const { makeAis } = await import('./ais')
const { BOXLESS } = await import('./press')

// The one place the AIs are asked from: who gets a question, and what happens where one does not take it.

const NOW = Date.UTC(2026, 11, 26, 16, 0)
const week = (id: PlanUsage['id'], used: number, left = WEEK / 2): PlanUsage => ({ ...usageUnknown(id), is: 'ready', at: NOW, limits: [{ id: 'week', name: 'Week', used, resetsAt: NOW + left, windowMs: WEEK, main: true }] })
const plan = (id: PlanId, is: PlanStatus['is']): PlanStatus => ({ ...planUnknown(id), is })

let dir = ''
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'ais-'))))

function world(more: { by?: 'order' | 'turns'; askers?: Asker[]; plans?: PlanStatus[]; usage?: PlanUsage[]; refuse?: Record<string, string>; picked?: boolean; follows?: boolean; listens?: boolean; gemini?: boolean } = {}) {
  const w = { got: [] as [string, unknown][], said: [] as string[], closed: 0, looks: 0, follows: !!more.follows, listens: !!more.listens, plans: more.plans ?? [plan('claude', 'ready'), plan('chatgpt', 'ready')] }
  const make = () => makeAis({
    dataDir: dir, now: () => NOW,
    askers: () => more.askers ?? ASKERS,
    by: () => more.by ?? 'turns',
    picked: () => !!more.picked,
    plans: { status: () => w.plans, look: async () => (w.looks++, (w.plans = w.plans.map((p) => ({ ...p, is: 'ready' as const })))) },
    usage: () => ({ plans: more.usage ?? [week('claude', 50), week('chatgpt', 50), week('gemini', 50)], spells: null, reading: [] }),
    apps: () => ({ skydive: true, gemini: more.gemini !== false }),
    listens: () => w.listens,
    window: { ask: (_words, _or, to) => void w.got.push(['window', to]), follows: () => w.follows, close: () => void w.closed++ },
    reach: async (a) => (w.got.push([a.id, null]), more.refuse?.[a.id] ?? null),
    say: (t) => void w.said.push(t),
  })
  let ais = make()
  const ask = async (n = 1, to?: string) => {
    for (let i = 0; i < n; i++) {
      ais.ask('how far is the sun', null, to)
      await new Promise((r) => setTimeout(r, 0))
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  return { w, ask, ais: () => ais, again: () => void (ais = make()) }
}
const times = (got: [string, unknown][], id: string) => got.filter(([x]) => x === id).length

describe('ask AI', () => {
  it('goes round them all, in the window or typed into their own, and says where it went', async () => {
    const x = world()
    await x.ask(12)
    expect([times(x.w.got, 'gemini'), times(x.w.got, 'skydive'), times(x.w.got, 'window')]).toEqual([4, 2, 6])
    expect(new Set(x.w.said)).toEqual(new Set(['Asked Gemini', 'Asked Skydive']))
    // The window of another talk is out of the way of an app that opens.
    expect(x.w.closed).toBe(6)
  })
  it('goes on where it was after a restart, and starts afresh from a file it cannot read', async () => {
    const all = world()
    await all.ask(8)
    const other = mkdtempSync(join(tmpdir(), 'ais-'))
    dir = other
    const parts = world()
    for (let i = 0; i < 8; i++) {
      await parts.ask()
      parts.again()
    }
    expect(parts.w.got).toEqual(all.w.got)
    expect(Object.keys(JSON.parse(readFileSync(join(other, 'round.json'), 'utf8')).turns).sort()).toEqual(['chatgpt', 'claude', 'gemini', 'skydive'])
    writeFileSync(join(other, 'round.json'), '{"turns":{"claude":"x"}')
    parts.again()
    await parts.ask()
    expect(parts.w.got).toHaveLength(9)
  })
  it('goes to the next where one does not take it, and is said to one that is up with no box', async () => {
    const x = world({ refuse: { gemini: 'nothing came up', skydive: 'nothing came up' } })
    await x.ask(6)
    expect(times(x.w.got, 'window')).toBe(6)
    expect(x.w.said).toEqual([])
    const y = world({ refuse: { skydive: BOXLESS }, plans: [plan('claude', 'out'), plan('chatgpt', 'out')], gemini: false })
    await y.ask()
    expect([y.w.got, y.w.said]).toEqual([[['skydive', null]], ['Skydive is open, with no box to type in. Say it to Skydive.']])
  })
  it('says why where none of them took it', async () => {
    const x = world({ refuse: { gemini: 'nothing came up', skydive: 'macOS lets Mayorly press no keys yet' }, plans: [plan('claude', 'out'), plan('chatgpt', 'out')] })
    await x.ask()
    expect(x.w.got).toHaveLength(2)
    expect(x.w.said).toEqual([expect.stringMatching(/^(Gemini: nothing came up|Skydive: macOS lets Mayorly press no keys yet)$/)])
  })
  it('stays with whoever is answering, with a pick, and with the one asked by name', async () => {
    const x = world({ follows: true })
    await x.ask(3)
    expect(x.w.got).toEqual([['window', null], ['window', null], ['window', null]])
    const y = world({ picked: true })
    await y.ask()
    expect(y.w.got).toEqual([['window', null]])
    // A name is a name, whatever is picked, and off or not.
    await y.ask(1, 'gemini')
    await y.ask(1, 'chatgpt')
    expect(y.w.got.slice(1)).toEqual([['gemini', null], ['window', ['chatgpt']]])
    const off = world({ askers: ASKERS.map((a) => ({ ...a, on: a.id === 'claude' })) })
    await off.ask(2)
    await off.ask(1, 'skydive')
    expect(off.w.got).toEqual([['window', ['claude']], ['window', ['claude']], ['skydive', null]])
  })
  it('is Skydive\'s while Skydive is on: it hears the question anyway', async () => {
    const x = world({ listens: true })
    await x.ask(3)
    expect(x.w.got.map(([id]) => id)).toEqual(['skydive', 'skydive', 'skydive'])
    // And the others have their turns after that.
    x.w.listens = false
    await x.ask(6)
    expect(times(x.w.got.slice(3), 'skydive')).toBe(0)
  })
  it('looks who is signed in before the first question, and has a key where there is no plan and no app', async () => {
    const x = world({ plans: [plan('claude', 'unknown'), plan('chatgpt', 'unknown')] })
    await x.ask()
    expect(x.w.looks).toBe(1)
    const y = world({ plans: [plan('claude', 'out'), plan('chatgpt', 'missing')], askers: ASKERS.map((a) => ({ ...a, on: a.id !== 'gemini' && a.id !== 'skydive' })) })
    await y.ask()
    expect(y.w.got).toEqual([['window', null]])
    expect(y.ais().here()).toBe(null)
  })
})
