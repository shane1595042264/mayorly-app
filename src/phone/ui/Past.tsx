import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence } from 'motion/react'
import { ArrowCounterClockwise, ArrowLeft, Check, MagnifyingGlass, Trash, X } from '@phosphor-icons/react'
import { hourCycle, span, tomatoLabel, type MayorlyState } from '@core/index'
import { THEME_COLORS } from '../../renderer/src/lib/themes'
import { tap } from '../feel'
import { byDay, clearedOnes, daysLeft, daysLeftSaid, thrownOnes, tookOf, withWords, type Past as Gone } from '../past'
import { act, useMayorly, useNow } from '../store'
import { deleteTask, openTask, reopenTask, restoreTask } from '../taskacts'
import { CouchArt, Seg, SwipeRow, Tomato, useArm } from './parts'
import { titleShown } from '../../shared/links'

// What is over: everything cleared, day by day, with what it took, and what was deleted for as long as it can be had
// back. The filled circle opens one again, a swipe does it as well, a tap shows all of it. Every one of them has an Undo.

const at = (t: number, tz: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hourCycle: hourCycle(), ...(tz ? { timeZone: tz } : {}) }).format(t)
/** So many rows at a time: a list of years is drawn as it is scrolled to. */
const PAGE = 50

export type PastSide = 'cleared' | 'trash'

export function Past({ side, words, look, back }: { side: PastSide; words: string; look: (to: { side: PastSide; words: string }) => void; back: () => void }) {
  const s = useMayorly()
  const now = useNow(60_000)
  const { tz } = s.settings.calendar
  const [shown, setShown] = useState(PAGE)
  // Typing stays quick over years of them: the list follows the words a moment later.
  const said = useDeferredValue(words)
  const all = useMemo(() => (side === 'cleared' ? clearedOnes(s) : thrownOnes(s, now)), [side, now, s.entries, s.leisure, s.trash])
  const found = useMemo(() => withWords(s, all, said), [all, said, s.ledgers])
  useEffect(() => setShown(PAGE), [side, said])
  const days = byDay(found.slice(0, shown), now, tz)
  const counts = useMemo(() => new Map(byDay(found, now, tz).map((d) => [d.day, d.items.length])), [found, now, tz])
  return (
    <>
      <header className="top">
        <button type="button" className="btn back-btn" onClick={back}><ArrowLeft size={18} />Ledgers</button>
        <span className="spacer" />
      </header>
      <h1 className="title">History</h1>
      <Seg label="What is over" options={[['cleared', 'Cleared'], ['trash', 'Trash']]} value={side} onChange={(to) => { tap(); look({ side: to, words }) }} />
      <label className="search-field past-search">
        <MagnifyingGlass size={18} className="search-icon" aria-hidden />
        <input value={words} onChange={(e) => look({ side, words: e.target.value })} placeholder={side === 'cleared' ? 'Find cleared tasks' : 'Find in the trash'} aria-label={side === 'cleared' ? 'Find what you cleared' : 'Find in the trash'} enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        {words && <button type="button" className="search-clear" aria-label="Clear the search" onClick={() => { tap(); look({ side, words: '' }) }}><X size={14} weight="bold" /></button>}
      </label>
      {said.trim() && found.length > 0 && <p className="help" role="status">{found.length} found.</p>}
      {side === 'trash' && !said.trim() && all.length > 0 && <p className="help">What was deleted is kept for 30 days. What left the couch list stays.</p>}
      {days.map((d) => (
        <section key={d.day} aria-label={d.title}>
          <h2 className="section-title list-head">{d.title}<span className="num">{counts.get(d.day)}<span className="sr-only">{side === 'cleared' ? ' cleared' : ' deleted'}</span></span></h2>
          <div className="list">
            <AnimatePresence initial={false}>
              {d.items.map((x) => <PastRow key={x.id} s={s} x={x} side={side} now={now} />)}
            </AnimatePresence>
          </div>
        </section>
      ))}
      {found.length > shown && <More key={shown} left={found.length - shown} more={() => setShown((n) => n + PAGE)} />}
      {found.length === 0 && <p className="empty past-none">{said.trim() ? 'Nothing like that here.' : side === 'cleared' ? 'Nothing cleared yet. What you clear is kept here, by day.' : 'The trash is empty.'}</p>}
      {side === 'trash' && !said.trim() && s.trash.length > 0 && <EmptyTrash n={s.trash.length} />}
    </>
  )
}

