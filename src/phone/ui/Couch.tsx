import { useRef, useState, useSyncExternalStore } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Pop, rowIn, spring } from './motion'
import { MagnifyingGlass, Play, Trash } from '@phosphor-icons/react'
import { balance, onDeskId, leisureList, leisureSpentMs, leisureTokensSpent, span, type LeisureItem } from '@core/index'
import { useShownCoins } from '../../renderer/src/lib/coinView'
import { act, useMayorly, useNow } from '../store'
import { captured } from '../feel'
import { leftScreen } from '../juice'
import { dismissToast } from '../toast'
import { Market } from './Market'
import { Coin, Sheet, useArm } from './parts'
import { isEnter } from '../../shared/ime'

// Where coins go: the couch, which sells time by the tomato, and the market, which sells a thing at
// once at the price you set (Market.tsx). Their two names are the title, the one you are on lit;
// the purse stays at the top while the list scrolls, since every price here is read against it.

type Side = 'couch' | 'market'
const SIDES: { id: Side; label: string }[] = [{ id: 'couch', label: 'Couch' }, { id: 'market', label: 'Market' }]
/** The side you were on, remembered while the app runs. */
let side: Side = typeof location !== 'undefined' && new URLSearchParams(location.search).get('tab') === 'market' ? 'market' : 'couch'
const subs = new Set<() => void>()

/** Turns the tab to one side: a couch item tapped in another place is on the couch, whichever side was last open. */
export function showCouchSide(to: Side) {
  side = to
  subs.forEach((f) => f())
}
const useSide = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => side)

export function Couch({ onSearch }: { onSearch?: () => void }) {
  const s = useMayorly()
  const coins = useShownCoins(balance(s))
  const side = useSide()
  const purse = useRef<HTMLSpanElement>(null)
  const go = (to: Side) => {
    if (to === side) return
    // A toast is about the side it was said on, and so is what a tap there threw.
    dismissToast()
    leftScreen()
    purse.current?.closest('.screen')?.scrollTo({ top: 0 })
    showCouchSide(to)
  }
  return (
    <>
      <header className="top top-stick">
        <div className="pivot" role="tablist" aria-label="Couch and market">
          {SIDES.map((x) => (
            <button key={x.id} type="button" role="tab" id={`side-${x.id}`} aria-selected={side === x.id} aria-controls="side" onClick={() => go(x.id)}>
              {x.label}
              {side === x.id && <motion.i layoutId="pivot-bar" className="pivot-bar" transition={spring} />}
            </button>
          ))}
        </div>
        {side === 'couch' && onSearch && <motion.button type="button" className="btn icon-btn" aria-label="Find a task and start it" onClick={onSearch} whileTap={{ scale: 0.9 }}><MagnifyingGlass size={18} /></motion.button>}
        <span ref={purse} className="coins num" aria-label={`${coins} ${coins === 1 ? 'coin' : 'coins'}`}><Coin scale={1} /><Pop value={coins} /></span>
      </header>
      <motion.div key={side} id="side" role="tabpanel" aria-labelledby={`side-${side}`} initial={{ opacity: 0.2, x: side === 'market' ? 28 : -28 }} animate={{ opacity: 1, x: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
        {side === 'couch' ? <CouchList /> : <Market purse={purse} />}
      </motion.div>
    </>
  )
}

/** What you would like to spend a coin on: every tomato of time costs one, however it is split up, and nothing is earned here. */
function CouchList() {
  const s = useMayorly()
  const now = useNow(30_000)
  const [title, setTitle] = useState('')
  const [menu, setMenu] = useState<LeisureItem | null>(null)
  // Removing asks for a second tap, as deleting an entry does.
  const [removing, removeYes, disarmRemove] = useArm()
  const sitting = !!menu && s.desk.status !== 'idle' && onDeskId(s) === menu.id
  const items = leisureList(s)
  const coins = balance(s)
  const add = () => {
    if (!title.trim()) return
    act({ type: 'leisure/add', title })
    captured()
    setTitle('')
  }
  return (
    <>
      <p className="help" style={{ padding: '2px 4px 14px' }}>{coins > 0 ? `Every tomato of time here costs one coin of the ${coins} the desk has paid, however it is split up.` : 'Every tomato of time here costs one coin, and the desk pays one for every tomato.'}</p>
      <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => isEnter(e) && add()} placeholder="Add something to enjoy" aria-label="New couch item" enterKeyHint="done" />
      <div className="list" style={{ marginTop: 10 }}>
        <AnimatePresence initial={false}>
        {items.map((x, i) => {
          const spent = leisureSpentMs(s, x.id, now)
          const paid = leisureTokensSpent(s, x.id)
          return (
            <motion.button type="button" key={x.id} className="row" onClick={() => { disarmRemove(); setMenu(x) }} {...rowIn(i)}>
              <span className="row-main">
                <span className="row-title">{x.title}</span>
                <span className="row-sub">{spent > 0 ? `${span(spent)} so far, ${paid} ${paid === 1 ? 'coin' : 'coins'}` : 'Not yet'}</span>
              </span>
            </motion.button>
          )
        })}
        </AnimatePresence>
        {items.length === 0 && title.length === 0 && <p className="empty">Nothing on the couch list yet.</p>}
      </div>
      <AnimatePresence>{menu && (
        <Sheet key="couch-menu" title={menu.title} short onClose={() => setMenu(null)}>
          <div className="menu">
            {sitting ? <button type="button" disabled><Play size={20} />On the desk now</button> : <button type="button" onClick={() => { act({ type: 'desk/select', leisureId: menu.id }); setMenu(null) }}><Play size={20} />Sit down now</button>}
            {/* What is on the desk is not taken off the list under it; stand down first. */}
            <button type="button" className="danger" disabled={sitting} data-armed={removing || undefined} onClick={() => { if (removeYes()) { act({ type: 'leisure/delete', id: menu.id }); setMenu(null); disarmRemove() } }}><Trash size={20} />{sitting ? 'Stand down to remove it' : removing ? 'Tap again to remove it' : 'Remove from the list'}</button>
          </div>
          {menu.cues.length > 0 && (
            <>
              <h3 className="section-title">Switch when</h3>
              <div className="list">{menu.cues.map((c, i) => <div key={i} className="row"><span className="row-title">{c}</span></div>)}</div>
            </>
          )}
        </Sheet>
      )}</AnimatePresence>
    </>
  )
}
