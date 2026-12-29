import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { suggestions } from '../../../shared/import/apps'
import { ImportSources, Waiting } from './ImportSources'

function card(platform: string, ids: string[]) {
  const noop = () => {}
  return renderToStaticMarkup(createElement(ImportSources, {
    device: { platform, ids }, phone: platform === 'ios', sign: noop, local: noop, files: noop, choose: noop, fresh: noop, open: noop,
    connection: { enabled: async () => [], claim: async () => null, start: noop },
  }))
}

it('makes local reading the first choice, with other detected apps first in search', () => {
  const mac = card('darwin', ['things', 'reminders', 'todoist'])
  expect(mac).toContain('You have Things and Reminders on this Mac.')
  expect(mac).toContain('Import from Things and Reminders')
  expect(mac.match(/checked=""/g)).toHaveLength(2)
  expect(mac).toContain('Todoist · On this Mac')
  expect(card('ios', ['reminders'])).toContain('Import from Reminders')
  const web = card('web', [])
  expect(web).not.toContain('checkbox')
  for (const word of ['Start fresh', 'Find an app', 'Todoist', 'Choose files', 'Paste a list']) expect(web).toContain(word)
})

it('shows only common choices before All apps and puts the fallback last', () => {
  const mac = card('darwin', ['ticktick', 'reminders'])
  expect(mac).toContain('TickTick · On this Mac')
  expect(mac).not.toContain('Import from TickTick and Reminders')
  expect(mac).not.toContain('Trello')
  expect(mac.indexOf('All apps')).toBeGreaterThan(mac.indexOf('Notion'))
  expect(mac.indexOf('Or bring a file or a list')).toBeLessThan(mac.indexOf('Choose files'))
  expect(card('ios', ['reminders'])).not.toContain('Start fresh')
})

it('searches beyond the short list and finds installed apps too', () => {
  const device = { platform: 'win32', ids: ['ticktick'] }
  expect(suggestions(device, '', false).map((a) => a.id)).toEqual(['todoist', 'microsoft', 'google', 'anydo', 'notion'])
  expect(suggestions(device, ' tick ', false)[0].id).toBe('ticktick')
  expect(suggestions(device, 'TREL', false)[0].id).toBe('trello')
  expect(suggestions(device, '', true)).toHaveLength(20)
  expect(suggestions({ platform: 'ios', ids: [] }, '', false)).toHaveLength(8)
})

it('shows a readable status and a keyboard cancel button while waiting', () => {
  const html = renderToStaticMarkup(createElement(Waiting, { cancel: () => {} }))
  expect(html).toContain('role="status">Waiting for sign-in in your browser')
  expect(html).toContain('>Cancel</button>')
})
