import { afterEach, describe, expect, it, vi } from 'vitest'
import { reduce, sampleState, type Action, type MayorlyState } from '@core/index'
import { makeCapture, RETRY_AFTER_MS } from './capture'
import type { AiClerk } from './ai/service'

// A clerk whose model is busy: the line still lands in the tray, and is tried again later.

afterEach(() => vi.useRealTimers())

function world() {
  const state = { entries: [] as { id: string; title: string; ledgerId: string | null; doneAt: number | null }[], ledgers: [{ id: 'l1', name: 'Applications', code: 'CAR' }], houseRules: [] } as unknown as MayorlyState
  const run = (a: Action) => {
    if (a.type === 'entry/capture') state.entries.push({ id: `e${state.entries.length + 1}`, title: a.text, ledgerId: null, doneAt: null } as never)
    if (a.type === 'entry/file') state.entries.find((e) => e.id === a.id)!.ledgerId = a.ledgerId
  }
  return { state, engine: { state, act: run, dispatch: run } }
}

const busy = () => Promise.reject(new Error('This model is currently experiencing high demand.'))
const filed = (id: string) => new Map([[id, { ledgerId: 'l1', estimateMin: null, log: 'filed', model: 'm', confidence: 'sure' as const }]])

describe('a line the clerk could not file', () => {
  it('lands in the tray and is filed on a later try', async () => {
    vi.useFakeTimers()
    const { state, engine } = world()
    const fileMany = vi.fn().mockImplementationOnce(busy).mockImplementationOnce(busy).mockImplementation(async () => filed('e1'))
    const clerk = { enabled: () => true, canFile: () => true, fileEntry: vi.fn(busy), fileMany } as unknown as AiClerk
    const said: string[] = []
    const { captureLine } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('prep for JBATA phone interview')
    expect(state.entries[0].ledgerId).toBeNull()
    expect(fileMany).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS[0])
    expect(fileMany).toHaveBeenCalledTimes(1)
    expect(state.entries[0].ledgerId).toBeNull()
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS[1])
    expect(fileMany).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS[2])
    expect(state.entries[0].ledgerId).toBe('l1')
    expect(said.at(-1)).toBe("'prep for JBATA phone interview' went to Applications")
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS[3] * 2)
    expect(fileMany).toHaveBeenCalledTimes(3)
  })

  it('is left alone once a person has filed it', async () => {
    vi.useFakeTimers()
    const { state, engine } = world()
    const fileMany = vi.fn(async () => filed('e1'))
    const clerk = { enabled: () => true, canFile: () => true, fileEntry: vi.fn(busy), fileMany } as unknown as AiClerk
    const { captureLine } = makeCapture(engine, clerk, () => {})
    await captureLine('prep for JBATA phone interview')
    state.entries[0].ledgerId = 'l2'
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS[0])
    expect(fileMany).not.toHaveBeenCalled()
  })
})

