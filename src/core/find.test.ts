import { describe, expect, it } from 'vitest'
import { DEFAULT_HOTKEYS, emptyState, findTasks, migrate, type Entry, type FoundTask, type Ledger, type MayorlyState, type Segment, type Sitting } from './index'

const entry = (id: string, title: string, order: number, more: Partial<Entry> = {}) =>
  ({ id, title, order, ledgerId: null, estimateMin: null, doneAt: null, createdAt: 0, tomatoes: 0, ...more }) as Entry

const withEntries = (entries: Entry[], ledgers: Ledger[] = []): MayorlyState => ({ ...emptyState(), entries, ledgers })
const titles = (es: FoundTask[]) => es.map((x) => (x.kind === 'entry' ? x.entry.title : x.item.title))

describe('finding a task', () => {
  const legal = { id: 'l', name: 'Legal', code: 'LAW' } as Ledger
  const s = withEntries(
    [
      entry('a', 'reply to the landlord', 1, { ledgerId: 'l' }),
      entry('b', 'Report the bug', 2),
      entry('c', 'write the quarterly report', 3),
      entry('d', 'prepare taxes', 4, { ledgerId: 'l' }),
      entry('e', 'report on last year', 5, { doneAt: 10 }),
    ],
    [legal],
  )

  it('with no search, shows the top of the flow', () => {
    expect(titles(findTasks(s, '  '))).toEqual(['reply to the landlord', 'Report the bug', 'write the quarterly report', 'prepare taxes'])
  })

  it('puts a title that starts with the search first, and ignores case', () => {
    expect(titles(findTasks(s, 'REP'))).toEqual(['reply to the landlord', 'Report the bug', 'write the quarterly report', 'prepare taxes'])
    expect(titles(findTasks(s, 'report'))[0]).toBe('Report the bug')
  })

  it('reads a date as one word: 11/20 finds none of 11/16 to 11/19, while 11/1 finds them all', () => {
    const work = { id: 'p', name: 'Professional Work', code: 'PRO' } as Ledger
    const days = withEntries(['REPORT 11/16', 'report 11/17', 'REPORT 11/18', 'report 11/19'].map((t, i) => entry(`w${i}`, t, i, { ledgerId: 'p' })), [work])
    expect(findTasks(days, 'REPORT 11/20')).toEqual([])
    expect(findTasks(days, 'report 11/21 standup')).toEqual([])
    expect(titles(findTasks(days, 'REPORT 11/1'))).toHaveLength(4)
    expect(titles(findTasks(days, 'report 11/18'))).toEqual(['REPORT 11/18'])
    expect(titles(findTasks(days, 'PRO: report 11/19'))).toEqual(['report 11/19'])
  })

  it('needs every word, in any order', () => {
    expect(titles(findTasks(s, 'landlord reply'))).toEqual(['reply to the landlord'])
    expect(findTasks(s, 'landlord taxes')).toEqual([])
  })

  it('finds tasks by their ledger, after title matches', () => {
    expect(titles(findTasks(s, 'law'))).toEqual(['reply to the landlord', 'prepare taxes'])
    const mixed = withEntries([entry('x', 'taxes', 1, { ledgerId: 'l' }), entry('y', 'legal review', 2)], [legal])
    expect(titles(findTasks(mixed, 'legal'))).toEqual(['legal review', 'taxes'])
  })

  it('leaves out finished tasks and stops at the limit', () => {
    expect(titles(findTasks(s, 'last year'))).toEqual([])
    expect(findTasks(s, '', 2)).toHaveLength(2)
  })

  it('has a default key, and an older save gains it', () => {
    expect(DEFAULT_HOTKEYS.find).toBe('Alt+F')
    const old = { ...emptyState(), settings: { ...emptyState().settings, hotkeys: { plus: 'Alt+T' } } }
    expect(migrate(old)?.settings.hotkeys).toMatchObject({ plus: 'Alt+T', find: 'Alt+F' })
  })
})

describe('focus time comes from the intervals', () => {
  const sitting = (id: string, focusMs: number) => ({ id, startedAt: 0, endedAt: null, tomatoMs: 1800000, focusMs, tomatoes: 0, ledgerTomatoes: {}, tokens: 0 }) as Sitting
  const seg = (id: string, sittingId: string, start: number, end: number | null, kind = 'focus') => ({ id, sittingId, start, end, kind, entryId: null, ledgerId: null }) as Segment

  it('corrects a total that was inflated, on load', () => {
    const s = migrate({ ...emptyState(), sittings: [sitting('s', 5_205_931)], segments: [seg('a', 's', 0, 1_000), seg('b', 's', 2_000, 2_500), seg('r', 's', 3_000, 9_000, 'rest'), seg('o', 's', 10_000, null)] })
    expect(s?.sittings[0].focusMs).toBe(1_500)
  })

  it('leaves a sitting with no intervals alone', () => {
    expect(migrate({ ...emptyState(), sittings: [sitting('s', 700)] })?.sittings[0].focusMs).toBe(700)
  })
})
