import { useEffect, useSyncExternalStore } from 'react'
import { computersOf, viewOfAll, type AiComputer } from '../shared/aireport'
import type { UsageView } from '../shared/usage'
import { onSessionToken, sessionToken } from './account'
import { API_URL, native } from './platform'

// What is left of the AI plans, on the phone (MAYOR-137): what the account's computers read last, asked for as a screen that
// shows it is looked at, once a minute at most, and kept for the next time, also with no network.

const KEPT = 'mayorly.ais'
const EVERY_MS = 60_000

export interface Ais {
  view: UsageView
  /** Whose reading is the newest, and since when it is there. */
  from: { name: string; at: number } | null
  /** Asked at least once since the launch. */
  asked: boolean
}
const demo = !native && new URLSearchParams(location.search).has('demo')
let now: Ais = make(demo ? sample() : kept(), demo)
const subs = new Set<() => void>()
let askedAt = -Infinity

function make(all: AiComputer[], asked: boolean): Ais {
  const read = all.find((c) => c.plans.length)
  return { view: viewOfAll(all), from: read ? { name: read.name, at: read.at } : null, asked }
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
  const week = (used: number, inH: number) => ({ id: 'week', name: 'Week', used, resetsAt: at + inH * H, windowMs: 168 * H, main: true })
  return [{
    device: 'mac', name: 'MacBook Pro', at: at - 9 * 60_000, spells: [[at - 30 * H, at - 29.4 * H], [at - 5 * H, at - 4.7 * H]],
    plans: [
      { id: 'claude', is: 'ready', plan: 'Max', key: 'max', at: at - 9 * 60_000, limits: [week(61, 62), { id: '5h', name: '5 hours', used: 34, resetsAt: at + 1.7 * H, windowMs: 5 * H, main: false }] },
      { id: 'chatgpt', is: 'ready', plan: 'Pro, $100', key: 'prolite', at: at - 9 * 60_000, limits: [week(24, 77)] },
      { id: 'gemini', is: 'ready', plan: 'Pro', key: 'pro', at: at - 70 * 60_000, limits: [week(8, 9.3), { id: '5h', name: '5 hours', used: 0, resetsAt: at + 0.8 * H, windowMs: 5 * H, main: false }] },
    ],
  }]
}
