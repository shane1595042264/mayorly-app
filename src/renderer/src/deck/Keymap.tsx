import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowCounterClockwise, Keyboard, MagnifyingGlass } from '@phosphor-icons/react'
import { DEFAULT_HOTKEYS, type HotkeyAction, type MayorlyState } from '@core/index'
import { keyTaken, ownKeysOf, withKey } from '../../../shared/commands'
import { HERE } from '../lib/keyCapture'
import { MODIFIER_KEYS, acceleratorOf, hotkeyLabel, hotkeyRefusal } from '../lib/keys'
import { bridge } from '../bridge'
import { awaitKey, conflictsOf, GLOBAL_ACTIONS, KEYS, keyLabel, keyOf, keysFor, SCOPES, setKeymapOpen, usesOf, type Scope } from '../lib/keymap'
import { reveal } from '../lib/listkeys'
import { dispatch } from '../store'
import { ScopeMark, ScopeMarks } from './ScopeMark'
import { say as tell, useDialog } from '../lib/a11y'
import { KeySets } from './KeySets'
import { ui9Frame } from './ui9'

// The Keymap screen, after Minecraft's controls: sections of rows, each a thing you can do
// and the key that does it, bevelled keycaps you press and then press a key into. Sections
// and rows rank by how often this machine has used them. Everything here works by keyboard.
// At its top, whole sets of the global ones (KeySets).

interface Row {
  id: string
  scope: Scope
  label: string
  note?: string
  keys: string[]
  defaults: string[]
  fixed: boolean
  range: boolean
  global: HotkeyAction | null
  /** One a person gave to something out of the list of everything, by its id there. */
  own?: string
  changed: boolean
  uses: number
  conflicts: string[]
}

type Slot = 0 | 1

const scopeTitle = (id: Scope) => SCOPES.find((x) => x.id === id)?.title ?? id

