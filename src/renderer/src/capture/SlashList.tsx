import type { MayorlyState } from '@core/index'
import { likeOf, type Slash } from './slash'

// The orders behind a slash, a line each: its name, what goes behind it, what it does. Capture and Find put it in their
// list; the arrows, Enter and Tab are the box's.

export const slashRow = (i: number) => `slash-row-${i}`

/** One of them, inside a row: the row is the list's own. */
export function SlashLine({ o, s }: { o: Slash; s: MayorlyState }) {
  const like = o.takes && likeOf(o, s.ledgers)
  return (
    <>
      <span className="slash-name">/{o.name}</span>
      <span className="find-title">{o.does}</span>
      <span className="find-meta">{like && <span className="slash-like">{o.takes!.how === 'may' ? 'or ' : ''}/{o.name} {like}</span>}</span>
    </>
  )
}

export function SlashList({ list, at, s, point, act }: { list: Slash[]; at: number; s: MayorlyState; point: (i: number) => void; act: (o: Slash) => void }) {
  return (
    <ul className="find-list" id="slash-list" role="listbox" aria-label="Orders">
      {list.map((o, i) => (
        <li key={o.name} id={slashRow(i)} role="option" aria-selected={i === at} className={`find-row slash-row ${i === at ? 'is-on' : ''}`} style={{ '--i': i } as React.CSSProperties} onPointerMove={() => point(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => act(o)}>
          <SlashLine o={o} s={s} />
        </li>
      ))}
    </ul>
  )
}
