import { afterEach, describe, expect, it } from 'vitest'
import { countAhead, countOn, countSoFar, digitOf, dropCount, hold, holding, onCount, rowAfter, stepsFrom, takeAhead, typedOn, type Dir } from './count'

afterEach(() => { hold(null); dropCount() })

describe('a number typed while a step is held', () => {
  it('is known by its key, the keypad and a French keyboard included', () => {
    expect([digitOf({ code: 'Digit4', key: '4' }), digitOf({ code: 'Numpad7', key: '7' }), digitOf({ code: 'Digit4', key: "'" }), digitOf({ code: 'KeyJ', key: 'j' }), digitOf({ code: 'F4', key: 'F4' })]).toEqual(['4', '7', '4', null, null])
  })

  it('counts from where one was before the key was pressed, whatever its repeats have gone since', () => {
    hold({ code: 'KeyJ', dir: 'down', from: 2, typed: '' })
    expect(rowAfter(holding()!.from, 'down', countOn('1'), 40)).toBe(3)
    // 1 and then 2 is twelve.
    expect(rowAfter(holding()!.from, 'down', countOn('2'), 40)).toBe(14)
    expect(countSoFar()).toBe('12')
  })

  it('goes no further than the list, and with nothing picked 4 is the fourth row', () => {
    expect([rowAfter(5, 'down', 99, 8), rowAfter(5, 'up', 99, 8), rowAfter(-1, 'down', 4, 8), rowAfter(3, 'up', 0, 8), rowAfter(0, 'down', 1, 0)]).toEqual([7, 0, 3, 3, -1])
  })

  it('is what stands beside the row', () => {
    for (const from of [-1, 0, 4, 9]) {
      const steps = stepsFrom(from, 10, (at, dir, by) => rowAfter(at, dir, by, 10), false)
      expect([...steps.keys()]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((x) => x !== from))
      for (const [row, n] of steps) expect(rowAfter(from, row > from ? 'down' : 'up', n, 10)).toBe(row)
    }
  })

  it('is so in a grid too, and a card no single way leads to has none', () => {
    // Three to a line, seven in all: what is in line that way, as the market and the AI plans have it.
    const reach = (from: number, dir: Dir, by: number) => {
      let at = from
      for (; by > 0; by--) {
        const to = at + { down: 3, up: -3, right: 1, left: -1 }[dir]
        if (to < 0 || to > 6 || ((dir === 'right' || dir === 'left') && Math.floor(to / 3) !== Math.floor(at / 3))) break
        at = to
      }
      return at
    }
    const steps = stepsFrom(0, 7, reach, true)
    expect([...steps].sort((a, b) => a[0] - b[0])).toEqual([[1, 1], [2, 2], [3, 1], [6, 2]])
    for (const [row, n] of steps) expect([reach(0, 'down', n), reach(0, 'right', n)]).toContain(row)
  })

  it('has three digits at the most and none too many in front', () => {
    expect(['1', '2', '3', '4'].reduce(typedOn, '')).toBe('123')
    expect(typedOn('0', '5')).toBe('5')
  })
})

describe('a number typed ahead of its step', () => {
  it('goes with the step that comes next, once, or with Escape', () => {
    let heard = 0
    const off = onCount(() => void heard++)
    countAhead('1')
    countAhead('0')
    expect([countSoFar(), takeAhead(), takeAhead(), countSoFar()]).toEqual(['10', 10, 0, ''])
    countAhead('3')
    expect([dropCount(), dropCount()]).toEqual([true, false])
    expect(heard).toBe(5)
    off()
  })
})
