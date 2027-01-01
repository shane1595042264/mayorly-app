import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('../store', () => ({ current: () => ({ settings: { tips: { rows: 'always' } } }) }))
import { number, steer } from './steps'
import { rowAfter } from './count'

afterEach(() => vi.unstubAllGlobals())

describe('numbers on a long list', () => {
  it('reads every host before any live DOM write in a pass', () => {
    const calls: string[] = []
    class Row {
      dataset: { row: string }
      mark: unknown = null
      style = { set position(_v: string) { calls.push('write') } }
      constructor(id: string) { this.dataset = { row: id } }
      querySelector(selector: string) { return selector.includes('row-away') ? this.mark : null }
      append(mark: unknown) { calls.push('write'); this.mark = mark }
    }
    const rows = Array.from({ length: 300 }, (_, i) => new Row(String(i)))
    vi.stubGlobal('HTMLTableRowElement', class {})
    vi.stubGlobal('getComputedStyle', () => { calls.push('read'); return { position: 'static' } })
    vi.stubGlobal('document', {
      documentElement: { toggleAttribute: () => calls.push('write') },
      querySelectorAll: () => rows,
      createElement: () => ({ setAttribute() {}, className: '', textContent: '' }),
    })
    const check = () => {
      expect(calls.filter((c) => c === 'read').length).toBeGreaterThanOrEqual(299)
      expect(calls.lastIndexOf('read')).toBeLessThan(calls.indexOf('write'))
    }
    const leave = steer({ ids: () => rows.map((r) => r.dataset.row), at: () => 0, reach: (from, dir, by) => rowAfter(from, dir, by, rows.length), grid: () => false })
    try {
      check()
      // Coming back to a freshly drawn list has the same cost as the first key.
      rows.forEach((r) => { r.mark = null })
      calls.length = 0
      number()
      check()
    } finally { leave() }
  })
})
