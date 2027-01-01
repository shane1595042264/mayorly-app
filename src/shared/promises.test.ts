import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// docs/promises.md: what people can count on, each with the checks that hold it. A check that was renamed or thrown away would
// leave its promise held by nothing, and nobody would know before it broke.

/** Promises that no check holds yet. It may only fall: close one, and lower it. */
const UNHELD = 28

interface Promised { ticket: string; says: string; held: string[]; open: string[] }
const list: Promised[] = readFileSync('docs/promises.md', 'utf8')
  .split(/^### /m)
  .slice(1)
  .map((part) => {
    const [ticket, ...rest] = part.split('\n')
    const lines = (kind: string) => rest.filter((l) => l.startsWith(`- ${kind}: `)).map((l) => l.slice(kind.length + 4))
    return { ticket, says: rest.find((l) => l && !l.startsWith('- ')) ?? '', held: lines('held'), open: lines('open') }
  })

describe('what has to go on working', () => {
  it('is said for each in a sentence, with what holds it or what would', () => {
    expect(list.length).toBeGreaterThan(160)
    expect(new Set(list.map((p) => p.ticket)).size).toBe(list.length)
    expect(list.filter((p) => !/^(MAYOR-\d+|Everyday: .+)$/.test(p.ticket) || p.says.length < 20 || !(p.held.length + p.open.length)).map((p) => p.ticket)).toEqual([])
  })

  it('is held by checks that are there', () => {
    const files = new Map<string, string | null>()
    const text = (file: string) => {
      if (!files.has(file)) files.set(file, existsSync(file) ? readFileSync(file, 'utf8').replaceAll("\\'", "'").replaceAll('\\"', '"') : null)
      return files.get(file)!
    }
    const gone = list.flatMap((p) => p.held.filter((h) => {
      const [file, ...name] = h.split(' > ')
      const has = text(file)
      return has === null || !has.includes(name.join(' > '))
    }).map((h) => `${p.ticket}: ${h}`))
    expect(gone).toEqual([])
  })

  it('has no more of those that nothing holds than it had', () => {
    expect(list.filter((p) => !p.held.length).length).toBe(UNHELD)
  })
})
