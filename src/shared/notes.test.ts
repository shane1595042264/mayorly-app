import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { marksOf, NEWS_MOST, parseNews, parseNotes, unread } from './notes'

const MD = `# Notes

How this file is written.

## Sound off <!-- phone: Quiet nights -->

- The Mac's menu has a new item.
- The timer rings softer at night. <!-- phone -->
- Settings, Timer has the hours. <!-- phone: Settings has the hours. -->
- <!-- phone: The lock screen shows them too. -->

## Only for a Mac

- One.
- Two.

## Older

- Three. <!-- phone -->
`

describe('what changed', () => {
  it('a computer is shown the top section, without the notes for a phone', () => {
    expect(parseNotes(MD)).toEqual({ title: 'Sound off', lines: ["The Mac's menu has a new item.", 'The timer rings softer at night.', 'Settings, Timer has the hours.'] })
    expect(parseNotes('# Nothing yet')).toBeNull()
    // The version a section came with stands beside it on the card already.
    expect(parseNotes('## 0.12 Two sizes <!-- phone -->\n- A line.')).toEqual({ title: 'Two sizes', lines: ['A line.'] })
    expect(parseNotes('## 2 of 3 done\n- A line.')?.title).toBe('2 of 3 done')
  })

  it('a phone is given the lines marked for it, in its own words, and no section that has none', () => {
    expect(parseNews(MD)).toEqual([
      { title: 'Quiet nights', lines: ['The timer rings softer at night.', 'Settings has the hours.', 'The lock screen shows them too.'] },
      { title: 'Older', lines: ['Three.'] },
    ])
    expect(parseNews(Array.from({ length: 20 }, (_, i) => `## S${i}\n- L${i} <!-- phone -->`).join('\n')).map((n) => n.title)).toEqual(Array.from({ length: NEWS_MOST }, (_, i) => `S${i}`))
  })

  it('what was read is not shown again, and builds that were skipped come together', () => {
    const news = parseNews(MD)
    // An app from before the card, then the same build once more.
    expect(unread(news, null)).toEqual([news[0]])
    expect(unread(news, marksOf(news))).toEqual([])
    // Two sections later, and one line more in the last that was read.
    const later = [{ title: 'Newest', lines: ['A.'] }, { title: 'New', lines: ['B.', 'C.'] }, { ...news[0], lines: [...news[0].lines, 'And one more.'] }, news[1]]
    expect(unread(later, marksOf(news))).toEqual([later[0], later[1], { title: 'Quiet nights', lines: ['And one more.'] }])
  })

  it('the notes as they are: something for both, nothing left of a mark, and no dash that is an em dash', () => {
    const md = readFileSync('NOTES.md', 'utf8')
    const [top, news] = [parseNotes(md)!, parseNews(md)]
    expect(top.lines.length).toBeGreaterThan(0)
    expect(news.length).toBeGreaterThan(0)
    for (const l of [top, ...news].flatMap((n) => [n.title, ...n.lines])) expect(l).not.toMatch(/<!--|-->|\u2014/)
  })
})
