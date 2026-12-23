import { describe, expect, it } from 'vitest'
import type { Chore } from '@core/index'
import { choreRefused, choresFrom, isList } from './chores'

const chore = (title: string, i = 0): Chore => ({ id: `${title}-${i}`, title, createdAt: 0, seq: 1, askedAt: null, doneAt: null, removedAt: null })

describe('writing the chore list', () => {
  it('takes one chore a line, tidied, and none twice', () => {
    expect(choresFrom('Dishes\r\n\n  water   the plants \nDISHES\n', [])).toEqual({ add: ['Dishes', 'water the plants'], note: null })
    expect(choresFrom('Dishes\nMop', [chore('dishes')])).toEqual({ add: ['Mop'], note: null })
  })
  it('says why nothing went on', () => {
    expect(choresFrom(' dishes ', [chore('Dishes')])).toEqual({ add: [], note: 'That one is on the list already.' })
    expect(choresFrom('dishes\ndishes', [chore('Dishes')]).note).toBe('Those are on the list already.')
    expect(choresFrom('  \n ', [])).toEqual({ add: [], note: null })
  })
  it('stops at what the list holds, and says so', () => {
    const list = Array.from({ length: 99 }, (_, i) => chore(`Chore ${i}`))
    expect(choresFrom('Mop\nDust', list)).toEqual({ add: ['Mop'], note: 'The list holds 100. Take some off first.' })
    expect(choresFrom('Mop', list)).toEqual({ add: ['Mop'], note: null })
  })
  it('leaves the bullets, boxes and numbers of a copied list behind, and nothing of a name', () => {
    const copied = '- [ ] Vacuum\n- [x] Mop\n\u2022 Dust\n1. Iron shirts\n2) Clean the fridge\n\u2610 Bins\n\u2714\ufe0f Bed\n---\n-\n2 loads of laundry\n3rd shelf\nRe-pot the fern'
    expect(choresFrom(copied, []).add).toEqual(['Vacuum', 'Mop', 'Dust', 'Iron shirts', 'Clean the fridge', 'Bins', 'Bed', '2 loads of laundry', '3rd shelf', 'Re-pot the fern'])
    // One line is as you wrote it.
    expect(choresFrom('- Dust', []).add).toEqual(['- Dust'])
  })
  it('says why a name is refused, and lets a chore keep its own', () => {
    const list = [chore('Dishes'), chore('Mop')]
    expect(choreRefused('dishes', list)).toBe('That one is on the list already.')
    expect(choreRefused('DISHES', list, list[0].id)).toBeNull()
    expect(choreRefused('Dust', Array.from({ length: 100 }, (_, i) => chore(`Chore ${i}`)))).toBe('The list holds 100. Take some off first.')
  })
  it('tells a pasted list from a pasted line', () => {
    expect(isList('Mop\nDust')).toBe(true)
    expect(isList('Mop  \r\n\r\n  Dust')).toBe(true)
    expect(isList('Mop\n')).toBe(false)
    expect(isList('Mop the hall')).toBe(false)
  })
})
