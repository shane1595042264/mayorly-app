import { Fragment, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowSquareOut, ChatCircleText, HandWaving, Keyboard, MagnifyingGlass, Question, X } from '@phosphor-icons/react'
import type { MayorlyState } from '@core/index'
import { HOW, lookUp, privacyAt, STORED, WHAT, WORDS } from '../../../shared/words'
import { actionFor, GLOBAL_ACTIONS, keyLabel, KEYS, SCOPES } from '../lib/keymap'
import { hotkeyLabel } from '../lib/keys'
import { requestFeedback } from '../lib/feedback'
import { keyEvent } from '../lib/run'
import { sfx } from '../lib/sound'
import { openWelcome } from '../lib/welcome'
import { KeyCap, keyNow, keysOf, letGo, Line, lineText, onControl, openLink, useCardKeys } from './cardParts'
import { ui9Frame } from './ui9'
import '../styles/welcome.css'

// Help: one page over the deck with everything somebody may have to look up. How to do what is done most, what
// Mayorly's own words mean, every key as it is bound now, and what is kept where. What it says is shared/words.ts, so
// that a phone can say the same; one box at its top looks through all of it at once.

const PARTS = [
  { id: 'how', title: 'How to' },
  { id: 'words', title: 'The words' },
  { id: 'keys', title: 'Keys' },
  { id: 'kept', title: 'What is kept where' },
] as const
type Part = (typeof PARTS)[number]['id']

interface KeyRow { id: string; label: string; note: string; keys: string[]; scope: string }

