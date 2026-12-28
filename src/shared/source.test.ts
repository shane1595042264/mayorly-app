import { describe, expect, it } from 'vitest'
import { asItem, handedOver, takenFrom } from './source'

const FERNS = 'https://garden.example/ferns?room=shade'

describe('words selected in another app', () => {
  it('are the line, and whose they are goes to the notes', () => {
    expect(takenFrom({ text: 'Water the ferns', app: 'Mail', title: 'Re: the balcony' })).toEqual({ line: 'Water the ferns', notes: 'From Mail: Re: the balcony' })
    expect(takenFrom({ text: 'Water the ferns', app: 'Notes', title: 'Notes' }).notes).toBe('From Notes')
    expect(takenFrom({ text: 'Water the ferns' })).toEqual({ line: 'Water the ferns', notes: '' })
  })

  it('from a page have its title and address, which is what finds it again', () => {
    expect(takenFrom({ text: 'Water the ferns', app: 'Safari', title: '(3) Ferns indoors', url: FERNS })).toEqual({ line: 'Water the ferns', notes: `From Ferns indoors\n${FERNS}` })
    // The page itself, with nothing selected on it.
    expect(takenFrom({ app: 'Safari', title: 'Ferns indoors', url: FERNS })).toEqual({ line: 'Ferns indoors', notes: FERNS })
    expect(takenFrom({ app: 'Safari', title: 'Ferns indoors' })).toEqual({ line: '', notes: '' })
  })

  it('that are more than a line begin the line, and are in the notes whole', () => {
    const text = '- [ ] Descale the kettle\n- [ ] Clean the filter\r\n\r\n\r\n\r\nBoth are due'
    expect(takenFrom({ text, app: 'Notes' })).toEqual({ line: 'Descale the kettle', notes: '- [ ] Descale the kettle\n- [ ] Clean the filter\n\nBoth are due\n\nFrom Notes' })
    const long = takenFrom({ text: 'Descale the kettle with a spoon of citric acid '.repeat(8), app: 'Notes' })
    expect(long.line.length).toBeLessThanOrEqual(200)
    expect(long.line).toMatch(/ (?:Descale|the|kettle|with|a|spoon|of|citric|acid)…$/)
    expect(long.notes).toContain('acid Descale')
  })

  it('leave the mark of a list out of the line, and nothing else that begins one', () => {
    for (const [text, line] of [['• Buy soap', 'Buy soap'], ['12. Buy soap', 'Buy soap'], ['3) Buy soap', 'Buy soap'], ['[x] Buy soap', 'Buy soap'], ['-5 degrees on the balcony', '-5 degrees on the balcony'], ['2026 plans', '2026 plans'], ['–', '–']]) expect(takenFrom({ text })).toEqual({ line, notes: '' })
  })

  it('never lose the address, however much was selected, nor keep a letter that turns a line round', () => {
    const t = takenFrom({ text: `Water\n${'🌿 the ferns '.repeat(400)}`, title: 'Ferns', url: FERNS })
    expect(t.notes.length).toBeLessThanOrEqual(2000)
    expect(t.notes.endsWith(`From Ferns\n${FERNS}`)).toBe(true)
    expect(t.notes).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
    expect(takenFrom({ text: 'Water \u202ethe\u0007 ferns\u00a0now' }).line).toBe('Water the ferns now')
    const long = takenFrom({ title: 'Ferns', url: `https://garden.example/ferns?trail=${'x'.repeat(3000)}` })
    expect(long.notes).toBe('https://garden.example/ferns')
  })

  it('take no address but a page\'s', () => {
    for (const url of ['javascript:alert(1)', 'file:///private/letter.pdf', 'chrome://settings', 'mayorly://pause', 'about:blank', 'not one']) expect(takenFrom({ text: 'Water the ferns', title: 'Ferns', app: 'Chrome', url }).notes).toBe('From Chrome: Ferns')
  })
})

describe('what the extension hands over', () => {
  const id = '7f0c3f0e-0000-4000-8000-000000000001'

  it('is a page as it is called, exactly, with its address in the notes', () => {
    const x = handedOver({ id, text: 'How to file taxes by April 15', own: false, title: 'How to file taxes by April 15', url: FERNS, quote: '' })
    expect(x).toEqual({ id, line: 'How to file taxes by April 15', notes: FERNS, exact: true })
    expect(asItem(x as { line: string; notes: string }, 'e1')).toMatchObject({ id: 'e1', title: 'How to file taxes by April 15', ledgerId: null, notes: FERNS, due: null })
  })

  it('is a line written there, read like any other, with where it was found', () => {
    expect(handedOver({ id, text: ' repot the fern  tomorrow ', own: true, title: 'Ferns indoors', url: FERNS, quote: 'Repot every\nsecond spring' }))
      .toEqual({ id, line: 'repot the fern tomorrow', notes: `Repot every\nsecond spring\n\nFrom Ferns indoors\n${FERNS}`, exact: false })
  })

  it('is refused with nothing in it, and trusted with nothing else', () => {
    for (const x of [null, 'x', {}, { text: '  ' }, { text: 5 }]) expect(handedOver(x)).toEqual({ error: 'Write what there is to do first.' })
    expect(handedOver({ text: 'x'.repeat(900), id: '../../x', url: { a: 1 }, title: 4, quote: [], own: 'yes' })).toEqual({ id: '', line: 'x'.repeat(500), notes: '', exact: true })
  })
})
