import { describe, expect, it, vi } from 'vitest'
vi.mock('../store', () => ({ current: () => null }))
vi.mock('./listkeys', () => ({ pressesControl: () => false, reveal: () => {} }))
import { controlName, lettered, point, press } from './letters'
import { onPointed } from './pointed'

function stubEl(opts: {
  dataset?: Record<string, string>
  tagName?: string
  textContent?: string
  attrs?: Record<string, string>
  title?: string
  placeholder?: string
  matches?: (sel: string) => boolean
  query?: Record<string, string>
  onClick?: () => void
  onDispatch?: (ev: Event) => boolean
}) {
  return {
    dataset: opts.dataset ?? {},
    tagName: opts.tagName ?? 'LI',
    textContent: opts.textContent ?? '',
    title: opts.title ?? '',
    placeholder: opts.placeholder ?? '',
    parentElement: null,
    getAttribute: (name: string) => opts.attrs?.[name] ?? null,
    matches: opts.matches ?? (() => false),
    querySelector: (sel: string) => {
      for (const [k, v] of Object.entries(opts.query ?? {})) if (sel.includes(k)) return { textContent: v }
      return null
    },
    click: opts.onClick ?? (() => {}),
    dispatchEvent: opts.onDispatch ?? (() => true),
  } as unknown as HTMLElement
}

describe('letters helpers for picking rows', () => {
  it('marks pickable rows with data-press point only when turned on', () => {
    expect(point(true)).toEqual({ 'data-press': 'point' })
    expect(point(false)).toEqual({})
    expect(lettered(true, 'leisure-market', ['list.new'])).toEqual({ 'data-letters': 'leisure-market', 'data-letters-not': 'list.new' })
  })

  it('names point targets from their title instead of Rename, and keeps Rename for dblclick', () => {
    expect(controlName(stubEl({ dataset: { press: 'dblclick' }, textContent: 'Write report' }))).toBe('Rename')
    expect(controlName(stubEl({ dataset: { press: 'point' }, query: { '.market-title': 'A night off 2' }, textContent: 'A night off 2 5 Never bought' }))).toBe('A night off')
    expect(controlName(stubEl({ dataset: { press: 'point' }, query: { '.row-title': 'Civilization 6' }, textContent: '01 Civilization 6' }))).toBe('Civilization')
    expect(controlName(stubEl({ dataset: { press: 'point' }, attrs: { 'aria-label': 'Custom item' } }))).toBe('Custom item')
    expect(controlName(stubEl({ dataset: { press: 'point' }, textContent: 'Fallback text' }))).toBe('Fallback text')
    expect(controlName(stubEl({ tagName: 'INPUT' }), 'Put something up for sale')).toBe('Put something up for sale')
  })

  it('press on a point element calls pointed with its row id and clicks nothing', () => {
    const got: string[] = []
    const off = onPointed((id) => got.push(id))
    const click = vi.fn()
    const dispatch = vi.fn(() => true)
    try {
      press(stubEl({ dataset: { press: 'point', row: 'item-7' }, onClick: click, onDispatch: dispatch }))
      expect(got).toEqual(['item-7'])
      expect(click).not.toHaveBeenCalled()
      expect(dispatch).not.toHaveBeenCalled()

      press(stubEl({ dataset: { press: 'point' }, onClick: click, onDispatch: dispatch }))
      expect(got).toEqual(['item-7'])
      expect(click).not.toHaveBeenCalled()
    } finally {
      off()
    }
  })

  it('press on a dblclick element still dispatches a dblclick mouse event', () => {
    const prev = (globalThis as { MouseEvent?: unknown }).MouseEvent
    class FakeMouseEvent {
      type: string
      init?: MouseEventInit
      constructor(type: string, init?: MouseEventInit) {
        this.type = type
        this.init = init
      }
    }
    ;(globalThis as { MouseEvent?: unknown }).MouseEvent = FakeMouseEvent
    try {
      const dispatch = vi.fn(() => true)
      press(stubEl({ dataset: { press: 'dblclick' }, onDispatch: dispatch }))
      expect(dispatch).toHaveBeenCalledTimes(1)
      expect((dispatch.mock.calls[0] as unknown as [FakeMouseEvent])[0].type).toBe('dblclick')
    } finally {
      if (prev === undefined) delete (globalThis as { MouseEvent?: unknown }).MouseEvent
      else (globalThis as { MouseEvent?: unknown }).MouseEvent = prev
    }
  })
})
