import { useEffect, useRef, type ReactNode } from 'react'
import type { HotkeyAction, MayorlyState, Settings } from '@core/index'
import { withKeys } from '../../../shared/words'
import { bridge } from '../bridge'
import { keyLabel, keysFor, setKeymapOpen } from '../lib/keymap'
import { hotkeyLabel } from '../lib/keys'

// What the welcome and Help have in common: a card over the deck that has the keyboard to itself, the keys as they are
// bound now, and a page of the web opened from it.

/** Bindings the keymap has no line of yet go by these. */
const UNLISTED: Record<string, string[]> = { 'deck.help': ['i', 'F1'] }
export const keysOf = (id: string, settings: Settings): string[] => {
  const keys = keysFor(id, settings)
  return keys.length ? keys : (UNLISTED[id] ?? [])
}

/** How a key reads now: a shortcut by its action ('capture'), a key of the deck by its id ('list.clear'). null: nothing is on it. */
export function keyNow(id: string, settings: Settings): string | null {
  if (id in settings.hotkeys) {
    const accel = settings.hotkeys[id as HotkeyAction]
    return accel ? hotkeyLabel(accel) : null
  }
  const [first] = keysOf(id, settings)
  return first ? keyLabel(first) : null
}

export const KeyCap = ({ children, wide = false }: { children: ReactNode; wide?: boolean }) => <kbd className={`wel-key ${wide ? 'is-wide' : ''}`}>{children}</kbd>

/** A line out of words.ts with its keys put in. One that has none says so, and where to give it one is the Keymap. */
export function Line({ text, s }: { text: string; s: MayorlyState }) {
  return <>{withKeys(text).map((x, i) => (typeof x === 'string' ? x : <KeyCap key={i}>{keyNow(x.key, s.settings) ?? 'no key set'}</KeyCap>))}</>
}

/** The same as plain text, to search in. */
export const lineText = (text: string, s: MayorlyState): string => withKeys(text).map((x) => (typeof x === 'string' ? x : keyNow(x.key, s.settings) ?? '')).join('')

/** A page of the web, in the browser: the overlay is no place for one, and opens none. */
export function openLink(url: string) {
  if (bridge.answers) bridge.answers.open(url)
  else if (bridge.kind === 'web') window.open(url, '_blank', 'noopener')
}

const REACHED = 'button:not(:disabled), a[href], input:not(:disabled), textarea, select, [tabindex="0"]'

/**
 * The card's hold on the keyboard while it is up: every other key handler stands down, Tab goes round inside it, and
 * `onKey` hears the rest first. A press with Option, Control or Cmd is a shortcut and goes on to whoever has it.
 */
export function useCardKeys(onKey: (e: KeyboardEvent, inField: boolean) => void) {
  const card = useRef<HTMLElement>(null)
  const act = useRef(onKey)
  act.current = onKey
  useEffect(() => {
    const before = document.activeElement
    setKeymapOpen(true)
    card.current?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const inField = !!(e.target as HTMLElement | null)?.closest?.('input, textarea')
      // A box on the card hears its own keys; nobody behind the card hears any.
      if (!inField || e.key === 'Escape' || e.key === 'Tab') e.stopPropagation()
      if (e.key === 'Tab') {
        const all = [...(card.current?.querySelectorAll<HTMLElement>(REACHED) ?? [])].filter((x) => x.offsetParent !== null)
        if (!all.length) return
        const i = all.indexOf(document.activeElement as HTMLElement)
        const next = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : (i + 1) % all.length
        e.preventDefault()
        all[next].focus()
        return
      }
      act.current(e, inField)
    }
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      setKeymapOpen(false)
      // Back where it was, unless something that came up meanwhile has it: the box for a first line takes it as this goes.
      const now = document.activeElement
      if ((!now || now === document.body) && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
    }
  }, [])
  return card
}

/** A button got to with Tab keeps its own Enter and Space; one that was clicked lets go of them (`letGo`). */
export const onControl = (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && !!(e.target as HTMLElement | null)?.closest?.('button, a[href]')
export const letGo = (e: React.MouseEvent<HTMLElement>) => {
  if (e.detail > 0) e.currentTarget.blur()
}
