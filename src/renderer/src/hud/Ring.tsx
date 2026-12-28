import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { motion } from 'motion/react'
import { BellRinging, CalendarBlank, SunHorizon, X } from '@phosphor-icons/react'
import type { MayorlyState } from '@core/index'
import { laterMin, mainAnswer, type RingAnswer, type RingsShow } from '../../../shared/ringer'
import type { PanelWhere } from '../../../shared/pet'
import { bridge } from '../bridge'
import { hotkeyLabel } from '../lib/keys'
import { sfx } from '../lib/sound'
import { ledgerVars } from '../lib/themes'

// A reminder (core/reminders.ts): the card beside the pet, in the place of a rest's chore and before it, or a bar over
// whatever of Mayorly's is open. It stands until it is answered, or what it is about is well under way. It never takes the
// keyboard, since it comes while you type somewhere else: two shortcuts are its own while it is up, printed on it.

const NONE: RingsShow = { up: [], fresh: null, keys: null }

/** What rings now. `sounds`: this page is the one to be heard, and only as one comes. */
export function useRings(sounds = false): RingsShow {
  const [show, setShow] = useState(NONE)
  const loud = useRef(sounds)
  loud.current = sounds
  useEffect(() => {
    let live = true
    void bridge.rings.get().then((r) => live && setShow((had) => (had === NONE ? r : had)))
    const off = bridge.rings.onShow((r) => {
      setShow(r)
      if (r.fresh && loud.current) sfx.ring()
    })
    return () => {
      live = false
      off()
    }
  }, [])
  return show
}

const MAIN: Record<RingAnswer, string> = { ok: 'Got it', start: 'Start', done: 'Done', see: 'Show me', later: '' }
const ICON = { remind: BellRinging, due: BellRinging, plan: CalendarBlank, event: CalendarBlank, day: SunHorizon }
const lateWord = (min: number) => (min % 60 ? `${min} min` : `${min / 60} h`)

/** `bar`: over an open panel, all on one line. */
export function RingCard({ s, show, style, where = 'above', bar = false }: { s: MayorlyState; show: RingsShow; style?: CSSProperties; where?: PanelWhere; bar?: boolean }) {
  const r = show.up[0]
  if (!r) return null
  const answer = (how: RingAnswer) => {
    if (how !== 'done') sfx.tick()
    bridge.rings.answer(r.id, how)
  }
  const main = mainAnswer(r)
  const Icon = ICON[r.kind]
  const entry = s.entries.find((e) => e.id === r.of)
  const more = show.up.length - 1
  const said = r.kind === 'day' ? r.says : r.title
  return (
    <div className={bar ? 'ring-bar-place' : `chore-place${where === 'below' ? ' is-below' : ''}`} style={style}>
      <motion.section
        key={r.id}
        className={`chore ring${bar ? ' is-bar' : ''}${r.late ? ' is-late' : ''}`}
        style={{ '--rest': 'var(--accent)', ...(entry?.ledgerId ? ledgerVars(s.ledgers.find((l) => l.id === entry.ledgerId)) : {}) } as CSSProperties}
        data-hit
        role="alert"
        aria-label={`Reminder: ${r.title}. ${r.says}`}
        initial={{ opacity: 0, scale: 0.9, y: where === 'below' || bar ? -12 : 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.16 } }}
        transition={{ type: 'spring', stiffness: 420, damping: 20 }}
      >
        <header className="chore-head">
          <Icon size={14} weight="fill" aria-hidden />
          <span className="chore-kicker">{r.kind === 'day' ? 'Today' : r.says}{more > 0 && <span className="ring-more">, {more} more</span>}</span>
          <button type="button" className="ring-x" aria-label="Got it" onClick={() => answer('ok')}><X size={12} weight="bold" /></button>
        </header>
        <p className="chore-title" title={said}><span>{said}</span></p>
        <div className="chore-acts">
          <button type="button" className="chore-btn is-main" onClick={() => answer(main)}>
            {MAIN[main]}{show.keys && <kbd>{hotkeyLabel(show.keys.main)}</kbd>}
          </button>
          {main === 'start' && <button type="button" className="chore-btn" onClick={() => answer('done')}>Done</button>}
          <button type="button" className="chore-btn is-quiet" onClick={() => answer('later')}>In {lateWord(laterMin(r))}</button>
        </div>
      </motion.section>
    </div>
  )
}