export function Keymap({ s, close }: { s: MayorlyState; close: () => void }) {
  const [q, setQ] = useState('')
  const [sel, setSelState] = useState('')
  const selRef = useRef('')
  const setSel = (id: string) => {
    selRef.current = id
    setSelState(id)
  }
  const [waiting, setWaiting] = useState<{ id: string; slot: Slot } | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  useDialog(wrap, { hold: !!waiting })
  /** Tab went to a control, so Enter is that one's until the list is used again. */
  const tabbed = useRef(false)

  useEffect(() => {
    setKeymapOpen(true)
    return () => setKeymapOpen(false)
  }, [])

  const rows = useMemo<Row[]>(() => {
    const hk = s.settings.hotkeys
    const global: Row[] = GLOBAL_ACTIONS.map(([a, label]) => ({
      id: `global.${a}`,
      scope: 'global',
      label,
      keys: [hk[a]],
      defaults: [DEFAULT_HOTKEYS[a]],
      fixed: false,
      range: false,
      global: a,
      changed: hk[a] !== DEFAULT_HOTKEYS[a],
      uses: usesOf(`global.${a}`),
      // Keys left unset ('') are no clash with each other.
      conflicts: hk[a] ? [keyTaken(s, hk[a], { id: `key:${a}`, hotkey: a }, HERE) ?? []].flat() : [],
    }))
    const own: Row[] = ownKeysOf(s, HERE).map(({ id, key, title }) => ({
      id: `own.${id}`, scope: 'own', label: title, keys: [key], defaults: [''], fixed: false, range: false, global: null, own: id,
      changed: true, uses: usesOf(id), conflicts: [keyTaken(s, key, { id }, HERE) ?? []].flat(),
    }))
    const local: Row[] = KEYS.map((d) => {
      const keys = keysFor(d.id, s.settings)
      return {
        id: d.id,
        scope: d.scope,
        label: d.label,
        note: d.note,
        keys,
        defaults: d.keys,
        fixed: !!d.fixed,
        range: !!d.range,
        global: null,
        changed: !!s.settings.keymap?.[d.id]?.length,
        uses: usesOf(d.id),
        conflicts: d.range ? [] : conflictsOf(d.id, keys, s.settings).map((c) => `${scopeTitle(c.scope)}: ${c.label}`),
      }
    })
    return [...global, ...own, ...local]
  }, [s])

  const needle = q.trim().toLowerCase()
  const sections = useMemo(() => {
    const matches = (r: Row) =>
      !needle ||
      [r.label, r.note ?? '', scopeTitle(r.scope), ...r.keys.map((k) => (r.global || r.own ? hotkeyLabel(k) : keyLabel(k)))].some((t) => t.toLowerCase().includes(needle))
    const by = SCOPES.map((sc, i) => ({
      ...sc,
      i,
      rows: rows
        .filter((r) => r.scope === sc.id && matches(r))
        .map((r, j) => ({ r, j }))
        .sort((a, b) => b.r.uses - a.r.uses || a.j - b.j)
        .map((x) => x.r),
    })).filter((sc) => sc.rows.length)
    const total = (sc: { rows: Row[] }) => sc.rows.reduce((n, r) => n + r.uses, 0)
    return by.sort((a, b) => total(b) - total(a) || a.i - b.i)
  }, [rows, needle])
  const visible = useMemo(() => sections.flatMap((sc) => sc.rows), [sections])

  useEffect(() => {
    if (!visible.some((r) => r.id === sel)) setSel(visible[0]?.id ?? '')
  }, [visible, sel])
  useEffect(() => {
    if (sel) reveal(document.querySelector(`[data-krow="${CSS.escape(sel)}"]`))
  }, [sel])

  const say = (text: string) => {
    if (!text) return
    setFlash(text)
    tell(text)
    setTimeout(() => setFlash(null), 2500)
  }
  const setLocal = (r: Row, keys: string[]) => {
    const same = keys.length === r.defaults.length && keys.every((k, i) => k === r.defaults[i])
    const next = { ...s.settings.keymap }
    if (same) delete next[r.id]
    else next[r.id] = keys
    dispatch({ type: 'settings/update', patch: { keymap: next } })
  }
  const setGlobal = (a: HotkeyAction, accel: string) => dispatch({ type: 'settings/update', patch: { hotkeys: { ...s.settings.hotkeys, [a]: accel } } })
  const setOwn = (id: string, accel: string) => dispatch({ type: 'settings/update', patch: withKey(s.settings, { id }, accel) })
  const assign = (r: Row, slot: Slot, e: KeyboardEvent) => {
    if (r.global || r.own) {
      const accel = acceleratorOf(e)
      if (!accel) {
        say(hotkeyRefusal(e) ?? '')
        return
      }
      if (r.global) setGlobal(r.global, accel)
      else setOwn(r.own!, accel)
      return
    }
    const k = keyOf(e)
    if (!k) return
    if (slot === 0) setLocal(r, [k, ...r.keys.slice(1).filter((x) => x !== k)])
    else setLocal(r, Array.from(new Set([r.keys[0] ?? k, k])))
  }
  const reset = (r: Row) => {
    if (r.global) setGlobal(r.global, DEFAULT_HOTKEYS[r.global])
    else if (r.own) setOwn(r.own, '')
    else if (!r.fixed) setLocal(r, r.defaults)
  }
  const resetAll = () => {
    if (!confirmReset) {
      setConfirmReset(true)
      return
    }
    dispatch({ type: 'settings/update', patch: { keymap: {}, hotkeys: { ...DEFAULT_HOTKEYS } } })
    setConfirmReset(false)
  }
  const bind = (r: Row, slot: Slot) => {
    if (r.fixed || r.range) return
    tell(`Press the new key for ${r.label}, or Escape`)
    setSel(r.id)
    setWaiting({ id: r.id, slot })
  }
  // Waiting on a global hotkey: the shell lets go of its shortcuts, so one already in use reaches here.
  useEffect(() => (waiting ? awaitKey() : undefined), [waiting])
  const waitingGlobal = !!waiting && /^(global|own)\./.test(waiting.id)
  useEffect(() => {
    if (!waitingGlobal) return
    bridge.holdHotkeys?.(true)
    return () => bridge.holdHotkeys?.(false)
  }, [waitingGlobal])

  // This screen's own keys, ahead of everyone else's while it is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (waiting) {
        if (MODIFIER_KEYS.has(e.key)) return
        e.preventDefault()
        const r = rows.find((x) => x.id === waiting.id)
        if (e.key !== 'Escape' && r) assign(r, waiting.slot, e)
        setWaiting(null)
        return
      }
      if (e.target === search.current) {
        if (e.key === 'Escape') {
          e.preventDefault()
          if (q) setQ('')
          else search.current?.blur()
        } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
          e.preventDefault()
          search.current?.blur()
        }
        return
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'Tab') tabbed.current = true
      const k = keyOf(e)
      // A button reached with Tab keeps its own Enter, and a list that has the focus its own arrows.
      const on = e.target as HTMLElement
      if (k === 'Enter' && (on.closest?.('.keymap-foot, .scope-mark, .keymap-sets') || (tabbed.current && on.closest?.('button')))) return
      if (/^Arrow/.test(k ?? '') && on.closest?.('.keyset-list')) return
      const go = (to: number) => {
        tabbed.current = false
        const r = visible[to]
        setSel(r?.id ?? '')
        if (r) tell(`${r.label}, ${wordsOf(r)}`)
      }
      const i = visible.findIndex((r) => r.id === selRef.current)
      const row = visible[i]
      if (k === 'Escape') close()
      else if (k === '/') {
        search.current?.focus()
        search.current?.select()
      } else if (k === 'j' || k === 'ArrowDown') go(Math.min(i + 1, visible.length - 1))
      else if (k === 'k' || k === 'ArrowUp') go(Math.max(i - 1, 0))
      else if (k === 'g') go(0)
      else if (k === 'G') go(visible.length - 1)
      else if (k === 'Enter' || k === 'Shift+Enter') {
        if (row) bind(row, k === 'Enter' ? 0 : 1)
      } else if (k === 'Backspace') {
        if (row) reset(row)
      } else if (k === 'Delete') {
        // A global key goes altogether; an in-app one keeps its first key.
        if (row?.global) setGlobal(row.global, '')
        else if (row?.own) setOwn(row.own, '')
        else if (row && !row.fixed) setLocal(row, row.keys.slice(0, 1))
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const changed = rows.filter((r) => r.changed).length
  // The founder's wood panel as the frame, at 2x, around the dark screen; the CSS bevel until drawn.
  const frame = ui9Frame('ui9.panel.wood', 2)

  // On the page, not in the deck: the deck can sit partly off the window, and this screen is
  // sized to the window so it always fits whole.
  return createPortal(
    <div ref={wrap} className="keymap-wrap" role="dialog" aria-modal="true" aria-label="Keymap" tabIndex={-1} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`keymap ${frame ? 'is-framed' : ''}`} style={frame}>
        <header className="keymap-head">
          <Keyboard size={22} />
          <h2 className="keymap-title">Controls</h2>
          <label className="keymap-search">
            <MagnifyingGlass size={14} />
            <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search  /" spellCheck={false} autoComplete="off" aria-label="Search the keymap" />
          </label>
          <span className="keymap-hint dim">{flash ?? 'j k select   Enter rebind   Backspace default   Del remove   Esc done'}</span>
        </header>
        <div className="keymap-list" onPointerDown={() => (tabbed.current = false)}>
          {!needle && <KeySets s={s} />}
          {sections.map((sc) => (
            <section key={sc.id} className="keymap-section">
              <h3 className="keymap-section-title caps">
                {sc.title}
                {sc.blurb && <span className="dim">{sc.blurb}</span>}
                {sc.rows[0].global && <ScopeMarks s={s} demo={bridge.kind === 'web'}><ScopeMark k="hotkeys" what="Global hotkeys" /></ScopeMarks>}
              </h3>
              {sc.rows.map((r) => (
                <KeyRow key={r.id} r={r} selected={sel === r.id} waiting={waiting} onSelect={() => setSel(r.id)} onBind={(slot) => bind(r, slot)} onReset={() => reset(r)} />
              ))}
            </section>
          ))}
          {visible.length === 0 && <p className="dim keymap-none">Nothing matches.</p>}
        </div>
        <footer className="keymap-foot">
          <span className="dim small">{changed === 0 ? 'Every key at its default' : `${changed} changed`}</span>
          <ScopeMarks s={s} demo={bridge.kind === 'web'}><span className="keymap-scope">Keys in the app <ScopeMark k="keymap" what="Keys in the app" /></span></ScopeMarks>
          <button type="button" className={`btn ${confirmReset ? 'warn' : 'ghost'}`} onClick={resetAll} onBlur={() => setConfirmReset(false)}>
            {confirmReset ? 'Confirm: every key back to its default' : 'Reset all'}
          </button>
          <button type="button" className="btn primary" onClick={close}>Done</button>
        </footer>
      </div>
    </div>
 ,
    document.body,
  )
}

