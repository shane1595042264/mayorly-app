import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type Entry, type MayorlyState } from '@core/index'
import { atMinutes, DAY_MIN } from './calendar'
import { startOfDayIn } from '../shared/windows'
import { daysOffered, dueChip, dueLabel, endOf, firstUp, hasOf, listLines, newLines, placeOf, takenBack, taskById, tomorrowOf } from './tasks'

const TZ = 'America/Chicago'
/** Tuesday 22 December 2026, 10:00 in Chicago. */
const NOW = Date.parse('2026-12-22T10:00:00-06:00')
const at = (iso: string) => Date.parse(iso)

let n = 0
const ctx = { now: NOW, newId: () => `id-${++n}`, random: () => 0.5, device: 'phone-1', deviceName: 'iPhone' }
const run = (s: MayorlyState, ...actions: Action[]) => actions.reduce((x, a) => reduce(x, a, ctx as never).state, s)
const withTasks = (...titles: string[]) => run(emptyState(), ...titles.map((title): Action => ({ type: 'entry/add', title, ledgerId: null, estimateMin: null })))
const entry = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title)!

describe('what a row says of a task', () => {
  it('names a due by its day, with a time only today and only when one was given', () => {
    expect(dueChip(endOf(startOfDayIn(NOW, TZ), TZ), NOW, TZ)).toEqual({ text: 'today', said: 'due today', late: false })
    expect(dueChip(at('2026-12-22T17:00:00-06:00'), NOW, TZ).text.replace(/\s/g, ' ')).toBe('today 5:00 PM')
    expect(dueChip(at('2026-12-23T09:00:00-06:00'), NOW, TZ).text).toBe('tomorrow')
    expect(dueChip(at('2026-12-25T23:59:00-06:00'), NOW, TZ).text).toBe('Fri')
    expect(dueChip(at('2027-01-12T23:59:00-06:00'), NOW, TZ).text).toBe('Jan 12')
  })
  it('says late in one quiet word, and to somebody who hears it when it was due', () => {
    expect(dueChip(at('2026-12-22T09:00:00-06:00'), NOW, TZ)).toMatchObject({ text: 'late', late: true })
    expect(dueChip(at('2026-12-20T23:59:00-06:00'), NOW, TZ).said).toBe('late, was due Sun')
    expect(dueChip(at('2026-12-01T23:59:00-06:00'), NOW, TZ).said).toBe('late, was due Dec 1')
  })
  it('goes by the calendar\'s days and not by the phone\'s', () => {
    // It is the 23rd in Tokyo already, and 8 in the morning in Chicago is still that day there.
    const t = at('2026-12-23T08:00:00-06:00')
    expect(dueChip(t, NOW, 'America/Chicago').text).toBe('tomorrow')
    expect(dueChip(t, NOW, 'Asia/Tokyo').text).toMatch(/^today/)
  })
  it('counts the checklist and knows of notes and a later day', () => {
    const has = hasOf({ notes: 'by the door', notBefore: at('2026-12-23T00:00:00-06:00'), subtasks: [{ id: '1', text: 'a', done: true }, { id: '2', text: 'b', done: false }] }, NOW, TZ)
    expect(has).toEqual({ due: null, from: 'from tomorrow', rings: null, often: null, notes: true, steps: { done: 1, of: 2 } })
    const both = hasOf({ notBefore: at('2026-12-23T00:00:00-06:00'), due: at('2026-12-23T23:59:00-06:00') }, NOW, TZ)
    expect([both.due?.text, both.from]).toEqual(['tomorrow', null])
    expect(hasOf({ notBefore: NOW - 1, subtasks: [] }, NOW, TZ)).toEqual({ due: null, from: null, rings: null, often: null, notes: false, steps: null })
  })
  it('writes a due out in the sheet, its time only where it has one', () => {
    expect(dueLabel(endOf(startOfDayIn(NOW, TZ), TZ), NOW, TZ)).toBe('Today')
    expect(dueLabel(at('2026-12-28T23:59:00-06:00'), NOW, TZ)).toBe('Monday, December 28')
    expect(dueLabel(at('2026-12-28T17:00:00-06:00'), NOW, TZ).replace(/\s/g, ' ')).toBe('Mon, Dec 28, 5:00 PM')
  })
})

describe('the days a sheet offers', () => {
  const offered = (iso: string) => daysOffered(at(iso), TZ).map((d) => [d.label, new Date(d.day).toISOString().slice(0, 10)])
  it('are today, tomorrow and the Monday after', () => {
    expect(offered('2026-12-22T10:00:00-06:00')).toEqual([['Today', '2026-12-22'], ['Tomorrow', '2026-12-23'], ['Next week', '2026-12-28']])
  })
  it('never offer one day twice: on a Sunday next week is the Monday after tomorrow\'s, on a Monday the next one', () => {
    expect(offered('2026-12-27T10:00:00-06:00')[2][1]).toBe('2027-01-04')
    expect(offered('2026-12-28T10:00:00-06:00')[2][1]).toBe('2027-01-04')
  })
  it('end where a day ends, on the short day the clocks go forward too', () => {
    const day = startOfDayIn(at('2026-03-08T12:00:00-05:00'), TZ)
    expect(endOf(day, TZ)).toBe(atMinutes(day, DAY_MIN - 1, TZ))
    expect(new Date(endOf(day, TZ)).toISOString()).toBe('2026-03-09T04:59:00.000Z')
  })
})

