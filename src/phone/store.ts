import { useEffect, useState, useSyncExternalStore } from 'react'
import { isDeviceOnly, type Action, type MayorlyState } from '@core/index'
import type { PhoneEngine } from './engine'
import { afterAct, beginAct } from './feel'

// The screens read the engine's state and send it what the person does. Nothing a screen
// keeps for itself matters after a restart: picks in progress, an open sheet, a draft.

let engine: PhoneEngine | null = null

export function setEngine(e: PhoneEngine) {
  engine = e
}

export const currentEngine = (): PhoneEngine => engine!

export function useMayorly(): MayorlyState {
  return useSyncExternalStore((f) => engine!.on(f), () => engine!.state)
}

/** A person did this, here: the phone runs the desk from now on, unless it is about this phone's own settings alone. */
export function act(action: Action) {
  actAll([action])
}

/** Acts that are one thing to the person, such as a pasted list: one sound and one tap in the hand. */
export function actAll(actions: Action[]) {
  if (!engine || actions.length === 0) return
  const before = engine.state
  beginAct()
  actions.forEach((action, i) => {
    if (isDeviceOnly(action, engine!.state)) engine!.dispatch(action)
    else engine!.act(action, i < actions.length - 1)
  })
  afterAct(before, engine.state, actions[0].type)
}

export function current(): MayorlyState {
  return engine!.state
}

export function deviceId(): string {
  return engine?.deviceId ?? ''
}

/** The clock for anything on screen that counts: every second, or slower. */
export function useNow(every = 1000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(id)
  }, [every])
  return now
}