export function Help({ s, close }: { s: MayorlyState; close: () => void }) {
  const [q, setQ] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()

  const how = useMemo(() => lookUp(HOW, q, (h) => ({ name: h.title, rest: `${lineText(h.says, s)} ${h.also}` })), [q, s])
  const words = useMemo(() => lookUp(WORDS, q, (w) => ({ name: w.word, rest: `${w.means} ${w.also}` })), [q])
  const kept = useMemo(() => lookUp(STORED, q, (x) => ({ name: x.what, rest: `${x.where} ${x.also}` })), [q])
  const keys = useMemo(() => {
    const rows: KeyRow[] = [
      ...GLOBAL_ACTIONS.filter(([a]) => s.settings.hotkeys[a]).map(([a, label]) => ({ id: a, label, note: '', keys: [hotkeyLabel(s.settings.hotkeys[a])], scope: 'global' })),
      ...KEYS.filter((d) => d.scope !== 'keymap').map((d) => ({ id: d.id, label: d.label, note: d.note ?? '', keys: keysOf(d.id, s.settings).map(keyLabel), scope: d.scope as string })),
    ]
    const place = (id: string) => SCOPES.find((x) => x.id === id)?.title ?? ''
    const found = lookUp(rows, q, (r) => ({ name: r.label, rest: `${r.note} ${r.keys.join(' ')} ${place(r.scope)}` }))
    return SCOPES.map((x) => ({ ...x, rows: found.filter((r) => r.scope === x.id) })).filter((x) => x.rows.length)
  }, [q, s])
  const counts: Record<Part, number> = { how: how.length, words: words.length, keys: keys.length, kept: kept.length }
  const none = PARTS.every((p) => !counts[p.id])

  const go = (id: Part) => {
    sfx.tick()
    const el = list.current?.querySelector<HTMLElement>(`[data-part="${id}"]`)
    if (el && list.current) list.current.scrollTo({ top: el.offsetTop - list.current.offsetTop, behavior: reduce ? 'auto' : 'smooth' })
  }
  const scroll = (by: number) => list.current?.scrollBy({ top: by, behavior: reduce ? 'auto' : 'smooth' })
  const feedback = () => {
    close()
    requestFeedback()
  }
  const keymap = () => {
    close()
    // The deck hears its own key once this card has let go of the keyboard.
    setTimeout(() => window.dispatchEvent(keyEvent(keysOf('deck.keymap', s.settings)[0] ?? '?')), 60)
  }

  const card = useCardKeys((e, inField) => {
    if (inField) {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (q) setQ('')
        else close()
      } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault()
        search.current?.blur()
      } else if (e.key === 'F1') {
        e.preventDefault()
        close()
      }
      return
    }
    if (onControl(e)) return
    const act = actionFor(e, 'list', s.settings)
    const part = PARTS[Number(e.key) - 1]
    if (e.key === 'Escape' || keysOf('deck.help', s.settings).includes(e.key)) close()
    else if (e.key === '/') search.current?.focus()
    else if (part) go(part.id)
    else if (act === 'list.down') scroll(120)
    else if (act === 'list.up') scroll(-120)
    else if (act === 'list.top') scroll(-1e6)
    else if (act === 'list.bottom') scroll(1e6)
    else if (e.key === ' ' || e.key === 'PageDown') scroll(420)
    else if (e.key === 'PageUp') scroll(-420)
    else return
    e.preventDefault()
  })

  const frame = ui9Frame('ui9.panel.wood', 2)
  const anything = keyNow('palette', s.settings)
  return createPortal(
    <div className="keymap-wrap" role="dialog" aria-modal="true" aria-label="Help" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <motion.section
        ref={card}
        tabIndex={-1}
        className={`keymap help ${frame ? 'is-framed' : ''}`}
        style={frame}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduce ? { duration: 0.15 } : { type: 'spring', stiffness: 360, damping: 28 }}
      >
        <header className="keymap-head">
          <Question size={22} weight="bold" aria-hidden className="help-mark" />
          <h2 className="keymap-title">Help</h2>
          <label className="keymap-search">
            <MagnifyingGlass size={16} aria-hidden />
            <input ref={search} value={q} onChange={(e) => (setQ(e.target.value), list.current?.scrollTo({ top: 0 }))} placeholder="Press / and type a word" aria-label="Search the help" spellCheck={false} />
          </label>
          <button type="button" className="icon-btn help-x" aria-label="Close" onClick={close}><X size={18} /></button>
        </header>
        <nav className="help-parts" aria-label="Parts of the help">
          {PARTS.map((p, i) => <button key={p.id} type="button" disabled={!counts[p.id]} onClick={(e) => (letGo(e), go(p.id))}><KeyCap>{i + 1}</KeyCap> {p.title}</button>)}
        </nav>
        <div className="keymap-list help-list" ref={list}>
          {!q && <p className="help-what">{WHAT} The tomato on your screen is that timer.</p>}
          {none && (
            <p className="keymap-none dim">
              Nothing in here has that.{anything && <> <KeyCap>{anything}</KeyCap> looks through your tasks and every setting.</>}
            </p>
          )}
          {how.length > 0 && (
            <section data-part="how">
              <h3 className="keymap-section-title">How to</h3>
              <dl className="help-how">
                {how.map((h) => <Fragment key={h.id}><dt>{h.title}</dt><dd><Line text={h.says} s={s} /></dd></Fragment>)}
              </dl>
            </section>
          )}
          {words.length > 0 && (
            <section data-part="words">
              <h3 className="keymap-section-title">The words <span className="dim">What Mayorly calls things, in plain ones.</span></h3>
              <dl className="help-words">
                {words.map((w) => <div key={w.word}><dt>{w.word}</dt><dd>{w.means}</dd></div>)}
              </dl>
            </section>
          )}
          {keys.length > 0 && (
            <section data-part="keys">
              <h3 className="keymap-section-title">Keys <span className="dim">As they are now. Each can be changed in the Keymap.</span></h3>
              {keys.map((x) => (
                <div key={x.id} className="help-scope">
                  <h4>{x.title} {x.blurb && <span>{x.blurb}</span>}</h4>
                  <ul>
                    {x.rows.map((r) => (
                      <li key={r.id} title={r.note || undefined}>
                        <span>{r.label}</span>
                        <span className="help-caps">{r.keys.map((k) => <KeyCap key={k}>{k}</KeyCap>)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
          {kept.length > 0 && (
            <section data-part="kept">
              <h3 className="keymap-section-title">What is kept where</h3>
              <dl className="help-how">
                {kept.map((x) => <Fragment key={x.what}><dt>{x.what}</dt><dd>{x.where}</dd></Fragment>)}
              </dl>
            </section>
          )}
        </div>
        <footer className="keymap-foot help-foot">
          <button type="button" className="btn ghost" onClick={() => openLink(privacyAt())}><ArrowSquareOut size={16} aria-hidden /> Privacy policy</button>
          <button type="button" className="btn ghost" onClick={feedback}><ChatCircleText size={16} aria-hidden /> Send feedback</button>
          <button type="button" className="btn ghost" onClick={keymap}><Keyboard size={16} aria-hidden /> Change a key</button>
          <button type="button" className="btn ghost" onClick={() => openWelcome()}><HandWaving size={16} aria-hidden /> Show the welcome again</button>
          <button type="button" className="btn primary" onClick={close}>Close</button>
        </footer>
      </motion.section>
    </div>,
    document.body,
  )
}
