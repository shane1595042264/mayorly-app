import { useEffect, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowsClockwise, Broom, Check, ListBullets } from '@phosphor-icons/react'
import { CHORE_DONE_MS, choreToday, lateText, shownChore, timersOf, type AskedChore, type MayorlyState } from '@core/index'
import { REST_COLOR } from '../../../shared/impact'
import type { Layout } from '../../../shared/bridge'
import type { PanelWhere } from '../../../shared/pet'
import { bridge } from '../bridge'
import { hotkeyLabel } from '../lib/keys'
import { setSoundEnabled, sfx } from '../lib/sound'
import { dispatch, useMayorly } from '../store'
import { RingCard, useRings } from './Ring'

// The chore a rest asks for (core/chores.ts), a card beside the pet: Done, another one, or not now.
// It comes when the rest does and stays until you answer or the rest is over; done, it says so for a
// moment with Undo, and the next one takes its place while there is one. It never takes the keyboard, since it comes while you type somewhere else: the
// clear key is Done. On a Mac it is the shell's own window (?chore), on Windows the overlay draws it;
// the shell decides when, and it hides while anything else of Mayorly's is open.

/** What shows at this moment, looked at again as the one just done has had its time: nothing here ticks. */
function useShown(s: MayorlyState | null): AskedChore | null {
  const [, look] = useState(0)
  const a = s && shownChore(s, Date.now())
  const until = a?.done ? a.chore!.doneAt! + CHORE_DONE_MS : null
  useEffect(() => {
    if (until === null) return
    const t = setTimeout(() => look((n) => n + 1), Math.max(0, until - Date.now()) + 20)
    return () => clearTimeout(t)
  }, [until])
  return a
}

/** The Mac's window: the whole page is the card, and it fades itself before the shell hides the window. */
export function ChoreApp() {
  const s = useMayorly()
  const shown = useShown(s)
  useEffect(() => setSoundEnabled(s?.settings.sound ?? true), [s?.settings.sound])
  useEffect(() => document.documentElement.style.setProperty('--text-pet', String(s?.settings.text.pet ?? 1)), [s?.settings.text.pet])
  // Which side of the pet the window stands on, as the shell placed it.
  const [where, setWhere] = useState<PanelWhere>('above')
  useEffect(() => {
    const hear = (l: Layout) => l.chore && setWhere(l.chore.where)
    void bridge.getLayout().then(hear)
    return bridge.onLayout(hear)
  }, [])
  // Something rings: that first, and the chore after it.
  const rings = useRings()
  return <AnimatePresence>{s && rings.up.length ? <RingCard key="ring" s={s} show={rings} where={where} /> : s && shown && <ChoreCard key="chore" s={s} where={where} />}</AnimatePresence>
}

/**
 * `style` places it in the Windows overlay, in the box the Mac gives the card's own window. The card is
 * as tall as its words and stands at the pet's end of that box, which has room for three lines of them.
 */
export function ChoreCard({ s, style, where = 'above' }: { s: MayorlyState; style?: CSSProperties; where?: PanelWhere }) {
  const asked = useShown(s)
  if (!asked) return null
  const { chore, done, others } = asked
  const late = chore && lateText(chore, choreToday(s, Date.now()))
  const key = s.settings.hotkeys.clear
  const other = s.settings.hotkeys.chore
  const choose = timersOf(s).chores.pick === 'choose'
  const later = (
    <button
      type="button"
      className="chore-btn is-quiet"
      onClick={() => {
        sfx.tick()
        void dispatch({ type: 'chore/later' })
      }}
    >
      Not now
    </button>
  )
  return (
    <div className={`chore-place${where === 'below' ? ' is-below' : ''}`} style={style}>
      <motion.section
        className={`chore${done ? ' is-done' : ''}${chore ? '' : ' is-list'}`}
        style={{ '--rest': REST_COLOR } as CSSProperties}
        data-hit
        role="group"
        aria-label={done ? 'Chore done' : chore ? 'A chore for this rest' : 'Pick a chore for this rest'}
        initial={{ opacity: 0, scale: 0.9, y: where === 'below' ? -10 : 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.16 } }}
        transition={{ type: 'spring', stiffness: 420, damping: 22 }}
      >
        <header className="chore-head">
          {done ? <Check size={14} weight="bold" aria-hidden /> : <Broom size={14} weight="fill" aria-hidden />}
          <span className="chore-kicker">{done ? 'Done' : chore ? late || 'Chore for this rest' : 'Pick a chore'}</span>
          {!chore && later}
        </header>
        {chore ? (
          <>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.p
                key={chore.id}
                className="chore-title"
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24, transition: { duration: 0.12 } }}
                transition={{ type: 'spring', stiffness: 460, damping: 26 }}
              >
                <span>{chore.title}</span>
              </motion.p>
            </AnimatePresence>
            <div className="chore-acts">
              {done ? (
                <button type="button" className="chore-btn" onClick={() => void dispatch({ type: 'chore/done', id: chore.id, done: false })}>Undo</button>
              ) : (
                <>
                  {/* Its key is printed rather than given as a tip: force mode would swallow the click. */}
                  <button type="button" className="chore-btn is-main" onClick={() => void dispatch({ type: 'chore/done', id: chore.id })}>
                    Done{key && <kbd>{hotkeyLabel(key)}</kbd>}
                  </button>
                  {(choose || others.length > 0) && (
                    <button
                      type="button"
                      className="chore-btn"
                      onClick={() => {
                        sfx.tick()
                        void dispatch({ type: 'chore/another' })
                      }}
                    >
                      {/* With its key on it there is no room for the arrows as well. */}
                      {choose ? <ListBullets size={13} weight="bold" aria-hidden /> : !other && <ArrowsClockwise size={13} weight="bold" aria-hidden />}
                      {choose ? 'The list' : 'Another'}
                      {other && !choose && <kbd>{hotkeyLabel(other)}</kbd>}
                    </button>
                  )}
                  {later}
                </>
              )}
            </div>
          </>
        ) : (
          <ul className="chore-list">
            {others.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="chore-row"
                  onClick={() => {
                    sfx.swap()
                    void dispatch({ type: 'chore/another', id: c.id })
                  }}
                >
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </motion.section>
    </div>
  )
}
