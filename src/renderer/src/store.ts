import { useEffect, useMemo, useReducer, useState, useSyncExternalStore } from 'react'
import { nextSecond, sayLike, type Action, type HudEvent, type MayorlyState } from '@core/index'
import type { Account, AiPublic, SyncStatus, VoiceLight } from '../../shared/bridge'
import { waysOf, type SystemSays } from '../../shared/clock'
import type { EyeRing } from '../../shared/eyes'
import { bridge } from './bridge'

let state: MayorlyState | null = null
const subs = new Set<() => void>()
/** What the system says of a clock and a week, where there is a shell to ask it. */
let system: SystemSays | null = null
const set = (s: MayorlyState) => {
  state = s
  // Before anything of it is drawn: how a time is said here (shared/clock.ts).
  sayLike(waysOf(system, s.settings))
  subs.forEach((f) => f())
}
void Promise.all([bridge.getState(), bridge.system?.says()]).then(([s, says]) => {
  system = says ?? null
  set(s)
})
bridge.onState(set)
bridge.system?.onSays((says) => {
  system = says
  // Another object, or no page would look again.
  if (state) set({ ...state })
})

const eventSubs = new Set<(e: HudEvent[]) => void>()
bridge.onEvents((e) => eventSubs.forEach((f) => f(e)))

export function useMayorly(): MayorlyState | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => state,
  )
}

export const dispatch = (a: Action) =>
  bridge.dispatch(a).catch((e: unknown) => {
    bridge.log('error', `dispatch ${a.type}: ${e instanceof Error ? e.message : String(e)}`)
  })

/** Latest snapshot, for event handlers that must not close over a stale render. */
export const current = () => state

export function useHudEvents(fn: (e: HudEvent[]) => void) {
  useEffect(() => {
    eventSubs.add(fn)
    return () => void eventSubs.delete(fn)
  }, [fn])
}

// The account and the sync status, pushed by the shell.
let account: Account | null = null
let sync: SyncStatus = { phase: 'off', at: null, revision: 0 }
const accountSubs = new Set<() => void>()
void bridge.getAccount().then((a) => { account = a; accountSubs.forEach((f) => f()) })
bridge.onAccount((a) => { account = a; accountSubs.forEach((f) => f()) })
bridge.onSync((s) => { sync = s; accountSubs.forEach((f) => f()) })
const subAccount = (f: () => void) => {
  accountSubs.add(f)
  return () => void accountSubs.delete(f)
}
export const useAccount = () => useSyncExternalStore(subAccount, () => account)

// The AI clerk's public state: keys by hint, models, usage. Pushed after every change.
let ai: AiPublic = { keys: [], preferredProvider: null, providers: { gemini: 'Google Gemini', openai: 'OpenAI', anthropic: 'Anthropic Claude', xai: 'xAI Grok' }, usage: { days: 30, calls: 0, heard: 0, asked: 0, costMicroUsd: 0 }, sync: { phase: 'off', at: null, message: null } }
const aiSubs = new Set<() => void>()
void bridge.ai.get().then((a) => { ai = a; aiSubs.forEach((f) => f()) })
bridge.onAi((a) => { ai = a; aiSubs.forEach((f) => f()) })
export const useAi = () => useSyncExternalStore((f) => { aiSubs.add(f); return () => void aiSubs.delete(f) }, () => ai)
/** True when an AI of the person's own reads what is captured, by a plan or a key, so capture can say the clerk will file it. */
export const aiOn = () => aiReads(ai)
export const aiReads = (a: AiPublic) => !a.locked && (a.reads?.kind === 'plan' || a.reads?.kind === 'house' || a.keys.some((k) => k.status === 'ok'))
export const useSyncStatus = () => useSyncExternalStore(subAccount, () => sync)

/** What the pet and Immersive show of voice; null before the shell has said, and where there is no voice. */
export function useVoiceLight(): VoiceLight | null {
  const [light, setLight] = useState<VoiceLight | null>(null)
  useEffect(() => {
    void bridge.voice?.getLight().then(setLight)
    return bridge.voice?.onLight(setLight)
  }, [])
  return light
}

/** How rested the eyes are, for their stat over the tomato; null where there is no eye break. */
export function useEyeRing(): EyeRing | null {
  const [ring, setRing] = useState<EyeRing | null>(null)
  useEffect(() => {
    void bridge.eyes?.ring().then(setRing)
    return bridge.eyes?.onRing(setRing)
  }, [])
  return ring
}

/** While nothing on it moves, the pet still looks this often: idle, it counts the day's tomatoes. */
const STILL_MS = 10_000

/** The time for the desk's clock: again when that shows another second, and hardly ever while it stands. The pet is up all day. */
export function useSecond(s: MayorlyState): number {
  const [look, again] = useReducer((n: number) => n + 1, 0)
  const now = useMemo(() => Date.now(), [s, look])
  useEffect(() => {
    // A little after it, or a timer that is early would find the same second and look again at once.
    const id = setTimeout(again, (nextSecond(s, Date.now()) ?? STILL_MS) + 4)
    return () => clearTimeout(id)
  }, [s, look])
  return now
}

/** Wall clock, re-rendering at `ms` intervals aligned to the second. */
export function useNow(ms = 250): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}
