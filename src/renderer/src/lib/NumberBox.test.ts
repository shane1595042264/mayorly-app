import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NumberBox, numberIn } from './NumberBox'

describe('a box with a number in it', () => {
  it('takes what was typed as a number between its ends', () => {
    expect([numberIn('45'), numberIn(' 45 '), numberIn('0'), numberIn('12.4')]).toEqual([45, 45, 0, 12])
    expect([numberIn('300', { min: 1, max: 240 }), numberIn('0', { min: 1, max: 240 }), numberIn('-5')]).toEqual([240, 1, 0])
    // Hours a week may be a half.
    expect(numberIn('2.5', { whole: false })).toBe(2.5)
  })

  it('tells an empty box from one with no number in it', () => {
    expect(numberIn('')).toBe(null)
    expect(numberIn('  ')).toBe(null)
    expect(numberIn('?')).toBe(undefined)
  })

  it('has its name, its ends and what it says when it is empty', () => {
    const html = renderToStaticMarkup(createElement(NumberBox, { value: null, set: () => {}, label: 'Estimate in minutes', none: 'est' }))
    for (const part of ['class="est"', 'type="number"', 'min="0"', 'step="5"', 'placeholder="est"', 'aria-label="Estimate in minutes"', 'value=""']) expect(html).toContain(part)
    expect(renderToStaticMarkup(createElement(NumberBox, { value: 25, set: () => {}, label: 'Takes' }))).toContain('value="25"')
  })

  it('is the one there is: a box that sends each key has 4 on the way to 45', () => {
    const root = join(import.meta.dirname, '..')
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx$/.test(f)).map((f) => f.replaceAll('\\', '/'))
    expect(files.length).toBeGreaterThan(50)
    // The plan's and the timer's keep what is typed by themselves until they are left; the day of the month a chore is on
    // is a screen's of its own.
    const own = ['deck/ChoresTab.tsx', 'deck/PlanSettings.tsx', 'deck/SettingsTab.tsx']
    expect(files.filter((f) => /type=["'{]+number/.test(readFileSync(join(root, f), 'utf8')) && !own.includes(f))).toEqual(['lib/NumberBox.tsx'])
  })
})
