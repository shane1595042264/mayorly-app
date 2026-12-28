import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { choreLine, DEFAULT_HOTKEYS, emptyState, parseSuperset, readLine, reduce, type Ctx } from '../core/index'
import { KEYS } from '../renderer/src/lib/keymap'
import { OFFERS, startLedgers } from './welcome'

// README.md is what somebody reads before there is an app to try, and nobody tries it against the app again: its keys
// said six tabs where there were seven, and its links cleared tasks long after no link could.

const md = readFileSync('README.md', 'utf8')
const NOW = Date.UTC(2026, 11, 28, 15)
let n = 0
const ctx: Ctx = { now: NOW, newId: () => `id${++n}`, random: () => 0.5, device: 'test' }
const state = startLedgers(emptyState(), OFFERS.map((o) => o.name), [], () => 'house').reduce((s, a) => reduce(s, a, ctx).state, emptyState())
const read = (line: string) => {
  expect(md, line).toContain(line)
  const r = readLine(line, state.ledgers, NOW, 'UTC', 540)
  return { ...r, ledger: state.ledgers.find((l) => l.id === r.ledgerId)?.name ?? null }
}

describe('the README', () => {
  it('names files there are', () => {
    const files = [...md.matchAll(/\]\((?!https?:)([^)]+)\)/g)].map((m) => m[1])
    expect(files.length).toBeGreaterThan(8)
    for (const f of files) expect(existsSync(f), f).toBe(true)
  })
  it('has the shortcuts as they are bound at first', () => {
    const table = [...md.matchAll(/^\| \*\*(Alt\+[^*]+)\*\* \|/gm)].map((m) => m[1])
    expect(table.length).toBeGreaterThan(12)
    for (const k of table) expect(Object.values(DEFAULT_HOTKEYS), k).toContain(k)
    // Every one of a single letter is in it.
    for (const k of Object.values(DEFAULT_HOTKEYS)) if (/^Alt\+[A-Z]$/.test(k)) expect(table, k).toContain(k)
    const key = (id: string) => KEYS.find((d) => d.id === id)!.keys
    expect(md).toContain(`\`${key('deck.tab')[0]}\` to \`${key('deck.tab')[1]}\``)
    expect(['list.go', 'list.clear', 'list.delete', 'list.rename', 'list.due', 'list.often', 'list.later', 'list.mark', 'list.restore', 'list.new', 'list.blitz', 'list.sort'].map((id) => key(id)[0])).toEqual(['Enter', 'c', 'x', 'r', 'd', 'D', 'z', 'v', 'u', 'n', 'b', 's'])
  })
  it('gives examples that are read as it says', () => {
    expect(read('home: book the dentist ~15 by friday')).toMatchObject({ ledger: 'Home', estimateMin: 15, title: 'book the dentist', due: expect.any(Number) })
    expect(read('send the hours every friday at 5pm').repeat).toBeTruthy()
    expect(read('remind me at 3 to call the garage')).toMatchObject({ title: 'call the garage', remindAt: expect.any(Number) })
    expect(read('home: fix the kitchen tap ~30')).toMatchObject({ ledger: 'Home', estimateMin: 30 })
    expect(read('outline the essay #study ~1h')).toMatchObject({ ledger: 'Study', estimateMin: 60, title: 'outline the essay' })
    expect(read('book the dentist by friday 5pm')).toMatchObject({ ledger: null, title: 'book the dentist', due: expect.any(Number) })
    expect(read('couch: the next episode')).toMatchObject({ leisure: true, title: 'the next episode' })
    const chore = read('chore: water the ferns every saturday')
    expect(chore.chore).toBeTruthy()
    expect(choreLine(chore.title, '2026-12-28').when?.repeat).toBeTruthy()
    const order = /\/ss (.+?) {2,}/.exec(md)![1]
    expect(parseSuperset(order, state.ledgers, ctx.newId).ok).toBe(true)
  })
  it('has no dash nobody types', () => {
    expect(md).not.toMatch(/[\u2013\u2014]/)
  })
})
