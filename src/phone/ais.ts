import { useEffect, useSyncExternalStore } from 'react'
import { computersOf, viewOfAll, type AiComputer, type AiJob, type Away } from '../shared/aireport'
import { sortSessions, type AiSession } from '../shared/team'
import type { UsageView } from '../shared/usage'
import { onSessionToken, sessionToken } from './account'
import { API_URL, native } from './platform'

// What is left of the AI plans, on the phone (MAYOR-137): what the account's computers read last, asked for as a screen that
// shows it is looked at, once a minute at most, and kept for the next time, also with no network.

const KEPT = 'mayorly.ais'
const EVERY_MS = 60_000
/** They read every half an hour at the least while they are on. */
const QUIET_MS = 45 * 60_000
const quiet = (c: AiComputer) => Date.now() - c.at > QUIET_MS

export interface Ais {
  view: UsageView
  /** Whose reading is the newest, and since when it is there. */
  from: { name: string; at: number } | null
  /** What they were handed, and the sessions they have, of all the computers. */
  jobs: AiJob[]
  sessions: AiSession[]
  /** Those of the team that are given no work, by the computer that said something last. */
  off: Away[]
  /** Asked at least once since the launch. */
  asked: boolean
  /** Some computer handed something over. */
  said: boolean
}
const demo = !native && new URLSearchParams(location.search).has('demo')
let now: Ais = make(demo ? sample() : kept(), demo)
const subs = new Set<() => void>()
let askedAt = -Infinity

function make(all: AiComputer[], asked: boolean): Ais {
  const read = all.find((c) => c.plans.length)
  return {
    view: viewOfAll(all), from: read ? { name: read.name, at: read.at } : null, asked, said: all.length > 0,
    // A computer says it again at every reading; what ran on one that went quiet since is not said to run now.
    jobs: all.flatMap((c) => c.jobs.map((j): AiJob => (j.state === 'runs' && quiet(c) ? { ...j, state: 'stopped' } : j))).sort((x, y) => y.at - x.at).slice(0, 10),
    sessions: sortSessions(all.flatMap((c) => c.sessions.map((x) => ({ ...x, running: x.running && !quiet(c) })))).slice(0, 20),
    off: read?.off ?? [],
  }
}
function set(is: Ais) {
  now = is
  subs.forEach((f) => f())
}
function kept(): AiComputer[] {
  try {
    return computersOf(JSON.parse(localStorage.getItem(KEPT) ?? 'null'))
  } catch {
    return []
  }
}

export async function readAis(anew = false): Promise<void> {
  const token = sessionToken()
  if (demo || !API_URL || !token || (!anew && Date.now() - askedAt < EVERY_MS)) return
  askedAt = Date.now()
  try {
    const res = await fetch(`${API_URL}/ais`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
    if (!res.ok || sessionToken() !== token) return
    const answer: unknown = await res.json()
    localStorage.setItem(KEPT, JSON.stringify(answer))
    set(make(computersOf(answer), true))
  } catch {
    // What was read before stays, with when that was.
  }
}

let had: string | null | undefined
/** Another account's figures never show in this one's. */
onSessionToken((token, renewed) => {
  if (demo || renewed || had === undefined) return void (had = token)
  if (token === had) return
  if (had !== null) {
    localStorage.removeItem(KEPT)
    set(make([], false))
  }
  had = token
  askedAt = -Infinity
  void readAis()
})

/** Some computer of theirs handed over what it read, whatever that was. */
export const computersSaid = (): boolean => now.said
/** A computer of theirs has an AI signed in that files what is written here: Claude or ChatGPT, as far as it was heard of. */
export const computerHasOne = (): boolean => now.view.plans.some((p) => (p.id === 'claude' || p.id === 'chatgpt') && p.is === 'ready')
export const onAis = (fn: () => void): (() => void) => (subs.add(fn), () => void subs.delete(fn))

export function useAis(): Ais {
  useEffect(() => {
    void readAis()
    const again = () => void (document.visibilityState === 'visible' && readAis())
    const timer = setInterval(again, EVERY_MS)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [])
  return useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => now)
}

function sample(): AiComputer[] {
  const at = Date.now()
  const H = 3_600_000
  const away = new URLSearchParams(location.search).get('ai') === 'away'
  const week = (used: number, inH: number) => ({ id: 'week', name: 'Week', used, resetsAt: at + inH * H, windowMs: 168 * H, main: true })
  return [{
    device: 'mac', name: 'MacBook Pro', at: at - 9 * 60_000, off: away ? [{ id: 'chatgpt', until: at + 21 * H }] : [], spells: [[at - 30 * H, at - 29.4 * H], [at - 5 * H, at - 4.7 * H]],
    jobs: [
      { id: 'w4', title: 'Build the planting calendar page', by: 'chatgpt', state: 'runs', at: at - 0.1 * H, endedAt: null, says: 'writes calendar.tsx, frost-dates.ts' },
      { id: 'w3', title: 'Collect frost dates for twelve cities', by: 'gemini', state: 'done', at: at - 0.25 * H, endedAt: at - 0.15 * H, says: 'Last and first frost for twelve cities, each with the page it comes from.' },
    ],
    sessions: [
      { id: 'local_1', by: 'claude', title: 'Garden site', folder: 'garden-site', at: at - 0.05 * H, pinned: true, running: true },
      { id: 'local_2', by: 'claude', title: 'Trip planner', folder: 'trips', at: at - 26 * H, pinned: true, running: false },
      { id: 't2', by: 'chatgpt', title: 'Tidy up the photo folder', folder: 'photos', at: at - 5 * H, pinned: false, running: false },
    ],
    plans: [
      { id: 'claude', is: 'ready', plan: 'Max', key: 'max', at: at - 9 * 60_000, limits: [week(61, 62), { id: '5h', name: '5 hours', used: 34, resetsAt: at + 1.7 * H, windowMs: 5 * H, main: false }] },
      { id: 'chatgpt', is: 'ready', plan: 'Pro, $100', key: 'prolite', at: at - 9 * 60_000, limits: [week(away ? 67 : 24, 77)] },
      { id: 'gemini', is: 'ready', plan: 'Pro', key: 'pro', at: at - 70 * 60_000, limits: [week(8, 9.3), { id: '5h', name: '5 hours', used: 46, resetsAt: at + 1.4 * H, windowMs: 5 * H, main: false }, { ...week(0, 163), id: 'app-week', name: 'Week, Gemini app', main: false }, { id: 'app-5h', name: '5 hours, Gemini app', used: 0, resetsAt: at + 4 * H, windowMs: 5 * H, main: false }] },
    ],
  }]
}
