import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useAnimationControls } from 'motion/react'
import { ArrowCounterClockwise, Minus, PencilSimple, Plus, Trash, X } from '@phosphor-icons/react'
import { balance, marketBought, marketList, MARKET_UNDO_MS, purchases, span, type MarketItem } from '@core/index'
import { art } from '../../renderer/src/lib/art'
import { useShownCoins } from '../../renderer/src/lib/coinView'
import { Pixel, PixelAnim } from '../../renderer/src/lib/Pixel'
import { sfx } from '../../renderer/src/lib/sfx'
import { bringBackIdeas, BUY_GAP_MS, HOLD_MS, ideasAway, ideasLeft, NOTE_MAX, NOTICE_MS, PRICE_FIRST, PRICE_MAX, putAwayIdea, sellIdea, standing, TITLE_MAX, wholePrice, type Idea } from '../../shared/market'
import { isEnter } from '../../shared/ime'
import { act, current, useMayorly, useNow } from '../store'
import { arc, FLIGHT_MS, flyCoins, middleOf, useFlights, type Flight } from '../coins'
import { captured, refuse, tap, waiting } from '../feel'
import { agoLabel } from '../recent'
import { dismissToast, showToast } from '../toast'
import { rowIn, soft } from './motion'
import { ARM_MS, Coin, nudge, pulse, Sheet, useArm, useOpen } from './parts'

// The market on the phone: the couch's other side. The couch sells time by the tomato; this sells a
// thing at once, at a price you set (empower the next game, a night off). It is the deck's market
// (deck/Market.tsx) in a hand: an item is bought by holding its button until it fills, the coins
// leave the purse at the top for what was bought, and the toast has an Undo, as the Bought list
// does for ten minutes. A tap on an item is for everything else: buying without a hold, changing
// it, taking it off.

const coinsWord = (n: number) => (n === 1 ? 'coin' : 'coins')
/** How many purchases the Bought list shows. */
const BOUGHT_SHOWN = 8

