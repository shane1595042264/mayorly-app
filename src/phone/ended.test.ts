import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import '@core/frozen.setup'
import { balance, blockEndsAt, choresNow, entrySpentMs, firstRunState, reduce, shownChore, type Action, type MayorlyState, type Settings } from '@core/index'
import { alarmsOf, END, EYE_IDS, IDS, RING_IDS } from './alarms'

const told = vi.hoisted(() => ({ set: [] as Record<string, unknown>[], types: [] as { id: string; actions: { id: string; title: string }[] }[] }))
vi.mock('./platform', () => ({ native: true }))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: { schedule: async ({ notifications }: { notifications: Record<string, unknown>[] }) => void told.set.push(...notifications) } }))
import { answerEnd, endAct, endTypes, noticeOf, SAYS } from './ended'

const MIN = 60_000
const T0 = new Date('2026-11-11T09:00:00').getTime()
const ME = 'phone-1'

/** A phone with one task running, 25 minutes and 5, which wakes only for a press. */
function phone(patch: Partial<Settings> = {}, more: Action[] = []) {
  let n = 0
  let s = firstRunState(T0, () => `id-${n++}`)
  const run = (a: Action, now: number) => (s = reduce(s, a, { now, newId: () => `id-${n++}`, random: () => 0.5, device: ME }).state)
  run({ type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, autoStartRest: false, autoStartFocus: false, eyes: { ...s.settings.eyes, on: false }, ...patch } }, T0)
  for (const title of ['Order the ferns', 'Book the dentist']) run({ type: 'entry/add', title, ledgerId: null, estimateMin: null }, T0)
  for (const a of more) run(a, T0)
  if (s.desk.status === 'idle') run({ type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries[0].id }, T0)
  const engine = { get state() { return s }, act: (a: Action) => { run({ type: 'desk/claim', name: 'phone' }, Date.now()); run(a, Date.now()) }, dispatch: (a: Action) => void run(a, Date.now()) }
  const rung = () => alarmsOf(s, Date.now(), ME).notifications
  /** Locked until `at`, then this button on that notification is pressed. */
  const press = (action: string, about: ReturnType<typeof rung>[number], at: number) => {
    vi.setSystemTime(at)
    answerEnd(engine, action, about.extra!)
    return s
  }
  return { engine, rung, press, run, get s() { return s } }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  vi.stubGlobal('document', { visibilityState: 'hidden' })
  told.set.length = 0
  return () => vi.useRealTimers()
})

describe('the buttons on a block’s end', () => {
  it('has the ones that would do something, and says what Done is about', () => {
    const p = phone()
    const [focus] = p.rung()
    expect(focus).toMatchObject({ id: IDS[0], title: 'Focus done', body: 'Order the ferns. Start the rest when you are ready.', actionTypeId: 'end.rest.more.done' })
    expect(focus.extra).toEqual({ kind: 'end.rest.more.done', of: `${END}${p.s.entries[0].id}`, when: T0 + 25 * MIN })
    // Rests that begin by themselves need no start, and a rest over leads to a block that waits.
    const goes = phone({ autoStartRest: true }).rung()
    expect(goes.map((x) => x.actionTypeId)).toEqual(['end.more.done', 'end.start'])
    // All of it goes on by itself: a rest over has nothing to choose.
    expect(phone({ autoStartRest: true, autoStartFocus: true }).rung().slice(0, 2).map((x) => x.actionTypeId)).toEqual(['end.more.done', undefined])
    expect(phone({ autoStartRest: true }, [{ type: 'chore/add', title: 'Dishes' }, { type: 'chore/add', title: 'Mop' }]).rung()[0].actionTypeId).toBe('end.more.done.chore')
  })

  it('every one there can be is known to iOS before it comes, under the words of a browser’s', () => {
    const types = endTypes()
    expect(new Set(types.map((t) => t.id)).size).toBe(16)
    const kinds = [phone(), phone({ autoStartRest: true }), phone({}, [{ type: 'chore/add', title: 'Dishes' }, { type: 'chore/add', title: 'Mop' }])].flatMap((p) => p.rung().flatMap((x) => x.actionTypeId ?? []))
    for (const k of kinds) expect(types.map((t) => t.id)).toContain(k)
    expect(types.find((t) => t.id === 'end.rest.more.done.chore')!.actions.map((a) => a.title)).toEqual(['Start the rest', '5 more minutes', 'Done with it', 'Another chore'])
    const sw = readFileSync('src/phone/sw.js', 'utf8')
    for (const [id, title] of Object.entries(SAYS)) expect(sw).toContain(`${id}: '${title}'`)
  })

  it('a page from before them opens nothing for a tap: it knows no such task', () => {
    const p = phone()
    expect(p.s.entries.some((e) => e.id === p.rung()[0].extra!.of)).toBe(false)
  })

  it('a computer’s block that rings here has none: that desk is not this phone’s to go on with', () => {
    const p = phone()
    const there = { ...p.s, desk: { ...p.s.desk, device: { id: 'mac-1', name: 'Mac', at: T0 } } }
    expect(alarmsOf(there, T0, ME).notifications).toEqual([])
  })
})

