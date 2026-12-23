import { describe, expect, it } from 'vitest'
import { hotwords, MOST } from './hotwords'

// A model's own list of pieces, numbered in the order it learned to join them.
const PIECES = ['<unk>', '▁t', 'it', '▁th', '▁s', 'ch', '▁the', '▁sw', 'itch', '▁S', '▁P', '▁switch', 'se', 'au', 'ause', '▁to', '▁', 'e', 't', 'a', 'o', 'i', 's', 'h', 'c', 'w', 'p', 'u', 'n', 'd', '3', "'", 'P', 'S', 'T', '▁p', '▁d']
const spell = hotwords(PIECES.map((p, i) => `${p} ${i}`).join('\n'))

describe('what the recognizer is told to expect', () => {
  it('spells each phrase in the model\'s own pieces, as it starts a sentence and inside one', () => {
    expect(spell(['switch to'])).toBe('▁S w itch ▁to/▁switch ▁to')
    expect(spell(['pause'])).toBe('▁P ause/▁p ause')
  })

  it('leaves out a phrase the pieces cannot spell, which would drop the whole list, and the marks the list is written with', () => {
    expect(spell(['switch', '写周报', 'zebra', 'pause'])).toBe('▁S w itch/▁switch/▁P ause/▁p ause')
    expect(spell(['the: switch/#@'])).not.toMatch(/[:#@]/)
    expect(spell(['the: switch'])).toBe(spell(['the switch']))
    expect(spell(['  ', '???'])).toBe('')
    // An accent is dropped with its letter kept, and a typographer's apostrophe is one.
    expect(spell(['thé'])).toBe(spell(['the']))
  })

  it('says a phrase once, and stops at the most there may be', () => {
    expect(spell(['pause', 'Pause', 'pause '])).toBe('▁P ause/▁p ause')
    const many = Array.from({ length: 700 }, (_, i) => [...String(i)].map((c) => 'thesauciwpo'[Number(c)]).join(''))
    expect(spell(many).split('/').length).toBeLessThanOrEqual(MOST * 2 + 1)
  })
})
