import { describe, expect, it } from 'vitest'
import './frozen.setup'
import { mergeStates, migrate, reduce, sampleState, syncContent, type Action, type MayorlyState } from './index'
import { sameValue, threeWay } from './same'

// What two devices changed since the document they last had in common, put together field by field.

const T0 = Date.parse('2026-12-22T15:00:00Z')
let n = 0
const at = (s: MayorlyState, a: Action, now = T0) => reduce(s, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state
const copy = (s: MayorlyState) => JSON.parse(JSON.stringify(s)) as MayorlyState

/** The account as both last had it: an hour old, matched a minute ago. */
function base() {
  let s = sampleState(T0 - 3_600_000, () => `s${++n}`)
  for (const text of ['legal: Report', 'legal: Letter']) s = at(s, { type: 'entry/capture', text }, T0 - 3_000_000)
  s = at(s, { type: 'leisure/add', title: 'Hades' }, T0 - 3_000_000)
  const id = (title: string) => s.entries.find((e) => e.title === title)!.id
  return { s, report: id('Report'), letter: id('Letter'), hades: s.leisure.find((x) => x.title === 'Hades')!.id }
}
const entry = (s: MayorlyState, id: string) => s.entries.find((e) => e.id === id)
const merge = (mine: MayorlyState, theirs: MayorlyState, was: MayorlyState | null) => mergeStates(copy(mine), copy(theirs), T0 - 60_000, 'mac', was && copy(was))

describe('two values', () => {
  it('are the same whatever order the database put their keys in, and with nothing for undefined', () => {
    expect(sameValue({ a: 1, b: [{ c: 2, d: undefined }] }, { b: [{ c: 2 }], a: 1 })).toBe(true)
    expect(sameValue({ a: null }, {})).toBe(false)
    expect(sameValue([1, 2], [2, 1])).toBe(false)
    expect(sameValue(undefined, undefined)).toBe(true)
    expect(sameValue(0, null)).toBe(false)
  })

  it('merge by who changed what, the server winning a field both changed', () => {
    const was = { a: 1, b: 1, c: 1, d: 1 as number | undefined, e: 1 as number | undefined }
    expect(threeWay(was, { ...was, a: 2, c: 2, d: undefined }, { ...was, b: 3, c: 3 })).toEqual({ a: 2, b: 3, c: 3, e: 1 })
    // Taken away there and untouched here stays away; a field only one side ever had is kept.
    const { e: _e, ...without } = was
    expect(threeWay<Record<string, unknown>>(was, { ...was, f: 1 }, without)).toEqual({ a: 1, b: 1, c: 1, d: 1, f: 1 })
  })
})

describe('an account changed on two devices since they last matched', () => {
  it('keeps a note typed here when an agent or another device touched the same entry there', () => {
    const { s, report } = base()
    const here = at(s, { type: 'entry/note', id: report, text: 'ask Ann about section 4' })
    let there = at(s, { type: 'entry/update', id: report, patch: { estimateMin: 90, title: 'Report, final' } })
    there = at(there, { type: 'entry/subtask-add', id: report, text: 'figures' })
    for (const both of [merge(here, there, s), merge(there, here, s)]) {
      expect(entry(both, report)).toMatchObject({ notes: 'ask Ann about section 4', estimateMin: 90, title: 'Report, final' })
      expect(entry(both, report)!.subtasks!.map((x) => x.text)).toEqual(['figures'])
    }
  })

  it('takes a deletion made on either side, and not one of a thing the other side has changed since', () => {
    const { s, report, letter } = base()
    const without = (x: MayorlyState, id: string) => ({ ...x, entries: x.entries.filter((e) => e.id !== id), trash: [] })
    const here = without(s, report)
    // Untouched there: gone. Edited there since: it stays.
    expect(entry(merge(here, s, s), report)).toBeUndefined()
    expect(entry(merge(here, at(s, { type: 'entry/note', id: report, text: 'x' }), s), report)).toMatchObject({ notes: 'x' })
    // Gone there and untouched here, though it was made here after the last match by this device's clock.
    const late = { ...s, entries: s.entries.map((e) => (e.id === letter ? { ...e, createdAt: T0 } : e)) }
    expect(entry(merge(late, without(late, letter), late), letter)).toBeUndefined()
  })

  it('keeps a line captured while a push was on its way, which neither the server nor the last match has', () => {
    const { s } = base()
    // Made a minute before the match, by a clock that is behind: only what the two had in common tells.
    const here = at(s, { type: 'entry/capture', text: 'legal: call the bank' }, T0 - 120_000)
    expect(merge(here, s, s).entries.map((e) => e.title)).toContain('call the bank')
    expect(merge(here, s, null).entries.map((e) => e.title)).not.toContain('call the bank')
  })

  it('puts together settings changed on both, each group by who changed it', () => {
    const { s } = base()
    const here = at(s, { type: 'settings/update', patch: { focusMin: 50 } })
    const there = at(s, { type: 'settings/update', patch: { shortRestMin: 9 } })
    const both = merge(here, there, s).settings
    expect([both.focusMin, both.shortRestMin]).toEqual([50, 9])
    // With nothing known of the last match, the server's.
    expect(merge(here, there, null).settings.focusMin).toBe(s.settings.focusMin)
  })

  it('leaves whether an entry is cleared to the later clear, whoever wrote its title', () => {
    const { s, report } = base()
    const here = at(s, { type: 'entry/complete', id: report })
    const there = at(s, { type: 'entry/update', id: report, patch: { title: 'Report, final' } })
    for (const both of [merge(here, there, s), merge(there, here, s)]) expect(entry(both, report)).toMatchObject({ title: 'Report, final', doneAt: T0 })
    const back = at(here, { type: 'entry/reopen', id: report }, T0 + 1000)
    for (const both of [merge(back, here, s), merge(here, back, s)]) expect(entry(both, report)!.doneAt).toBeNull()
  })

  it('does the same for ledgers, the couch and the rest of the lists', () => {
    const { s, hades } = base()
    const ledger = s.ledgers[0]
    const here = at(at(s, { type: 'ledger/update', id: ledger.id, patch: { criterion: 'Contracts and letters' } }), { type: 'entry/note', id: hades, text: 'save before the boss' })
    const there = at(at(s, { type: 'ledger/update', id: ledger.id, patch: { name: 'Law' } }), { type: 'entry/cue-add', id: hades, text: 'when I die' })
    const both = merge(here, there, s)
    expect(both.ledgers.find((l) => l.id === ledger.id)).toMatchObject({ name: 'Law', criterion: 'Contracts and letters' })
    expect(both.leisure.find((x) => x.id === hades)).toMatchObject({ notes: 'save before the boss' })
    expect(both.leisure.find((x) => x.id === hades)!.cues!.length).toBe(1)
  })

  it('merges a checklist and the switch rules line by line', () => {
    const { s: fresh, report } = base()
    let s = fresh
    for (const text of ['figures', 'summary', 'sources']) s = at(s, { type: 'entry/subtask-add', id: report, text })
    s = at(s, { type: 'entry/cue-add', id: report, text: 'when it compiles' })
    const [figures, summary, sources] = entry(s, report)!.subtasks!.map((x) => x.id)
    // Two ticks, a new one, one renamed and one taken off, on two devices.
    let here = at(at(s, { type: 'entry/subtask-toggle', id: report, subId: figures }), { type: 'entry/subtask-add', id: report, text: 'send it' })
    here = at(here, { type: 'entry/cue-add', id: report, text: 'when I die' })
    let there = at(at(s, { type: 'entry/subtask-toggle', id: report, subId: summary }), { type: 'entry/subtask-delete', id: report, subId: sources })
    there = at(there, { type: 'entry/cue-delete', id: report, index: 0 })
    for (const both of [merge(here, there, s), merge(there, here, s)]) {
      expect(entry(both, report)!.subtasks!.map((x) => [x.text, x.done])).toEqual([['figures', true], ['summary', true], ['send it', false]])
      expect(entry(both, report)!.cues).toEqual(['when I die'])
    }
  })

  it('keeps the ideas put away on both, and one group of settings changed in two places', () => {
    const { s: fresh } = base()
    const s = at(fresh, { type: 'settings/update', patch: { marketHidden: ['Bubble tea'] } })
    const here = at(s, { type: 'settings/update', patch: { marketHidden: ['Bubble tea', 'New game'], calendar: { ...s.settings.calendar, sessionMin: 45 } } })
    const there = at(s, { type: 'settings/update', patch: { marketHidden: ['Movie night'], calendar: { ...s.settings.calendar, sessionMax: 180 } } })
    for (const both of [merge(here, there, s).settings, merge(there, here, s).settings]) {
      // Brought back there, so not hidden here either.
      expect([...both.marketHidden!].sort()).toEqual(['Movie night', 'New game'])
      expect([both.calendar.sessionMin, both.calendar.sessionMax]).toEqual([45, 180])
    }
  })

  it('keeps the views of the flow that either has made, and lets go of one taken away', () => {
    const { s: fresh } = base()
    const view = (name: string, words = name) => ({ name, words, view: 'all' as const, order: 'yours' as const })
    const s = at(fresh, { type: 'settings/update', patch: { views: [view('Phone'), view('Quick', '~10')] } })
    const here = at(s, { type: 'settings/update', patch: { views: [view('Quick', '~15'), view('Garden')] } })
    const there = at(s, { type: 'settings/update', patch: { views: [view('Phone'), view('Quick', '~10'), view('Errands')] } })
    for (const both of [merge(here, there, s).settings, merge(there, here, s).settings]) expect(both.views.map((v) => `${v.name} ${v.words}`).sort()).toEqual(['Errands Errands', 'Garden Garden', 'Quick ~15'])
  })

  it('puts together a thing both devices made, and keeps one put back after it was dropped elsewhere', () => {
    const { s, report } = base()
    // The same daily recipe ran on both: one entry, a note on one and an estimate on the other.
    const made = (x: MayorlyState) => ({ ...x, entries: [...x.entries, { ...entry(x, report)!, id: 'recipe:r:2026-12-22', title: 'Water the plants' }] })
    const here = at(made(s), { type: 'entry/note', id: 'recipe:r:2026-12-22', text: 'the fern too' })
    const there = at(made(s), { type: 'entry/update', id: 'recipe:r:2026-12-22', patch: { estimateMin: 15 } })
    for (const both of [merge(here, there, s), merge(there, here, s)]) {
      expect(both.entries.filter((e) => e.id === 'recipe:r:2026-12-22')).toHaveLength(1)
      expect(entry(both, 'recipe:r:2026-12-22')).toMatchObject({ notes: 'the fern too', estimateMin: 15 })
    }
    // In the trash when the two last matched. Restored here; emptied there.
    const binned = at(s, { type: 'entry/delete', id: report }, T0 - 120_000)
    const back = at(binned, { type: 'entry/restore', id: report })
    const emptied = at(binned, { type: 'trash/empty' })
    for (const both of [merge(back, emptied, binned), merge(emptied, back, binned)]) {
      expect(entry(both, report)?.title).toBe('Report')
      expect(both.trash).toEqual([])
    }
    // Deleted on both since they matched; put back here, emptied there.
    const [mine, theirs] = [at(at(s, { type: 'entry/delete', id: report }), { type: 'entry/restore', id: report }, T0 + 1000), at(at(s, { type: 'entry/delete', id: report }), { type: 'trash/empty' })]
    for (const both of [merge(mine, theirs, s), merge(theirs, mine, s)]) expect(entry(both, report)?.title).toBe('Report')
    // Emptied there and untouched here, it is gone for good.
    for (const both of [merge(binned, emptied, binned), merge(emptied, binned, binned)]) expect([both.trash, entry(both, report)]).toEqual([[], undefined])
  })

  it('takes what was typed on an entry into the trash with it, when it was deleted elsewhere first', () => {
    const { s, report } = base()
    const here = at(s, { type: 'entry/note', id: report, text: 'the number is 555' })
    const there = at(s, { type: 'entry/delete', id: report })
    for (const both of [merge(here, there, s), merge(there, here, s)]) {
      expect(entry(both, report)).toBeUndefined()
      expect(both.trash.find((x) => x.id === report)).toMatchObject({ notes: 'the number is 555', deletedAt: T0 })
    }
  })

  it('keeps a thing somebody changed here though it was deleted there, whatever it is', () => {
    let { s, report } = base()
    s = at(s, { type: 'rule/add', text: 'IEM goes to Music' })
    s = at(s, { type: 'ledger/create', name: 'Gear', criterion: 'buying gear' } as Action)
    s = at(s, { type: 'recipe/add', recipe: { id: 'plants', name: 'Plants', line: 'Water the plants', when: { kind: 'daily', days: 'everyday', at: 540, holidays: true }, estimateMin: 10, start: false, enabled: true, createdAt: T0 } } as unknown as Action)
    s = at(s, { type: 'superset/save', superset: { id: 'round', name: 'Round', slots: [{ id: 'a', target: { kind: 'entry', entryId: report }, focusMin: 20 }], restMin: 5, rounds: 1, onClear: 'next-slot' } } as unknown as Action)
    s = at(s, { type: 'calendar/event-add', title: 'Dentist', start: T0 + 86_400_000, end: T0 + 90_000_000 })
    s = at(s, { type: 'market/add', title: 'Cinema', price: 12 })
    const [rule, gear, event, film] = [s.houseRules[0].id, s.ledgers.find((l) => l.name === 'Gear')!.id, s.calendar.events[0].id, s.market[0].id]
    const lists: [string, Action, (x: MayorlyState) => MayorlyState, (x: MayorlyState) => unknown[], unknown][] = [
      ['rule', { type: 'rule/update', id: rule, text: 'IEM and headphones go to Music' }, (x) => ({ ...x, houseRules: [] }), (x) => x.houseRules.map((y) => y.text), 'IEM and headphones go to Music'],
      ['ledger', { type: 'ledger/update', id: gear, patch: { name: 'Audio gear' } }, (x) => ({ ...x, ledgers: x.ledgers.filter((l) => l.id !== gear) }), (x) => x.ledgers.filter((l) => l.id === gear).map((l) => l.name), 'Audio gear'],
      ['recipe', { type: 'recipe/update', id: 'plants', patch: { line: 'Water the fern' } }, (x) => ({ ...x, recipes: [] }), (x) => x.recipes.map((y) => y.line), 'Water the fern'],
      ['superset', { type: 'superset/save', superset: { ...s.supersets.find((x) => x.name === 'Round')!, name: 'Mornings' } } as Action, (x) => ({ ...x, supersets: x.supersets.filter((y) => y.name !== 'Round') }), (x) => x.supersets.filter((y) => y.id === s.supersets.find((z) => z.name === 'Round')!.id).map((y) => y.name), 'Mornings'],
      ['event', { type: 'calendar/event-update', id: event, patch: { title: 'Dentist, moved' } } as Action, (x) => ({ ...x, calendar: { ...x.calendar, events: [] } }), (x) => x.calendar.events.map((y) => y.title), 'Dentist, moved'],
      ['market', { type: 'market/update', id: film, patch: { price: 9 } } as Action, (x) => ({ ...x, market: [] }), (x) => x.market.map((y) => y.price), 9],
    ]
    for (const [what, change, gone, list, now] of lists) {
      const here = at(s, change)
      expect(list(here), what).toEqual([now])
      expect(list(gone(s)), what).toEqual([])
      for (const both of [merge(here, gone(s), s), merge(gone(s), here, s)]) expect(list(both), what).toEqual([now])
      // Untouched on the other side it is gone, whichever side deleted it.
      for (const both of [merge(s, gone(s), s), merge(gone(s), s, s)]) expect(list(both), what).toEqual([])
    }
  })

  it('but what the app does to a thing by itself is nobody\'s change', () => {
    let { s, report, letter } = base()
    s = at(s, { type: 'ledger/create', name: 'Gear', criterion: 'buying gear', byClerk: true } as Action)
    const [legal, gear, dance] = ['Legal', 'Gear', 'Dance'].map((x) => s.ledgers.find((l) => l.name === x)!.id)
    s = at(s, { type: 'superset/save', superset: { id: 'round', name: 'Round', slots: [{ id: 'a', target: { kind: 'entry', entryId: report }, focusMin: 20 }, { id: 'b', target: { kind: 'ledger', ledgerId: gear }, focusMin: 20 }, { id: 'c', target: { kind: 'ledger', ledgerId: dance }, focusMin: 20 }], restMin: 5, rounds: 1, onClear: 'next-slot' } } as unknown as Action)
    s = at(s, { type: 'entry/add', title: 'Ear tips', ledgerId: gear, estimateMin: null })
    s = at(s, { type: 'entry/add', title: 'Old cable', ledgerId: gear, estimateMin: null })
    s = at(s, { type: 'entry/delete', id: s.entries.find((e) => e.title === 'Old cable')!.id })
    s = { ...s, calendar: { ...s.calendar, feeds: [{ id: 'f', label: 'Job', titles: true, color: 'sky', createdAt: T0 - 3_000_000, lastFetchedAt: T0, error: null } as never] } }
    const tips = s.entries.find((e) => e.title === 'Ear tips')!.id
    const id = s.supersets.find((x) => x.name === 'Round')!.id
    const rows: [string, (x: MayorlyState) => MayorlyState, (x: MayorlyState) => MayorlyState, (x: MayorlyState) => boolean][] = [
      ['a feed read again', (x) => ({ ...x, calendar: { ...x.calendar, feeds: x.calendar.feeds.map((f) => ({ ...f, lastFetchedAt: T0 + 900_000, error: 'timed out' })) } }), (x) => ({ ...x, calendar: { ...x.calendar, feeds: [] } }), (x) => x.calendar.feeds.length > 0],
      ['an entry another was dragged past', (x) => ({ ...x, entries: x.entries.map((e) => ({ ...e, order: e.order + 5 })) }), (x) => ({ ...x, entries: x.entries.filter((e) => e.id !== letter) }), (x) => !!entry(x, letter)],
      ['an entry whose ledger was folded', (x) => at(x, { type: 'ledger/merge', from: gear, into: legal } as Action), (x) => ({ ...x, entries: x.entries.filter((e) => e.id !== tips) }), (x) => !!entry(x, tips)],
      ['a superset with a slot on what is gone', (x) => at(at(x, { type: 'entry/delete', id: report }), { type: 'ledger/delete', id: gear }), (x) => ({ ...x, supersets: x.supersets.filter((y) => y.id !== id) }), (x) => x.supersets.some((y) => y.id === id)],
      ['the trash, its ledger folded', (x) => at(x, { type: 'ledger/merge', from: gear, into: legal } as Action), (x) => ({ ...x, trash: [] }), (x) => x.trash.length > 0],
    ]
    for (const [what, byItself, gone, there] of rows) {
      const here = byItself(s)
      expect([there(here), there(gone(s))], what).toEqual([true, false])
      for (const both of [merge(here, gone(s), s), merge(gone(s), here, s)]) expect(there(both), what).toBe(false)
    }
  })

  it('writes nothing over the titles somebody has hidden, though a read from before still has them', () => {
    const { s } = base()
    const feed = { id: 'f', label: 'Job', titles: true, color: 'sky', createdAt: T0 - 3_000_000, lastFetchedAt: T0, error: null }
    const said = (title: string) => [{ id: `f:${title}`, feedId: 'f', title, start: T0, end: T0 + 1, allDay: false }]
    const was = { ...s, calendar: { ...s.calendar, feeds: [feed as never], external: said('Payroll') as never } }
    const hid = { ...was, calendar: { ...was.calendar, feeds: [{ ...feed, titles: false } as never], external: said('Busy') as never } }
    const read = { ...was, calendar: { ...was.calendar, feeds: [{ ...feed, lastFetchedAt: T0 + 900_000 } as never], external: said('Layoffs') as never } }
    for (const both of [merge(hid, read, was), merge(read, hid, was)]) {
      expect(both.calendar.feeds).toMatchObject([{ titles: false, lastFetchedAt: T0 + 900_000 }])
      expect(both.calendar.external.map((x) => x.title)).toEqual(['Busy'])
    }
  })

  it('leaves an entry where it was put by hand, though the ledger it was in went elsewhere with the rest', () => {
    let { s, report } = base()
    s = at(s, { type: 'ledger/create', name: 'Gear', criterion: 'buying gear', byClerk: true } as Action)
    const [gear, dance, career] = ['Gear', 'Dance', 'Career'].map((x) => s.ledgers.find((l) => l.name === x)!.id)
    s = at(s, { type: 'entry/update', id: report, patch: { ledgerId: gear } })
    const here = at(s, { type: 'entry/update', id: report, patch: { ledgerId: dance } })
    const there = at(s, { type: 'ledger/merge', from: gear, into: career })
    expect(entry(there, report)!.ledgerId).toBe(career)
    for (const both of [merge(here, there, s), merge(there, here, s)]) {
      expect(entry(both, report)!.ledgerId).toBe(dance)
      expect(both.ledgers.some((l) => l.id === gear)).toBe(false)
    }
    // Put into the one that went: it goes with the rest.
    const into = at(at(s, { type: 'entry/update', id: report, patch: { ledgerId: career } }), { type: 'entry/note', id: report, text: 'x' })
    expect(entry(merge(into, at(s, { type: 'ledger/delete', id: career }), s), report)).toMatchObject({ ledgerId: null, notes: 'x' })
  })

  it('with nothing in common to go by, takes the server\'s text, and from here only what the timer grew', () => {
    const { s, report, letter } = base()
    // An old copy, on which nothing was done but the timer: it has more tomatoes, and no news.
    const here = { ...s, entries: s.entries.map((e) => (e.id === report ? { ...e, tomatoes: 2 } : e)) }
    let there = at(s, { type: 'entry/update', id: report, patch: { title: 'Report for the board', estimateMin: 90 } })
    there = at(there, { type: 'entry/note', id: report, text: '4,200 units' })
    const both = merge(here, there, null)
    expect(entry(both, report)).toMatchObject({ title: 'Report for the board', estimateMin: 90, notes: '4,200 units' })
    // Noted and cleared here since: the later clear's own copy, all of it.
    const cleared = at(at(s, { type: 'entry/note', id: letter, text: 'posted it' }), { type: 'entry/complete', id: letter }, T0 + 1)
    expect(entry(merge(cleared, s, null), letter)).toMatchObject({ notes: 'posted it', doneAt: T0 + 1 })
    expect(entry(merge(s, cleared, null), letter)).toMatchObject({ notes: 'posted it', doneAt: T0 + 1 })
    // Opened again there after that: open, as it is there.
    const open = at(at(cleared, { type: 'entry/reopen', id: letter }, T0 + 2), { type: 'entry/note', id: letter, text: 'not yet' })
    expect(entry(merge(cleared, open, null), letter)).toMatchObject({ notes: 'not yet', doneAt: null })
  })

  it('and what is in the trash, on the list of supersets or made in the very moment of the match goes by when it was', () => {
    const { s, report } = base()
    const old = T0 - 120_000
    // Deleted here before the last match, and still on the list there, which never heard of it: gone.
    const here = at(s, { type: 'entry/delete', id: report }, old)
    for (const both of [merge(here, s, null), merge(s, here, null)]) expect([entry(both, report), both.trash.map((e) => e.id)]).toEqual([undefined, [report]])
    // Emptied out of the trash there since: not in it again, unless it was deleted here after that.
    const none = { ...here, trash: [] }
    expect(merge(here, none, null).trash).toEqual([])
    const late = at(s, { type: 'entry/delete', id: report }, T0)
    expect(merge(late, none, null).trash.map((e) => e.id)).toEqual([report])
    // With what they had in common to go by: something typed on it here before that was heard of keeps it.
    const typed = { ...here, trash: here.trash.map((e) => ({ ...e, notes: 'ask Ann first' })) }
    expect([merge(here, none, here).trash.length, merge(typed, none, here).trash.map((e) => e.notes)]).toEqual([0, ['ask Ann first']])
    // A superset only this one has, and an entry made as the last match was.
    const ledger = s.ledgers[0].id
    const set = { id: 'set', name: 'Mornings', rounds: 2, onClear: 'next-in-ledger' as const, slots: [{ id: 'one', target: { kind: 'ledger' as const, ledgerId: ledger }, minutes: 25 }] }
    const more = at(at(s, { type: 'superset/save', superset: set as MayorlyState['supersets'][number] }), { type: 'entry/capture', text: 'legal: Just now' }, T0 - 60_000)
    const both = merge(more, s, null)
    expect(both.supersets.map((x) => x.id)).toContain('set')
    expect(both.entries.map((e) => e.title)).toContain('Just now')
  })

  it('leaves an entry moved to the couch in the trash, so another copy does not bring it back beside it', () => {
    const { s, report } = base()
    const here = at(s, { type: 'entry/toLeisure', id: report })
    expect([entry(here, report), here.trash.map((e) => e.id), here.leisure.some((x) => x.title === 'Report')]).toEqual([undefined, [report], true])
    // Elsewhere it was started meanwhile, or nothing is known of what they had in common.
    const there = at(at(s, { type: 'desk/claim', name: 'PC' }), { type: 'desk/select', entryId: report })
    for (const was of [s, null]) for (const both of [merge(here, there, was), merge(there, here, was)]) {
      expect([entry(both, report), both.leisure.filter((x) => x.title === 'Report').length]).toEqual([undefined, 1])
    }
  })

  it('leaves nothing under a ledger the other side deleted', () => {
    const { s: fresh, report } = base()
    const ledger = entry(fresh, report)!.ledgerId!
    const other = fresh.ledgers.find((l) => l.id !== ledger)!.id
    const s = { ...fresh, supersets: [{ id: 'ss', name: 'Mix', slots: [ledger, other].map((ledgerId) => ({ target: { kind: 'ledger', ledgerId }, focusMin: 25 })), rounds: 3, restMin: 5, roundRestMin: 5, order: 'cycle', onClear: 'next-slot' }] as unknown as MayorlyState['supersets'] }
    const there = at(s, { type: 'ledger/delete', id: ledger })
    const here = at(s, { type: 'entry/capture', text: 'legal: Call the bank' })
    expect(here.entries.at(-1)).toMatchObject({ title: 'Call the bank', ledgerId: ledger })
    for (const both of [merge(here, there, s), merge(there, here, s)]) {
      expect(both.ledgers.some((l) => l.id === ledger)).toBe(false)
      expect(both.entries.find((e) => e.title === 'Call the bank')).toMatchObject({ ledgerId: null })
      expect(both.supersets[0].slots.map((x) => x.target)).toEqual([{ kind: 'ledger', ledgerId: other }])
    }
  })

  it('nor in a save from before that was looked after, and takes only words that are some', () => {
    const { s: fresh, report } = base()
    const raw = { ...copy(fresh), ledgers: fresh.ledgers.filter((l) => l.id !== entry(fresh, report)!.ledgerId), words: [null, 'on', { at: 'noon', by: 'mac' }, { at: T0 }, { at: T0, by: 'mac' }] }
    const s = migrate(raw)!
    expect(entry(s, report)).toMatchObject({ title: 'Report', ledgerId: null })
    expect(s.words).toEqual([{ at: T0, by: 'mac' }])
    expect(migrate({ ...raw, words: 'none' })!.words).toEqual([])
  })

  it('pays a harvest made on both once, for as many tomatoes as either knew of', () => {
    const { s, report } = base()
    const harvest = (tomatoes: number) => ({ ...s, tokens: [{ id: `${report}:harvest:0`, at: T0, amount: tomatoes, tomatoes, reason: 'harvest' as const, sittingId: 'x', entryId: report }] })
    for (const both of [merge(harvest(3), harvest(1), s), merge(harvest(1), harvest(3), s)]) expect(both.tokens.map((t) => t.amount)).toEqual([3])
  })

  it('is told nothing by a hold: where the run elsewhere had got to when it was heard of', () => {
    const { s: fresh, report } = base()
    const mac = at(at(fresh, { type: 'desk/claim', name: 'mac' }), { type: 'desk/select', entryId: report })
    const held = (now: number) => reduce(fresh, { type: 'sync/merge', state: copy(mac), syncedAt: T0 - 60_000 }, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'phone-1' }).state
    const [soon, late] = [held(T0 + 60_000), held(T0 + 600_000)]
    expect(soon.segments).not.toEqual(late.segments)
    expect(syncContent(soon, 'phone-1')).toBe(syncContent(late, 'phone-1'))
    // The one that was going then, though the log has a later one of that sitting by now.
    const more = (s: MayorlyState): MayorlyState => ({ ...s, segments: [...s.segments, { ...s.segments.at(-1)!, id: 'later', start: T0 + 700_000, end: T0 + 800_000 }] })
    expect(syncContent(more(soon), 'phone-1')).toBe(syncContent(more(late), 'phone-1'))
  })

  it('gives a purchase back once, when it was undone on both', () => {
    const { s: fresh } = base()
    let s: MayorlyState = { ...fresh, tokens: [{ id: 'gift', at: T0 - 3_000_000, amount: 10, reason: 'harvest', tomatoes: 10, sittingId: 'x' }] }
    s = at(s, { type: 'market/add', title: 'Bubble tea', price: 4 }, T0 - 90_000)
    s = at(s, { type: 'market/buy', id: s.market![0].id }, T0 - 80_000)
    const bought = s.tokens.at(-1)!
    expect(bought).toMatchObject({ reason: 'purchase', amount: -4 })
    const undo = (x: MayorlyState) => at(x, { type: 'market/undo', txId: bought.id })
    for (const both of [merge(undo(s), undo(s), s), merge(undo(s), undo(s), null)]) {
      expect(both.tokens.filter((t) => t.reason === 'refund')).toHaveLength(1)
      expect(both.tokens.reduce((n, t) => n + t.amount, 0)).toBe(10)
    }
  })
})
