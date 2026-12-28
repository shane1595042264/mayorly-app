import { describe, expect, it } from 'vitest'
import type { Ledger } from './model'
import { dueOf, dueText, epochOf, momentOf, readLine, titleSaid, whenLine } from './when'
import { zonedEpoch } from './zone'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const at = (day: string, min: number | null = null) => epochOf({ day, min }, TZ)
const start = (day: string) => epochOf({ day, min: null }, TZ, 'start')
const says = (t: string) => { const m = momentOf(t, NOW, TZ); return m && `${m.day}${m.min === null ? '' : ` ${Math.floor(m.min / 60)}:${String(m.min % 60).padStart(2, '0')}`}` }

describe('a moment in words', () => {
  it.each([
    ['today', '2026-12-28'], ['tomorrow', '2026-12-29'], ['day after tomorrow', '2026-12-30'], ['monday', '2026-12-28'], ['next monday', '2027-01-04'], ['next friday', '2027-01-08'], ['next sunday', '2027-01-10'],
    ['fri', '2027-01-01'], ['Friday', '2027-01-01'], ['on thursday', '2026-12-31'], ['next week', '2027-01-04'], ['next month', '2027-01-01'],
    ['this weekend', '2027-01-02'], ['in 3 days', '2026-12-31'], ['+3d', '2026-12-31'], ['in two weeks', '2027-01-11'], ['in a month', '2027-01-28'], ['3 weeks from now', '2027-01-18'], ['a week from thursday', '2027-01-07'], ['two days from tomorrow', '2026-12-31'],
    ['end of month', '2026-12-31'], ['end of the week', '2027-01-01'], ['eod', '2026-12-28'], ['eow', '2027-01-01'], ['eoy', '2026-12-31'],
    ['jan 5', '2027-01-05'], ['5 January', '2027-01-05'], ['January 5th, 2028', '2028-01-05'], ['1/5', '2027-01-05'], ['25/1', '2027-01-25'], ['1/5/27', '2027-01-05'], ['2027-02-03', '2027-02-03'], ['the 15th', '2027-01-15'], ['the 31st', '2026-12-31'],
    ['5pm', '2026-12-28 17:00'], ['at 5', '2026-12-28 17:00'], ['at 9', '2026-12-28 21:00'], ['9am', '2026-12-29 9:00'], ['17:45', '2026-12-28 17:45'], ['noon', '2026-12-28 12:00'], ['tonight', '2026-12-28 20:00'], ['this evening', '2026-12-28 18:00'],
    ['fri 5pm', '2027-01-01 17:00'], ['5pm on friday', '2027-01-01 17:00'], ['tomorrow at 8:30', '2026-12-29 8:30'], ['tomorrow morning', '2026-12-29 9:00'], ['jan 5 at noon', '2027-01-05 12:00'], ['tomorrow at 3', '2026-12-29 15:00'],
    ['in 20 minutes', '2026-12-28 10:50'], ['in 2 hours', '2026-12-28 12:30'], ['in half an hour', '2026-12-28 11:00'], ['+45m', '2026-12-28 11:15'], ['in 14 hours', '2026-12-29 0:30'],
    ['明天', '2026-12-29'], ['明天下午3点', '2026-12-29 15:00'], ['下周一', '2027-01-04'], ['周五', '2027-01-01'], ['今晚8点', '2026-12-28 20:00'], ['1月5日', '2027-01-05'], ['三天后', '2026-12-31'], ['月底', '2026-12-31'], ['下午3点半', '2026-12-28 15:30'],
  ])('%s is %s', (t, want) => expect(says(t)).toBe(want))
  it.each(['', 'the dishes', '5', 'feb 30', '13/13', 'at 25', 'at 5:75', 'someday', 'march', 'in', 'sun cream', '三天'])('%s is none', (t) => expect(says(t)).toBeNull())
})

