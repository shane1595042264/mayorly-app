import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check } from '@phosphor-icons/react'
import type { HotkeyAction, MayorlyState } from '@core/index'
import { HOTKEY_LABELS, ownKeysOf } from '../../../shared/commands'
import { keySets, lossesOf, planSet, setOf, type Hotkeys, type KeySetId, type Loss } from '../../../shared/keysets'
import { say } from '../lib/a11y'
import { HERE } from '../lib/keyCapture'
import { hotkeyLabel } from '../lib/keys'
import { dispatch } from '../store'

// The Keymap's top: whole sets of the global shortcuts to pick from (shared/keysets.ts). A set picked first says what it
// would change and what of yours it leaves, and nothing is changed before a yes; after it there is a way back.

const nameOf = (a: HotkeyAction) => HOTKEY_LABELS.find(([x]) => x === a)![1].split(/[,:]/)[0]
const key = (k: string) => (k ? hotkeyLabel(k) : 'none')
/** "Polish ą ć ń; German ñ": whose letters nobody types while the set is on. */
const lost = (losses: Loss[]) => losses.map((l) => `${l.name} ${l.keys.map((k) => k.types).join(' ')}`).join('; ')

export function KeySets({ s }: { s: MayorlyState }) {
  const now = s.settings.hotkeys
  const [pick, setPick] = useState<KeySetId | null>(null)
  const [all, setAll] = useState(false)
  /** What was there before a set was taken on here, for the way back. */
  const [before, setBefore] = useState<Hotkeys | null>(null)
  const sets = useMemo(() => keySets(HERE.mac), [])
  const on = setOf(now, HERE.mac).id
  const others = useMemo(() => [
    ...ownKeysOf(s, HERE).map(({ key, title }) => ({ key, title })),
    ...s.recipes.flatMap((r) => (r.enabled && r.when.kind === 'key' && r.when.key ? [{ key: r.when.key, title: r.name }] : [])),
  ], [s])
  const plan = pick ? planSet(now, pick, HERE.mac, { all, others }) : null
  // What would change is under the sets, which a short window has no room for.
  const shown = useRef<HTMLDivElement>(null)
  useEffect(() => { if (pick) shown.current?.scrollIntoView({ block: 'nearest' }) }, [pick])
  // What they set by hand is asked about for as long as the box is open, ticked or not.
  const own = pick ? planSet(now, pick, HERE.mac, { others }).own : []
  const take = (hotkeys: Hotkeys, words: string) => {
    void dispatch({ type: 'settings/update', patch: { hotkeys } })
    setPick(null)
    setAll(false)
    say(words)
  }

  return (
    <section className="keymap-section keymap-sets" aria-label="Sets of shortcuts">
      <h3 className="keymap-section-title caps">Sets of shortcuts<span className="dim">Every global one at once. What you set yourself stays unless you say so.</span></h3>
      <div className="keyset-row">
        {sets.map((x) => {
          const without = lost(lossesOf(x.keys, HERE.mac))
          return (
            <button key={x.id} type="button" className={`keyset ${on === x.id ? 'is-on' : ''} ${pick === x.id ? 'is-picked' : ''}`} aria-expanded={pick === x.id} onClick={() => { setPick(pick === x.id ? null : x.id); setAll(false) }}>
              <span className="keyset-title">{x.title}{on === x.id && <span className="keyset-on"><Check size={12} weight="bold" aria-hidden /> Yours now</span>}</span>
              <span className="keyset-says">{x.says}</span>
              {without && <span className="keyset-lost">Not typed while it runs: {without}</span>}
            </button>
          )
        })}
      </div>
      {plan && (
        <div ref={shown} className="keyset-plan">
          {plan.changes.length === 0 ? <p className="keyset-none">Nothing would change: every shortcut {own.length ? 'but the ones you set ' : ''}is on this set already.</p> : (
            <>
              <h4 className="keyset-count"><span className="mono num">{plan.changes.length}</span> {plan.changes.length === 1 ? 'shortcut' : 'shortcuts'} would change</h4>
              <ul className="keyset-list" tabIndex={0} aria-label="What would change">
                {plan.changes.map((c) => (
                  <li key={c.action}>
                    <span className="keyset-what">{nameOf(c.action)}</span>
                    <span className="mono">{key(c.from)}</span>
                    <ArrowRight size={12} aria-label="becomes" />
                    <span className={`mono ${c.to ? 'keyset-to' : 'dim'}`}>{key(c.to)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {plan.without.map((w) => (
            <p key={w.action} className="keyset-note">{nameOf(w.action)} {plan.next[w.action] ? `stays on ${key(plan.next[w.action])}` : 'has no key then'}: {key(w.key)} is on {typeof w.by === 'string' ? nameOf(w.by) : w.by.title}.</p>
          ))}
          {own.length > 0 && (
            <label className="check keyset-own">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /><span className="check-box" aria-hidden />
              Change what I set myself too: {own.map((o) => `${nameOf(o.action)} (${key(o.key)})`).join(', ')}
            </label>
          )}
          <div className="keyset-foot">
            {plan.changes.length > 0 && <button type="button" className="btn primary" onClick={() => { setBefore(now); take(plan.next, `${plan.changes.length} shortcuts changed`) }}>Use this set</button>}
            <button type="button" className="btn ghost" onClick={() => setPick(null)}>{plan.changes.length ? 'Leave them as they are' : 'Close'}</button>
          </div>
        </div>
      )}
      {before && !plan && <p className="keyset-back">Changed. <button type="button" className="btn ghost small" onClick={() => { take(before, 'The shortcuts are as they were'); setBefore(null) }}>Put back what I had</button></p>}
    </section>
  )
}
