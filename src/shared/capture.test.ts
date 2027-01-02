import { afterEach, describe, expect, it, vi } from 'vitest'
import { choresOf, reduce, sampleState, type Action, type MayorlyState } from '@core/index'
import { arrivedLines, filedSince, makeCapture, RETRY_AFTER_MS } from './capture'
import type { AiClerk } from './ai/service'

// A clerk whose model is busy: the line still lands in the tray, and is tried again later.

afterEach(() => vi.useRealTimers())

function world() {
  const state = { segments: [], desk: { block: null }, entries: [] as { id: string; title: string; ledgerId: string | null; doneAt: number | null }[], ledgers: [{ id: 'l1', name: 'Applications', code: 'CAR' }], houseRules: [] } as unknown as MayorlyState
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

  it('goes where it says, under a heading of a ledger, without asking anybody, and takes how much it matters off the title', async () => {
    const engine = real()
    const [lgl, dnc] = ['LGL', 'DNC'].map((c) => ledger(engine, c).id)
    engine.act({ type: 'section/add', ledgerId: dnc, name: 'Studio' })
    const said: string[] = []
    const clerk = clerkFiling({ title: 'Sweep the floor p1', ledgerId: lgl, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' })
    const { captureLine } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('dance/studio: sweep the floor p1')
    expect(clerk.fileEntry).not.toHaveBeenCalled()
    expect(engine.state.entries.at(-1)).toMatchObject({ title: 'sweep the floor', ledgerId: dnc, sectionId: ledger(engine, 'DNC').sections![0].id, level: 1 })
    expect(said.at(-1)).toBe("'sweep the floor' went to Dance, Studio")
    // Where it goes is the clerk's to say in any other; that it matters is the person's.
    await captureLine('sweep the floor p1')
    expect(engine.state.entries.at(-1)).toMatchObject({ title: 'Sweep the floor', ledgerId: lgl, level: 1 })
    expect(engine.state.entries.at(-1)!.sectionId ?? null).toBeNull()
  })
  it('says what was filled in beside its ledger', async () => {
    const engine = real()
    const lgl = ledger(engine, 'LGL').id
    const said: string[] = []
    const clerk = clerkFiling({ title: 'call the notary', ledgerId: lgl, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', fill: { level: 2, tags: ['phone'], estimateMin: 15 } })
    const { captureLine } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('call the notary')
    expect(said.at(-1)).toBe(`'call the notary' went to ${ledger(engine, 'LGL').name}, p2, #phone, about 15 min`)
    expect((clerk.fileEntry as ReturnType<typeof vi.fn>).mock.calls[0][3].fill).toEqual({ what: ['level', 'section', 'tags', 'estimate'], tags: [] })
    // Started, it is on the desk at once, and the rest comes as the clerk answers.
    await captureLine('call the notary about the deed', true)
    await vi.waitFor(() => expect(engine.state.entries.at(-1)).toMatchObject({ level: 2, estimateMin: 15 }))
  })
  it('fills in one that was put into its ledger by hand, and one line with a heading, without moving it', async () => {
    const engine = real()
    const dnc = ledger(engine, 'DNC').id
    engine.act({ type: 'section/add', ledgerId: dnc, name: 'Studio' })
    const said: string[] = []
    const fillMany = vi.fn(async (l: { id: string }[]) => new Map(l.map((x) => [x.id, { fill: { level: 3 as const }, log: 'filled in' }])))
    const clerk = { ...clerkFiling({}), fillMany } as unknown as AiClerk
    const { captureLine, fillNew } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('dance/studio: sweep the floor')
    await vi.waitFor(() => expect(said.at(-1)).toBe("Filled in 'sweep the floor': p3"))
    expect(engine.state.entries.at(-1)).toMatchObject({ ledgerId: dnc, level: 3 })
    const had = engine.state
    engine.act({ type: 'entry/add', title: 'mop it', ledgerId: dnc, estimateMin: null })
    engine.act({ type: 'entry/add', title: 'in the tray', ledgerId: null, estimateMin: null })
    const ids = filedSince(had, engine.state)
    expect(ids).toHaveLength(1)
    await fillNew(ids)
    expect(engine.state.entries.find((e) => e.id === ids[0])!.level).toBe(3)
    // Once is enough, and nobody is asked with the setting off or nobody to ask.
    await fillNew(ids)
    expect(fillMany).toHaveBeenCalledTimes(2)
    engine.act({ type: 'entry/add', title: 'dust', ledgerId: dnc, estimateMin: null })
    engine.act({ type: 'settings/update', patch: { clerk: { ...engine.state.settings.clerk, fill: false } } })
    await fillNew([engine.state.entries.at(-1)!.id])
    expect(fillMany).toHaveBeenCalledTimes(2)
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

  it('as an alarm is a task, whatever the clerk makes of it, and the calendar is not offered to it', async () => {
    const engine = real()
    const start = Date.UTC(2026, 11, 22, 13, 0)
    const clerk = clerkFiling({ title: 'Take the pills', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', event: { start, end: start + 3_600_000 } })
    const events = engine.state.calendar.events.length
    await makeCapture(engine, clerk, () => {}).captureLine('alarm tomorrow at 7 to take the pills')
    expect((clerk.fileEntry as ReturnType<typeof vi.fn>).mock.calls[0][3].calendar).toBeUndefined()
    expect(engine.state.calendar.events.length).toBe(events)
    const e = engine.state.entries.at(-1)!
    expect([e.title.toLowerCase(), e.alarm, e.remindAt! > 0]).toEqual(['take the pills', true, true])
  })

  it('with a picture on it is a task: the clerk is not asked about the calendar or the chores, for the line or for the tray', async () => {
    const fern = { id: 'a'.repeat(64), name: 'fern.jpg', type: 'image/jpeg', size: 900, at: T0 }
    const engine = real((s) => s.entries.push({ ...s.entries[0], id: 'waiting', title: 'which pot', ledgerId: null, doneAt: null, files: [{ ...fern, id: 'b'.repeat(64) }] }))
    const lgl = ledger(engine, 'LGL')
    const clerk = clerkFiling({ title: 'Repot the fern', ledgerId: lgl.id, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' })
    const { captureLine } = makeCapture(engine, clerk, () => {})
    await captureLine('repot the fern', false, undefined, undefined, { files: [fern] })
    expect(engine.state.entries.find((e) => e.title === 'Repot the fern')?.files).toEqual([fern])
    const asked = [clerk.fileEntry, clerk.fileMany].map((f) => (f as ReturnType<typeof vi.fn>).mock.calls[0][3])
    for (const o of asked) expect([o.calendar, o.chores]).toEqual([undefined, undefined])
    const said: string[] = []
    await makeCapture(engine, clerk, (n) => said.push(n.text)).captureLine('chore: wipe the pot', false, undefined, undefined, { files: [fern] })
    expect(said.at(-1)).toBe("A chore holds no picture or file: 'wipe the pot' is a task in the tray")
  })

  it('asks the clerk for a day only where the line has none that can be read, and takes what it says', async () => {
    const engine = real()
    const [lgl, due] = [ledger(engine, 'LGL').id, Date.now() + 40 * 86_400_000]
    const clerk = clerkFiling({ title: 'Send the form', ledgerId: lgl, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', due })
    const said: string[] = []
    const { captureLine } = makeCapture(engine, clerk, (n) => said.push(n.text))
    await captureLine('send the form before the end of the quarter')
    expect(engine.state.entries.at(-1)).toMatchObject({ title: 'Send the form', due })
    expect(said.at(-1)).toMatch(/^'Send the form' went to .+, due /)
    await captureLine('send the form by friday')
    expect(engine.state.entries.at(-1)!.due).not.toBe(due)
    // Started, it is on the desk at once, and its day comes as the clerk answers.
    await captureLine('sign the lease before the end of the quarter', true)
    await vi.waitFor(() => expect(engine.state.entries.at(-1)).toMatchObject({ title: 'sign the lease before the end of the quarter', due }))
    const asked = (clerk.fileEntry as ReturnType<typeof vi.fn>).mock.calls.map((c) => !!c[3].days)
    expect(asked).toEqual([true, false, true])
  })

  it('leaves words that are meant as they are written alone, whatever the clerk makes of them', async () => {
    const engine = real()
    const lgl = ledger(engine, 'LGL').id
    const clerk = clerkFiling({ title: 'Finish the report', ledgerId: lgl, estimateMin: 20, log: 'x', model: 'm', confidence: 'sure', due: Date.now() + 86_400_000 })
    const { captureLine } = makeCapture(engine, clerk, () => {})
    for (const start of [false, true]) {
      await captureLine('finish the report friday 20m', start, undefined, undefined, { asIs: ['friday', '20m'] })
      await vi.waitFor(() => expect(((e) => [e.title, e.ledgerId, e.due ?? null, e.estimateMin])(engine.state.entries.at(-1)!)).toEqual(['finish the report friday 20m', lgl, null, null]))
    }
    for (const c of (clerk.fileEntry as ReturnType<typeof vi.fn>).mock.calls) expect([c[3].days, c[3].calendar]).toEqual([undefined, undefined])
    // Its place too: then it is no line for the couch, and the clerk is asked.
    await captureLine('couch: buy a new one', false, undefined, undefined, { asIs: ['couch:'] })
    expect(engine.state.entries.at(-1)).toMatchObject({ title: 'couch: buy a new one', ledgerId: lgl })
  })

  it('tells the clerk how long such tasks took, where the line does not say', async () => {
    const engine = real((s) => {
      for (let i = 0; i < 5; i++) {
        const [id, at] = [`fern${i}`, T0 - (i + 1) * 86_400_000]
        s.entries.push({ ...s.entries[0], id, title: 'water the ferns', doneAt: at, order: 100 + i })
        s.segments = [{ id: `run${i}`, sittingId: `sit${i}`, kind: 'focus', start: at - 25 * 60_000, end: at, entryId: id, ledgerId: s.entries[0].ledgerId, leisureId: null, taken: true } as never, ...s.segments]
      }
    })
    const clerk = clerkFiling({ title: 'x', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' })
    const { captureLine } = makeCapture(engine, clerk, () => {})
    for (const l of ['water the ferns', 'water the ferns 10m', 'call the vet']) await captureLine(l)
    const told = (clerk.fileEntry as ReturnType<typeof vi.fn>).mock.calls.map((c) => [...c[3].usual])
    expect(told).toEqual([[['water the ferns', { min: 25, n: 5 }]], [], []])
  })

  it('tells who asked how to take the line back, whatever it became', async () => {
    const start = Date.UTC(2026, 11, 22, 21, 0)
    const lists = (e: ReturnType<typeof real>) => [e.state.entries, e.state.leisure.filter((x) => x.archivedAt === null), e.state.calendar.events, choresOf(e.state)].map((x) => x.length)
    for (const [line, filing] of [
      ['call the notary', { title: 'call the notary', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' }],
      ['play Tetris', { title: 'play Tetris', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', leisure: true }],
      ['couch: Tetris', {}],
      ['chore: descale the kettle', {}],
      ['do the laundry', { title: 'do the laundry', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', chore: { repeat: { every: 'week', n: 1 }, due: null, adds: false } }],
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

  describe('a chore', () => {
    const chore = (title: string, f: object) => ({ title, ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', chore: { repeat: null, due: null, adds: false, ...f } })
    const weekly = { repeat: { every: 'week', n: 1, days: [1] } }
    const list = (e: ReturnType<typeof real>) => choresOf(e.state).map((c) => [c.title, c.repeat, !!c.adds, !!c.byClerk])
    const captured = async (engine: ReturnType<typeof real>, clerk: AiClerk, line: string, start = false) => {
      const said: string[] = []
      await makeCapture(engine, clerk, (n) => said.push(n.text)).captureLine(line, start)
      return said.at(-1)
    }

    it('named as one goes on the list as written, and no clerk is asked', async () => {
      const [engine, clerk] = [real(), clerkFiling({})]
      const entries = engine.state.entries.length
      expect(await captured(engine, clerk, 'chore: descale the kettle')).toBe("'descale the kettle' is on the chore list")
      expect(await captured(engine, clerk, 'Chore: wash the towels every other Saturday')).toMatch(/^'wash the towels' is a chore: every other Saturday$/)
      expect(await captured(engine, clerk, 'chore: Descale the kettle')).toBe("'descale the kettle' is a chore already")
      expect(clerk.fileEntry).not.toHaveBeenCalled()
      expect(engine.state.entries.length).toBe(entries)
      expect(list(engine).map((c) => [c[0], c[2], c[3]])).toEqual([['descale the kettle', false, false], ['wash the towels', false, false]])
    })

    it('told by the clerk goes on it with how often, and says so', async () => {
      const engine = real()
      const clerk = clerkFiling(chore('do the laundry', weekly))
      expect(await captured(engine, clerk, 'do the laundry')).toMatch(/^'do the laundry' is a chore: every Monday$/)
      expect(list(engine)).toEqual([['do the laundry', weekly.repeat, false, true]])
      expect(await captured(engine, clerk, 'laundry please')).toBe("'do the laundry' is a chore already: every Monday")
      expect(await captured(engine, clerkFiling(chore('one practice problem', { ...weekly, adds: true })), 'one practice problem a week')).toBe("'one practice problem' is a chore: every Monday, and missed ones add up")
      expect((clerk.fileEntry as ReturnType<typeof vi.fn>).mock.calls[1][3].chores.list).toEqual(['do the laundry: every Monday'])
    })

    it('out of the tray goes there too, named as one of what the sweep moved', async () => {
      const engine = real((s) => s.entries.push({ ...s.entries[0], id: 'waiting', title: 'water the ferns', ledgerId: null, doneAt: null, order: 99 }))
      const lgl = ledger(engine, 'LGL')
      const said: string[] = []
      const clerk = clerkFiling({ title: 'call the notary', ledgerId: lgl.id, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' }, new Map([['waiting', { ...chore('Water the ferns', weekly) }]]))
      await makeCapture(engine, clerk, (n) => said.push(n.text)).captureLine('call the notary')
      await vi.waitFor(() => expect(said.at(-1)).toBe(`'call the notary' went to ${lgl.name}. From the tray: 'Water the ferns' to the chores, every Monday`))
      expect([engine.state.entries.some((e) => e.id === 'waiting'), list(engine)]).toEqual([false, [['Water the ferns', weekly.repeat, false, true]]])
    })

    /** A clerk that calls it a chore wherever chores are offered, and has a ledger for it as a task. */
    const either = (engine: ReturnType<typeof real>, name: string, rows: (ids: string[], o: { chores?: object }) => Map<string, object> = () => new Map()) => {
      const asTask = { title: name, ledgerId: ledger(engine, 'LGL').id, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' }
      return {
        enabled: () => true, canFile: () => true,
        fileEntry: vi.fn(async (_t: string, _l: unknown, _r: unknown, o: { chores?: object }) => (o.chores ? chore(name, weekly) : asTask)),
        fileMany: vi.fn(async (list: { id: string }[], _l: unknown, _r: unknown, o: { chores?: object }) => rows(list.map((x) => x.id), o)),
      } as unknown as AiClerk
    }

    it('started as it was captured is a task on the desk, asked about as one and filed as one', async () => {
      const engine = real()
      const said: string[] = []
      const clerk = either(engine, 'do the laundry')
      await makeCapture(engine, clerk, (n) => said.push(n.text)).captureLine('do the laundry', true)
      await vi.waitFor(() => expect(said.at(-1)).toBe(`'do the laundry' went to ${ledger(engine, 'LGL').name}`))
      const o = (clerk.fileEntry as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[3])
      expect(o.map((x) => [x.chores, x.calendar])).toEqual([[undefined, undefined]])
      const on = engine.state.desk.block!
      expect([list(engine), engine.state.desk.status, on.ledgerId, engine.state.entries.find((e) => e.id === on.entryId)?.title]).toEqual([[], 'running', ledger(engine, 'LGL').id, 'do the laundry'])
    })

    it('that somebody started before the clerk had answered is asked about again, as a task', async () => {
      const engine = real()
      const said: string[] = []
      const clerk = either(engine, 'do the laundry')
      vi.useFakeTimers()
      ;(clerk.fileEntry as ReturnType<typeof vi.fn>).mockImplementationOnce(() => new Promise((yes) => setTimeout(() => yes(chore('do the laundry', weekly)), 8000)))
      const asked = makeCapture(engine, clerk, (n) => said.push(n.text)).captureLine('do the laundry', false, undefined, 5000)
      await vi.advanceTimersByTimeAsync(5000)
      await asked
      engine.act({ type: 'desk/deploy', mode: 'pomodoro', entryId: engine.state.entries.at(-1)!.id })
      await vi.advanceTimersByTimeAsync(4000)
      expect(said.at(-1)).toBe(`'do the laundry' went to ${ledger(engine, 'LGL').name}`)
      expect([list(engine), engine.state.entries.at(-1)!.ledgerId]).toEqual([[], ledger(engine, 'LGL').id])
    })

    it('in the tray with time on it is read as a task there too, so that it leaves the tray', async () => {
      const engine = real((s) => s.entries.push({ ...s.entries[0], id: 'worked', title: 'do the laundry', ledgerId: null, doneAt: null, order: 99 }, { ...s.entries[0], id: 'waiting', title: 'water the ferns', ledgerId: null, doneAt: null, order: 100 }))
      engine.act({ type: 'desk/deploy', mode: 'pomodoro', entryId: 'worked' })
      const lgl = ledger(engine, 'LGL')
      const clerk = either(engine, 'x', (ids, o) => new Map(ids.map((id) => [id, o.chores ? chore('Water the ferns', weekly) : { ledgerId: lgl.id, estimateMin: null, log: 'x', model: 'm', confidence: 'sure' }])))
      const said: string[] = []
      await makeCapture(engine, clerk, (n) => said.push(n.text)).sweepTray()
      const asked = (clerk.fileMany as ReturnType<typeof vi.fn>).mock.calls.map((c) => [c[0].map((x: { id: string }) => x.id), !!c[3].chores])
      expect(asked.sort()).toEqual([[['waiting'], true], [['worked'], false]])
      expect(engine.state.entries.find((e) => e.id === 'worked')?.ledgerId).toBe(lgl.id)
      expect([engine.state.entries.some((e) => e.id === 'waiting'), list(engine).map((c) => c[0])]).toEqual([false, ['Water the ferns']])
    })

    it('with no room on the list is a task', async () => {
      const engine = real()
      for (let i = 0; i < 100; i++) engine.act({ type: 'chore/add', title: `Job ${i}` })
      expect(await captured(engine, clerkFiling({}), 'chore: one more')).toBe("The chore list is full: 'one more' is in the tray")
      expect(engine.state.entries.at(-1)).toMatchObject({ title: 'one more', ledgerId: null })
    })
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
    const e = engine.state.entries.find((x) => x.title === 'add a haircut to the calendar')!
    expect(e.ledgerId).toBeNull()
    expect(said.at(-1)).toContain('with no time said: it waits in the tray')
    await sweepTray()
    expect(engine.state.entries.find((x) => x.id === e.id)?.ledgerId).toBeNull()
    expect(said.at(-1)).toBe("The clerk left the tray as it is. Waiting for a time: 'add a haircut to the calendar' on Thu, Dec 24")
  })

  describe('of a line said to Siri', () => {
    const start = Date.UTC(2026, 11, 22, 21, 0)
    const of = (f: object) => ({ title: 'Dentist', ledgerId: null, estimateMin: null, log: 'x', model: 'm', confidence: 'sure', ...f })
    /** Said, with a clerk that takes so long: what is on the lists when Siri answers, how to take it back, and all that is said. */
    async function said(line: string, filing: (e: ReturnType<typeof real>) => object | Error, takes: number, meanwhile?: (e: ReturnType<typeof real>, undo: Action[]) => void) {
      vi.useFakeTimers()
      const engine = real()
      const asked: unknown[] = []
      const words: string[] = []
      const undo: Action[][] = []
      const answer = filing(engine)
      const fileEntry = vi.fn(() => new Promise((yes, no) => setTimeout(() => (answer instanceof Error ? no(answer) : yes(answer)), takes)))
      const clerk = { ...clerkFiling({}), fileEntry } as unknown as AiClerk
      const { captureLine } = makeCapture(engine, clerk, (n) => words.push(n.text), { askTime: (a) => asked.push(a) })
      const going = captureLine(line, false, (u) => undo.push(u), 5_000)
      await vi.advanceTimersByTimeAsync(5_000)
      await going
      // By its words, the day in them or out of them by now.
      const there = (title: string) => engine.state.entries.find((e) => title.startsWith(e.title))
      const then = { entry: there(line), undo: undo[0] }
      meanwhile?.(engine, undo[0])
      await vi.advanceTimersByTimeAsync(20_000)
      expect([fileEntry.mock.calls.length, undo.length, asked]).toEqual([1, 1, []])
      return { engine, then, there, words }
    }

    it('is in after five seconds, however slow the clerk is, and is moved when it answers', async () => {
      const { engine, then, there, words } = await said('call the notary', (e) => of({ title: 'call the notary', ledgerId: ledger(e, 'LGL').id }), 6_500)
      expect(then.entry?.ledgerId).toBeNull()
      expect(then.undo).toEqual([{ type: 'entry/delete', id: then.entry!.id }])
      expect(there('call the notary')?.ledgerId).toBe(ledger(engine, 'LGL').id)
      expect(words.at(-1)).toBe(`'call the notary' went to ${ledger(engine, 'LGL').name}`)
    })

    it('goes on to the calendar or the couch list, and starts nothing', async () => {
      const event = await said('dentist tomorrow at 3', () => of({ event: { start, end: start + 3_600_000 } }), 9_000)
      expect(event.then.entry).toBeDefined()
      expect([event.there('dentist tomorrow at 3'), event.engine.state.calendar.events.map((x) => x.title), event.words.at(-1)]).toEqual([undefined, ['Dentist'], "'Dentist' is on the calendar, Tue, Dec 22, 3:00 PM"])
      const game = await said('play Tetris', () => of({ title: 'play Tetris', leisure: true }), 9_000)
      expect([game.there('play Tetris'), game.engine.state.leisure.some((x) => x.title === 'play Tetris'), game.engine.state.desk.status, game.words.at(-1)]).toEqual([undefined, true, 'idle', "'play Tetris' is entertainment: on the couch list"])
    })

    it('asks nobody for a time: without one it is a task, quick clerk or slow', async () => {
      for (const takes of [1_500, 6_500]) {
        const { then, there, engine, words } = await said('dentist on Tuesday', () => of({ eventAsk: { day: '2026-12-22', minutes: 60 } }), takes)
        expect([then.entry?.id, engine.state.calendar.events]).toEqual([there('dentist on Tuesday')!.id, []])
        expect(words.at(-1)).toBe("'Dentist' is for the calendar on Tue, Dec 22, with no time said: it waits in the tray. Capture it again with a time to put it on the calendar.")
      }
    })

    it('stays taken back, and where a hand put it', async () => {
      const back = await said('buy milk', (e) => of({ title: 'buy milk', ledgerId: ledger(e, 'LGL').id }), 6_500, (e, undo) => e.act(undo[0]))
      expect([back.there('buy milk'), back.words.at(-1)]).toEqual([undefined, "'buy milk' is off the list already"])
      const moved = await said('buy milk', (e) => of({ title: 'buy milk', ledgerId: ledger(e, 'LGL').id }), 6_500, (e, undo) => e.act({ type: 'entry/update', id: (undo[0] as { id: string }).id, patch: { ledgerId: ledger(e, 'CAR').id } }))
      expect(moved.there('buy milk')?.ledgerId).toBe(ledger(moved.engine, 'CAR').id)
    })

    it('waits in the tray for another try when the clerk fails late', async () => {
      const { there, words } = await said('buy milk', () => new Error('busy'), 6_500)
      expect([there('buy milk')?.ledgerId, words.at(-1)]).toEqual([null, "The clerk could not reach its model. 'buy milk' stays where it is; it will try again."])
    })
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

describe('a line from another device', () => {
  const line = (id: string, more: object = {}) => ({ id, title: id, ledgerId: null, doneAt: null, ...more })
  const with_ = (...entries: object[]) => ({ entries, ledgers: [{ id: 'l1', name: 'Applications', code: 'CAR' }], houseRules: [] }) as unknown as MayorlyState

  it('is one that came into the tray, not what was there, is filed or is done', () => {
    const before = with_(line('old'))
    expect(arrivedLines(before, with_(line('old'), line('new'), line('filed', { ledgerId: 'l1' }), line('done', { doneAt: 5 })))).toEqual(['new'])
    expect(arrivedLines(before, before)).toEqual([])
  })

  it('is read here after a moment, and left alone when another computer was quicker', async () => {
    vi.useFakeTimers()
    const { state, engine } = world()
    const fileMany = vi.fn(async () => filed('e1'))
    const said: string[] = []
    const clerk = { enabled: () => true, canFile: () => true, fileMany } as unknown as AiClerk
    const { arrived } = makeCapture(engine, clerk, (n) => said.push(n.text))
    const before = { ...state, entries: [] } as MayorlyState
    state.entries.push(line('e1', { title: 'send the portfolio' }) as never)
    arrived(before, state, 1000)
    expect(fileMany).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(state.entries[0].ledgerId).toBe('l1')
    expect(said).toEqual(["'send the portfolio' went to Applications"])
    const had = { ...state } as MayorlyState
    state.entries = [...state.entries, line('e2') as never]
    arrived(had, state, 8000)
    state.entries.find((e) => e.id === 'e2')!.ledgerId = 'l1'
    await vi.advanceTimersByTimeAsync(8000)
    expect(fileMany).toHaveBeenCalledTimes(1)
  })

  it('waits for somebody to read it, where nobody can just now: a plan at its limit, or one nobody has looked for yet', async () => {
    vi.useFakeTimers()
    const { state, engine } = world()
    const fileMany = vi.fn(async () => filed('e1'))
    const clerk = { on: false, enabled() { return this.on }, canFile: () => true, fileMany }
    const { arrived, readerBack } = makeCapture(engine, clerk as unknown as AiClerk, () => {})
    state.entries.push(line('e1', { title: 'send the portfolio' }) as never)
    arrived({ ...state, entries: [] } as MayorlyState, state, 1000)
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(fileMany).not.toHaveBeenCalled()
    clerk.on = true
    readerBack()
    await vi.advanceTimersByTimeAsync(0)
    expect(state.entries[0].ledgerId).toBe('l1')
    // Nothing else waits: it may be told so as often as anything changes.
    readerBack()
    await vi.advanceTimersByTimeAsync(0)
    expect(fileMany).toHaveBeenCalledTimes(1)
  })

  it('is read with the whole tray as Mayorly starts, which is before anybody knows who can', async () => {
    vi.useFakeTimers()
    const { state, engine } = world()
    const fileMany = vi.fn(async (rows: { id: string }[]) => new Map(rows.flatMap((r) => [...filed(r.id)])))
    const clerk = { on: false, enabled() { return this.on }, canFile: () => true, fileMany }
    const { sweepTray, readerBack } = makeCapture(engine, clerk as unknown as AiClerk, () => {})
    state.entries.push(line('e1') as never, line('e2') as never)
    await sweepTray({ quiet: true })
    expect(fileMany).not.toHaveBeenCalled()
    clerk.on = true
    readerBack()
    await vi.advanceTimersByTimeAsync(0)
    expect(state.entries.map((e) => e.ledgerId)).toEqual(['l1', 'l1'])
  })

  it('is asked about later and later while it is in vain: a plan that is used up for days is not asked every ten minutes', async () => {
    vi.useFakeTimers()
    const { state, engine } = world()
    const fileMany = vi.fn(async () => { throw new Error('at its limit') })
    const { arrived, readerBack } = makeCapture(engine, { enabled: () => true, canFile: () => true, fileMany } as unknown as AiClerk, () => {})
    state.entries.push(line('e1') as never)
    arrived({ ...state, entries: [] } as MayorlyState, state, 1000)
    for (let i = 0; i < 24 * 6; i++) {
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      readerBack()
    }
    expect(fileMany.mock.calls.length).toBeGreaterThan(8)
    expect(fileMany.mock.calls.length).toBeLessThan(20)
  })
})

describe('a task another device put into a ledger', () => {
  const T0 = Date.UTC(2026, 11, 21, 15, 0)
  const go = (desk: string) => {
    vi.useFakeTimers({ now: T0 })
    let n = 0
    let state = sampleState(T0, () => `id${++n}`)
    const run = (a: Action, at = Date.now()) => { state = reduce(state, a, { now: at, newId: () => `id${++n}`, random: () => 0.5, device: desk }).state }
    const fillMany = vi.fn(async (l: { id: string }[]) => new Map(l.map((x) => [x.id, { fill: { level: 3 as const }, log: 'filled in' }])))
    const clerk = { enabled: () => true, canFile: () => true, fillMany, fileMany: vi.fn(async () => new Map()) } as unknown as AiClerk
    const { arrived } = makeCapture({ get state() { return state }, act: run, dispatch: run }, clerk, () => {})
    const before = state
    run({ type: 'desk/claim', deviceId: desk, name: desk } as never)
    run({ type: 'entry/add', title: 'mop the floor', ledgerId: state.ledgers[0].id, estimateMin: null })
    arrived(before, state, 1000)
    return { fillMany, run, get state() { return state } }
  }
  it('is filled in here at once when that was a phone, and after a while when it was a computer that may do it itself', async () => {
    const phone = go('phone-1')
    await vi.advanceTimersByTimeAsync(1000)
    expect(phone.fillMany).toHaveBeenCalledTimes(1)
    const mac = go('mac')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(mac.fillMany).not.toHaveBeenCalled()
    // It did, and that came with the next sync.
    mac.run({ type: 'entry/fill', id: mac.state.entries.at(-1)!.id, fill: { level: 1 }, log: 'x' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mac.fillMany).not.toHaveBeenCalled()
  })
  it('is not one of long ago, off a list or a recipe, of a guest, or filed by a clerk', () => {
    const e = (id: string, more: object = {}) => ({ id, title: id, ledgerId: 'l1', doneAt: null, createdAt: T0, ...more })
    const of = (...entries: object[]) => ({ entries }) as unknown as MayorlyState
    expect(filedSince(of(e('old')), of(e('old'), e('new'), e('import:1'), e('recipe:2:2026-12-21'), e('again:3:2026-12-21'), e('guest', { by: 'Sam' }), e('read', { clerkFiled: {} }), e('full', { filled: ['level'] }), e('tray', { ledgerId: null })))).toEqual(['new'])
  })
})

describe('a big tray', () => {
  const answer = { ledgerId: 'l1', estimateMin: null, log: 'filed', model: 'm', confidence: 'sure' as const }
  const all = async (rows: { id: string }[]) => new Map(rows.map((r) => [r.id, answer]))
  const tray = (n: number) => {
    const w = world()
    for (let i = 1; i <= n; i++) w.state.entries.push({ id: `t${i}`, title: `line ${i}`, ledgerId: null, doneAt: null } as never)
    return w
  }
  const clerkWith = (fileMany: object) => ({ enabled: () => true, canFile: () => true, fileMany }) as unknown as AiClerk
  const left = (s: MayorlyState) => s.entries.filter((e) => e.ledgerId === null).length

  it('is sorted twenty at a time, two at once, each filed as it lands', async () => {
    const { state, engine } = tray(50)
    let [now, most] = [0, 0]
    const answers: (() => void)[] = []
    const fileMany = vi.fn(async (rows: { id: string }[]) => {
      most = Math.max(most, ++now)
      await new Promise<void>((yes) => answers.push(yes))
      now--
      return all(rows)
    })
    const said: string[] = []
    const done = makeCapture(engine, clerkWith(fileMany), (n) => said.push(`${n.phase}: ${n.text}`)).sweepTray()
    expect(fileMany.mock.calls.map((c) => c[0].length)).toEqual([20, 20])
    answers[1]()
    await vi.waitFor(() => expect(left(state)).toBe(30))
    expect(fileMany).toHaveBeenCalledTimes(3)
    // Filed by hand meanwhile, before its turn or not: it is left alone.
    state.entries[0].ledgerId = 'mine'
    answers[0]()
    answers[2]()
    await done
    expect(most).toBe(2)
    expect(state.entries[0].ledgerId).toBe('mine')
    expect(left(state)).toBe(0)
    expect(said.slice(0, 2)).toEqual(['working: Clerk is sorting the tray, 50 entries', 'working: Clerk is sorting the tray, 20 of 50 entries'])
    expect(said.at(-1)).toBe("done: Clerk filed 49 of 50 from the tray: 'line 21' to Applications; 'line 22' to Applications; 'line 23' to Applications; and 46 more")
  })

  it('keeps what was filed when a batch gets no answer, and says how many are left', async () => {
    const { state, engine } = tray(70)
    let n = 0
    const said: string[] = []
    await makeCapture(engine, clerkWith(vi.fn((rows: { id: string }[]) => (++n === 2 ? busy() : all(rows)))), (x) => said.push(x.text)).sweepTray()
    expect(left(state)).toBe(20)
    expect(said.at(-1)).toMatch(/^Clerk filed 50 of 70 from the tray: .*It could not reach its model for 20, which stay in the tray$/)
  })

  it('gives up after two in a row that nobody answered', async () => {
    const { engine } = tray(200)
    const fileMany = vi.fn(busy)
    const said: string[] = []
    await makeCapture(engine, clerkWith(fileMany), (x) => said.push(x.text)).sweepTray()
    // The third was on its way when the second came to nothing.
    expect(fileMany).toHaveBeenCalledTimes(3)
    expect(said.at(-1)).toBe('The clerk could not reach its model. The tray stays as it is.')
  })

  it('is gone through a batch at a time by quiet sweeps, never the same lines again while others wait', async () => {
    const { engine } = tray(45)
    // A clerk that reads them and leaves them where they are.
    const fileMany = vi.fn(async (_: { id: string }[]) => new Map())
    const { sweepTray } = makeCapture(engine, clerkWith(fileMany), () => {})
    for (let i = 0; i < 3; i++) await sweepTray({ quiet: true })
    const asked = fileMany.mock.calls.map((c) => c[0].map((r) => r.id))
    expect(asked.map((x) => x.length)).toEqual([20, 20, 20])
    expect(new Set(asked.flat()).size).toBe(45)
  })

  it('that came from another device is tried again only for what nobody answered', async () => {
    vi.useFakeTimers()
    const { state, engine } = tray(60)
    let n = 0
    const fileMany = vi.fn((rows: { id: string }[]) => (++n === 3 ? busy() : all(rows)))
    const { arrived } = makeCapture(engine, clerkWith(fileMany), () => {})
    arrived({ ...state, entries: [] } as MayorlyState, state, 1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(left(state)).toBe(20)
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS[0])
    expect(fileMany.mock.calls[3][0].map((r) => r.id)).toEqual(state.entries.slice(40).map((e) => e.id))
    expect(left(state)).toBe(0)
  })
})
