import { expect, it, vi } from 'vitest'

vi.mock('./platform', () => ({ web: false }))

import { download } from '../shared/download'
import { GETAPP_KEY, isPutAway, offered } from './getapp'

const windows = download('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')

it('offers the app on the Desk of a browser on a computer, until it is put away there', () => {
  expect(offered({ choice: windows, dismissed: false, wide: true })).toBe(true)
  expect(offered({ choice: windows, dismissed: true, wide: true })).toBe(false)
  expect(offered({ choice: windows, dismissed: false, wide: false })).toBe(false)
  expect(offered({ choice: download('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)'), dismissed: false, wide: true })).toBe(false)
})

it('knows that it was put away, and is there where a browser keeps nothing', () => {
  expect(isPutAway({ getItem: (k) => (k === GETAPP_KEY ? '1' : null) })).toBe(true)
  expect(isPutAway({ getItem: () => null })).toBe(false)
  expect(isPutAway({ getItem: () => { throw new Error('blocked') } })).toBe(false)
  expect(isPutAway(null)).toBe(false)
})
