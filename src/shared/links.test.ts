import { describe, expect, it } from 'vitest'
import { linkName, linksIn, onlyLink, openable, piecesOf, titleShown } from './links'

const links = (text: string) => piecesOf(text).flatMap((p) => (p.t === 'link' ? [p.href] : []))

describe('addresses in words', () => {
  it('end where the address does, and the words round them stay as they were', () => {
    const text = 'See https://example.com/a?b=1#c, then (http://example.org/x_(y)). Write mailto:dana@example.com!'
    expect(links(text)).toEqual(['https://example.com/a?b=1#c', 'http://example.org/x_(y)', 'mailto:dana@example.com'])
    expect(piecesOf(text).map((p) => p.text).join('')).toBe(text)
  })
  it('are found beside Chinese, with no space between', () => {
    expect(links('看https://example.com/a，然后洗碗')).toEqual(['https://example.com/a'])
  })
  it('are none in a word, a price or a name', () => {
    for (const text of ['xhttps://example.com', 'call the dentist at 5:30', 'http://', 'mailto:', 'mailto:nobody', 'example.com', '']) expect(links(text)).toEqual([])
  })
  it('give the words back whole when there is none', () => {
    expect(piecesOf('water the ferns')).toEqual([{ t: 'text', text: 'water the ferns' }])
    expect(piecesOf('')).toEqual([{ t: 'text', text: '' }])
  })
  it('are each there once, over a title, notes and steps', () => {
    expect(linksIn('https://example.com', 'a https://example.org and https://example.com', null, undefined)).toEqual(['https://example.com', 'https://example.org'])
  })
})

describe('what may be opened', () => {
  it('is a page, a mail and Mayorly', () => {
    for (const x of ['https://example.com/', 'http://localhost:3000/x', 'mailto:dana@example.com?subject=ferns', 'mayorly://open?task=t1', 'HTTPS://EXAMPLE.COM/']) expect(openable(x)).not.toBeNull()
  })
  it('is never a script, a file, another program or half an address', () => {
    for (const x of ['javascript:alert(1)', 'JavaScript://example.com/%0aalert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'vbscript:x', 'ms-settings:x', 'smb://host/x', 'https://', 'https://exa mple.com', 'mailto:', '']) expect(openable(x)).toBeNull()
    expect(links('javascript:alert(1) file:///etc/hosts ssh://host')).toEqual([])
  })
})

describe('an address as it is shown', () => {
  it('is its site and its page', () => {
    expect(linkName('https://www.example.com/garden/ferns/?utm_source=x')).toBe('example.com/garden/ferns')
    expect(linkName('https://example.com')).toBe('example.com')
    expect(linkName('https://example.com/watch?v=abc')).toBe('example.com/watch?v=abc')
    expect(linkName('https://zh.example.org/wiki/%E8%95%A8')).toBe('zh.example.org/wiki/蕨')
    expect(linkName('mailto:dana@example.com?subject=x')).toBe('dana@example.com')
    expect(linkName('mayorly://open?task=t1')).toBe('Mayorly: open a task')
    expect(['mayorly://task/t1', 'mayorly://open?tab=calendar', 'mayorly://add?title=Water+the+ferns', 'mayorly://pause'].map((x) => linkName(x))).toEqual(['Mayorly: open a task', 'Mayorly: open calendar', 'Mayorly: add Water the ferns', 'Mayorly: pause'])
  })
  it('shows whose page it really is, whatever was put in front or into it', () => {
    expect(linkName('https://bank.example@evil.example/x')).toBe('evil.example/x')
    expect(linkName('https://example.com/%E2%80%AEfdp.exe')).toBe('example.com/%E2%80%AEfdp.exe')
  })
  it('is cut in the middle', () => {
    const name = linkName('https://example.com/a/very/long/way/down/to/the/page/about/ferns', 30)
    expect([name.length <= 30, name.startsWith('example.com/'), name.endsWith('bout/ferns')]).toEqual([true, true, true])
  })
  it('stands for a title that is nothing else, and only then', () => {
    expect(titleShown('  https://www.example.com/ferns ')).toBe('example.com/ferns')
    expect(titleShown('Read https://www.example.com/ferns')).toBe('Read https://www.example.com/ferns')
    expect([onlyLink('https://example.com'), onlyLink('https://example.com and more'), onlyLink('ferns')]).toEqual(['https://example.com', null, null])
  })
})