describe('saying where a captured line went', () => {
  const TZ = 'America/Chicago'
  const T0 = Date.UTC(2026, 11, 21, 15, 0)
  /** The real reducer, so what the notices say is what the state holds. */
  function real(seed?: (s: MayorlyState) => void) {
    let n = 0
    let state = sampleState(T0, () => `id${++n}`)
    state.settings.calendar.tz = TZ
    seed?.(state)
    const run = (a: Action) => { state = reduce(state, a, { now: T0, newId: () => `id${++n}`, random: () => 0.5, device: 'here' }).state }
    return { get state() { return state }, act: run, dispatch: run }
  }
  const ledger = (e: ReturnType<typeof real>, code: string) => e.state.ledgers.find((l) => l.code === code)!
  const clerkFiling = (f: object, rows: Map<string, object> = new Map()) => ({ enabled: () => true, canFile: () => true, fileEntry: vi.fn(async () => f), fileMany: vi.fn(async () => rows) }) as unknown as AiClerk

  it('names the ledger, with nothing in the tray to sort', async () => {
    const engine = real()
    const lgl = ledger(engine, 'LGL').id
    const said: string[] = []
    const clerk = clerkFiling({ title: 'call the notary', ledgerId: lgl, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' })
    const { captureLine } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('call the notary')
    expect(said.at(-1)).toBe(`'call the notary' went to ${ledger(engine, 'LGL').name}`)
    expect(clerk.fileMany).not.toHaveBeenCalled()
  })

  it('keeps the line\'s word and adds what the sweep after it moved, by name', async () => {
    const engine = real((s) => s.entries.push({ ...s.entries[0], id: 'waiting', title: 'buy stamps', ledgerId: null, doneAt: null, order: 99 }))
    const lgl = ledger(engine, 'LGL')
    const said: string[] = []
    const clerk = clerkFiling({ title: 'call the notary', ledgerId: lgl.id, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' }, new Map([['waiting', { ledgerId: lgl.id, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' }]]))
    const { captureLine } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('call the notary')
    await vi.waitFor(() => expect(said.at(-1)).toBe(`'call the notary' went to ${lgl.name}. From the tray: 'buy stamps' to ${lgl.name}`))
    expect((clerk.fileMany as ReturnType<typeof vi.fn>).mock.calls[0][0]).toEqual([{ id: 'waiting', title: 'buy stamps' }])
  })

  it('puts a line at a set time on the calendar, and says when', async () => {
    const engine = real()
    const entries = engine.state.entries.length
    const start = Date.UTC(2026, 11, 22, 21, 0)
    const said: string[] = []
    const clerk = clerkFiling({ title: 'Dentist', ledgerId: null, estimateMin: null, log: "calendar 'Dentist'", model: 'm', confidence: 'sure', event: { start, end: start + 3_600_000 } })
    const { captureLine } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('dentist tomorrow at 3')
    expect(engine.state.entries.length).toBe(entries)
    expect(engine.state.calendar.events).toEqual([expect.objectContaining({ title: 'Dentist', origin: 'user', start })])
    expect(said.at(-1)).toBe("'Dentist' is on the calendar, Tue, Dec 22, 3:00 PM")
  })

  it('tells who asked how to take the line back, whatever it became', async () => {
    const start = Date.UTC(2026, 11, 22, 21, 0)
    const lists = (e: ReturnType<typeof real>) => [e.state.entries, e.state.leisure.filter((x) => x.archivedAt === null), e.state.calendar.events].map((x) => x.length)
    for (const [line, filing] of [
      ['call the notary', { title: 'call the notary', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' }],
      ['play Tetris', { title: 'play Tetris', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', leisure: true }],
      ['couch: Tetris', {}],
      ['dentist tomorrow at 3', { title: 'Dentist', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', event: { start, end: start + 3_600_000 } }],
      ['dentist tomorrow', { title: 'Dentist', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', eventAsk: { day: '2026-12-22', minutes: 60 } }],
    ] as [string, object][]) {
      const engine = real()
      const was = lists(engine)
      const undo: Action[][] = []
      await makeCapture(engine, clerkFiling(filing), () => {}).captureLine(line, false, (u) => undo.push(u))
      expect(lists(engine), line).not.toEqual(was)
      expect(undo, line).toHaveLength(1)
      expect(undo[0], line).toHaveLength(1)
      engine.act(undo[0][0])
      expect(lists(engine), line).toEqual(was)
    }
    // And with no model answering, from the tray.
    const engine = real()
    const undo: Action[][] = []
    vi.useFakeTimers()
    await makeCapture(engine, { ...clerkFiling({}), fileEntry: vi.fn(busy) } as unknown as AiClerk, () => {}).captureLine('call the notary', false, (u) => undo.push(u))
    expect(undo).toEqual([[{ type: 'entry/delete', id: engine.state.entries.at(-1)!.id }]])
  })

  it('asks for the time of a day with none, and files nothing meanwhile', async () => {
    const engine = real()
    const entries = engine.state.entries.length
    const asked: unknown[] = []
    const said: string[] = []
    const clerk = clerkFiling({ title: 'Haircut', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', eventAsk: { day: '2026-12-24', minutes: 30 } })
    const { captureLine } = makeCapture(engine, clerk, (n) => said.push(n.text), { askTime: (a) => asked.push(a) })
    await captureLine('add a haircut to the calendar thursday')
    expect(asked).toEqual([{ text: 'add a haircut to the calendar thursday', title: 'Haircut', day: '2026-12-24', minutes: 30 }])
    expect(engine.state.entries.length).toBe(entries)
    expect(engine.state.calendar.events).toEqual([])
    expect(said.at(-1)).toBe("'Haircut' goes on the calendar on Thu, Dec 24: what time?")
  })

  it('with no way to ask, the line waits in the tray and the clerk never files it into a ledger', async () => {
    const engine = real()
    const said: string[] = []
    const ask = { ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', eventAsk: { day: '2026-12-24', minutes: 30 } }
    const clerk = { enabled: () => true, canFile: () => true, fileEntry: vi.fn(async () => ({ ...ask, title: 'Haircut' })), fileMany: vi.fn(async (rows: { id: string }[]) => new Map(rows.map((r) => [r.id, ask]))) } as unknown as AiClerk
    const { captureLine, sweepTray } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('add a haircut to the calendar thursday')
    const e = engine.state.entries.find((x) => x.title === 'add a haircut to the calendar thursday')!
    expect(e.ledgerId).toBeNull()
    expect(said.at(-1)).toContain('with no time said: it waits in the tray')
    await sweepTray()
    expect(engine.state.entries.find((x) => x.id === e.id)?.ledgerId).toBeNull()
    expect(said.at(-1)).toBe("The clerk left the tray as it is. Waiting for a time: 'add a haircut to the calendar thurs…' on Thu, Dec 24")
  })

  it('sorting the tray says where each one went, the calendar included', async () => {
    const engine = real((s) => {
      s.entries.push({ ...s.entries[0], id: 't1', title: 'physio tue 9:30', ledgerId: null, doneAt: null, order: 98 })
      s.entries.push({ ...s.entries[0], id: 't2', title: 'renew the lease', ledgerId: null, doneAt: null, order: 99 })
    })
    const lgl = ledger(engine, 'LGL')
    const start = Date.UTC(2026, 11, 22, 15, 30)
    const said: string[] = []
    const clerk = clerkFiling({}, new Map<string, object>([
      ['t1', { ledgerId: null, estimateMin: null, log: "calendar 'physio'", model: 'm', confidence: 'sure', event: { start, end: start + 45 * 60_000 }, title: 'Physio' }],
      ['t2', { ledgerId: lgl.id, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' }],
    ]))
    const { sweepTray } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await sweepTray()
    expect(engine.state.entries.some((x) => x.id === 't1')).toBe(false)
    expect(engine.state.trash.map((t) => t.id)).toContain('t1')
    expect(engine.state.calendar.events).toEqual([expect.objectContaining({ title: 'Physio', start })])
    expect(said.at(-1)).toBe(`Clerk filed 2 of 2 from the tray: 'Physio' on the calendar, Tue, Dec 22, 9:30 AM; 'renew the lease' to ${lgl.name}`)
  })
})
