import { describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/haptics', () => ({ Haptics: {}, ImpactStyle: {}, NotificationType: {} }))
vi.mock('./juice', () => ({ burst: () => [] }))

const { arc, countSteps } = await import('./coins')

describe('coins in the air', () => {
  it('counts down a coin at a time and ends on the real balance', () => {
    expect(countSteps(31, 28)).toEqual([30, 29, 28])
    expect(countSteps(28, 31)).toEqual([29, 30, 31])
    expect(countSteps(5, 5)).toEqual([])
  })

  it('sends eight for a big price, and the count still goes the whole way, never back', () => {
    for (const [a, b] of [[120, 75], [75, 120], [999, 0], [40, 31]]) {
      const steps = countSteps(a, b)
      expect(steps).toHaveLength(8)
      expect(steps.at(-1)).toBe(b)
      const signs = steps.map((n, i) => Math.sign(n - (i ? steps[i - 1] : a)))
      expect(new Set(signs)).toEqual(new Set([Math.sign(b - a)]))
    }
  })

  it('flies from the middle of one thing to the middle of the other, on whole pixels', () => {
    const way = arc({ x: 330.4, y: 82 }, { x: 292, y: 312.6 }, 12)
    expect(way[0]).toBe('translate(314px, 66px)')
    expect(way.at(-1)).toBe('translate(276px, 297px)')
    for (const step of way) expect(step).toMatch(/^translate\(-?\d+px, -?\d+px\)$/)
  })
})
