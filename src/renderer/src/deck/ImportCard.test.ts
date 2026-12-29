import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { emptyState, type Ledger, type MayorlyState } from '@core/index'
import { read, type ImportFile } from '../../../shared/import'
import { ImportCard, ImportFiles } from './ImportCard'

// What the card says, drawn without a page. Its keys need one, so they are not in here.

vi.mock('react-dom', () => ({ createPortal: (x: ReactNode) => x }))
vi.mock('../bridge', () => ({ bridge: {} }))
vi.mock('../store', () => ({ dispatch: () => {}, useAi: () => ({}) }))
vi.stubGlobal('document', { body: null })

const HERE = { today: '2026-12-28', tz: 'America/Chicago' }
function state(...names: string[]): MayorlyState {
  const s = emptyState()
  s.settings.calendar.tz = HERE.tz
  s.ledgers = names.map((name, i): Ledger => ({ id: `l${i}`, name, code: `L${i}`, criterion: '', glyph: 'folder', handWritten: true, createdAt: 0 }))
  return s
}
const none = () => {}
const words = (html: string) => html.replace(/<option[^>]*>/g, ' | ').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
const files = (s: MayorlyState, ...f: ImportFile[]) => words(renderToStaticMarkup(createElement(ImportFiles, { s, files: f, onImport: none, onCancel: none })))

it('says what the file was, where each project goes, and what is left out', () => {
  const s = state('Home')
  s.entries = [{ id: 'x', title: 'Dishes', ledgerId: 'l0', estimateMin: null, order: 0, createdAt: 0, doneAt: null, tomatoes: 0 }]
  const text = '# Home\n- [ ] Dishes\n- [ ] Dust\n- [x] Bins\n\n# Garden\n- [ ] Ferns @due(some day)\n- [ ] Roses\n'
  const said = files(s, { name: 'list.md', text })
  expect(said).toContain('Markdown, 5 tasks in 2 headings')
  expect(said).toContain('list.md: 3 to bring in, 2 left out.')
  expect(said).toMatch(/Garden 2 \| Home \| A new ledger \| The tray \| Leave them out Ferns, Roses/)
  expect(said).toMatch(/Home 1 \| Home \| A new ledger \| The tray \| Leave them out Dust/)
  expect(said).toContain('Also the one you have already')
  expect(said).toContain('Also the one that is done')
  expect(said).toContain('1 thing that could not be read')
  expect(said).toMatch(/Cancel Import 3$/)
})

it('says that the shelf is full, and has no new ledger to choose then', () => {
  const said = files(state(...Array.from({ length: 9 }, (_, i) => `Ledger ${i}`)), { name: '', text: 'Garden:\n- Ferns\n- Roses' })
  expect(said).toContain('The shelf is full.')
  expect(said).not.toContain('A new ledger')
  expect(said).toContain('Pasted')
})

it('has the columns of a table to choose from, open where nothing was found in it', () => {
  expect(files(state(), { name: 'x.csv', text: 'Task,Due\nDishes,2026-12-30\n' })).toContain('Columns')
  expect(files(state(), { name: 'x.csv', text: 'Task,Due\nDishes,2026-12-30\n' })).not.toContain('Task: Dishes')
})

it('knows Mayorly\u2019s own data, and says so of what it cannot read', () => {
  const own = read(JSON.stringify(emptyState()), 'mayorly.json', HERE)
  const card = words(renderToStaticMarkup(createElement(ImportCard, { s: state(), read: own, from: 'mayorly.json', onImport: none, onCancel: none, onMayorly: none })))
  expect(card).toMatch(/Mayorly, its own data .* Cancel Replace Merge$/)
  expect(files(state(), { name: 'list.xlsx', text: 'PK' })).toContain('This is a spreadsheet. Save it as CSV first, then choose that.')
})