export function Market({ purse }: { purse: RefObject<HTMLElement | null> }) {
  const s = useMayorly()
  const now = useNow(5_000)
  const wallet = balance(s)
  // What the items say goes with the count on screen, so none runs ahead of the coins in the air;
  // the real balance has the last word on a purchase.
  const seen = useShownCoins(wallet)
  const items = marketList(s)
  const [title, setTitle] = useState('')
  const [form, openForm, closeForm] = useOpen<{ item: MarketItem | null; title: string }>()
  const [menu, openMenu, closeMenu] = useOpen<MarketItem>()
  const [shake, setShake] = useState<{ id: string; n: number } | null>(null)
  const lastBuy = useRef<{ id: string; at: number } | null>(null)
  // These lists move as something joins or leaves them, so the second tap of a double tap would land
  // on what slid under the finger, and sell or put away that too.
  const moved = useRef(-ARM_MS)
  const once = (f: () => void) => () => {
    const t = performance.now()
    if (t - moved.current < ARM_MS) return waiting()
    moved.current = t
    f()
  }

  const short = (it: MarketItem) => {
    refuse()
    setShake((x) => ({ id: it.id, n: (x?.n ?? 0) + 1 }))
  }
  const undo = (id: string, from: Element | null) => {
    const before = balance(current())
    act({ type: 'market/undo', txIds: [id] })
    const after = balance(current())
    // Its ten minutes ran out, or another device had it back first.
    if (after === before) return refuse()
    lastBuy.current = null
    flyCoins({ before, balance: after, from: middleOf(from), to: middleOf(purse.current) })
  }
  /** True when it was bought: false for a doubled press, or when the coins are not there. */
  const buy = (it: MarketItem, to: Element | null): boolean => {
    if (lastBuy.current?.id === it.id && Date.now() - lastBuy.current.at < BUY_GAP_MS) return false
    const before = current()
    act({ type: 'market/buy', id: it.id })
    const after = current()
    const tx = after.tokens.length > before.tokens.length ? after.tokens.filter((t) => t.reason === 'purchase').at(-1) : undefined
    if (!tx || tx.marketId !== it.id) {
      short(it)
      return false
    }
    lastBuy.current = { id: it.id, at: Date.now() }
    flyCoins({ before: balance(before), balance: balance(after), from: middleOf(purse.current), to: middleOf(to) })
    showToast(`Bought ${it.title}, ${it.price} ${coinsWord(it.price)}`, {
      ms: NOTICE_MS,
      name: it.title,
      undo: () => undo(tx.id, document.querySelector('.toast > button')),
      still: () => !current().tokens.some((t) => t.refundOf === tx.id),
    })
    return true
  }

  const remove = (it: MarketItem) => {
    sfx.drop()
    act({ type: 'market/delete', id: it.id })
    showToast(`Took ${it.title} off the market`, {
      ms: NOTICE_MS,
      name: it.title,
      undo: () => putBack(it),
      still: () => current().market.some((x) => x.id === it.id && x.archivedAt !== null),
    })
  }
  const putBack = (it: MarketItem) => {
    sfx.place()
    act({ type: 'market/restore', id: it.id })
  }
  const sell = (x: Idea) => {
    sfx.place()
    act(sellIdea(x))
    const made = current().market.at(-1)
    if (!made || made.idea !== x.title) return
    showToast(`${x.title} is for sale at ${x.price} ${coinsWord(x.price)}`, {
      name: x.title,
      undo: () => act({ type: 'market/delete', id: made.id }),
      still: () => current().market.some((m) => m.id === made.id && m.archivedAt === null),
    })
  }

  const ideas = ideasLeft(s)
  const away = ideasAway(s)
  const all = purchases(s)
  const week = all.filter((p) => !p.refunded && now - p.at < 7 * 24 * 3600_000).length
  const removed = s.market.filter((m) => m.archivedAt !== null && now - m.archivedAt < MARKET_UNDO_MS).sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0))
  const next = () => {
    if (!title.trim()) return
    captured()
    ;(document.activeElement as HTMLElement | null)?.blur()
    openForm({ item: null, title: title.trim() })
  }

  return (
    <>
      <p className="help mk-help">{items.length ? 'Yours at once, at your price. Hold Buy to spend.' : 'Price the things you want in coins, one for each tomato finished at the desk.'}</p>
      <input className="field" value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => isEnter(e) && next()} placeholder="Put something up for sale" aria-label="New market item" enterKeyHint="next" autoComplete="off" />
      <ul className="mk-list">
        <AnimatePresence initial={false}>
          {items.map((it, i) => (
            <Card key={it.id} it={it} index={i} seen={seen} shake={shake?.id === it.id ? shake.n : 0} bought={marketBought(s, it.id).count} onOpen={() => openMenu(it)} onBuy={(el) => buy(it, el)} onShort={() => short(it)} />
          ))}
        </AnimatePresence>
      </ul>
      {(ideas.length > 0 || away > 0) && (
        <>
          <h2 className="section-title">{items.length ? 'Ideas' : 'Start with one of these'}</h2>
          <div className="list">
            <AnimatePresence initial={false}>
              {ideas.map((x, i) => (
                <motion.div key={x.title} className="mk-idea" {...arrives(i)}>
                  <button type="button" className="row" aria-label={`Put ${x.title} up for sale at ${x.price} ${coinsWord(x.price)}`} onClick={once(() => sell(x))}>
                    <Plus size={18} className="mk-idea-plus" aria-hidden />
                    <span className="row-main">
                      <span className="row-title">{x.title}</span>
                      {x.note && <span className="row-sub">{x.note}</span>}
                    </span>
                    <Price n={x.price} />
                  </button>
                  <button type="button" className="mk-idea-x" aria-label={`Put away the idea ${x.title}`} onClick={once(() => { sfx.drop(); act(putAwayIdea(current(), x.title)) })}><X size={16} /></button>
                </motion.div>
              ))}
            </AnimatePresence>
            {away > 0 && (
              <button type="button" className="row add" onClick={once(() => { sfx.tick(); act(bringBackIdeas(current())) })}>
                <ArrowCounterClockwise size={18} aria-hidden />
                <span className="row-title">Bring back {away} {away === 1 ? 'idea' : 'ideas'}</span>
              </button>
            )}
          </div>
        </>
      )}
      {all.length > 0 && (
        <>
          <h2 className="section-title">Bought{week ? `, ${week} this week` : ''}</h2>
          <div className="list">
            {all.slice(0, BOUGHT_SHOWN).map((p) => (
              <LogRow key={p.id} title={p.title} sub={p.refunded ? `Refunded, ${agoLabel(p.at, now)}` : agoLabel(p.at, now)} quiet={p.refunded}>
                <span className={`mk-minus num ${p.refunded ? 'is-refunded' : ''}`}>-{p.price}</span>
                {!p.refunded && now - p.at < MARKET_UNDO_MS && (
                  <button type="button" className="btn mk-small" aria-label={`Undo buying ${p.title}`} onClick={(e) => { dismissToast(); undo(p.id, e.currentTarget) }}>Undo</button>
                )}
              </LogRow>
            ))}
          </div>
        </>
      )}
      {removed.length > 0 && (
        <>
          <h2 className="section-title">Taken off</h2>
          <div className="list">
            {removed.map((m) => (
              <LogRow key={m.id} title={m.title} sub={agoLabel(m.archivedAt ?? now, now)} quiet>
                <button type="button" className="btn mk-small" aria-label={`Put ${m.title} back on sale`} onClick={once(() => { dismissToast(); putBack(m) })}>Put back</button>
              </LogRow>
            ))}
          </div>
        </>
      )}
      <AnimatePresence>
        {menu && (
          <ItemMenu
            key={`menu-${menu.n}`}
            id={menu.it.id}
            onClose={closeMenu}
            onBuy={(it) => { closeMenu(); buy(it, document.querySelector(`[data-item="${CSS.escape(it.id)}"] .mk-buy`)) }}
            onEdit={(it) => { closeMenu(); openForm({ item: it, title: it.title }) }}
            onRemove={(it) => { closeMenu(); remove(it) }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {form && <ItemForm key={`form-${form.n}`} item={form.it.item} first={form.it.title} onClose={closeForm} onAdded={() => setTitle('')} />}
      </AnimatePresence>
      <CoinsInAir />
    </>
  )
}

/** A row's arrival and its fold when it goes, for rows that are not one button. */
function arrives(i: number) {
  const { initial, animate, exit } = rowIn(i)
  return { initial, animate, exit }
}

function Price({ n }: { n: number }) {
  return <span className="mk-price num"><Coin />{n}</span>
}

function LogRow({ title, sub, quiet, children }: { title: string; sub: string; quiet?: boolean; children: ReactNode }) {
  return (
    <div className={`row mk-log ${quiet ? 'is-quiet' : ''}`}>
      <span className="row-main">
        <span className="row-title">{title}</span>
        <span className="row-sub">{sub}</span>
      </span>
      {children}
    </div>
  )
}

/** What the coins say about an item: how many times over it is there, or how many are missing. */
function standsWords(seen: number, price: number): string {
  const { can, times, need } = standing(seen, price)
  if (!can) return `${need} more ${coinsWord(need)} to go`
  return times > 1 ? `Enough for ${times}` : 'You have the coins'
}

/** One thing for sale. The card opens what else can be done with it; its button buys it. */
function Card({ it, index, seen, shake, bought, onOpen, onBuy, onShort }: {
  it: MarketItem; index: number; seen: number; shake: number; bought: number
  onOpen: () => void; onBuy: (el: Element) => boolean; onShort: () => void
}) {
  const { can, need, share } = standing(seen, it.price)
  const words = standsWords(seen, it.price)
  const controls = useAnimationControls()
  useEffect(() => {
    if (shake) void controls.start({ x: [0, -7, 7, -4, 4, 0], transition: { duration: 0.36 } })
  }, [shake, controls])
  return (
    <motion.li layout="position" className="mk-item" data-item={it.id} {...arrives(index)} transition={soft}>
      <motion.div className={`mk-card ${can ? '' : 'is-short'}`} animate={controls}>
        <button type="button" className="mk-main" onClick={onOpen} aria-label={`${it.title}, ${it.price} ${coinsWord(it.price)}. ${words}. More`}>
          <span className="mk-head">
            <span className="mk-title">{it.title}</span>
            <Price n={it.price} />
          </span>
          {it.note && <span className="mk-note">{it.note}</span>}
          <span className="track mk-meter" aria-hidden><i style={{ width: `${share * 100}%` }} /></span>
          <span className="mk-stand">{words}</span>
        </button>
        <HoldToBuy can={can} label={can ? `Hold to buy ${it.title} for ${it.price} ${coinsWord(it.price)}` : `${it.title}, ${need} more ${coinsWord(need)} to buy it`} bought={bought} onBuy={onBuy} onShort={onShort} onMenu={onOpen} />
      </motion.div>
    </motion.li>
  )
}

/** A finger this far off a button has let go of it: the way to change your mind mid-hold. */
const SLIP_PX = 20
/** The finger is off the button it is held on. iOS keeps sending a touch to the button it began on, so nothing else says so. */
function slipped(e: React.PointerEvent): boolean {
  const r = e.currentTarget.getBoundingClientRect()
  return e.clientX < r.left - SLIP_PX || e.clientX > r.right + SLIP_PX || e.clientY < r.top - SLIP_PX || e.clientY > r.bottom + SLIP_PX
}

/**
 * Bought by holding: the fill runs across the button, ticking in the hand on the way, and the
 * purchase lands when it is full. Lifting early drains it, and the button says Hold for a moment. A
 * finger that starts to scroll or slides off never buys. Short of coins, a tap says so. Pressed with
 * no finger at all (a key, an assistive tool), it opens the item's menu, where buying takes two taps.
 */
function HoldToBuy({ can, label, bought, onBuy, onShort, onMenu }: { can: boolean; label: string; bought: number; onBuy: (el: Element) => boolean; onShort: () => void; onMenu: () => void }) {
  const [phase, setPhase] = useState<'rest' | 'holding' | 'bought' | 'early'>('rest')
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const landed = useRef(false)
  const btn = useRef<HTMLButtonElement>(null)
  const clear = useCallback(() => {
    timers.current.forEach(clearTimeout)
    timers.current = []
  }, [])
  useEffect(() => clear, [clear])
  const rest = (after: number) => timers.current.push(setTimeout(() => setPhase('rest'), after))
  // Bought from its menu too: the button says so either way. An Undo takes the word back at once.
  const had = useRef(bought)
  useEffect(() => {
    const more = bought > had.current
    had.current = bought
    clear()
    setPhase(more ? 'bought' : 'rest')
    if (more) rest(900)
  }, [bought, clear])
  const stop = (to: 'rest' | 'early') => {
    if (phase !== 'holding') return
    clear()
    setPhase(to)
    if (to === 'early') rest(1100)
  }
  const down = (e: React.PointerEvent) => {
    landed.current = false
    if (e.button !== 0 || !can || phase === 'bought') return
    clear()
    setPhase('holding')
    for (const [i, q] of [0.3, 0.55, 0.8].entries()) timers.current.push(setTimeout(() => { sfx.chip(2 + i * 3); tap() }, HOLD_MS * q))
    timers.current.push(setTimeout(() => {
      clear()
      landed.current = true
      // Refused by the real balance (the coins went on another device): it drains and the card says no.
      if (!btn.current || !onBuy(btn.current)) setPhase('rest')
    }, HOLD_MS))
  }
  const move = (e: React.PointerEvent) => {
    if (phase === 'holding' && slipped(e)) stop('rest')
  }
  const word = phase === 'bought' ? 'Bought' : phase === 'holding' || phase === 'early' ? 'Hold' : can ? 'Buy' : 'Short'
  return (
    <button
      ref={btn}
      type="button"
      className={`mk-buy is-${phase} ${can ? '' : 'is-short'}`}
      aria-label={label}
      style={{ ['--hold' as string]: `${HOLD_MS}ms` }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={() => stop('early')}
      onPointerCancel={() => stop('rest')}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        // The lift that ends a hold: the purchase, or the refusal, was its answer.
        if (landed.current) {
          landed.current = false
          return waiting()
        }
        if (e.detail === 0) return onMenu()
        if (!can) return onShort()
        // A tap with no hold in it: nothing is bought, and the button says how.
        waiting()
        if (phase === 'rest') {
          setPhase('early')
          rest(1100)
        }
      }}
    >
      <span>{word}</span>
      <span className="mk-fill" aria-hidden><span>{word}</span></span>
    </button>
  )
}

