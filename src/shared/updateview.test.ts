import { describe, expect, it } from 'vitest'
import { NOT_LOOKED, updateWords, wantsPage, whyNoUpdate, type UpdateView } from './updateview'

const at = Date.UTC(2026, 11, 28, 15)
const v = (p: Partial<UpdateView>): UpdateView => ({ ...NOT_LOOKED, at, ...p })

describe('whether this Mayorly is the newest, in words', () => {
  it('says what came of the last look, and when that was', () => {
    expect(updateWords(v({ went: 'newest' }), at + 12 * 60_000)).toBe('This is the newest version. Looked 12 min ago.')
    expect(updateWords(v({ went: 'ready', version: '0.1.300' }))).toBe('Version 0.1.300 is here, and goes in as Mayorly restarts.')
    expect(updateWords(v({ went: 'coming', version: '0.1.300' }))).toBe('Version 0.1.300 is on its way.')
    expect(updateWords(v({ went: 'failed', why: 'this computer is offline' }), at)).toBe('Could not look for a newer one: this computer is offline. Looked just now.')
    expect(updateWords(v({ went: 'failed', version: '0.1.300', why: 'the disk is full' }))).toBe('Version 0.1.300 is out, but could not be fetched: the disk is full.')
    expect(updateWords(v({ looking: true, went: 'newest' }), at)).toBe('Looking for a newer one.')
    expect(updateWords(NOT_LOOKED, at)).toMatch(/half a minute after it starts/)
  })

  it('says of a copy that does not update itself where the next one is, and has the page beside it', () => {
    expect(updateWords(v({ off: 'portable' }), at)).toBe('This is the portable copy, which does not update itself. The next one is on the download page.')
    expect((['portable', 'feed', 'place', 'code', 'store'] as const).map((off) => wantsPage(v({ off })))).toEqual([true, true, true, false, false])
    expect([wantsPage(v({ went: 'newest' })), wantsPage(v({ went: 'held' })), wantsPage(v({ went: 'failed' }))]).toEqual([false, true, true])
  })

  it('makes a reason of what an updater throws', () => {
    expect([
      'net::ERR_INTERNET_DISCONNECTED', 'getaddrinfo ENOTFOUND github.com', 'net::ERR_CONNECTION_TIMED_OUT',
      '404 \n"method: GET url: https://github.com/x/releases.atom"\nHeaders: {"x-served": "cache-503"}', 'HttpError: 503 Service Unavailable', '429 too many',
      'sha512 checksum mismatch, expected 1, got 2', 'Cannot update while running on a read-only volume. The application is on a read-only volume.',
      'ENOSPC: no space left on device, write', 'EACCES: permission denied, rename', 'the app in the zip fails its signature check', 'Something odd.\n    at x (y.js:1:404)', '',
    ].map(whyNoUpdate)).toEqual([
      'this computer is offline', 'this computer is offline', 'GitHub, which has the releases, did not answer',
      'the newest release is still being put together', 'GitHub answered 503', 'GitHub had too many questions from this network',
      'what came down was not whole', 'Mayorly runs from where it cannot be changed. Move it to Applications',
      'the disk is full', 'the system does not let Mayorly write its files', 'what came down was not whole', 'Something odd', 'nobody knows why',
    ])
  })
})
