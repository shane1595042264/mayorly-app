import { describe, expect, it } from 'vitest'
import { asWritten, cleanAsIs, stillThere } from './aswritten'
import type { Filing } from './clerk'
import { partsOf, takenOut } from './lineparts'
import type { Ledger, MayorlyState } from './model'
import { reduce, type Action } from './reducer'
import { emptyState } from './seed'
import { epochOf, readLine } from './when'
import { zonedEpoch } from './zone'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const day = (d: string, min: number | null = null, whole: 'start' | 'end' = 'end') => epochOf({ day: d, min }, TZ, whole)
const LEDGERS = [{ id: 'l1', code: 'LGL', name: 'Legal' }, { id: 'l2', code: 'HOM', name: 'Home', sections: [{ id: 's1', name: 'Garden' }, { id: 's2', name: 'Tool shed' }] }] as unknown as Ledger[]
const parts = (t: string, asIs: string[] = []) => partsOf(t, LEDGERS, NOW, TZ, 9 * 60, asIs).map((p) => `${p.kind} ${p.label} <${p.words.join(' | ')}>`)

describe('what a line was read as, a chip each', () => {
  it.each<[string, string[]]>([
    ['call the vet friday', ['when Fri <friday>']],
    ['send the form by friday 5pm', ['when by Fri 5 PM <by friday 5pm>']],
    ['paint the fence next week', ['when from Jan 4 <next week>']],
    ['water the ferns every friday', ['often every Friday <every friday>']],
    ['water the ferns every friday at 5pm', ['often every Friday at 5 PM <every friday at 5pm>']],
    ['remind me to call the vet at 5pm', ['ring rings 5 PM <remind me to | at 5pm>']],
    ['alarm at 7 to take the pills', ['ring alarm 7 PM <alarm at 7 to>']],
    ['legal: read the lease 1h', ['length 1 h <1h>', 'ledger Legal <legal:>']],
    ['legal:read the lease', ['ledger Legal <legal:>']],
    ['read the lease #legal 20m', ['length 20 min <20m>', 'ledger Legal <#legal>']],
    ['~90 paint the fence', ['length 1 h 30 min <~90>']],
    ['couch: a film', ['couch Couch <couch:>']],
    ['chore: mop every other saturday', ['chore Chore <chore:>', 'often every other Saturday <every other saturday>']],
    ['tray: call the vet', ['tray Tray <tray:>']],
    ['call the vet 20m #errands #phone', ['length 20 min <20m>', 'tag #errands <#errands>', 'tag #phone <#phone>']],
    ['明天交房租', ['when tomorrow <明天>']],
    ['home/garden: mend the fence p1 friday ~20 #errands', ['length 20 min <~20>', 'ledger Home, Garden <home/garden:>', 'when Fri <friday>', 'level Priority 1 <p1>', 'tag #errands <#errands>']],
    ['Home > tool: sharpen the axe P3', ['ledger Home, Tool shed <Home > tool:>', 'level Priority 3 <P3>']],
    ['mend the fence #home/tool-shed p4', ['ledger Home, Tool shed <#home/tool-shed>', 'level No priority <p4>']],
    ['remind me to call the vet at 5pm p2', ['ring rings 5 PM <remind me to | at 5pm>', 'level Priority 2 <p2>']],
    ['p1 bug in the gate', []], ['fix the p1 bug', []], ['p1', []], ['couch: the p1 race', ['couch Couch <couch:>']], ['chore: mop p1', ['chore Chore <chore:>']],
    ['home/cellar: sweep', []], ['cellar/garden: sweep', []], ['mend it #home/cellar', []],
    ['do the dishes', []], ['friday', []], ['legal:', []], ['30m', []], ['', []],
  ])('%s', (t, want) => expect(parts(t)).toEqual(want))
  it('never says what the task would not be', () => {
    for (const t of ['call the vet friday #errands', 'legal: legal review 20m by friday 5pm #a', 'send the form 30m by friday', 'send the form by friday 30m #a', 'the friday crew meets friday']) {
      const [read, p] = [readLine(t, LEDGERS, NOW, TZ), partsOf(t, LEDGERS, NOW, TZ)]
      expect([t, p.some((x) => x.kind === 'when'), p.some((x) => x.kind === 'length'), p.some((x) => x.kind === 'ledger')]).toEqual([t, !!read.said, read.estimateMin !== null, read.ledgerId !== null])
    }
  })
  it('finds the words that are gone, wherever they stood', () => {
    expect(takenOut('call mom ~30 about the trip', 'call mom about the trip')).toEqual(['~30'])
    expect(takenOut('remind me to call mom at 5pm', 'call mom')).toEqual(['remind me to', 'at 5pm'])
    expect(takenOut('friday call the friday crew', 'call the friday crew')).toEqual(['friday'])
    expect(takenOut('the same', 'the same')).toEqual([])
  })
})

