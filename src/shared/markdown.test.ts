import { describe, expect, it } from 'vitest'
import { blocksOf, inlineOf, sentencesOf, type Block, type Inline } from './markdown'

/** A tree in one line: **b**, _i_, `c`, [words](address), blocks in angle brackets. */
const line = (of: Inline[]): string => of.map((x) => (x.t === 'br' ? '⏎' : 'text' in x ? (x.t === 'code' ? `\`${x.text}\`` : x.text) : x.t === 'link' ? `[${line(x.of)}](${x.href})` : `<${x.t}>${line(x.of)}</${x.t}>`)).join('')
const tree = (b: Block): string => (b.t === 'code' ? `<code ${b.text}>` : b.t === 'list' ? `<${b.start ?? 'ul'} ${b.items.map((x) => x.map(tree).join('')).join(' | ')}>` : b.t === 'quote' ? `<quote ${b.of.map(tree).join('')}>` : b.t === 'table' ? `<table ${b.rows.map((r) => r.map(line).join(' ; ')).join(' / ')}>` : `<${b.t} ${line(b.of)}>`)
const show = (text: string, open = false) => blocksOf(text, open).map(tree).join('')

describe('an answer in Markdown', () => {
  it('has its bold, its code and its links', () => {
    expect(line(inlineOf('About **150 million km**, or *one* `AU`.'))).toBe('About <b>150 million km</b>, or <i>one</i> `AU`.')
    expect(line(inlineOf('See [NASA](https://science.nasa.gov/sun/ "The Sun") and https://www.esa.int/a_b.'))).toBe('See [NASA](https://science.nasa.gov/sun/) and [esa.int/a_b](https://www.esa.int/a_b).')
    expect(line(inlineOf('**__init__** and snake_case_name, 2 * 3 * 4, 5*6*7'))).toBe('<b><b>init</b></b> and snake_case_name, 2 * 3 * 4, 5*6*7')
    expect(line(inlineOf('\\*not\\* bold, **bold _and_ more**'))).toBe('*not* bold, <b>bold <i>and</i> more</b>')
  })

  it('an address ends where it does', () => {
    for (const [as, x] of [
      ['See [https://a.org](https://a.org).', 'See [https://a.org](https://a.org).'], ['(at https://a.org/wiki/Sun_(star))', '(at [a.org/wiki/Sun_(star)](https://a.org/wiki/Sun_(star)))'],
      ['看https://a.org，那里。', '看[a.org](https://a.org)，那里。'], ['看https://a.org那里', '看[a.org](https://a.org)那里'], ['https://zh.a.org/wiki/太阳 是', '[zh.a.org/wiki/太阳](https://zh.a.org/wiki/太阳) 是'], ['https://a.org/?a=1&b=2, then', '[a.org/?a=1&b=2](https://a.org/?a=1&b=2), then'],
    ]) expect(line(inlineOf(as))).toBe(x)
  })

  it('never opens an address that is no page', () => {
    for (const href of ['javascript:alert(1)', 'file:///etc/passwd', 'mayorly://x', 'data:text/html,x', '/a']) expect(line(inlineOf(`[here](${href})`))).toBe('here')
    // Nor is anything in it a tag.
    expect(show('<img src=x onerror=alert(1)> **a**')).toBe('<p <img src=x onerror=alert(1)> <b>a</b>>')
  })

  it('has its paragraphs, lists, headings, code and tables', () => {
    expect(show('One.\nTwo.\n\nThree.')).toBe('<p One.⏎Two.><p Three.>')
    expect(show('Do this:\n1. Boil water.\n2. Add the egg.\n   Wait.\n\n3. Peel it.\nDone.')).toBe('<p Do this:><1 <p Boil water.> | <p Add the egg.⏎Wait.> | <p Peel it.⏎Done.>>')
    expect(show('- a\n  - b\n  - c\n- **d**: e')).toBe('<ul <p a><ul <p b> | <p c>> | <p <b>d</b>: e>>')
    expect(show('## Why\nBecause.\n---\n> So they say.\n> Twice.')).toBe('<h Why><p Because.><quote <p So they say.⏎Twice.>>')
    expect(show('Run:\n```sh\nls -la | wc\n# no heading\n```\nThen **stop**.')).toBe('<p Run:><code ls -la | wc\n# no heading><p Then <b>stop</b>.>')
    expect(show('| a | b |\n|---|:-:|\n| 1 | **2** |')).toBe('<table a ; b / 1 ; <b>2</b>>')
    expect(show('')).toBe('')
    expect(show('5. five\n6. six')).toBe('<5 <p five> | <p six>>')
  })

  it('looks right while it is still being written', () => {
    const all = 'It is **about 150 million km** away, says [NASA](https://nasa.gov/sun).'
    const seen = (of: Inline[]): string => of.map((x) => ('text' in x ? x.text : 'of' in x ? seen(x.of) : '')).join('')
    for (let i = 1; i <= all.length; i++) expect('It is about 150 million km away, says NASA.'.startsWith(blocksOf(all.slice(0, i), true).map((b) => ('of' in b ? seen(b.of as Inline[]) : '')).join(''))).toBe(true)
    expect(show('It is **about', true)).toBe('<p It is <b>about</b>>')
    expect(show('It is *', true)).toBe('<p It is >')
    expect(show('Says [NASA](https://na', true)).toBe('<p Says NASA>')
    expect(show('```js\nlet a = 1', true)).toBe('<code let a = 1>')
    expect(show('Use `git', true)).toBe('<p Use `git`>')
    // Once it is over, a mark with no other is a mark.
    expect(show('It is **about')).toBe('<p It is **about>')
  })

  it('is read out loud a sentence at a time, without what is for the eye', () => {
    expect(sentencesOf('The sun is **149.6 million km** away. Light takes 8 min. 20 sec. to get here, e.g. from noon to 12:08! [NASA](https://nasa.gov) says so.'))
      .toEqual(['The sun is 149.6 million km away.', 'Light takes 8 min.', '20 sec. to get here, e.g. from noon to 12:08!', 'NASA says so.'])
    expect(sentencesOf('Do this:\n1. Boil water.\n2. Add the egg.\n```\ncode\n```\n| a | b |\n|---|---|\n| 1 | 2 |')).toEqual(['Do this:', '1: Boil water.', '2: Add the egg.'])
    expect(sentencesOf('')).toEqual([])
    const long = sentencesOf(`${'word '.repeat(120)}end.`)
    expect(long.length).toBeGreaterThan(2)
    expect(long.every((x) => x.length <= 222)).toBe(true)
    expect(long.join(' ')).toBe(`${'word '.repeat(120)}end.`)
    expect(sentencesOf('太阳很远。大约一亿五千万公里。')).toEqual(['太阳很远。', '大约一亿五千万公里。'])
  })
})
