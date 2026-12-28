import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { emptyState, type Entry, type MayorlyState } from '@core/index'
import { elsewhere } from '../capture/Find'
import { EntryHistory } from './EntryHistory'
import { RecordBack } from './RecordBack'
import { RecordChart } from './RecordChart'
import { RecordTab } from './RecordTab'

const NOW = Date.parse('2026-10-09T15:00:00Z')
vi.mock('../lib/art', async (real) => ({ ...(await real<typeof import('../lib/art')>()), art: () => undefined }))
// The page's own way to the shell, which a test has none of, and a clock that stands.
vi.mock('../bridge', () => ({ bridge: { run: () => {}, undo: () => {} } }))
vi.mock('../store', () => ({ current: () => null, dispatch: () => {}, useNow: () => Date.parse('2026-10-09T15:00:00Z') }))
vi.spyOn(Date, 'now').mockReturnValue(NOW)

const MIN = 60_000, DAY = 86_400_000
const entry = (id: string, title: string, more: Partial<Entry> = {}): Entry => ({ id, title, ledgerId: 'legal', estimateMin: null, order: 0, createdAt: NOW - 3 * DAY, doneAt: null, tomatoes: 0, ...more })
function state(): MayorlyState {
  const s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  s.ledgers = [{ id: 'legal', name: 'Legal', code: 'LGL', criterion: '', glyph: 'book', handWritten: true, createdAt: 0 }, { id: 'home', name: 'Home', code: 'HOM', criterion: '', glyph: 'house', handWritten: true, createdAt: 0 }]
  s.sittings = [{ id: 's', startedAt: 0, endedAt: NOW, tomatoMs: 25 * MIN, focusMs: 0, tomatoes: 0, tokens: 0, ledgerTomatoes: {} }]
  s.leisure = [{ id: 'show', title: 'A show', createdAt: 0, archivedAt: null, cues: [] }]
  s.entries = [
    entry('ferns', 'Water the ferns', { ledgerId: 'home', doneAt: NOW - 50 * MIN }), entry('lease', 'Read the lease', { doneAt: NOW - DAY, notes: 'The orchid clause is on page 4' }),
    entry('drill', 'Return the drill', { due: NOW - 2 * DAY }), entry('gutters', 'Clean the gutters', { createdAt: NOW - 60 * DAY }), entry('pack', 'Pack for the weekend', { due: NOW + 2 * DAY }),
  ]
  s.trash = [{ ...entry('pot', 'Orchid pot'), deletedAt: NOW - DAY }]
  const seg = (id: string, entryId: string | null, start: number, min: number, ledgerId: string | null, leisureId?: string) => ({ id, sittingId: 's', kind: leisureId ? 'leisure' as const : 'focus' as const, ledgerId, entryId, ...(leisureId ? { leisureId } : {}), start, end: start + min * MIN })
  s.segments = [seg('g1', 'lease', NOW - DAY - 80 * MIN, 80, 'legal'), seg('g2', null, NOW - DAY, 30, null, 'show'), seg('g3', 'ferns', NOW - 90 * MIN, 40, 'home')]
  return s
}
const text = (page: string) => page.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

describe('the Record tab', () => {
  it('opens on today, with the week behind it, the ledgers, and what was cleared last on any day', () => {
    const page = text(renderToStaticMarkup(createElement(RecordTab, { s: state() })))
    for (const has of ['|Today|', '|40m|Focus today|', '|Still planned today|', '|1|Entries cleared|', '|Last 7 days|', '|HOM|Home|40m|1|0|0|', '|Water the ferns|', '|Read the lease|']) expect(page).toContain(has)
    expect(page).not.toMatch(/streak|less than|behind/i)
  })

  it('draws a week with every number in a table for whoever has it read to them, the couch apart from the ledgers', () => {
    const s = state()
    const from = Date.parse('2026-10-04T05:00:00Z')
    const page = renderToStaticMarkup(createElement(RecordChart, { s, x: { span: 'week', from, to: from + 7 * DAY }, now: NOW, sel: null, into: () => {}, pick: () => {} }))
    const table = text(page.slice(page.indexOf('<table')))
    expect(table).toContain('|Day|Focus|Legal|Home|On the couch|')
    expect(table).toContain('|Thu, Oct 8|1h 20m|1h 20m|0m|30m|')
    expect(table).toContain('|Fri, Oct 9|40m|0m|40m|0m|')
    // A day to come is no way in, and not in the table.
    expect(table).not.toContain('Sat')
    expect(page.match(/<button/g)).toHaveLength(7)
    expect(page.match(/disabled/g)).toHaveLength(1)
  })

  it('looks back: what is late, what waits and since when, what comes up, each with its row', () => {
    const page = renderToStaticMarkup(createElement(RecordBack, { s: state(), back: () => {}, openHistory: () => {} }))
    expect([...page.matchAll(/data-row="(\w+)"/g)].map((m) => m[1])).toEqual(['drill', 'gutters', 'pack', 'ferns', 'lease'])
    expect(text(page)).toContain('written Aug 10, no time on it yet')
    expect(text(page)).toContain('|2 cleared, 2h on the desk.|')
  })
})

describe('the history, searched', () => {
  const page = (more: object) => renderToStaticMarkup(createElement(EntryHistory, { s: state(), back: () => {}, ...more }))
  it('finds words in the notes and shows them, and counts what the other side has', () => {
    const html = page({ initialQuery: 'orchid' })
    expect(html).toContain('<mark>orchid</mark>')
    expect([...html.matchAll(/data-row="(\w+)"/g)].map((m) => m[1])).toEqual(['lease'])
    expect(text(html)).toContain('|Cleared |1|Trash |1|')
  })
  it('opens on one in the trash', () => {
    expect([...page({ initialView: 'trash', initialOpen: 'pot' }).matchAll(/data-row="(\w+)"/g)].map((m) => m[1])).toEqual(['pot'])
  })
})

describe('what Find shows under the tasks', () => {
  const rows = (s: MayorlyState, q: string) => elsewhere(s, q, []).map((r) => (r.kind === 'else' ? `${r.group}: ${r.f.title}` : r.kind === 'all' ? `${r.group}: all ${r.n}` : r.kind))
  it('has each kind under a heading of its own, the likeliest kind first', () => {
    const s = state()
    s.chores = [{ id: 'mist the orchid', title: 'Mist the orchid', createdAt: 0, seq: 1, askedAt: null, doneAt: null, removedAt: null }]
    expect(rows(s, 'orchid')).toEqual(['Chores: Mist the orchid', 'Cleared: Read the lease', 'Trash: Orchid pot'])
  })
  it('shows three of many cleared ones, says so, and has a way to all of them', () => {
    const s = state()
    for (let i = 0; i < 9; i++) s.entries.push(entry(`m${i}`, `Mop the hall ${i}`, { doneAt: NOW - i * DAY }))
    expect(rows(s, 'mop')).toEqual(['Cleared, 3 of 9: Mop the hall 0', 'Cleared, 3 of 9: Mop the hall 1', 'Cleared, 3 of 9: Mop the hall 2', 'Cleared, 3 of 9: all 9'])
  })
})
