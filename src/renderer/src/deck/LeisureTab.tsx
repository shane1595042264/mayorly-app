import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { StreamStatus } from '../../../shared/streamdeath'
import { isEnter } from '../../../shared/ime'
import { bridge } from '../bridge'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, Check, Couch, Paperclip, Play, Stop, Storefront, Trash } from '@phosphor-icons/react'
import { balance, blockView, clock, couchTomatoes, leisureList, marketList, leisureSpentMs, leisureTokensSpent, COUCH_COINS_PER_TOMATO, span, type LeisureItem, type MayorlyState } from '@core/index'
import { art } from '../lib/art'
import { ArtIcon, Pixel } from '../lib/Pixel'
import { hotkeyLabel } from '../lib/keys'
import { actionFor, keyLabel, keymapOpen, keysFor, recordUse } from '../lib/keymap'
import { lettered, point } from '../lib/letters'
import { useListKeys } from '../lib/listkeys'
import { useEscape } from '../lib/marks'
import { sfx } from '../lib/sound'
import { current, dispatch, useNow } from '../store'
import { useShownCoins } from '../lib/coinView'
import { CueCount, CueToggle, Cues } from './Cues'
import { Market } from './Market'
import { tip } from '../lib/tips'

// Entertainment lives here, outside the ledgers: games, shows, streams. The couch runs
// on the same focus and rest cadence as a pomodoro; each completed leisure block costs one coin,
// taken as it starts, rests are free, and nothing is earned.

/**
 * Leisure has two counters: the couch, which sells time by the block on the desk's timer, and the
 * market, which sells a thing at a price you set (Market.tsx). m switches between them. It is behind
 * the sofa of the Shelf tab (ShelfScene.tsx), and `back` goes there.
 */
const COUCH_KEYS = ['list.top', 'list.bottom', 'list.new', 'list.clear', 'list.delete', 'list.rename', 'list.market'] as const
const MARKET_KEYS = ['list.top', 'list.bottom', 'list.left', 'list.right', 'list.new', 'list.delete', 'list.rename', 'list.restore', 'list.market'] as const

