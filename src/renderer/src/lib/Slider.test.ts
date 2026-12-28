import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { paced, percent, SEND_MS, Slider } from './Slider'

describe('a slider', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('sends a drag a few times a second, and where it came to rest for sure', () => {
    const sent: { x: number; at: number }[] = []
    const from = Date.now()
    const p = paced((x: number) => sent.push({ x, at: Date.now() - from }))
    // A second of a hand that moves it at every frame of a quick screen.
    for (let i = 1; i <= 120; i++) {
      p.put(i)
      vi.advanceTimersByTime(8)
    }
    p.put(121)
    p.end()
    // At once as it begins, then ten a second, and the last one.
    expect(sent[0]).toEqual({ x: 1, at: 0 })
    expect(sent.length).toBeLessThanOrEqual(12)
    expect(sent.at(-1)!.x).toBe(121)
    for (let i = 2; i < sent.length - 1; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(SEND_MS)
    // Nothing comes after the end, and nothing twice.
    vi.advanceTimersByTime(1000)
    expect(sent.at(-1)!.x).toBe(121)
    p.end()
    expect(sent.filter((s) => s.x === 121).length).toBe(1)
  })

  it('sends a single step at once, and the last of a key held down although nothing said that it was over', () => {
    const sent: number[] = []
    const p = paced((x: number) => sent.push(x))
    p.put(1)
    expect(sent).toEqual([1])
    p.put(2)
    p.put(3)
    vi.advanceTimersByTime(SEND_MS)
    expect(sent).toEqual([1, 3])
  })

  it('is a field with its name and its value in words, as the search of Settings reads it', () => {
    const html = renderToStaticMarkup(createElement(Slider, { label: 'Scale', min: 0.7, max: 1.6, step: 0.05, value: 1.15, says: percent, onChange: () => {} }))
    expect(html).toContain('<span class="field-label caps">Scale</span>')
    expect(html).toContain('<span class="field-help mono num">115%</span>')
    expect(html).toContain('aria-valuetext="115%"')
  })

  it('is the only one there is: another one would send the state at every step of a drag', () => {
    const root = join(import.meta.dirname, '..')
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx$/.test(f))
    expect(files.length).toBeGreaterThan(50)
    expect(files.filter((f) => /type=["'{]+range/.test(readFileSync(join(root, f), 'utf8'))).map((f) => f.replaceAll('\\', '/'))).toEqual(['lib/Slider.tsx'])
  })
})