/** The keys of a row in words. */
const wordsOf = (r: Row) => r.keys.map((k) => (!k ? 'no key' : r.global || r.own ? hotkeyLabel(k) : keyLabel(k))).join(r.range ? ' to ' : ' or ')

function KeyRow({ r, selected, waiting, onSelect, onBind, onReset }: {
  r: Row
  selected: boolean
  waiting: { id: string; slot: Slot } | null
  onSelect: () => void
  onBind: (slot: Slot) => void
  onReset: () => void
}) {
  const cap = (k: string | undefined, slot: Slot) => {
    const isWaiting = waiting?.id === r.id && waiting.slot === slot
    const text = isWaiting ? '> ? <' : k ? (r.global || r.own ? hotkeyLabel(k) : keyLabel(k)) : '+'
    if (r.fixed) return <span className="keycap fixed">{text}</span>
    return (
      <button
        type="button"
        className={`keycap ${isWaiting ? 'is-waiting' : ''} ${!k ? 'is-empty' : ''} ${k && r.conflicts.length ? 'is-conflict' : ''}`}
        onClick={() => onBind(slot)}
        title={k ? 'Press, then the new key' : 'A second key'}
        aria-label={`${r.label}: ${isWaiting ? 'waiting for the new key' : k ? `${text}, change it` : slot ? 'give it a second key' : 'give it a key'}`}
      >
        {text}
      </button>
    )
  }
  return (
    <div className={`keymap-row ${selected ? 'is-selected' : ''}`} data-krow={r.id} onClick={onSelect} onFocus={onSelect}>
      <div className="keymap-what">
        <span className="keymap-label">{r.label}</span>
        {r.note && <span className="keymap-note">{r.note}</span>}
        {r.conflicts.length > 0 && <span className="keymap-conflict">Also {r.conflicts.join(', ')}</span>}
      </div>
      {r.range ? <span className="keycap fixed">{keyLabel(r.keys[0])} to {keyLabel(r.keys[1])}</span> : cap(r.keys[0], 0)}
      {r.range || r.global || r.own || (r.fixed && !r.keys[1]) ? <span /> : cap(r.keys[1], 1)}
      {r.changed ? (
        <button type="button" className="icon-btn" title={r.own ? 'Take the key away' : 'Back to the default'} aria-label={r.own ? `Take the key of ${r.label} away` : `Reset ${r.label}`} onClick={onReset}>
          <ArrowCounterClockwise size={14} />
        </button>
      ) : (
        <span />
      )}
    </div>
  )
}