export function LeisureTab({ s, back }: { s: MayorlyState; back: () => void }) {
  const [view, setView] = useState<'couch' | 'market'>('couch')
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || keymapOpen()) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return
      const st = current()
      if (st && actionFor(e, 'shelf', st.settings) === 'shelf.back') {
        e.preventDefault()
        recordUse('shelf.back')
        return back()
      }
      if (!st || actionFor(e, 'list', st.settings) !== 'list.market') return
      e.preventDefault()
      recordUse('list.market')
      sfx.tick()
      setView((v) => (v === 'couch' ? 'market' : 'couch'))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [back])
  const couchN = leisureList(s).length
  const marketN = marketList(s).length
  const band = leisureBand()
  return (
    <div className={`leisure-wrap ${band ? 'has-band' : ''}`} {...lettered(true, view === 'couch' ? 'leisure-couch' : 'leisure-market', view === 'couch' ? COUCH_KEYS : MARKET_KEYS)}>
      {band}
      <div className="leisure-switch" role="tablist" aria-label="Leisure">
        <button type="button" className="btn ghost leisure-back" onClick={back} {...tip('shelf.back', 'go back to the shelf')}><ArrowLeft size={14} /> Shelf</button>
        {(['couch', 'market'] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={`leisure-switch-btn caps ${view === v ? 'on' : ''}`} onClick={() => { if (v !== view) sfx.tick(); setView(v) }} {...(view === v ? { 'data-no-letters': '' } : tip('list.market', 'switch between the couch and the market'))}>
            {v === 'couch' ? <ArtIcon id="icon.couch" size={15} fallback={<Couch size={15} />} /> : <ArtIcon id="icon.market" size={15} fallback={<Storefront size={15} />} />}
            {v === 'couch' ? 'Couch' : 'Market'}
            {/* A count, in words, so it never reads as a key like the deck's tab numbers above. */}
            <span className="leisure-switch-n">{v === 'couch' ? `${couchN} on the list` : `${marketN} for sale`}</span>
            {view === v && <motion.span layoutId="leisure-switch-bar" className="leisure-switch-bar" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          </button>
        ))}
        <span className="leisure-switch-hint dim small"><i className="key">{keysFor('list.market', s.settings).map(keyLabel).join(' / ')}</i> switches</span>
      </div>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div key={view} className="leisure-view" initial={{ opacity: 0.4, y: 4 }} animate={{ opacity: 1, y: 0, transition: { duration: 0.16 } }} exit={{ opacity: 0, transition: { duration: 0 } }}>
          {view === 'couch' ? <CouchList s={s} /> : <Market s={s} enabled />}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

/** Screen pixels per art pixel in the band. */
const BAND_K = 2

/**
 * The founder's grass along the top of the tab with his dirt path through the middle of it: one
 * row of path tiles over the grass, 8 art pixels of grass above and below. Null until both are drawn.
 */
function leisureBand() {
  const grass = art('tile.terrain.grass_a')
  const path = art('tile.terrain.dirt_path')
  if (!grass || !path) return null
  const tile = 16 * BAND_K
  return (
    <div
      className="leisure-band"
      aria-hidden
      style={{
        height: 32 * BAND_K,
        backgroundImage: `url("${path}"), url("${grass}")`,
        backgroundPosition: `0 ${8 * BAND_K}px, 0 0`,
        backgroundSize: `${tile}px ${tile}px`,
        backgroundRepeat: 'repeat-x, repeat',
      }}
    />
  )
}

/** The coin's flight from the purse to the slot: whole pixels, an arc, this long. */
const FLIGHT_MS = 360
const ARC_PX = 70

function CouchList({ s }: { s: MayorlyState }) {
  const now = useNow(1000)
  const items = leisureList(s)
  // What the coins in the air say, like the header, so the couch line never runs ahead of them.
  const have = useShownCoins(balance(s))
  const v = blockView(s, now)
  const onCouch = v?.block.kind === 'leisure' ? v : null
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  useEscape(items.some((x) => x.id === open), () => setOpen(null))
  const [flights, setFlights] = useState<Flight[]>([])
  const purse = useRef<HTMLDivElement>(null)
  const price = COUCH_COINS_PER_TOMATO
  const onItem = onCouch ? items.find((x) => x.id === onCouch.block.leisureId) : null
  const streamWord = useStreamWord(onItem?.id)

  // A coin taken while you sit (one for each whole tomato): the row and its meter take the hit.
  const paid = useRef(new Map<string, number>())
  useEffect(() => {
    for (const it of items) {
      const n = leisureTokensSpent(s, it.id)
      const was = paid.current.get(it.id)
      paid.current.set(it.id, n)
      if (was !== undefined && n > was) kick(rowOf(it.id), 'fx-paid')
    }
  })

  const add = () => {
    if (!draft.trim()) return
    sfx.place()
    dispatch({ type: 'leisure/add', title: draft })
    setDraft('')
  }

  // Sitting down is a coin into the slot: it leaves the purse, arcs to the row and lands with a
  // thunk, and the row lights up. Short of a coin, the row shakes, the purse says so, and nothing
  // starts. The desk starts at once; the flight is only what it looks like.
  const sit = (it: LeisureItem) => {
    if (onCouch?.block.leisureId === it.id) return
    const row = rowOf(it.id)
    if (have < price) {
      sfx.nope()
      kick(row, 'fx-nope')
      kick(purse.current, 'fx-nope')
      return
    }
    const from = centre(purse.current?.querySelector('.credits-coin-box'))
    const to = centre(row?.querySelector('.couch-slot'))
    sfx.insert(FLIGHT_MS / 1000)
    if (from && to && !reducedMotion()) {
      const id = Date.now() + Math.random()
      setFlights((f) => [...f, { id, from, to, row: it.id }])
    } else kick(row, 'fx-in')
    dispatch({ type: 'desk/deploy', mode: 'couch', leisureId: it.id })
  }
  const remove = (it: LeisureItem) => {
    sfx.drop()
    dispatch({ type: 'leisure/delete', id: it.id })
  }

  // The keyboard: Enter sits down with the selected row, x removes it, Space shows its cues.
  const { sel } = useListKeys(items.map((it) => it.id), ({ action, id }) => {
    if (action === 'list.new') {
      document.getElementById('leisure-add')?.focus()
      return true
    }
    const it = id ? items.find((x) => x.id === id) : undefined
    if (!it) return false
    if (action === 'list.go') sit(it)
    else if (action === 'list.clear') dispatch({ type: 'leisure/clear', id: it.id })
    else if (action === 'list.delete') remove(it)
    else if (action === 'list.cues') setOpen((o) => (o === it.id ? null : it.id))
    else if (action === 'list.rename') setRenaming(it.id)
    else return false
    return true
  })

  const empty = have < price
  const liveT = onItem ? couchTomatoes(s, onItem.id, now) : 0
  const key = (id: string) => keysFor(id, s.settings).map(keyLabel)[0] ?? ''

  return (
    <div className="leisure">
      <section className="flow-main">
        <form className="flow-add" onSubmit={(e) => { e.preventDefault(); add() }}>
          <label htmlFor="leisure-add" className="field-label caps">Entertainment</label>
          <div className="flow-add-row">
            <input id="leisure-add" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="civilization 6" spellCheck={false} autoComplete="off" {...tip('list.new', 'add to the couch list')} />
            <button type="submit" className="btn" disabled={!draft.trim()}>Add</button>
          </div>
          <p className="field-help">
            Games, shows, streams, anything with no productive value. Outside the ledgers, never earns. Runs like a pomodoro: {s.settings.focusMin} minutes on, {s.settings.shortRestMin} off. Every {s.settings.focusMin} minutes on the couch costs {price} coin, however it is split up; rests are free.
          </p>
        </form>

        <div ref={purse} className={`credits ${empty ? 'is-empty' : ''}`}>
          <span className="credits-coin-box">
            <Pixel id="icon.coin" scale={2} className="credits-coin" fallback={<span className="credits-coin-fallback" />} />
          </span>
          <motion.b key={have} className="credits-n mono num" initial={{ y: -8, opacity: 0.3 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }}>
            {have}
          </motion.b>
          <span className="credits-text">
            {empty ? (
              <>
                <span className="credits-insert caps">Insert coin</span>
                <span className="dim">Earn one at the desk: every tomato pays a coin</span>
              </>
            ) : (
              <>
                <span className="caps">{have === 1 ? 'Coin' : 'Coins'}</span>
                <span className="dim"><b className="mono num">{span(have * s.settings.focusMin * 60_000)}</b> of play</span>
              </>
            )}
          </span>
        </div>

        {onCouch && (
          <div className="leisure-live-wrap">
            <div className="leisure-live">
              <ArtIcon id="icon.couch" size={18} fallback={<Couch size={18} />} />
              <span className="caps">Now playing</span>
              <span className="ellipsis">{onCouch.block.label}</span>
              {onItem && <Meter t={liveT} wide />}
              <span className="mono num">{onCouch.remainingMs !== null ? clock(onCouch.remainingMs) : ''}</span>
              <button className="btn ghost" onClick={() => { sfx.drop(); dispatch({ type: 'desk/standDown' }) }}><Stop size={14} /> Get up</button>
            </div>
            {onItem && (onItem.cues.length > 0 || streamWord) && (
              <p className="leisure-cues-live">
                <span className="caps dim">Switch when</span> {onItem.cues.join('  ·  ')}
                {streamWord && <span className="stream-word">   {streamWord}</span>}
                {s.desk.holster && s.settings.hotkeys.switch && <span className="dim">   {hotkeyLabel(s.settings.hotkeys.switch)} goes back to {s.desk.holster.block.label}</span>}
              </p>
            )}
          </div>
        )}

        {items.length === 0 ? (
          <div className="empty">
            <p className="empty-title">Nothing on the couch list.</p>
            <p>Add a game or a show above. The clerk also sends entertainment it recognises here instead of a ledger.</p>
          </div>
        ) : (
          <ol className="flow-list">
            <AnimatePresence initial={true}>
              {items.flatMap((it, i) => {
                const spent = leisureSpentMs(s, it.id, now)
                const tokens = leisureTokensSpent(s, it.id)
                const live = onCouch?.block.leisureId === it.id
                const expanded = open === it.id
                const t = spent > 0 ? couchTomatoes(s, it.id, now) : 0
                const selected = sel === it.id
                const showKeys = selected && s.settings.tips.letters
                const row = (
                  <motion.li
                    key={it.id}
                    layout="position"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0, transition: { type: 'spring', stiffness: 520, damping: 30, delay: Math.min(i, 12) * 0.03 } }}
                    exit={{ opacity: 0, x: -16, transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
                    className={`row leisure-row ${live ? 'live' : ''} ${expanded ? 'expanded' : ''} ${selected ? 'is-selected' : ''}`}
                    data-row={it.id}
                    {...point(!selected)}
                    aria-current={selected ? 'true' : undefined}
                  >
                    <span className="couch-flash" aria-hidden />
                    <span className="row-n mono num dim">{String(i + 1).padStart(2, '0')}</span>
                    <CueToggle open={expanded} onToggle={() => setOpen(expanded ? null : it.id)} />
                    {renaming === it.id ? (
                      <Rename item={it} done={() => setRenaming(null)} />
                    ) : (
                      <span className="row-title ellipsis" onDoubleClick={() => setRenaming(it.id)} title="Double-click to rename">
                        {live && <span className="couch-now caps">Playing</span>}
                        {it.title}
                        <CueCount cues={it.cues} />
                        {!!it.files?.length && <span className="row-fact mono num" title={it.files.map((f) => f.name).join('\n')}><Paperclip size={12} aria-label={it.files.length === 1 ? 'Picture or file' : 'Pictures and files'} /> {it.files.length}</span>}
                      </span>
                    )}
                    <span className="row-time mono num" title="Time on the couch, and the coins it cost: one for each whole tomato of it. The bar fills toward the next coin.">
                      {spent >= 60_000 && <span>{span(spent)}</span>}
                      {(spent > 0 || live) && <Meter t={t} />}
                      {tokens > 0 && <span className="row-paid">{tokens} {tokens === 1 ? 'coin' : 'coins'} paid</span>}
                    </span>
                    <span className="row-actions">
                      <button
                        className={`icon-btn couch-slot ${empty && !live ? 'is-short' : ''}`}
                        aria-label={`Sit down with ${it.title}`}
                        title={empty ? 'Needs a coin: earn one at the desk' : `Insert a coin: ${price} for every ${s.settings.focusMin} minutes`}
                        disabled={live}
                        onClick={() => sit(it)}
                        {...(selected && !live ? tip('list.go', empty ? 'needs a coin' : 'sit down on the couch') : {})}
                      >
                        <Play size={14} weight="fill" />
                        {showKeys && !live && <kbd className="market-key mono">{key('list.go')}</kbd>}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Done with ${it.title}`}
                        title="Done with it: off the list"
                        onClick={() => dispatch({ type: 'leisure/clear', id: it.id })}
                        {...(selected ? tip('list.clear', 'done with it: off the list') : {})}
                      >
                        <Check size={14} />
                        {showKeys && <kbd className="market-key mono">{key('list.clear')}</kbd>}
                      </button>
                      <button
                        className="icon-btn"
                        aria-label={`Remove ${it.title}`}
                        title="Remove"
                        onClick={() => remove(it)}
                        {...(selected ? tip('list.delete', 'remove from the couch list') : {})}
                      >
                        <Trash size={14} />
                        {showKeys && <kbd className="market-key mono">{key('list.delete')}</kbd>}
                      </button>
                    </span>
                  </motion.li>
                )
                return expanded ? [row, <Cues key={`${it.id}:cues`} id={it.id} title={it.title} cues={it.cues} live={live} example="rookie dies in game" />] : [row]
              })}
            </AnimatePresence>
          </ol>
        )}
      </section>
      {createPortal(
        flights.map((f) => (
          <CoinFlight
            key={f.id}
            from={f.from}
            to={f.to}
            row={f.row}
            onLand={() => {
              kick(rowOf(f.row), 'fx-in')
              setFlights((all) => all.filter((x) => x.id !== f.id))
            }}
          />
        )),
        document.body,
      )}
    </div>
  )
}

type Point = { x: number; y: number }
type Flight = { id: number; from: Point; to: Point; row: string }

const rowOf = (id: string) => document.querySelector<HTMLElement>(`.leisure-row[data-row="${CSS.escape(id)}"]`)
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

function centre(el: Element | null | undefined): Point | null {
  const r = el?.getBoundingClientRect()
  return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
}

/** Plays a stylesheet animation again from its start. */
function kick(el: Element | null | undefined, cls: string) {
  if (!el) return
  el.classList.remove(cls)
  void (el as HTMLElement).offsetWidth
  el.classList.add(cls)
  el.addEventListener('animationend', function done(e) {
    if (e.target !== el) return
    el.classList.remove(cls)
    el.removeEventListener('animationend', done)
  })
}

/** How far this couch item is toward its next coin: the part of a tomato its couch time has run past the last whole one. */
function Meter({ t, wide = false }: { t: number; wide?: boolean }) {
  const whole = Math.floor(t)
  const part = Math.max(0, Math.min(1, t - whole))
  return (
    <span className={`couch-meter ${wide ? 'is-wide' : ''}`} role="meter" aria-label="To the next coin" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
      {/* Keyed by the coins it has run through, so a new tomato starts the bar from empty instead of draining it backward. */}
      <span key={whole} className="couch-meter-fill" style={{ scale: `${part} 1` }} />
    </span>
  )
}

/**
 * The founder's coin, flown from the purse to the row's slot: whole pixels on an arc, the sprite
 * never scaled or turned. Outside the deck's zoom (a portal on the body), so its 2x stays exact.
 */
function CoinFlight({ from, to, row, onLand }: { from: Point; to: Point; row: string; onLand: () => void }) {
  const el = useRef<HTMLDivElement>(null)
  const land = useRef(onLand)
  land.current = onLand
  useEffect(() => {
    const start = performance.now()
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / FLIGHT_MS)
      const e = 1 - Math.pow(1 - k, 2)
      // The slot where it is now: the Now playing bar arriving above the list moves the row down mid-flight.
      to = centre(rowOf(row)?.querySelector('.couch-slot')) ?? to
      const x = from.x + (to.x - from.x) * e
      const y = from.y + (to.y - from.y) * k - ARC_PX * 4 * k * (1 - k)
      if (el.current) el.current.style.transform = `translate(${Math.round(x - 16)}px, ${Math.round(y - 16)}px)`
      if (k < 1) raf = requestAnimationFrame(step)
      else land.current()
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [from, to, row])
  return (
    <div ref={el} className="coin-flight" aria-hidden style={{ transform: `translate(${Math.round(from.x - 16)}px, ${Math.round(from.y - 16)}px)` }}>
      <Pixel id="icon.coin" scale={2} fallback={<span className="credits-coin-fallback" />} />
    </div>
  )
}

function Rename({ item, done }: { item: LeisureItem; done: () => void }) {
  const [title, setTitle] = useState(item.title)
  return (
    <input
      className="row-edit"
      autoFocus
      value={title}
      onChange={(ev) => setTitle(ev.target.value)}
      onBlur={() => {
        done()
        if (title.trim() && title !== item.title) dispatch({ type: 'leisure/update', id: item.id, patch: { title } })
      }}
      onKeyDown={(ev) => {
        if (isEnter(ev)) (ev.target as HTMLInputElement).blur()
        if (ev.key === 'Escape') {
          setTitle(item.title)
          done()
        }
      }}
    />
  )
}

/** What the stream rule says about this couch item, while it runs: Watching the stream, No stream seen... */
function useStreamWord(id: string | undefined): string | null {
  const [st, setSt] = useState<StreamStatus | null>(null)
  useEffect(() => {
    const b = bridge.stream
    if (!b) return
    let live = true
    void b.get().then((x) => live && setSt(x)).catch(() => {})
    const off = b.onStatus(setSt)
    return () => {
      live = false
      off()
    }
  }, [])
  return st && id && st.taskId === id ? st.word : null
}