describe('words meant as they are written', () => {
  it('stay in the title, and are read as nothing', () => {
    const read = (t: string, asIs: string[]) => { const { title, due, estimateMin, ledgerId, repeat } = readLine(t, LEDGERS, NOW, TZ, 9 * 60, asIs); return [title, due ?? null, estimateMin, ledgerId, repeat ?? null] }
    expect(read('call the crew friday', ['friday'])).toEqual(['call the crew friday', null, null, null, null])
    expect(read('legal: pad friday', ['legal:'])).toEqual(['legal: pad', day('2027-01-01'), null, null, null])
    expect(read('run 30m', ['30m'])).toEqual(['run 30m', null, null, null, null])
    expect(read('plan every friday 20m', ['every friday'])).toEqual(['plan every friday', null, 20, null, null])
    // Only where the words stand by themselves, and only while they are still there.
    expect(read('call the crew friday', ['fri'])).toEqual(['call the crew', day('2027-01-01'), null, null, null])
  })
  it('take every chip with them, and no other', () => {
    for (const t of ['legal: call the vet 20m by friday 5pm #errands', 'home/garden: mend the fence p1 friday ~20 #errands', 'mend the fence p2', 'call the vet by friday 20m #errands #phone', 'remind me to call the vet at 5pm', 'chore: mop every other saturday', '明天交房租', 'read the lease #legal 20m']) {
      const all = partsOf(t, LEDGERS, NOW, TZ)
      for (const p of all) expect(partsOf(t, LEDGERS, NOW, TZ, 9 * 60, p.words).map((x) => x.kind).sort()).toEqual(all.filter((x) => x !== p).map((x) => x.kind).sort())
      expect(partsOf(t, LEDGERS, NOW, TZ, 9 * 60, all.flatMap((p) => p.words))).toEqual([])
      expect(readLine(t, LEDGERS, NOW, TZ, 9 * 60, all.flatMap((p) => p.words)).title).toBe(t)
    }
  })
  it('are cleaned, and lapse as the words are changed', () => {
    expect(cleanAsIs([' by  friday ', 'by friday', '', '...', 5, null, 'x'.repeat(300)])).toEqual(['by friday'])
    expect(cleanAsIs('friday')).toEqual([])
    expect([stillThere('call friday', 'fri'), stillThere('call  by   friday', 'by friday'), stillThere('明天交', '明天')]).toEqual([false, true, true])
    const k = asWritten(['friday', 'every friday'])
    expect(k.back(k.hide('mop every friday'))).toBe('mop every friday')
  })
})

