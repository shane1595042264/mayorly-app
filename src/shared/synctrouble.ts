import { hourCycle } from '../core/index'
import type { SyncStatus } from './sync-client'

// What stands between this computer and the account, in words (pure): for the mark in the deck's head, which is there
// only while something is wrong, for Settings, Account, and for the one line the pet says once it has been a day. A
// failure that the next try makes good is nobody's business, and neither is a laptop without a network.

export interface SyncTrouble {
  kind: 'ended' | 'newer' | 'refused' | 'failing'
  /** Since when, where that is known. */
  since: number | null
  title: string
  text: string
  /** Trying again is something a person can ask for; for the others it is to sign in or to update. */
  again: boolean
}

/** A moment as it stands in these words: Mon 3:12 PM, and with its date once that is a week ago. */
export const momentSaid = (at: number, now: number): string =>
  new Intl.DateTimeFormat(undefined, { ...(now - at < 6 * 86_400_000 ? { weekday: 'short' } : { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() }).format(at)

/** What a request came to, as somebody would say it. What the loop says itself is a whole sentence already. */
export function saidOf(message: string | undefined): string {
  if (!message) return 'The server does not answer.'
  if (/[.!?]$/.test(message)) return message
  const status = /\b([45]\d\d)$/.exec(message)?.[1]
  return status ? `The server answered with an error (${status}).` : 'The server does not answer.'
}

/** What is wrong for long enough to be told, the one thing a person has to do something about first; null while all is well. `when`: how a moment is said here. */
export function syncTrouble(s: SyncStatus, when: (at: number) => string): SyncTrouble | null {
  if (s.endedAt) return { kind: 'ended', since: s.endedAt, title: 'Signed out', text: s.message ?? 'Sign in again to keep your devices in step.', again: false }
  if (s.phase === 'off') return null
  if (s.newer) return { kind: 'newer', since: null, title: 'Update Mayorly to go on syncing', text: 'Your account has data of a newer Mayorly than this one. What you do here stays on this computer until it is updated.', again: false }
  if (s.refusedSince) return { kind: 'refused', since: s.refusedSince, title: 'Your account does not take what is here', text: `${saidOf(s.message)} Since ${when(s.refusedSince)}.`, again: true }
  if (s.failingSince) return { kind: 'failing', since: s.failingSince, title: 'Nothing gets through to your account', text: `${saidOf(s.message)} Since ${when(s.failingSince)}. What you do here is kept, and goes there as soon as it can.`, again: true }
  return null
}

const DAY = 86_400_000
/** What the pet says of it, once, and what it is remembered by: at once that the session ended, and of the rest once it has been a day. */
export function petOfSync(s: SyncStatus, now: number): { key: string; text: string } | null {
  if (s.endedAt && s.message) return { key: `ended:${s.endedAt}`, text: s.message }
  if (s.refusedSince && now - s.refusedSince > DAY && s.message) return { key: `refused:${s.refusedSince}`, text: s.message }
  if (s.failingSince && now - s.failingSince > DAY) return { key: `failing:${s.failingSince}`, text: `Nothing has reached your account for a day. ${saidOf(s.message)} What you do here is kept` }
  return null
}

/** From this share of what the server takes it is said what can be done about it. */
export const FULL_FROM = 0.7

/** How full the account is, once there is something to say of it; null before. */
export function fullWords(s: SyncStatus): string | null {
  if (!s.bytes || !s.limit || s.bytes / s.limit < FULL_FROM) return null
  const part = Math.floor((s.bytes / s.limit) * 100)
  return part >= 100
    ? 'That is more than an account holds, so what changes here stays on this computer. Empty the trash, and take off outside calendars you do not need. Export, under Your data, keeps all of it in a file first.'
    : `That is ${part} percent of what an account holds. Once it is full nothing more is sent. Emptying the trash and taking off outside calendars you do not need makes room. Export, under Your data, keeps all of it in a file first.`
}
