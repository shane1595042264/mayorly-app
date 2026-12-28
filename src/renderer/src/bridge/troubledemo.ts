import type { Bridge } from '../../../shared/bridge'
import type { HelperView } from '../../../shared/helpers'
import { SIGNED_OUT, type SyncStatus } from '../../../shared/sync-client'
import { NOT_LOOKED, type UpdateView } from '../../../shared/updateview'

// What the app says of itself when something is wrong, for ?demo to show: ?demo&trouble=failing (or refused, newer, full,
// ended), with parts that stopped, and ?demo&update=ready (or newest, failed, portable). Without either all is well.

const HOUR = 3_600_000
const MB = 1024 * 1024

export function demoTrouble(params: URLSearchParams) {
  const now = Date.now()
  const trouble = params.get('trouble')
  const said: Record<string, SyncStatus> = {
    failing: { phase: 'error', at: now - 5 * HOUR, revision: 40, message: 'fetch failed', failingSince: now - 5 * HOUR },
    refused: { phase: 'error', at: now - 26 * HOUR, revision: 40, bytes: 33 * MB, limit: 32 * MB, refusedSince: now - 26 * HOUR, message: 'This account is 33 MB and the server takes 32 MB, so what changes here stays on this device. On a computer, empty the trash and take off outside calendars you do not need, or tell us with Feedback.' },
    newer: { phase: 'error', at: now - HOUR, revision: 40, newer: true, message: "This account's data comes from a newer Mayorly. Update to keep syncing." },
    full: { phase: 'idle', at: now, revision: 40, bytes: 24 * MB, limit: 32 * MB },
    ended: { phase: 'off', at: null, revision: 0, endedAt: now - HOUR, message: SIGNED_OUT },
  }
  const sync = (trouble && said[trouble]) || null
  const looked: UpdateView = { ...NOT_LOOKED, at: now - 12 * 60_000, went: 'newest' }
  let view: UpdateView = {
    ready: { ...looked, went: 'ready' as const, version: '0.1.999' },
    failed: { ...looked, went: 'failed' as const, why: 'this computer is offline' },
    portable: { ...NOT_LOOKED, off: 'portable' as const },
  }[params.get('update') ?? ''] ?? looked
  const viewSubs = new Set<(v: UpdateView) => void>()
  const updates: NonNullable<Bridge['updates']> = {
    get: async () => view,
    onView: (fn) => (viewSubs.add(fn), () => void viewSubs.delete(fn)),
    async check() {
      if (view.went !== 'ready') {
        const was = view
        viewSubs.forEach((f) => f((view = { ...was, looking: true })))
        await new Promise((r) => setTimeout(r, 900))
        viewSubs.forEach((f) => f((view = { ...was, looking: false, at: Date.now() })))
      }
      return view
    },
    install: () => {},
  }
  let parts: HelperView[] = trouble === 'failing' ? [
    { id: 'apps', state: 'over', since: now - 3 * HOUR, why: 'fell over 6 times' },
    { id: 'mute', state: 'over', since: now - 20 * 60_000, why: null },
    { id: 'keys', state: 'runs', since: now - 9 * HOUR, why: null },
  ] : []
  const partSubs = new Set<(all: HelperView[]) => void>()
  const helpers: NonNullable<Bridge['helpers']> = {
    get: async () => parts,
    onView: (fn) => (partSubs.add(fn), () => void partSubs.delete(fn)),
    again(id) {
      parts = parts.map((h) => (h.id === id ? { ...h, state: 'runs', since: Date.now() } : h))
      partSubs.forEach((f) => f(parts))
    },
  }
  return { sync, updates, helpers }
}