function PastRow({ s, x, side, now }: { s: MayorlyState; x: Gone; side: PastSide; now: number }) {
  const l = s.ledgers.find((y) => y.id === x.ledgerId)
  const took = tookOf(s, x, now)
  const trash = side === 'trash'
  const back = () => (trash && x.kind === 'entry' ? restoreTask(x.id) : reopenTask(x.id))
  const where = x.kind === 'couch' ? 'Couch' : l?.name ?? 'Tray'
  const when = !trash ? at(x.at, s.settings.calendar.tz) : x.kind === 'couch' ? 'off the list' : daysLeftSaid(daysLeft(x.at, now))
  return (
    <SwipeRow
      right={{ label: trash ? 'Put back' : 'Open again', icon: <ArrowCounterClockwise size={20} weight="bold" />, act: back }}
      // What was finished on the couch is kept as it is: there is no trash for it.
      acts={trash || x.kind === 'couch' ? [] : [{ label: 'Delete', icon: <Trash size={20} />, act: () => deleteTask(x.id), tone: 'danger' }]}
      style={{ '--rest': x.kind === 'couch' ? 'var(--muted)' : THEME_COLORS[l?.theme ?? 'amber'] } as CSSProperties}
    >
      <div className={`row chore-line ${trash ? 'is-thrown' : 'is-done'}`}>
        <button type="button" className="chore-tick" aria-label={trash ? `Put ${x.title} back` : `Open ${x.title} again`} onClick={back}><i>{trash ? <ArrowCounterClockwise size={15} weight="bold" /> : <Check size={15} weight="bold" />}</i></button>
        <button type="button" className="chore-open" onClick={() => { tap(); openTask(x.id) }}>
          <span className="row-main">
            <span className="row-title">{titleShown(x.title)}</span>
            <span className="row-sub wrap">{x.kind === 'couch' && <CouchArt size={13} />}{where}, {when}{took.ms >= 60_000 ? `, ${span(took.ms)}` : ''}</span>
          </span>
          {took.tomatoes >= 0.1 && x.kind === 'entry' && <span className="row-end num row-crop"><Tomato /><b>{tomatoLabel(took.tomatoes)}</b><span className="sr-only"> {tomatoLabel(took.tomatoes) === '1' ? 'tomato' : 'tomatoes'}</span></span>}
        </button>
      </div>
    </SwipeRow>
  )
}

/** The next ones, drawn as the end of these comes near; a button as well, for whoever does not scroll there. */
function More({ left, more }: { left: number; more: () => void }) {
  const me = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = me.current!
    const near = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) more() }, { root: el.closest('.screen'), rootMargin: '0px 0px 600px 0px' })
    near.observe(el)
    return () => near.disconnect()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <button ref={me} type="button" className="btn past-more" onClick={more}>{left} earlier</button>
}

/** For good, so it asks once more; there is no Undo to give. */
function EmptyTrash({ n }: { n: number }) {
  const [armed, yes, disarm] = useArm()
  return (
    <div className="menu past-empty">
      <button type="button" className="danger" data-armed={armed || undefined} onBlur={disarm} onClick={() => { if (yes()) { act({ type: 'trash/empty' }); disarm() } }}>
        <Trash size={20} />{armed ? `Tap again: ${n === 1 ? 'it goes' : `all ${n} go`} for good` : 'Empty the trash'}
      </button>
    </div>
  )
}
