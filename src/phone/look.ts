import { SystemBars, SystemBarsStyle } from '@capacitor/core'
import { android } from './android'
import { useSyncExternalStore } from 'react'
import { StatusBar, Style } from '@capacitor/status-bar'
import { native } from './platform'

// Dark, light, or as the device has it: this phone's or browser's own, like the size of its words (textsize.ts). Dark
// is how Mayorly is drawn and stays so until somebody says otherwise. The colours are in phone.css and light.css.

const KEY = 'mayorly.look'
export type Look = 'dark' | 'light' | 'system'
export const LOOKS: [Look, string][] = [['dark', 'Dark'], ['light', 'Light'], ['system', 'As the device']]
/** The ground of each, for what is round the page: the browser's own bar, and what shows before the page does. */
const GROUND = { dark: '#0e0d0c', light: '#f3efe7' } as const

let look: Look | null = null
const listeners = new Set<() => void>()
const bright = () => window.matchMedia?.('(prefers-color-scheme: light)')

export function lookNow(): Look {
  if (look === null) {
    try {
      const kept = localStorage.getItem(KEY)
      look = kept === 'light' || kept === 'system' ? kept : 'dark'
    } catch { look = 'dark' }
  }
  return look
}

/** Before the first thing is drawn, at every change, and as the device itself turns at dusk. */
export function applyLook() {
  const now = lookNow()
  const as = now === 'system' ? (bright()?.matches ? 'light' : 'dark') : now
  document.documentElement.dataset.look = as
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', as)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', GROUND[as])
  if (android) void SystemBars.setStyle({ style: as === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {})
  else if (native) void StatusBar.setStyle({ style: as === 'light' ? Style.Light : Style.Dark }).catch(() => {})
}

export function setLook(to: Look) {
  look = to
  try { localStorage.setItem(KEY, to) } catch { /* it holds until the app is closed */ }
  applyLook()
  listeners.forEach((fn) => fn())
}

export function keepLook() {
  applyLook()
  bright()?.addEventListener('change', () => lookNow() === 'system' && applyLook())
}

export const useLook = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => void listeners.delete(fn) }, lookNow)
