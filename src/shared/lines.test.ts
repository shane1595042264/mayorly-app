import { describe, expect, it } from 'vitest'
import { isList, listOf, unmarked } from './lines'

const titles = (text: string) => listOf(text).map((x) => x.title)
const by = (text: string) => listOf(text).map((x) => [x.group, x.section, x.title])

describe('one line of a copied list', () => {
  it('loses its bullet, its number and its box', () => {
    const lines: [string, string][] = [
      ['- Vacuum', 'Vacuum'], ['* Vacuum', 'Vacuum'], ['\u2022 Dust', 'Dust'], ['\u2022Dust', 'Dust'], ['1. Iron shirts', 'Iron shirts'], ['12) Bins', 'Bins'], ['(3) Bins', 'Bins'], ['- [ ] Vacuum', 'Vacuum'], ['- [x] Mop', 'Mop'], ['[X] Mop', 'Mop'], ['\u2610 Bins', 'Bins'], ['\u2714\ufe0f Bed', 'Bed'],
      ['1\u3001\u4e70\u83dc', '\u4e70\u83dc'], ['\u4e00\u3001\u4e70\u83dc', '\u4e70\u83dc'], ['\uff08\u4e8c\uff09\u6d17\u7897', '\u6d17\u7897'], ['\u2460\u4e70\u83dc', '\u4e70\u83dc'], ['2.\u4e70\u83dc', '\u4e70\u83dc'], ['\u00b7\u6d47\u82b1', '\u6d47\u82b1'], ['\u25cf \u6d47\u82b1', '\u6d47\u82b1'], ['\u2610\u6d47\u82b1', '\u6d47\u82b1'],
    ]
    for (const [line, is] of lines) expect(unmarked(line), line).toBe(is)
  })
  it('keeps what only looks like one', () => {
    for (const x of ['2 loads of laundry', '3rd shelf', 'Re-pot the fern', '1.5 litres of milk', '12:30 dentist', '-5 degrees, cover the ferns', '2026-12-30 dentist', '\u4e00\u676f\u6c34']) expect(unmarked(x), x).toBe(x)
    expect(['---', '-', '* * *', '====', ''].map(unmarked)).toEqual(['', '', '', '', ''])
  })
  it('tells a list from a line', () => {
    expect(isList('Mop\nDust')).toBe(true)
    expect(isList('Mop\n')).toBe(false)
  })
})

describe('a pasted list', () => {
  it('is one thing a line, whatever they begin with', () => {
    expect(titles('- Dishes\r\n\r\n- Dentist\n2. Ferns\n\u2022 Bins\n---\n')).toEqual(['Dishes', 'Dentist', 'Ferns', 'Bins'])
    expect(titles('')).toEqual([])
    expect(titles('Dishes\rDentist')).toEqual(['Dishes', 'Dentist'])
  })
  it('knows what is done', () => {
    expect(listOf('- [ ] Dishes\n- [x] Dentist\n\u2611 Ferns').map((x) => x.done)).toEqual([false, true, true])
  })
  it('takes the lines further in for the checklist of the one above', () => {
    expect(listOf('- Plan the picnic\n  - bread\n  - [x] cheese\n\t- the hard one\n- Dentist')).toEqual([
      { title: 'Plan the picnic', done: false, steps: [{ text: 'bread', done: false, depth: 0 }, { text: 'cheese', done: true, depth: 0 }, { text: 'the hard one', done: false, depth: 1 }], notes: '', group: null, section: null, line: 1 },
      { title: 'Dentist', done: false, steps: [], notes: '', group: null, section: null, line: 5 },
    ])
    expect(listOf('Plan the picnic\n    bread\n    cheese\nDentist').map((x) => [x.title, x.steps.map((s) => s.text)])).toEqual([['Plan the picnic', ['bread', 'cheese']], ['Dentist', []]])
    expect(listOf('- Groceries:\n  - milk').map((x) => x.title)).toEqual(['Groceries'])
  })
  it('takes a list that stands further in as a whole for a list', () => {
    expect(titles('   - Dishes\n   - Dentist')).toEqual(['Dishes', 'Dentist'])
    expect(titles('> - Dishes\n> - Dentist')).toEqual(['Dishes', 'Dentist'])
  })
  it('keeps what is written under a thing without a bullet, or as a quote, for its notes', () => {
    expect(listOf('- [ ] Dentist\n  Bring the card.\n\n  Second floor.\n- [ ] Ferns\n  > - not a step\n  >\n  > the last line')).toMatchObject([
      { title: 'Dentist', notes: 'Bring the card.\n\nSecond floor.', steps: [] },
      { title: 'Ferns', notes: '- not a step\n\nthe last line', steps: [] },
    ])
    // As some apps copy them: the notes right under a box, no further in.
    expect(listOf('- [ ] Dentist\nBring the card.\n- [ ] Ferns')).toMatchObject([{ title: 'Dentist', notes: 'Bring the card.' }, { title: 'Ferns', notes: '' }])
  })
  it('hangs the bullets under the plain lines where those are the things to do', () => {
    expect(listOf('Call the vet\n- ask about the food\nBuy milk\n- two').map((x) => [x.title, x.steps.map((s) => s.text)])).toEqual([['Call the vet', ['ask about the food']], ['Buy milk', ['two']]])
  })
})

describe('the groups of a pasted list', () => {
  it('are its headings', () => {
    expect(by('- Bins\n\n# Home\n- Dishes\n\n# Garden\n## Beds\n- Ferns')).toEqual([[null, null, 'Bins'], ['Home', null, 'Dishes'], ['Garden', 'Beds', 'Ferns']])
    expect(by('Home:\n- Dishes\n- Dust\n\nGarden\n- Ferns')).toEqual([['Home', null, 'Dishes'], ['Home', null, 'Dust'], ['Garden', null, 'Ferns']])
    expect(by('**Home**\nDishes\n\n\u3010\u82b1\u56ed\u3011\n\u6d47\u82b1')).toEqual([['Home', null, 'Dishes'], ['\u82b1\u56ed', null, '\u6d47\u82b1']])
    expect(by('Home:\n  Dishes\n  Dust')).toEqual([['Home', null, 'Dishes'], ['Home', null, 'Dust']])
  })
  it('do not count the title of the page', () => {
    expect(by('# Things to do\n\n## Home\n- Dishes\n## Garden\n- Ferns')).toEqual([['Home', null, 'Dishes'], ['Garden', null, 'Ferns']])
    // Over one heading only, or with things of its own, it is a group.
    expect(by('# Home\n- Dishes\n## Kitchen\n- Oven\n## Bath\n- Tiles')).toEqual([['Home', null, 'Dishes'], ['Home', 'Kitchen', 'Oven'], ['Home', 'Bath', 'Tiles']])
  })
  it('leaves a task that ends in a colon alone at the end', () => {
    expect(titles('Dishes\nAsk about:')).toEqual(['Dishes', 'Ask about:'])
  })
})
