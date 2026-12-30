import { expect, it } from 'vitest'
import { day, timeOf } from './calendar'

it('fills the hours back to back, keeps lunch at noon and moves only the afternoon', () => {
  const before = day(false)
  const after = day(true)
  expect(before.map((b) => b.start)).toEqual([9, 11, 12, 13, 14, 15, 16])
  expect(after.slice(0, 3)).toEqual(before.slice(0, 3))
  expect(after[2].title).toBe('Lunch meeting')
  expect(after[3]).toMatchObject({ start: 13, end: 14, code: '' })
  expect(after.filter((b) => b.code).map((b) => b.title)).toEqual([
    'Draft the report', 'Send the invoices', 'Fix the kitchen tap', 'Read chapter seven', 'Sort the photos', 'Outline the essay',
  ])
  for (const blocks of [before, after]) {
    let end = 9
    for (const item of blocks) {
      expect(item.start).toBe(end === 17 ? 33 : end)
      expect((item.end * 60) % 5).toBe(0)
      end = item.end
    }
  }
  expect(timeOf(after.at(-1)!.start)).toBe('9 AM')
  expect(timeOf(12)).toBe('12 PM')
})
