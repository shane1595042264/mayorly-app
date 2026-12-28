import { describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: { checkPermissions: async () => ({ display: 'denied' }) } }))
vi.mock('./platform', () => ({ native: false }))

import { saysSo } from './allowed'

describe('that nothing will ring', () => {
  it('is said on the Desk in one sitting, and not in the next', () => {
    expect(saysSo('no', null, 'a')).toBe(true)
    expect(saysSo('no', 'a', 'a')).toBe(true)
    expect(saysSo('no', 'a', 'b')).toBe(false)
  })
  it('is not said once it was put away, on an idle desk, or where iOS never refused', () => {
    expect(saysSo('no', 'away', 'a')).toBe(false)
    expect(saysSo('no', null, null)).toBe(false)
    for (const is of ['yes', 'unasked', 'unknown'] as const) expect(saysSo(is, null, 'a')).toBe(false)
  })
})
