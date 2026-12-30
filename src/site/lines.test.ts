import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { partsOf } from '../core/lineparts'
import { APPS } from '../shared/import/apps'
import { ledgers, lines, reading } from './lines'
import { print, sample, sheet } from './print'

const html = print(readFileSync(new URL('./index.html', import.meta.url), 'utf8'))

it('prints every reading on the sheet with exactly the words from partsOf', () => {
  const rows = sheet().split('\n')
  expect(rows).toHaveLength(6)
  expect(html).toContain(sheet())
  lines.forEach((line, i) => {
    const parts = partsOf(line, ledgers, Date.UTC(2026, 11, 28, 10), 'UTC')
    expect(rows[i]).toContain(`<td>${line}</td>`)
    expect([...rows[i].matchAll(/<span class="part">(.*?)<\/span>/g)].map((m) => m[1].replace(/<[^>]+>/g, '')))
      .toEqual(parts.map((p) => p.label))
  })
})

it('keeps task titles and ledger codes together, leaving an unnamed ledger in the tray', () => {
  expect(sample('home: ' + lines[0])).toMatchObject({ code: 'HOM', title: 'book the dentist' })
  expect(sample(lines[2])).toMatchObject({ code: 'TRAY', title: 'call the garage' })
  expect(sample(lines[4])).toMatchObject({ code: 'WRK', title: 'write up the notes from the meeting' })
  expect(reading('study: Read chapter seven', 0, 'UTC')).toMatchObject({ code: 'STU', title: 'Read chapter seven' })
})

it('has all the imports, the forty items, the calendar and the questions before any script runs', () => {
  expect([...html.matchAll(/<li class="wood"><span>(.*?)<\/span>/g)].map((m) => m[1])).toEqual(APPS.map((a) => a.name))
  const inventory = html.split('class="inventory paper"')[1].split('</section>')[0]
  expect([...inventory.matchAll(/<ul>([\s\S]*?)<\/ul>/g)].map((m) => m[1].split('<li>').length - 1)).toEqual([32, 6, 2])
  expect(html.split('class="answers"')[1].split('</section>')[0].match(/<p>/g)).toHaveLength(9)
  expect(html.replace(/<[^>]+>/g, '')).toContain('Outline the essay')
  expect(html).toContain(': tomorrow, 9 AM')
  expect(html).not.toMatch(/<script[^>]*src="https?:|<style| style=|<details/)
})
