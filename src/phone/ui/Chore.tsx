import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowsClockwise, Broom, Check, ListBullets } from '@phosphor-icons/react'
import { choreToday, lateText, shownChore, timersOf, type AskedChore, type MayorlyState } from '@core/index'
import { act } from '../store'
import { spring } from './motion'

// The chore a rest asks for (core/chores.ts), on the Desk under the controls: Done, another one, or not
// now. It is there while the rest asks, wherever the desk runs, and a few seconds more once it is done,
// with Undo, before the next one takes its place. Under the controls, so nothing a finger is on moves when a rest begins.

/** Chores to pick from shown at first; the rest are a tap away. */
const FIRST = 5

export function Chore({ s, now }: { s: MayorlyState; now: number }) {
  const asked = shownChore(s, now)
  return (
    <AnimatePresence initial={false}>
      {asked && (
        <motion.section
          key="chore"
          className="chore"
          aria-label="Chore for this rest"
          initial={{ opacity: 0, height: 0, marginTop: 0 }}
          animate={{ opacity: 1, height: 'auto', marginTop: 14 }}
          exit={{ opacity: 0, height: 0, marginTop: 0 }}
          transition={spring}
        >
          <Asked s={s} asked={asked} now={now} />
        </motion.section>
      )}
    </AnimatePresence>
  )
}

function Asked({ s, asked: { chore, done, others }, now }: { s: MayorlyState; asked: AskedChore; now: number }) {
  const [all, setAll] = useState(false)
  const choose = timersOf(s).chores.pick === 'choose'
  const later = <button type="button" className="chore-later" onClick={() => act({ type: 'chore/later' })}>Not now</button>
  if (!chore) {
    const shown = all ? others : others.slice(0, FIRST)
    return (
      <div className="chore-in">
        <div className="chore-head"><span className="ledger-line"><Broom size={18} weight="fill" aria-hidden />Pick a chore for this rest</span>{later}</div>
        <div className="chore-picks">
          {shown.map((c) => <button key={c.id} type="button" className="chore-pick" onClick={() => act({ type: 'chore/another', id: c.id })}>{c.title}</button>)}
          {shown.length < others.length && <button type="button" className="chore-pick more" onClick={() => setAll(true)}>{others.length - shown.length} more</button>}
        </div>
      </div>
    )
  }
  return (
    <div className={`chore-in ${done ? 'done' : ''}`}>
      <span className="ledger-line">{done ? <Check size={18} weight="bold" aria-hidden /> : <Broom size={18} weight="fill" aria-hidden />}{done ? 'Chore done' : lateText(chore, choreToday(s, now)) || 'Chore for this rest'}</span>
      {/* Another slides in over the last one's place, never two at once. */}
      <motion.p key={chore.id} className="chore-title" initial={{ opacity: 0.3, x: 18 }} animate={{ opacity: 1, x: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 36 }}><span>{chore.title}</span></motion.p>
      <div className="chore-acts">
        {done ? (
          <button type="button" className="btn" onClick={() => act({ type: 'chore/done', id: chore.id, done: false })}>Undo</button>
        ) : (
          <>
            <button type="button" className="btn" onClick={() => act({ type: 'chore/done', id: chore.id })}><Check size={18} weight="bold" aria-hidden />Done</button>
            {(choose || others.length > 0) && <button type="button" className="btn" onClick={() => act({ type: 'chore/another' })}>{choose ? <ListBullets size={18} aria-hidden /> : <ArrowsClockwise size={18} aria-hidden />}{choose ? 'The list' : 'Another'}</button>}
            {later}
          </>
        )}
      </div>
    </div>
  )
}
