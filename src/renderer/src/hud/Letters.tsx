import { useEffect, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { Settings } from '@core/index'
import { allNow, lettersChanged, listen, onAll } from '../lib/letters'
import { markSaid } from '../lib/lettersFor'
import { countSoFar, onCount } from '../lib/count'
import '../styles/letters.css'

// The letters on the page (lib/letters.ts): those of a form are on its fields by themselves, and here are the ones F puts
// on everything, over it all until one is typed; and a number as it is typed for the next step (lib/count.ts).

/** In the corner of the panel, where it covers no row. */
function CountNow({ of, n }: { of: string; n: string }) {
  const r = document.querySelector(of)?.getBoundingClientRect()
  return <div className="count-now mono num" role="status" style={r && { right: innerWidth - r.right + 14, bottom: innerHeight - r.bottom + 14 }}>{n}</div>
}

/** What of the settings the marks go by. */
export const lettersBy = (s: Settings): string => JSON.stringify([s.tips.letters, s.keymap])

/** `on`: a panel is up that they are for. `of`: the panel, where it does not say itself that it is in front. `by`: what Settings has them go by. */
export function Letters({ on, of, by }: { on: boolean; of: string; by: string }) {
  useEffect(() => (on ? listen(() => document.querySelector<HTMLElement>(of)) : undefined), [on, of])
  useEffect(lettersChanged, [by])
  const all = useSyncExternalStore(onAll, allNow)
  const count = useSyncExternalStore(onCount, countSoFar)
  return createPortal(
    <>
      {all && (
        <div className="letters-all" aria-hidden="true">
          {all.tags.map((t, i) => (
            <kbd key={i} className={`letter ${t.own ? 'is-own' : ''} ${!t.mark.startsWith(all.typed) || (all.typed && t.own) ? 'is-out' : ''}`} style={{ left: Math.max(2, t.x - 5), top: Math.max(2, t.y - 7) }}>
              {!t.own && all.typed ? <><i>{markSaid(all.typed)}</i>{markSaid(t.mark.slice(all.typed.length))}</> : markSaid(t.mark)}
            </kbd>
          ))}
        </div>
      )}
      {on && count && <CountNow of={of} n={count} />}
    </>,
    document.body,
  )
}
