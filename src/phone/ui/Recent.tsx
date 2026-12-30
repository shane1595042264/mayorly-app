import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Broom, CalendarBlank, CaretRight, CircleNotch } from '@phosphor-icons/react'
import { dueText, placeInShelf, type MayorlyState } from '@core/index'
import { Glyph } from '../../renderer/src/lib/glyphs'
import { dayTimeLabel } from '../calendar'
import { tap } from '../feel'
import { recentOf, type Recent } from '../recent'
import { useMayorly } from '../store'
import { openTask } from '../taskacts'
import { spring } from './motion'
import { CouchArt, LedgerDot, LevelFlag, TrayArt } from './parts'
import { titleShown } from '../../shared/links'

// Something that was just added, drawn as what it is now: the ledger the clerk gave it, the tray while it waits.

/** Its picture, where it is, how much it matters, and what a tap on it opens: a task its sheet, the rest what the place it shows in can do. */
export function faceOf(s: MayorlyState, r: Recent, to: { event?: (start: number) => void; chores?: () => void } = {}): { icon: ReactNode; flag?: ReactNode; sub: string; go: (() => void) | null } {
  if (r.kind === 'entry') {
    const l = s.ledgers.find((x) => x.id === r.ledgerId)
    return {
      icon: l ? <span className="glyph-dot" style={{ color: 'var(--muted)' }}><Glyph name={l.glyph} size={18} /><LedgerDot ledger={l} /></span> : <TrayArt size={18} />,
      flag: <LevelFlag level={r.level} />,
      sub: r.done ? `${placeInShelf(s, r)}, cleared` : l ? `${placeInShelf(s, r)}${r.guess ? ', the clerk\'s best guess' : ''}` : 'Tray, not filed yet',
      go: () => { tap(); openTask(r.id) },
    }
  }
  if (r.kind === 'chore') return { icon: <Broom size={18} />, sub: r.often ? `Chores, ${r.often}` : 'Chores', go: to.chores ?? null }
  if (r.kind === 'couch') return { icon: <CouchArt size={18} />, sub: 'Couch', go: () => { tap(); openTask(r.id) } }
  const { start } = r
  return { icon: <CalendarBlank size={18} />, sub: `Calendar, ${dayTimeLabel(start, s.settings.calendar.tz)}`, go: to.event ? () => to.event!(start) : null }
}

/** A line added since Capture came up: as it was typed while the clerk reads it, then what it became. */
export interface Added { n: number; text: string; ids: string[] | null }

/** Those lines, the last first, each where it is now. */
export function JustAdded({ lines }: { lines: Added[] }) {
  const s = useMayorly()
  const rows = lines.flatMap((l): { key: number; r: Recent | null; text: string }[] => (l.ids ? recentOf(s, l.ids).map((r) => ({ key: l.n, r, text: l.text })) : [{ key: l.n, r: null, text: l.text }]))
  if (!rows.length) return null
  return (
    <section className="just-added">
      <h3 className="section-title">Just added</h3>
      <div className="list">
        <AnimatePresence initial={false}>
          {rows.map((x) => {
            const f = x.r && faceOf(s, x.r)
            const due = x.r?.kind === 'entry' ? s.entries.find((e) => e.id === x.r!.id)?.due : null
            const face = (
              <>
                <span className="glyph">{f ? f.icon : <CircleNotch size={18} className="turns" />}</span>
                <span className="row-main"><span className="row-title">{x.r ? titleShown(x.r.title) : x.text}</span><span className="row-sub">{f?.flag}{f ? `${f.sub}${due ? `, due ${dueText(due, Date.now(), s.settings.calendar.tz).text}` : ''}` : 'The clerk is reading it'}</span></span>
                {f?.go && <CaretRight size={16} className="row-end" />}
              </>
            )
            return (
              <motion.div key={x.key} style={{ overflow: 'hidden' }} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring}>
                {f?.go ? <button type="button" className="row" data-task={x.r?.kind === 'entry' || x.r?.kind === 'couch' ? x.r.id : undefined} onClick={f.go}>{face}</button> : <div className="row">{face}</div>}
              </motion.div>
            )
          })}
        </AnimatePresence>
      </div>
    </section>
  )
}
