import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lettersFor, lettersIn, markSaid, pairsFor } from './lettersFor'

/** No mark is the beginning of another, none is given twice, and everything has one. */
function whole(marks: string[]) {
  expect(marks.every(Boolean)).toBe(true)
  expect(new Set(marks).size).toBe(marks.length)
  for (const a of marks) for (const b of marks) if (a !== b) expect(b.startsWith(a)).toBe(false)
}

describe('a letter for each field', () => {
  it('is the first of its name, else one in it', () => {
    expect(lettersFor(['Title', 'Note', 'From', 'To', 'Repeats'])).toEqual(['t', 'n', 'f', 'o', 'r'])
    expect(lettersIn('Every day, on its own')).toEqual(['e', 'd', 'o', 'i', 'v', 'r', 'y', 'a', 'n', 't', 's', 'w'])
  })

  it('leaves alone what does something else, and keeps what one had as others come', () => {
    expect(lettersFor(['Job', 'Kind'], ['j', 'k'])).toEqual(['o', 'i'])
    const had = new Map([['Title', 't'], ['Note', 'n']])
    expect(lettersFor(['Name', 'Title', 'Tags', 'Note'], [], had)).toEqual(['a', 't', 'g', 'n'])
  })

  it('has one for whatever has no letter of its own', () => {
    whole(lettersFor(['标题', '备注', '5', '', 'Note']))
  })

  it('goes on with two letters where there are more fields than letters, and none is the beginning of another', () => {
    const names = Array.from({ length: 60 }, (_, i) => `${['Sound', 'Start', 'Size', 'Side', 'Text', 'Timer'][i % 6]} ${i}`)
    const taken = ['j', 'k', 'q', 'e', 'i', 'f', 'g']
    const marks = lettersFor(names, taken)
    whole(marks)
    expect(marks.some((m) => taken.includes(m[0]))).toBe(false)
    expect(marks.filter((m) => m.length === 1).length).toBeGreaterThan(12)
    expect(lettersFor(names, taken)).toEqual(marks)
    // What comes later finds one that begins none of those there are.
    const more = lettersFor([...names, 'New one', 'Another'], taken, new Map(names.map((n, i) => [n, marks[i]])))
    whole(more)
    expect(more.slice(0, 60)).toEqual(marks)
  })

  it('has room for something new where every letter but one is given', () => {
    const names = Array.from({ length: 19 }, (_, i) => `Field ${i}`)
    const first = lettersFor(names, ['j', 'k', 'q', 'e', 'i'])
    whole(first)
    whole(lettersFor([...names, 'One', 'Two', 'Three', 'Four'], ['j', 'k', 'q', 'e', 'i'], new Map(names.map((n, i) => [n, first[i]]))))
  })
})

describe('letters for all there is on the screen', () => {
  it('are two, by how each begins', () => {
    const rows = ['Essay draft', 'Water the plants', 'Water bill', 'Call the bank', 'Book a table', 'Oil change', 'Pay rent', 'Read chapter four', 'Laundry', 'Send slides', 'Groceries', 'Tidy desk', 'Update notes']
    const marks = pairsFor(rows, ['j', 'k'])
    whole(marks)
    expect(marks.slice(0, 4)).toEqual(['ed', 'wt', 'wb', 'ct'])
    expect(marks.every((m) => m.length === 2)).toBe(true)
  })

  it('stay apart for a few hundred things of the same name', () => {
    whole(pairsFor(Array.from({ length: 300 }, () => 'Delete'), ['j', 'k', 'n', 'm', 'p']))
  })

  it('are one each on a small card', () => {
    expect(pairsFor(['Send', 'Cancel', 'Refresh'])).toEqual(['s', 'c', 'r'])
  })
})

it('writes a capital as a key with Shift', () => {
  expect([markSaid('t'), markSaid('A'), markSaid('wb')]).toEqual(['T', '⇧A', 'WB'])
})

describe('every card and form over the deck', () => {
  it('has its fields reached by a letter, but for those that say why not', () => {
    /** Heard key by key there, or nothing in it but one button; F has all of them at any time. */
    const WHY: Record<string, string> = {
      'Deck.tsx': 'the deck itself: its lists have keys, its forms letters of their own',
      'Keymap.tsx': 'j and k, Enter and a search',
      'Help.tsx': 'its parts have digits, and it is read',
      'WhatsNew.tsx': 'Enter or Esc, and nothing to fill in',
      'DueBox.tsx': 'one box that is typed in, and the days as buttons',
      'ClerkAsk.tsx': 'one box, which has the cursor',
      'SoundSearch.tsx': 'a part of Settings, which has letters as a whole',
    }
    const deck = join(__dirname, '../deck')
    const cards = readdirSync(deck).filter((f) => f.endsWith('.tsx')).filter((f) => /role="dialog"|<form\b/.test(readFileSync(join(deck, f), 'utf8')))
    expect(cards.length).toBeGreaterThan(10)
    const bare = cards.filter((f) => !/lettered\(/.test(readFileSync(join(deck, f), 'utf8')))
    expect(bare.filter((f) => !(f in WHY))).toEqual([])
  })
})

describe('every page of the deck', () => {
  it('wears letters on its controls, and the market keeps Buy and idea close buttons off dealt letters', () => {
    const deck = join(__dirname, '../deck')
    const deckSrc = readFileSync(join(deck, 'Deck.tsx'), 'utf8')
    const tabs = [...new Set([...deckSrc.matchAll(/import\s+\{\s*\w+\s*\}\s+from\s+'\.\/(\w+Tab)'/g)].map((m) => `${m[1]}.tsx`))]
    const pages = [...new Set([...tabs, 'Market.tsx', 'LedgerView.tsx', 'RecordBack.tsx', 'EntryHistory.tsx', 'Supersets.tsx'])]
    expect(pages.length).toBeGreaterThanOrEqual(11)
    const bare = pages.filter((f) => !/lettered\(/.test(readFileSync(join(deck, f), 'utf8')))
    expect(bare).toEqual([])
    const leisure = readFileSync(join(deck, 'LeisureTab.tsx'), 'utf8')
    expect(leisure).toMatch(/className=\{`leisure-wrap[\s\S]*?lettered\(/)
    expect(leisure).toMatch(/point\(/)
    const market = readFileSync(join(deck, 'Market.tsx'), 'utf8')
    expect(market).toMatch(/point\(/)
    expect(market).toMatch(/data-no-letters[\s\S]{0,120}className=\{`buy\b/)
    expect(market).toMatch(/className="market-chip-x"\s+data-no-letters/)
  })
})
