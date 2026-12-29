import { agoLabel } from './ago'

// Whether this Mayorly is the newest, for About this Mayorly in Settings and for whoever asks for a look (pure): when it
// last looked, how that went, and why it could not where it could not. The updaters are main/updates.ts and macupdate.ts.

/** Where anybody can fetch the newest one by hand. */
export const DOWNLOAD_PAGE = 'https://github.com/shane1595042264/mayorly-app/releases/latest'

/** Why a copy never updates itself: the portable exe, a run from the code, the App Store's, one with no address to ask, one that stands where it may not be changed. */
export type NoUpdates = 'unpacked' | 'portable' | 'code' | 'store' | 'feed' | 'place'

export interface UpdateView {
  off: NoUpdates | null
  /** When it last looked, whatever came of it; null before the first look. */
  at: number | null
  looking: boolean
  /** `held`: one that did not go in twice, and is left alone until the next start. */
  went: 'newest' | 'coming' | 'ready' | 'failed' | 'held' | null
  /** Which one is coming, ready, held, or could not be fetched. */
  version: string | null
  /** Why it could not, in words that go behind a colon. */
  why: string | null
}

export const NOT_LOOKED: UpdateView = { off: null, at: null, looking: false, went: null, version: null, why: null }

/** What an updater throws, in words. It is written for its makers: a stack, headers and all. */
export function whyNoUpdate(message: string): string {
  const m = message.slice(0, 300)
  if (/INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|NETWORK_CHANGED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH/.test(m)) return 'this computer is offline'
  if (/TIMED_OUT|ETIMEDOUT|CONNECTION_|ECONNRESET|ECONNREFUSED|EPIPE|socket hang up/.test(m)) return 'GitHub, which has the releases, did not answer'
  if (/ENOSPC|no space left/i.test(m)) return 'the disk is full'
  if (/read-only volume|EROFS/i.test(m)) return 'Mayorly runs from where it cannot be changed. Move it to Applications'
  if (/EACCES|EPERM|permission/i.test(m)) return 'the system does not let Mayorly write its files'
  if (/sha512|checksum|signature|does not match|in the zip|could not unpack/i.test(m)) return 'what came down was not whole'
  // At its beginning alone: behind it come the address and what the server said, with numbers of their own.
  const status = /^(?:\w+: |download )?([45]\d\d)\b/.exec(m)?.[1]
  if (status === '404' || /cannot find .*\.yml/i.test(m)) return 'the newest release is still being put together'
  if (status === '403' || status === '429') return 'GitHub had too many questions from this network'
  if (status) return `GitHub answered ${status}`
  return m.split('\n')[0].replace(/[.\s]+$/, '').slice(0, 120) || 'nobody knows why'
}

const OFF: Record<NoUpdates, string> = {
  unpacked: 'This unpacked copy does not update itself.',
  portable: 'This is the portable copy, which does not update itself. The next one is on the download page.',
  code: 'This copy runs from the code and does not update itself.',
  store: 'The App Store updates this copy.',
  feed: 'This copy has no address to ask for a newer one. The newest is on the download page.',
  place: 'Mayorly runs from a disk image, or from a folder it may not change, so it cannot update itself. In Applications it does.',
}

/** How it stands, in a sentence. `now`: with when it last looked behind it. */
export function updateWords(v: UpdateView, now?: number): string {
  if (v.off) return OFF[v.off]
  const line =
    v.went === 'ready' ? `Version ${v.version} is here, and goes in as Mayorly restarts.`
    : v.looking ? 'Looking for a newer one.'
    : v.went === 'coming' ? `Version ${v.version} is on its way.`
    : v.went === 'held' ? `Version ${v.version} did not install. The download page has it to put in by hand.`
    : v.went === 'failed' ? `${v.version ? `Version ${v.version} is out, but could not be fetched` : 'Could not look for a newer one'}: ${v.why}.`
    : v.went === 'newest' ? 'This is the newest version.'
    : 'It looks for a newer one half a minute after it starts, and every half hour.'
  return now !== undefined && v.at && !v.looking ? `${line} Looked ${agoLabel(v.at, now)}.` : line
}

/** Whether the download page belongs beside it: where nothing comes by itself, or did not. */
export const wantsPage = (v: UpdateView): boolean => (v.off ? v.off !== 'store' && v.off !== 'code' : v.went === 'held' || v.went === 'failed')