describe('a line with its kept words, captured', () => {
  function world() {
    let n = 0
    const base = emptyState()
    const w = { s: { ...base, settings: { ...base.settings, calendar: { ...base.settings.calendar, tz: TZ } } } as MayorlyState, do: (a: Action) => { w.s = reduce(w.s, a, { now: NOW, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }).state; return w } }
    w.do({ type: 'ledger/create', name: 'Work', code: 'WRK', glyph: 'briefcase', criterion: '' } as Action)
    return w
  }
  const by = (f: Partial<Filing>): Filing => ({ title: 'x', ledgerId: 'id1', estimateMin: null, log: 'filed (clerk)', model: 'm', confidence: 'sure', ...f })
  it('is added without that reading, with an AI or without', () => {
    for (const filing of [undefined, by({ title: 'finish the report', due: day('2027-01-01') })]) {
      const [e] = world().do({ type: 'entry/capture', text: 'finish the report friday #desk', asIs: ['friday'], filing }).s.entries
      expect([e.title, e.due ?? null, e.notBefore ?? null, e.tags, e.ledgerId]).toEqual(['finish the report friday', null, null, ['desk'], filing ? 'id1' : null])
    }
    const [e] = world().do({ type: 'entry/capture', text: 'run 30m friday', asIs: ['30m'], filing: by({ title: 'Run', estimateMin: 30 }) }).s.entries
    expect([e.title, e.estimateMin, e.due]).toEqual(['run 30m', null, day('2027-01-01')])
    const w = world().do({ type: 'entry/capture', text: 'chore: every friday playlist', asIs: ['every friday'] })
    expect([w.s.chores?.map((c) => [c.title, c.repeat ?? null]), w.s.entries]).toEqual([[['every friday playlist', null]], []])
    // Words that are not in it any more say nothing.
    expect(world().do({ type: 'entry/capture', text: 'call the vet friday', asIs: ['thursday'] }).s.entries[0]).toMatchObject({ title: 'call the vet', due: day('2027-01-01') })
  })
})

describe('a day only the clerk could read', () => {
  const late = day('2027-03-31')
  const setup = () => {
    let n = 0
    const base = emptyState()
    const w = { s: { ...base, settings: { ...base.settings, calendar: { ...base.settings.calendar, tz: TZ } } } as MayorlyState, do: (a: Action) => { w.s = reduce(w.s, a, { now: NOW, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }).state; return w } }
    return w.do({ type: 'ledger/create', name: 'Work', code: 'WRK', glyph: 'briefcase', criterion: '' } as Action)
  }
  const capture = (text: string, f: Partial<Filing>) => setup().do({ type: 'entry/capture', text, filing: { title: text, ledgerId: 'id1', estimateMin: null, log: 'filed (clerk)', ...f } }).s.entries[0]
  it('is taken where the line had none, and never one gone by', () => {
    expect(capture('send the form before the end of the quarter', { due: late })).toMatchObject({ due: late })
    expect(capture('send the form by friday', { due: late }).due).toBe(day('2027-01-01'))
    expect(capture('water the ferns every friday', { due: late }).due).toBe(day('2027-01-01'))
    expect(capture('remind me to call the vet at 5pm', { due: late }).due).not.toBe(late)
    for (const due of [NOW - 1, Number.NaN, 'soon', null]) expect(capture('send the form', { due: due as number }).due ?? null).toBeNull()
    expect(capture('paint the shed', { notBefore: day('2027-01-09', null, 'start'), due: day('2027-01-10') })).toMatchObject({ notBefore: day('2027-01-09', null, 'start'), due: day('2027-01-10') })
    // From later than it is due: the due stands alone.
    expect(capture('paint the shed', { notBefore: day('2027-01-12', null, 'start'), due: day('2027-01-10') }).notBefore ?? null).toBeNull()
  })
  it('comes to a line in the tray as it is filed, unless it has a day or was left with one in its words', () => {
    const file = (text: string, asIs?: string[]) => {
      const w = setup().do({ type: 'entry/capture', text, asIs })
      return w.do({ type: 'entry/file', id: w.s.entries[0].id, ledgerId: null, estimateMin: null, log: '', due: late }).s.entries[0].due ?? null
    }
    expect([file('send the form before the end of the quarter'), file('send the form by friday'), file('finish the report friday', ['friday'])]).toEqual([late, day('2027-01-01'), null])
  })
})
