import { expect, it } from 'vitest'
import { markOf, parseSections } from './notes'
import { releaseNews, updateDetail } from './updatenews'

const question = 'Update now? Mayorly restarts and comes straight back.'
const sections = parseSections(`## Next
- One. <!-- mac, windows -->
- Two. <!-- linux -->
- Pocket. <!-- phones -->
- Old.
- Already read.
## Skipped
- Three. <!-- mac -->
- One. <!-- mac -->`)
const here = [{ title: 'Last', lines: ['Old.'] }]
const seen = [markOf('Already read.')]

it('previews only new local lines across the skipped sections, above the usual question', () => {
  expect(updateDetail(sections, 'mac', here, seen)).toBe(`• One.\n• Three.\n\n${question}`)
  expect(updateDetail(sections, 'windows', here, seen)).toBe(`• One.\n\n${question}`)
  expect(updateDetail(sections, 'linux', here, seen)).toBe(`• Two.\n\n${question}`)
})

it('asks nothing for other devices or known words, but still asks without a readable file', () => {
  expect(updateDetail(sections, 'linux', here, [...seen, markOf('Two.')])).toBeNull()
  expect(updateDetail(parseSections('## New\n- Open. <!-- duo -->'), 'mac', [], null)).toBeNull()
  expect(updateDetail([], 'windows', [], null)).toBeNull()
  expect(updateDetail(null, 'windows', [], null)).toBe(question)
})

it('keeps three short lines, ends at a word and counts the rest', () => {
  const start = 'One '.repeat(33).trim()
  const more = parseSections(`## New
- ${start} something much longer.
- Two.
- Three.
- Four.
- Five.
- Nothing. <!-- web -->`)
  expect(updateDetail(more, 'mac', [], null)).toBe(`• ${start}…\n• Two.\n• Three.\nAnd 2 more.\n\n${question}`)
})

it('requires the right release, a commit and well formed sections with known audiences', () => {
  const file = { version: '1.2.3', commit: 'abc', sections }
  expect(releaseNews(file, '1.2.3')).toEqual(sections)
  expect(releaseNews(file, '1.2.4')).toBeNull()
  for (const bad of [null, {}, { ...file, commit: '' }, { ...file, sections: null }, { ...file, sections: [null] }]) {
    expect(releaseNews(bad, '1.2.3')).toBeNull()
  }
  for (const bad of [null, { to: null }, { to: ['other'] }, { text: 5 }, { words: { mac: 5 } }, { words: { tv: 'hi' } }]) {
    const line = bad && { ...sections[0].lines[0], ...bad }
    expect(releaseNews({ ...file, sections: [{ ...sections[0], lines: [line] }] }, '1.2.3')).toBeNull()
  }
})
