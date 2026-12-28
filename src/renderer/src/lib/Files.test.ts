import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { FileRef } from '@core/index'
import type { FilesHere } from '../../../shared/files'
import { filesWith } from './addFiles'
import { Files } from './Files'

const file = (n: number, name: string, type: string): FileRef => ({ id: String(n).repeat(64), name, type, size: 2048 * n, at: 0 })
const nowhere: FilesHere = { most: 0, keep: async () => { throw new Error('no') }, read: async () => { throw new Error('no') }, stands: async () => ({ of: {}, signedIn: false }), onStands: () => () => {}, retry: async () => {} }
filesWith({ here: nowhere, act: () => {}, state: () => null })
const drawn = (files: FileRef[], fixed?: boolean) => renderToStaticMarkup(createElement(Files, { task: { id: 't1', title: 'Repot the ferns', files }, fixed }))

describe('the pictures and files under a task', () => {
  it('are a square for a picture and a name for anything else, each said by name', () => {
    const html = drawn([file(1, 'fern.jpg', 'image/jpeg'), file(2, 'pot.svg', 'image/svg+xml'), file(3, 'soil.pdf', 'application/pdf')])
    expect(html.match(/class="file-square"/g)).toHaveLength(1)
    expect(html.match(/class="file-named"/g)).toHaveLength(2)
    for (const name of ['fern.jpg', 'pot.svg', 'soil.pdf']) expect(html).toMatch(new RegExp(`aria-label="[^"]*${name.replace('.', '\\.')}`))
    expect(html).toContain('Add a picture or file')
  })
  it('of a task that is over are only to be looked at, and with none there is nothing', () => {
    expect(drawn([file(1, 'fern.jpg', 'image/jpeg')], true)).not.toContain('Add a picture or file')
    expect(drawn([], true)).toBe('')
    expect(drawn([])).toContain('Add a picture or file')
  })
  it('takes no more than twenty', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...file(1, `${i}.txt`, 'text/plain'), id: String(i).padStart(64, '0') }))
    expect(drawn(many)).not.toContain('Add a picture or file')
  })
})
