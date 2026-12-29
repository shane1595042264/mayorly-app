import { useEffect, useReducer, useRef, type ComponentType } from 'react'
import { bridge } from './bridge'

// The big parts of the HUD, each a file of its own that the pet does not wait for. They come by themselves, one after the
// other, a moment after the pet is up, so that a key opens one at once, the first time as well. Pressed before that, the
// part is fetched there and then and opens as soon as it is here, and the keys pressed meanwhile are pressed in it.

/** How long after the page the first part is fetched, and how long after one the next: the pet comes first, and never stutters for them. */
const AFTER_MS = 1200
const BETWEEN_MS = 150

const parts: (() => Promise<unknown>)[] = []

interface How {
  /** Only a browser's page has it, which is all of Mayorly in one. The app has a window for it, so it is not fetched ahead there. */
  web?: true
  /** It is there all the time and nothing opened it, so no key is meant for it. */
  still?: true
}

function part<P extends object>(load: () => Promise<ComponentType<P>>, { web, still }: How = {}): ComponentType<P> {
  let Here: ComponentType<P> | null = null
  let coming: Promise<void> | null = null
  const come = () => (coming ??= load().then((c) => void (Here = c), (e: unknown) => { coming = null; throw e }))
  if (!web || bridge.kind === 'web') parts.push(come)
  return function Part(props: P) {
    const [, again] = useReducer((n: number) => n + 1, 0)
    const failed = useRef<unknown>(null)
    const held = useRef<KeyboardEvent[]>([])
    const here = Here !== null
    useEffect(() => {
      if (here) {
        for (const e of held.current.splice(0)) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', e))
        return
      }
      let gone = false
      const hold = (e: KeyboardEvent) => {
        // Esc still closes what is on its way.
        if (still || e.key === 'Escape') return
        held.current.push(e)
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      window.addEventListener('keydown', hold, true)
      void come().catch((e: unknown) => (failed.current = e)).then(() => gone || again())
      return () => {
        gone = true
        window.removeEventListener('keydown', hold, true)
      }
    }, [here])
    // For the ErrorBoundary, which says so and offers to load the page again.
    if (failed.current) throw failed.current
    return Here && <Here {...props} />
  }
}

export const Deck = part(() => import('./deck/Deck').then((m) => m.Deck))
export const PlusMenu = part(() => import('./plus/PlusMenu').then((m) => m.PlusMenu))
export const Help = part(() => import('./deck/Help').then((m) => m.Help))
export const MoveIn = part(() => import('./deck/MoveIn').then((m) => m.MoveIn))
export const Welcome = part(() => import('./deck/Welcome').then((m) => m.Welcome))
export const WelcomeCoach = part(() => import('./deck/Welcome').then((m) => m.WelcomeCoach))
export const Immersive = part(() => import('./hud/Immersive').then((m) => m.Immersive), { web: true })
export const AnswerInPage = part(() => import('./hud/AnswerInPage').then((m) => m.AnswerInPage), { web: true, still: true })

setTimeout(async () => {
  for (const come of parts) {
    // One that did not come is asked for again as it is opened, which then says so.
    await come().catch(() => {})
    await new Promise((r) => setTimeout(r, BETWEEN_MS))
  }
}, AFTER_MS)
