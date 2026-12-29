import { useState } from 'react'
import { AppWindow, Plus, Trash } from '@phosphor-icons/react'
import type { Asker, VoiceSettings } from '@core/index'
import { comboOf } from '../../../shared/accelerator'
import { standsWords, type RoundRow } from '../../../shared/ai/round'
import type { AskWho } from '../../../shared/ask'
import { isEnter } from '../../../shared/ime'
import { requestDeckTab } from '../lib/deckTab'
import { IS_MAC, IS_LINUX } from '../lib/keys'
import { PLAN_LOOK } from '../lib/planLook'
import { useLeave } from '../lib/useLeave'
import { keysOf, Shortcut, useKeyboard } from './ShortcutBox'
import type { SetVoice } from './VoiceArea'

// The AIs that "ask AI" goes to (MAYOR-125, shared/ai/round.ts), in Settings: which of them may be asked, how each stands,
// the shortcut that opens one in a window of its own, and any other app the person adds. Their order, and getting one ready,
// is on the AI tab (AiOrder.tsx).

/** As many of one's own as are kept (cleanAskers in the reducer). */
const MOST = 8

export function AskerMark({ id, size = 16 }: { id: string; size?: number }) {
  const look = PLAN_LOOK[id as keyof typeof PLAN_LOOK]
  const I = look?.icon ?? AppWindow
  return <I size={size} weight="fill" aria-hidden style={{ color: look?.color ?? 'var(--ink-2)' }} />
}

export function Askers({ v, set, who, mine }: { v: VoiceSettings; set: SetVoice; who: AskWho; mine: string[] }) {
  const keyboard = useKeyboard()
  const [fresh, setFresh] = useState<string | null>(null)
  const change = (id: string, patch: Partial<Asker>) => set((v) => ({ askers: v.askers.map((a) => (a.id === id ? { ...a, ...patch } : a)) }))
  const add = () => {
    const id = crypto.randomUUID()
    setFresh(id)
    set((v) => ({ askers: [...v.askers, { id, on: true, name: '' }] }))
  }
  const known = (id: string) => id in PLAN_LOOK
  const next = who.round.find((r) => r.id === who.next)
  return (
    <div className="field">
      <span className="field-label caps">Automatic goes to</span>
      <ul className="askers">
        {v.askers.filter((a) => !IS_LINUX || (known(a.id) && a.id !== 'skydive')).map((a) => (
          <One
            key={a.id} a={a} row={who.round.find((r) => r.id === a.id)} label={a.keys ? keysOf({ keys: a.keys, at: a.at }, keyboard) : ''} fresh={a.id === fresh}
            ours={!!a.keys && mine.some((k) => comboOf(k) === comboOf(a.keys!))}
            change={(p) => change(a.id, p)} remove={known(a.id) ? undefined : () => set((v) => ({ askers: v.askers.filter((x) => x.id !== a.id) }))}
          />
        ))}
      </ul>
      <p className="field-help">
        {next ? <>Next: <b>{next.name}</b>. </> : 'None of them can be asked just now. '}
        {v.askBy === 'turns' ? 'They take turns, and the one with the most left before its reset gets the most of them.' : 'The first of these that can.'} Say a name to ask a certain one: "ask {IS_LINUX ? 'Claude' : 'Skydive'}".
      </p>
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => requestDeckTab('AI')}>Their order, and signing in</button>
        {!IS_LINUX && v.askers.filter((a) => !known(a.id)).length < MOST && <button type="button" className="btn" onClick={add}><Plus size={14} weight="bold" aria-hidden /> Add another AI app</button>}
      </div>
    </div>
  )
}

function One({ a, row, label, fresh, ours, change, remove }: { a: Asker; row?: RoundRow; label: string; fresh: boolean; ours: boolean; change: (p: Partial<Asker>) => void; remove?: () => void }) {
  const name = row?.name || a.name || ''
  // Skydive, and any app of one's own: a shortcut opens it.
  const opens = a.id === 'skydive' ? row?.is !== 'missing' : !!remove
  return (
    <li className="asker">
      <div className="asker-main">
        <label className="check">
          <input type="checkbox" checked={a.on} onChange={(e) => change({ on: e.target.checked })} aria-label={remove ? `${name || 'This app'} takes turns` : undefined} />
          <span className="check-box" aria-hidden />
          <AskerMark id={a.id} />
          {!remove && <span>{name}</span>}
        </label>
        {remove && <Name value={a.name ?? ''} fresh={fresh} onChange={(name) => change({ name })} />}
        <span className="asker-is">{remove && !a.name ? 'Needs a name' : row ? standsWords(row, Date.now(), label) : ''}</span>
        {remove && <button type="button" className="icon-btn" aria-label={`Remove ${name || 'this app'}`} title="Remove" onClick={remove}><Trash size={15} /></button>}
      </div>
      {opens && <Shortcut label={label} value={a.keys ?? ''} onChange={(keys, at) => change({ keys, at })} />}
      {ours && <span className="field-error" role="alert">{label} is Mayorly's own: nothing can be typed where it leads.</span>}
      {a.id === 'skydive' && opens && !ours && <p className="field-help">The one that opens Skydive{IS_MAC ? ', as its own settings have it' : ''}. What you ask is typed into its box and sent.</p>}
    </li>
  )
}

function Name({ value, fresh, onChange }: { value: string; fresh: boolean; onChange: (name: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  const keep = () => {
    if (text === null) return
    const is = text.replace(/\s+/g, ' ').trim()
    setText(null)
    if (is !== value) onChange(is)
  }
  useLeave(keep)
  return <input className="asker-name" autoFocus={fresh} aria-label="What this app is called" placeholder="Name of the app" maxLength={30} value={text ?? value} onChange={(e) => setText(e.target.value)} onBlur={keep} onKeyDown={(e) => isEnter(e) && (e.target as HTMLInputElement).blur()} />
}