describe('pressed with the phone locked', () => {
  it('starts the rest that waits, from the press', () => {
    const p = phone()
    const s = p.press('rest', p.rung()[0], T0 + 27 * MIN)
    expect([s.desk.status, s.desk.block?.kind, blockEndsAt(s)]).toEqual(['running', 'rest', T0 + 32 * MIN])
  })

  it('starts the block after a rest, and nothing where the desk has gone on', () => {
    const p = phone({ autoStartRest: true })
    const [focus, rest] = p.rung()
    const s = p.press('start', rest, T0 + 31 * MIN)
    expect([s.desk.status, s.desk.block?.kind, blockEndsAt(s)]).toEqual(['running', 'focus', T0 + 56 * MIN])
    for (const a of ['rest', 'start', 'more', 'chore', 'tap']) expect(endAct(s, a, focus.extra!, T0 + 31 * MIN), a).toBeNull()
  })

  it('five more minutes are the same block, longer: its time counts once, and the rest comes after it', () => {
    const p = phone({ longRestEvery: 2 })
    const id = p.s.entries[0].id
    let s = p.press('more', p.rung()[0], T0 + 26 * MIN)
    expect([s.desk.status, s.desk.block?.kind, s.desk.block?.entryId, blockEndsAt(s)]).toEqual(['running', 'focus', id, T0 + 31 * MIN])
    // And again, on the end of those.
    s = p.press('more', p.rung()[0], T0 + 31 * MIN)
    expect(blockEndsAt(s)).toBe(T0 + 36 * MIN)
    const [end] = p.rung()
    expect(end.schedule.at.getTime()).toBe(T0 + 36 * MIN)
    vi.setSystemTime(T0 + 36 * MIN)
    p.engine.dispatch({ type: 'desk/tick' })
    // It was one block, so the rest after it is the first one, not the long one of the second.
    expect(p.s.desk.block).toMatchObject({ kind: 'rest', durationMs: 5 * MIN })
    expect(entrySpentMs(p.s, id, T0 + 36 * MIN)).toBe(35 * MIN)
    p.run({ type: 'entry/complete', id }, T0 + 36 * MIN)
    expect(balance(p.s)).toBe(1)
  })

  it('takes none from a later rest, nor from a superset, whose rest leads on', () => {
    const p = phone({ autoStartRest: true, autoStartFocus: true })
    const [first] = p.rung()
    const s = p.press('more', first, T0 + 56 * MIN)
    expect([s.desk.block?.kind, blockEndsAt(s)]).toEqual(['rest', T0 + 60 * MIN])
    const set = phone({}, [
      { type: 'superset/save', superset: { id: 'x', name: 'Two', slots: [{ target: { kind: 'entry', entryId: 'id-2' }, minutes: 25 }], rounds: 2, restMin: 5, roundRestMin: 5, order: 'listed' } as never },
      { type: 'desk/deploy', mode: 'superset', supersetId: 'x' },
    ])
    for (const x of set.rung()) expect(x.actionTypeId ?? '').not.toContain('more')
  })

  it('clears what the block was on, and never the one after it', () => {
    const p = phone({ autoStartRest: true, autoStartFocus: true })
    const [first] = p.rung()
    const s = p.press('done', first, T0 + 26 * MIN)
    expect(s.entries.map((e) => [e.title, e.doneAt])).toEqual([['Order the ferns', T0 + 26 * MIN], ['Book the dentist', null]])
    expect(balance(s)).toBe(1)
    p.press('done', first, T0 + 27 * MIN)
    expect(p.s.entries[1].doneAt).toBeNull()
  })

  it('another chore is the next on the list, and is said, since nobody sees the app', () => {
    const p = phone({ autoStartRest: true }, [{ type: 'chore/add', title: 'Dishes' }, { type: 'chore/add', title: 'Mop' }])
    const [first] = p.rung()
    const s = p.press('chore', first, T0 + 26 * MIN)
    const now = shownChore(s, T0 + 26 * MIN)!.chore!.title
    expect(first.body).toContain(`Chore: ${choresNow(s, T0).find((c) => c.title !== now)!.title}.`)
    expect(told.set).toMatchObject([{ title: 'Another chore', body: `${now}.`, actionTypeId: 'end.chore' }])
    expect([...IDS, ...EYE_IDS, ...RING_IDS]).not.toContain(told.set[0].id)
  })

  it('a browser’s own notification has the first two of them', () => {
    const [first] = phone().rung()
    expect((noticeOf(first) as { actions: { title: string }[] }).actions.map((a) => a.title)).toEqual(['Start the rest', '5 more minutes'])
    expect(noticeOf({ ...first, actionTypeId: 'task' })).toMatchObject({ actions: [{ action: 'done' }, { action: 'later' }] })
    expect(noticeOf({ ...first, actionTypeId: undefined })).not.toHaveProperty('actions')
  })
})

describe('where the rings run out', () => {
  const eyes = (s: MayorlyState) => ({ ...s.settings.eyes, on: true })
  it('the last one says so, and only where more would come', () => {
    const on = phone({ autoStartRest: true, autoStartFocus: true }).rung()
    expect(on).toHaveLength(12)
    expect(on.map((x) => /Open Mayorly to go on ringing\.$/.test(x.body))).toEqual([...Array(11).fill(false), true])
    for (const p of [phone(), phone({ autoStartRest: true })]) for (const x of p.rung()) expect(x.body).not.toContain('Open Mayorly')
  })

  it('and so does the last eye break, where the blocks go on past it', () => {
    const p = phone({ focusMin: 90, longRestEvery: 100, autoStartRest: true, autoStartFocus: true })
    p.run({ type: 'settings/update', patch: { eyes: eyes(p.s) } }, T0)
    const over = p.rung().filter((x) => x.title === 'Eye break over')
    expect(over).toHaveLength(20)
    expect(over.filter((x) => x.body.includes('Open Mayorly'))).toEqual([over[19]])
    expect(p.rung().length).toBeLessThanOrEqual(64)
    const few = phone({ autoStartRest: true, autoStartFocus: true })
    few.run({ type: 'settings/update', patch: { eyes: eyes(few.s) } }, T0)
    expect(few.rung().filter((x) => x.title === 'Eye break over' && x.body.includes('Open Mayorly'))).toEqual([])
  })
})
