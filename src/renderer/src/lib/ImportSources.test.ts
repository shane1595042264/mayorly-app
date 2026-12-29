import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ImportSources } from './ImportSources'

function card(platform: string, ids: string[]) {
  const noop = () => {}
  return renderToStaticMarkup(createElement(ImportSources, {
    device: { platform, ids }, phone: platform === 'ios', local: noop, files: noop, choose: noop, fresh: noop, open: noop,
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