describe('a line that says when', () => {
  const line = (t: string) => { const { title, due, notBefore } = whenLine(t, NOW, TZ); return [title, due, notBefore] }
  it('is finished by then', () => {
    expect(line('Send the form by Friday')).toEqual(['Send the form', at('2027-01-01'), undefined])
    expect(line('Send the form by Friday 5pm')).toEqual(['Send the form', at('2027-01-01', 17 * 60), undefined])
    expect(line('Send the form, due jan 5')).toEqual(['Send the form', at('2027-01-05'), undefined])
    expect(line('Pay the rent due 1/4')).toEqual(['Pay the rent', at('2027-01-04'), undefined])
    expect(line('Send the form before Friday')).toEqual(['Send the form', at('2026-12-31'), undefined])
    expect(line('by friday send the form')).toEqual(['send the form', at('2027-01-01'), undefined])
    expect(line('Hand in the essay (due Friday)')).toEqual(['Hand in the essay', at('2027-01-01'), undefined])
    expect(line('交报告 周五前')).toEqual(['交报告', at('2027-01-01'), undefined])
  })
  it('is on that day', () => {
    // Not from Thursday on, with "a week" left in its title.
    expect(line('chase the refund a week from thursday')).toEqual(['chase the refund', at('2027-01-07'), start('2027-01-07')])
    expect(line('call the plumber tomorrow')).toEqual(['call the plumber', at('2026-12-29'), start('2026-12-29')])
    expect(line('Tomorrow call the plumber')).toEqual(['call the plumber', at('2026-12-29'), start('2026-12-29')])
    expect(line('call the plumber friday at 3')).toEqual(['call the plumber', at('2027-01-01', 15 * 60), start('2027-01-01')])
    expect(line('call the plumber today')).toEqual(['call the plumber', at('2026-12-28'), undefined])
    expect(line('call the plumber at 5pm')).toEqual(['call the plumber', at('2026-12-28', 17 * 60), undefined])
    expect(line('Friday: water the ferns')).toEqual(['water the ferns', at('2027-01-01'), start('2027-01-01')])
    expect(line('明天给水管工打电话')).toEqual(['给水管工打电话', at('2026-12-29'), start('2026-12-29')])
  })
  it('is not before then', () => {
    expect(line('Book the flights after Friday')).toEqual(['Book the flights', undefined, start('2027-01-02')])
    expect(line('Book the flights starting jan 5')).toEqual(['Book the flights', undefined, start('2027-01-05')])
    expect(line('Sort the photos next week')).toEqual(['Sort the photos', undefined, start('2027-01-04')])
  })
  it.each([
    'QRS 12/7', 'Read the Sunday Times', 'Get ready for tomorrow', 'Watch Black Friday', 'Plan tomorrow', 'Write "due friday"', 'Chapter 5', 'Report Jan 5', 'Friday call with Dana',
    'Buy 5 lemons', 'Learn the song Tonight Tonight Tonight for', 'Interval 2:30', 'March', 'Do the 5 minute drill', 'by', 'tomorrow', 'What is due', 'Water the plants every Friday', 'Sum up last Friday', 'The week of Jan 5', 'Fix the bug in 3 files', 'Look at option b',
  ])('"%s" is a title as it is', (t) => {
    expect(whenLine(t, NOW, TZ)).toEqual({ title: t })
  })
  it('takes its words out and leaves the rest as it was', () => {
    expect(whenLine('Email  Dana about the   lease by fri', NOW, TZ)).toMatchObject({ title: 'Email Dana about the lease', said: 'by fri' })
  })
})