/** What else can be done with an item: buy it without a hold (a second tap is the yes), change it, take it off. */
function ItemMenu({ id, onClose, onBuy, onEdit, onRemove }: { id: string; onClose: () => void; onBuy: (it: MarketItem) => void; onEdit: (it: MarketItem) => void; onRemove: (it: MarketItem) => void }) {
  const s = useMayorly()
  const now = useNow(30_000)
  const [sure, yes] = useArm()
  const live = s.market.find((x) => x.id === id)
  // Kept as it was while the sheet leaves, whatever its button just did to it.
  const kept = useRef(live)
  if (live && live.archivedAt === null) kept.current = live
  const it = kept.current
  // Taken off on another device while this was open.
  const gone = !live || live.archivedAt !== null
  useEffect(() => { if (gone) onClose() }, [gone]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!it) return null
  const { can, need } = standing(balance(s), it.price)
  const b = marketBought(s, it.id)
  return (
    <Sheet title={it.title} label="For sale" short onClose={onClose}>
      <p className="mk-sheet-line"><Price n={it.price} /><span>{b.count ? `Bought ${b.count === 1 ? 'once,' : `${b.count} times, last`} ${agoLabel(b.lastAt ?? now, now)}` : 'Never bought'}</span></p>
      {it.note && <p className="mk-sheet-note">{it.note}</p>}
      <div className="menu">
        <button type="button" data-field="go" disabled={!can} data-armed={sure || undefined} onClick={() => { if (yes()) onBuy(it) }}>
          <span className="mk-slot"><Coin /></span>{!can ? `${need} more ${coinsWord(need)} to buy it` : sure ? 'Tap again to buy it' : `Buy it for ${it.price} ${coinsWord(it.price)}`}
        </button>
        <button type="button" onClick={() => onEdit(it)}><PencilSimple size={20} />Change it</button>
        <button type="button" className="danger" onClick={() => onRemove(it)}><Trash size={20} />Take it off the market</button>
      </div>
    </Sheet>
  )
}

