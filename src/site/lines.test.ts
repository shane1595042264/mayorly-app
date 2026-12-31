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
  expect(html).not.toMatch(/<script[^>]*src="https?:|<style| style=/)
})

it('puts the download before the capture box, lists every file in Custom download and footer, and states the current price', () => {
  const h1 = html.indexOf('<h1')
  const heroDl = html.indexOf('id="download"')
  const custom = html.indexOf('id="custom-download"')
  const capture = html.indexOf('id="capture"')
  expect(h1).toBeGreaterThan(-1)
  expect(h1).toBeLessThan(heroDl)
  expect(heroDl).toBeLessThan(custom)
  expect(custom).toBeLessThan(capture)
  expect(html).toContain('id="header-download" class="button" href="#downloads">Download</a>')
  expect(html).toContain('<a class="header-open" href="/app/">Open Mayorly</a>')
  expect(html).toContain('id="intel-link" href="/download/mac-intel" hidden data-dynamic>Mac with Intel</a>')
  const panel = html.split('class="custom-panel"')[1].split('</details>')[0]
  const footer = html.split('<footer id="downloads">')[1].split('</footer>')[0]
  for (const file of ['mac', 'mac-intel', 'windows', 'windows-portable', 'linux', 'linux-deb', 'linux-arm', 'linux-arm-deb', 'extension']) {
    expect(panel, `custom panel ${file}`).toContain(`/download/${file}`)
    expect(footer, `footer ${file}`).toContain(`/download/${file}`)
  }
  expect(footer).toContain('In the browser: <a href="/app/">Open Mayorly</a>')
  for (const id of ['icon-mac', 'icon-windows', 'icon-linux', 'icon-download']) {
    expect(html, id).toContain(`<template id="${id}"><svg`)
  }
  expect(html).toContain('The list, the timer, the calendar, sync and everything else without an AI in it are free, with no end to it. The parts with an AI in them are Premium, $5 a month, and you can end it any day.')
  expect(html).not.toMatch(/not sold yet|Nothing today|about five dollars/i)
})
