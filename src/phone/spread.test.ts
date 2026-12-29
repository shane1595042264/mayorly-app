import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { SPREAD } from './spread'

const css = readFileSync('src/phone/spread.css', 'utf8')

it('shows two pages exactly where the page is drawn for two', () => {
  expect([...css.matchAll(/@media ([^{]+) \{/g)].map((m) => m[1])).toEqual([SPREAD])
  // After the one column it takes the place of, and before what is about words and colours alone.
  const order = [...readFileSync('src/phone/main.tsx', 'utf8').matchAll(/import '\.\/(\w+)\.css'/g)].map((m) => m[1])
  expect(order.indexOf('spread')).toBe(order.indexOf('web') + 1)
})

it('has the fold in the middle of the screen, whatever the device takes at a side', () => {
  // The left page ends there, and what comes up on the right one begins behind it.
  expect(css).toContain('grid-template-columns: calc(50vw - var(--from)) minmax(0, 1fr)')
  for (const of of ['.sheet', '.toast']) expect(css).toMatch(new RegExp(`\\${of} \\{ left: calc\\(50vw \\+ `))
  // An unfolded Duo, one held upright and a phone on its side: two pages for the first alone.
  const two = (w: number, h: number) => { const [a, b] = [...SPREAD.matchAll(/\d+/g)].map(Number); return w >= a && h >= b }
  expect([two(951, 669), two(669, 951), two(932, 430), two(466, 678), two(1440, 900)]).toEqual([true, false, false, false, true])
})