/**
 * Something new for sale, or a change to what is. Cancel throws the changes away. A swipe down or a
 * tap outside keeps them, as the other forms do: saved when they can be; with the name missing the
 * form stays up, says so, and points at Cancel.
 */
function ItemForm({ item, first, onClose, onAdded }: { item: MarketItem | null; first: string; onClose: () => void; onAdded: () => void }) {
  const s = useMayorly()
  const [title, setTitle] = useState(item?.title ?? first)
  const [price, setPrice] = useState(item?.price ?? PRICE_FIRST)
  const [note, setNote] = useState(item?.note ?? '')
  const [tried, setTried] = useState(false)
  const [typing, setTyping] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const missing = !title.trim()
  const changed = title.trim() !== (item?.title ?? first) || price !== (item?.price ?? PRICE_FIRST) || note.trim() !== (item?.note ?? '')
  const have = balance(s)
  // Taken off on another device while this was open: Save puts it back.
  const gone = item !== null && !s.market.some((x) => x.id === item.id && x.archivedAt === null)
  const save = () => {
    const t = title.trim()
    if (!t) {
      setTried(true)
      nudge(field.current)
      field.current?.focus()
      return
    }
    const name = t.slice(0, TITLE_MAX)
    onClose()
    if (item) {
      if (!changed && !gone) return
      sfx.place()
      if (gone) act({ type: 'market/restore', id: item.id })
      act({ type: 'market/update', id: item.id, patch: { title: t, price, note } })
      showToast(gone ? `Put ${name} back on sale at ${price} ${coinsWord(price)}` : `Saved ${name}, ${price} ${coinsWord(price)}`, {
        name,
        undo: () => {
          act({ type: 'market/update', id: item.id, patch: { title: item.title, price: item.price, note: item.note ?? '' } })
          if (gone) act({ type: 'market/delete', id: item.id })
        },
        still: () => current().market.some((x) => x.id === item.id && x.archivedAt === null && x.title === name && x.price === price),
      })
      return
    }
    sfx.place()
    act({ type: 'market/add', title: t, price, note })
    onAdded()
    const made = current().market.at(-1)
    if (made) showToast(`${name} is for sale at ${price} ${coinsWord(price)}`, {
      name,
      undo: () => act({ type: 'market/delete', id: made.id }),
      still: () => current().market.some((x) => x.id === made.id && x.archivedAt === null),
    })
  }
  // Nothing changed is nothing to keep: a new item's name is still in the line it was typed on.
  const dismiss = () => {
    if (!changed) return onClose()
    if (!missing) return save()
    setTried(true)
    nudge(field.current)
    pulse(cancel.current)
  }
  return (
    <Sheet title={item ? 'Change it' : 'Put up for sale'} short done="Cancel" doneRef={cancel} onDone={onClose} onClose={dismiss}
      // iOS's number pad has no key that ends it, and it covers Save: this puts it away.
      action={typing ? <button type="button" className="btn" onMouseDown={(e) => e.preventDefault()} onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>Done</button> : undefined}>
      {gone && <p className="cal-sheet-note danger cal-first">Taken off on another device. Save puts it back.</p>}
      <label className="label" htmlFor="mk-title">What it is</label>
      <textarea ref={field} id="mk-title" data-field="title" className="field entry-title" rows={title.length > 32 ? 2 : 1} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))} placeholder="Empower the next game" autoComplete="off" enterKeyHint="done" onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); field.current?.blur() } }} aria-invalid={tried && missing} aria-describedby={tried && missing ? 'mk-title-problem' : undefined} />
      {tried && missing && <p id="mk-title-problem" className="error" role="alert">It needs a name.</p>}
      <span className="label" id="mk-price-label">Price</span>
      <PriceField value={price} set={setPrice} onTyping={setTyping} />
      <p className="help mk-price-help">{price} {price === 1 ? 'tomato' : 'tomatoes'} at the desk, about {span(price * s.settings.focusMin * 60_000)}. You have {have} {coinsWord(have)}.</p>
      <label className="label" htmlFor="mk-note">When it is allowed</label>
      <textarea id="mk-note" data-field="note" className="field" rows={2} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value.replace(/\n/g, ' '))} enterKeyHint="done" onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); e.currentTarget.blur() } }} placeholder="Optional: after the essay is handed in" />
      <div className="btn-row cal-form-actions">
        <button type="button" className="btn white" data-field="go" onClick={save}>{item ? 'Save' : 'Put it up for sale'}</button>
      </div>
    </Sheet>
  )
}