describe('tomorrow', () => {
  const put = (due: string | null) => {
    const s = withTasks('water the ferns')
    const id = s.entries[0].id
    const was = due ? run(s, { type: 'entry/update', id, patch: { due: at(due) } }) : s
    const p = tomorrowOf(was.entries[0], NOW, TZ)
    const is = run(was, { type: 'entry/update', id, patch: p.patch })
    return { was: was.entries[0], p, is: is.entries[0], back: run(is, { type: 'entry/update', id, patch: p.back }).entries[0] }
  }
  it('is a first day, kept by the account, and Undo takes it off again', () => {
    const { is, p, back } = put(null)
    expect([is.notBefore, is.due ?? null, p.dueToo]).toEqual([at('2026-12-23T00:00:00-06:00'), null, false])
    expect(back.notBefore).toBeNull()
  })
  it('takes a due before then along, to the same time, or the account would drop the first day', () => {
    for (const due of ['2026-12-22T17:00:00-06:00', '2026-12-18T17:00:00-06:00']) {
      const { is, p, back, was } = put(due)
      expect([is.notBefore, is.due, p.dueToo]).toEqual([at('2026-12-23T00:00:00-06:00'), at('2026-12-23T17:00:00-06:00'), true])
      expect([back.notBefore, back.due]).toEqual([null, was.due])
    }
  })
  it('leaves a later due where it is', () => {
    const { is, p } = put('2026-12-25T23:59:00-06:00')
    expect([is.notBefore, is.due, p.dueToo]).toEqual([at('2026-12-23T00:00:00-06:00'), at('2026-12-25T23:59:00-06:00'), false])
  })
  it('is not what an idle desk offers first, unless there is nothing else', () => {
    let s = withTasks('water the ferns', 'book the dentist')
    s = run(s, { type: 'entry/update', id: s.entries[0].id, patch: { notBefore: at('2026-12-23T00:00:00-06:00') } })
    expect(firstUp(s, NOW)?.title).toBe('book the dentist')
    expect(firstUp(s, NOW + 86_400_000)?.title).toBe('water the ferns')
    s = run(s, { type: 'entry/complete', id: entry(s, 'book the dentist').id })
    expect(firstUp(s, NOW)?.title).toBe('water the ferns')
    expect(firstUp(emptyState(), NOW)).toBeNull()
  })
})

describe('a list', () => {
  it('is its lines, without bullets, numbers and boxes, none twice', () => {
    expect(listLines('- milk\n* eggs\n1. bread\n2) flour\n[ ] rice\n- [x] tea\n\n---\n\u2022 Milk\n')).toEqual(['milk', 'eggs', 'bread', 'flour', 'rice', 'tea'])
  })
  it('keeps the words of a line as they are', () => {
    expect(listLines('call the plumber on Monday\n2 lamps for the hall\n#ferns are thirsty')).toEqual(['call the plumber on Monday', '2 lamps for the hall', '#ferns are thirsty'])
  })
  it('leaves out what is on the list already', () => {
    expect(newLines(withTasks('Milk'), 'milk\neggs')).toEqual(['eggs'])
  })
  it('can be taken back, and only what is still there', () => {
    const was = withTasks('milk')
    let is = run(was, { type: 'entry/add', title: 'eggs', ledgerId: null, estimateMin: null }, { type: 'entry/add', title: 'bread', ledgerId: null, estimateMin: null })
    is = run(is, { type: 'entry/delete', id: entry(is, 'eggs').id })
    const back = run(is, ...takenBack(was, is))
    expect(back.entries.map((e) => e.title)).toEqual(['milk'])
  })
})

describe('a task\'s place', () => {
  it('is said with what it comes after', () => {
    const s = withTasks('milk', 'eggs')
    const flow = s.entries as Entry[]
    expect(placeOf(flow, flow[0].id)?.words).toBe('First of 2')
    expect(placeOf(flow, flow[1].id)?.words).toBe('2 of 2, after milk')
    expect(placeOf(flow, 'gone')).toBeNull()
  })
  it('is found by its id on the list or on the couch', () => {
    const s = run(withTasks('milk'), { type: 'leisure/add', title: 'a long film' })
    expect(taskById(s, s.entries[0].id)?.kind).toBe('entry')
    expect(taskById(s, s.leisure[0].id)?.kind).toBe('couch')
    expect(taskById(s, 'gone')).toBeNull()
  })
})