describe('a line that says how much it matters, and where in a ledger it goes', () => {
  const LEDGERS = [{ id: 'l1', code: 'LGL', name: 'Legal' }, { id: 'l2', code: 'HOM', name: 'Home', sections: [{ id: 's1', name: 'Garden' }, { id: 's2', name: 'Tool shed' }] }, { id: 'l3', code: 'PRJ', name: 'Prj', sections: [{ id: 's3', name: 'To do' }, { id: 's4', name: 'To buy' }] }] as unknown as Ledger[]
  const read = (t: string) => { const f = readLine(t, LEDGERS, NOW, TZ); return [f.title, 'level' in f ? f.level : undefined, f.sectionId ?? f.ledgerId] }
  it.each<[string, string, number | null | undefined]>([
    ['fix the gate p1', 'fix the gate', 1], ['fix the gate P2', 'fix the gate', 2], ['fix the gate p4', 'fix the gate', null],
    ['fix the gate p1 friday ~20', 'fix the gate', 1], ['fix the gate friday p1 ~20', 'fix the gate', 1], ['fix the gate ~20 friday p1', 'fix the gate', 1], ['fix the gate p3 #phone by friday 5pm', 'fix the gate #phone', 3],
    ['fix the gate, p1', 'fix the gate', 1], ['fix the gate p1.', 'fix the gate', 1], ['fix the gate p1 every friday', 'fix the gate', 1], ['交房租 p1 明天', '交房租', 1], ['remind me to fix the gate at 5pm p1', 'fix the gate', 1],
    // Two of them: the last one is the word, and the one before it a part of the title.
    ['fix the gate p1 p2', 'fix the gate p1', 2],
  ])('%s', (t, title, level) => expect(read(t).slice(0, 2)).toEqual([title, level]))
  it.each(['p1 bug in the gate', 'p1: gate', 'fix the p1 bug friday', 'a bug in p1', 'the call with p2', 'p1', 'call p11', 'p1-gate', 'look at p5', 'read "the p1'])('%s says nothing of it', (t) => {
    expect(readLine(t, LEDGERS, NOW, TZ).level).toBeUndefined()
    expect(read(t)[0]).toBe(t.replace(/ friday$/, ''))
  })
  it.each<[string, string, string]>([
    ['home/garden: mend the fence', 'mend the fence', 's1'], ['home / garden : mend the fence', 'mend the fence', 's1'], ['home > gard: mend the fence', 'mend the fence', 's1'], ['HOM/Tool shed: axe', 'axe', 's2'], ['mend the fence #home/garden', 'mend the fence', 's1'], ['#home/tool axe', 'axe', 's2'],
    ['home/garden: mend the fence p1 friday', 'mend the fence', 's1'], ['home: mend the fence', 'mend the fence', 'l2'],
  ])('%s', (t, title, at) => expect([read(t)[0], read(t)[2]]).toEqual([title, at]))
  it('and leaves a section nobody has as it is typed, and one that could be two', () => {
    for (const t of ['home/cellar: sweep', 'legal/garden: sweep', 'prj/to: paint', 'sweep #home/cellar', 'tea/coffee: buy filters', 'https://example.com/a: read it']) expect(read(t)).toEqual([t, undefined, null])
    expect(read('prj/to buy: paint')[2]).toBe('s4')
  })
  it('and stands as it is written where that is asked for', () => {
    const f = readLine('home/garden: read chapter p1', LEDGERS, NOW, TZ, 9 * 60, ['p1', 'home/garden:'])
    expect([f.title, f.level, f.ledgerId]).toEqual(['home/garden: read chapter p1', undefined, null])
  })
})

describe('a due, said', () => {
  const t = (d: number) => dueText(d, NOW, TZ)
  it('in as few words as it takes', () => {
    expect(t(at('2026-12-28'))).toEqual({ text: 'today', tone: 'today' })
    expect(t(at('2026-12-28', 17 * 60))).toEqual({ text: 'today 5 PM', tone: 'today' })
    expect(t(at('2026-12-29'))).toEqual({ text: 'tomorrow', tone: 'soon' })
    expect(t(at('2027-01-01', 17 * 60 + 30))).toEqual({ text: 'Fri 5:30 PM', tone: 'later' })
    expect(t(at('2027-01-15'))).toEqual({ text: 'Jan 15', tone: 'later' })
    expect(t(at('2028-01-15'))).toEqual({ text: 'Jan 15, 2028', tone: 'later' })
    expect(t(at('2026-12-25'))).toEqual({ text: 'late, since Fri', tone: 'late' })
    expect(t(at('2026-12-28', 9 * 60))).toEqual({ text: 'late, since 9 AM', tone: 'late' })
  })
  it('and read back from a box', () => {
    expect(dueOf('fri 5pm', NOW, TZ)).toBe(at('2027-01-01', 17 * 60))
    expect(dueOf('by jan 5', NOW, TZ)).toBe(at('2027-01-05'))
    expect(dueOf('', NOW, TZ)).toBeNull()
    expect(dueOf('none', NOW, TZ)).toBeNull()
    expect(dueOf('soonish', NOW, TZ)).toBeUndefined()
  })
  it.each(['call mom on Friday', 'call mom tomorrow at 9 AM', 'call mom today', 'call mom at 5 PM', 'send the form by Friday at 5 PM', 'send the form by tomorrow', 'send the form by January 15', 'sort the photos not before Wednesday', 'sort the photos'])('and put back into the words: %s', (line) => {
    const w = whenLine(line, NOW, TZ)
    expect([titleSaid(w, NOW, TZ), whenLine(titleSaid(w, NOW, TZ), NOW, TZ)]).toEqual([line, w])
  })
})