/** Whole coins, 1 to 999: a step a tap, a run while held, or typed. An empty box goes back to the price it had. */
function PriceField({ value, set, onTyping }: { value: number; set: (n: number) => void; onTyping: (on: boolean) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const was = useRef(value)
  // A step while the box is being typed in goes on from what it says, and the box follows.
  const to = (n: number) => {
    setDraft(null)
    set(wholePrice(n))
  }
  return (
    <div className="mk-price-field" role="group" aria-labelledby="mk-price-label">
      <StepButton label="One coin less" disabled={value <= 1} step={() => to(value - 1)}><Minus size={20} /></StepButton>
      <label className="mk-price-box">
        <Coin scale={2} />
        <input
          className="num"
          inputMode="numeric"
          enterKeyHint="done"
          maxLength={3}
          aria-label="Price in coins"
          value={draft ?? String(value)}
          style={{ width: `${Math.max(1, (draft ?? String(value)).length) + 0.2}ch` }}
          // iOS puts the caret where the finger was after the focus: all of it is selected a moment later.
          onFocus={(e) => { onTyping(true); was.current = value; const el = e.currentTarget; requestAnimationFrame(() => el.setSelectionRange(0, 3)) }}
          onChange={(e) => {
            const d = e.target.value.replace(/\D/g, '').slice(0, 3)
            setDraft(d)
            set(d ? wholePrice(Number(d)) : was.current)
          }}
          onBlur={() => { onTyping(false); setDraft(null) }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
      <StepButton label="One coin more" disabled={value >= PRICE_MAX} step={() => to(value + 1)}><Plus size={20} /></StepButton>
    </div>
  )
}

/** One step a tap; held, it runs, faster after a while. */
function StepButton({ label, disabled, step, children }: { label: string; disabled: boolean; step: () => void; children: ReactNode }) {
  const live = useRef(step)
  live.current = step
  const off = useRef(disabled)
  off.current = disabled
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ran = useRef(0)
  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])
  useEffect(() => stop, [stop])
  const run = () => {
    if (off.current) return stop()
    ran.current++
    live.current()
    sfx.chip(Math.min(12, Math.floor(ran.current / 3)))
    tap()
    timer.current = setTimeout(run, ran.current > 12 ? 45 : 110)
  }
  return (
    <button
      type="button"
      className="mk-step"
      aria-label={label}
      disabled={disabled}
      // Held, it is not the sheet's to drag: a thumb that wobbles would carry the sheet along.
      onPointerDown={(e) => { e.stopPropagation(); if (e.button !== 0) return; ran.current = 0; stop(); timer.current = setTimeout(run, 380) }}
      onPointerMove={(e) => { if (timer.current && slipped(e)) stop() }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      // The lift after a run is not one step more.
      onClick={() => { if (ran.current) { ran.current = 0; return waiting() } step() }}
    >
      {children}
    </button>
  )
}

/** The coins between the purse and what was bought: the founder's drawing at 2x, turning by its own frames once he draws them. */
function CoinsInAir() {
  const flights = useFlights()
  if (!flights.length) return null
  return createPortal(<div className="mk-air" aria-hidden>{flights.map((f) => <FlyingCoin key={f.id} f={f} />)}</div>, document.body)
}

function FlyingCoin({ f }: { f: Flight }) {
  const el = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    el.current?.animate(arc(f.from, f.to, f.side).map((transform) => ({ transform })), { duration: FLIGHT_MS, delay: f.delay, easing: 'cubic-bezier(0.45, 0, 0.7, 0.6)', fill: 'both' })
    el.current?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1 }], { duration: FLIGHT_MS, delay: f.delay, fill: 'both' })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={el} className="mk-flying">{art('icon.coin.spin') ? <PixelAnim id="icon.coin.spin" scale={2} fps={10} /> : <Pixel id="icon.coin" scale={2} />}</span>
}
