import { expect, it, vi } from 'vitest'
import { mainOf, press, reveal, rowsIn } from './keymarks'

vi.mock('./store', () => ({ current: () => ({ settings: { keymap: {} } }) }))

function row(top: number, left = 0, text = 'A task') {
  return {
    textContent: text, isConnected: true,
    closest: () => null, matches: () => false, checkVisibility: () => true,
    querySelector: () => null,
    getBoundingClientRect: () => ({ width: 100, height: 40, left, top, bottom: top + 40 }),
  }
}

it('reads across equal tops and skips a blank, a hidden row and the one below another sheet', () => {
  const a = row(80), b = row(10, 90), c = row(10)
  const page = { querySelector: () => null, querySelectorAll: () => [
    a, b, c, row(0, 0, '  '), { ...row(5), checkVisibility: () => false }, { ...row(6), closest: () => ({ inert: true }) },
  ] }
  expect(rowsIn(page as unknown as HTMLElement)).toEqual([c, b, a])
})

it('goes to the title on a task, leaving the small tick for F', () => {
  const title = { ...row(20), matches: (s: string) => s.includes('.chore-open') }
  const line = { ...row(20), querySelectorAll: () => [row(20), title] }
  expect(mainOf(line as unknown as HTMLElement)).toBe(title)
})

it('takes one choice after another and wraps round, skipping disabled ones', () => {
  let selected = 0
  const choices = [0, 1, 2].map((i) => ({
    ...row(10),
    matches: (s: string) => s === ':disabled' ? i === 1 : i === selected,
    click: () => { selected = i },
  }))
  const group = { ...row(10), matches: (s: string) => s.includes('radiogroup'), querySelectorAll: () => choices }
  press(group as unknown as HTMLElement)
  expect(selected).toBe(2)
  press(group as unknown as HTMLElement)
  expect(selected).toBe(0)
})

it('brings the whole row inside its own scroller and leaves a visible one alone', () => {
  const scroller = { ...row(10), scrollTop: 10, getBoundingClientRect: () => ({ top: 10, bottom: 300 }) }
  const show = (top: number) => reveal({ ...row(top), closest: () => scroller } as unknown as HTMLElement)
  show(260)
  expect(scroller.scrollTop).toBe(20)
  show(105)
  expect(scroller.scrollTop).toBe(20)
  show(12)
  expect(scroller.scrollTop).toBe(8)
})
