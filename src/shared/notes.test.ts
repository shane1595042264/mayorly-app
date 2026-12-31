import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COMPUTERS, EVERYONE, markOf, marksOf, NEWS_MOST, newest, newsFor, parseSections, PHONE_PAGE, unread } from './notes'

const MD = `# Notes

How this file is written.

## 0.12 Sound off <!-- phones: Quiet nights --> <!-- web: Quiet tabs -->

- The Mac's menu has a new item. <!-- mac -->
- The timer rings softer at night. <!-- all -->
- Settings, Timer has the hours. <!-- iphone, android: Settings has the hours. --> <!-- web: Look at the clock. -->
- <!-- phones: The lock screen shows them too. --> <!-- web: Two tabs. -->

## Only for a Mac <!-- mac -->

- One. <!-- mac -->
- Two. <!-- mac -->

## Older

- Three. <!-- all -->
`
const sections = parseSections(MD)
const phone = newsFor(sections, ['iphone'])

describe('what changed', () => {
  it('drops the version at the start of the title and shows only this computer’s news', () => {
    expect(newsFor(sections, ['mac'])[0]).toEqual({ title: 'Sound off', lines: ["The Mac\'s menu has a new item.", 'The timer rings softer at night.', 'Settings, Timer has the hours.'] })
    expect(newsFor(sections, ['windows']).map((n) => n.title)).toEqual(['Sound off', 'Older'])
    expect(parseSections('# Nothing yet')).toEqual([])
    expect(newsFor(parseSections('## 2 of 3 done\r\n- A line.'), ['linux'])[0].title).toBe('2 of 3 done')
  })

  it('gives each page its own words and leaves out whole sections that have none', () => {
    expect(phone).toEqual([
      { title: 'Quiet nights', lines: ['The timer rings softer at night.', 'Settings has the hours.', 'The lock screen shows them too.'] },
      { title: 'Older', lines: ['Three.'] },
    ])
    expect(newsFor(sections, ['android'])).toEqual(phone)
    expect(newsFor(sections, ['web'])[0]).toEqual({ title: 'Quiet tabs', lines: ['The timer rings softer at night.', 'Look at the clock.', 'Two tabs.'] })
  })

  it('unites plain marks, overrides them in either order and keeps colons in the wording', () => {
    const input = parseSections(`## A <!-- mac --> <!-- iphone: B -->
- Default.
- Shared. <!-- mac --> <!-- windows, web -->
- Say. <!-- mac: Look: here. --><!-- computers --> <!-- iphone: Tap. -->
- Small. <!-- phones --> <!-- duo: Unfold. -->
- <!-- web: Browser. --><!-- linux: Penguin. -->`)
    expect(newsFor(input, ['mac'])).toEqual([{ title: 'A', lines: ['Default.', 'Shared.', 'Look: here.'] }])
    expect(newsFor(input, ['linux'])).toEqual([{ title: '', lines: ['Default.', 'Say.', 'Penguin.'] }])
    expect(newsFor(input, ['windows'])[0].lines).toEqual(['Default.', 'Shared.', 'Say.'])
    expect(newsFor(input, ['web'])[0].lines).toEqual(['Shared.', 'Browser.'])
    expect(newsFor(input, ['iphone'])).toEqual([{ title: 'B', lines: ['Tap.', 'Small.'] }])
    expect(newsFor(input, ['iphone', 'duo'])).toEqual([{ title: 'B', lines: ['Tap.', 'Unfold.'] }])
  })

  it.each(EVERYONE)('keeps other devices’ words off %s', (me) => {
    const input = parseSections(['## Only here', ...EVERYONE.map((name) => `- ${name} <!-- ${name} -->`), '- Shared <!-- all -->'].join('\n'))
    const expected = me === 'duo' ? ['iphone', 'duo'] : [me]
    expect(newsFor(input, [me])[0].lines).toEqual([...expected, 'Shared'])
  })

  it('checks names even in old sections, headings and second comments', () => {
    for (const bad of ['## Heading <!-- windos -->', '- Line <!-- all --> <!-- vision, tv: Test -->', '- <!-- phone -->']) {
      expect(() => parseSections(MD + '\n' + bad)).toThrow(/Unknown news audience/)
    }
    expect(() => parseSections(MD + '\n- Broken <!-- mac --> text')).toThrow()
  })

  it('counts to eight after filtering, leaving out words for other bundles', () => {
    const input = parseSections(Array.from({ length: 20 }, (_, i) => `## S${i}\n- L${i} <!-- ${i % 2 ? 'watch' : 'mac'} -->`).join('\n'))
    expect(newest(input, PHONE_PAGE).map((n) => n.title.text)).toEqual(Array.from({ length: NEWS_MOST }, (_, i) => `S${i * 2 + 1}`))
    expect(newest(input, COMPUTERS).map((n) => n.title.text)).toEqual(Array.from({ length: NEWS_MOST }, (_, i) => `S${i * 2}`))
    expect(JSON.stringify(newest(sections, COMPUTERS))).not.toContain('Quiet nights')
    expect(JSON.stringify(newest(sections, PHONE_PAGE))).not.toContain('Settings, Timer')
    expect(newsFor(newest(sections, PHONE_PAGE), ['iphone'])).toEqual(phone)
  })

  it('keeps the old text hash and shows a line only once across skipped builds', () => {
    expect(markOf('It fills.')).toBe('okqq3c')
    expect(unread(phone, null)).toEqual([phone[0]])
    expect(unread(phone, marksOf(phone))).toEqual([])
    const later = [{ title: 'Newest', lines: ['A.'] }, { title: 'New', lines: ['B.', 'A.', 'C.'] }, { ...phone[0], lines: [...phone[0].lines, 'And one more.'] }, phone[1]]
    expect(unread(later, marksOf(phone))).toEqual([later[0], { title: 'New', lines: ['B.', 'C.'] }, { title: 'Quiet nights', lines: ['And one more.'] }])
  })

  it('checks every title, line and wording in NOTES.md, with news for both kinds of bundle', () => {
    const md = readFileSync('NOTES.md', 'utf8')
    const all = parseSections(md)
    expect(md).not.toMatch(/<!--\s*phone\b|\u2014/)
    expect(newest(all, COMPUTERS).length).toBeGreaterThan(0)
    expect(newest(all, ['iphone', 'android']).length).toBeGreaterThan(0)
    for (const line of all.flatMap((n) => [n.title, ...n.lines])) {
      for (const text of [line.text, ...Object.values(line.words)]) expect(text).not.toMatch(/<!--|-->|\u2014/)
    }
  })
})
