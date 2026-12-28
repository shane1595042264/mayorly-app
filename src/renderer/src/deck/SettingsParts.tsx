import type { ReactNode } from 'react'
import { Keyboard } from '@phosphor-icons/react'
import type { ScopedKey } from '@core/index'
import { KNOBS } from '../../../shared/commands'
import { useCommandKey } from '../lib/keyCapture'
import { hotkeyLabel } from '../lib/keys'
import { ScopeMark } from './ScopeMark'

// What every section of the desktop's Settings is made of: a row, a check, a choice of a few.

/**
 * One section: its title and what it is for on the left, its controls in a panel on the right (stacked
 * when the deck is narrow). `setting` is more words for the search to find it by. `scope`: the row is
 * one setting, with the word that says whose it is; a row of several has it beside each.
 */
export function Row({ title, desc, setting, scope, aside, children }: { title: string; desc?: ReactNode; setting?: string; scope?: ScopedKey; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="setting-row">
      <div className="setting-label">
        <h3 className="side-title" data-setting={setting ? `${title}, ${setting}` : undefined}>{title}</h3>
        {desc && <p className="setting-desc">{desc}</p>}
        {scope && <ScopeMark k={scope} what={title} />}
        {aside}
      </div>
      <div className="setting-panel">{children}</div>
    </section>
  )
}

/**
 * The shortcut of a setting (shared/commands.ts), or the way to give it one: click it and press the keys. A switch turns
 * round with it, a choice goes to its next, a number asks which. `knob` is the setting's place, as `eyes.on`.
 */
export function KeyMark({ knob }: { knob: string }) {
  const k = Object.hasOwn(KNOBS, knob) ? KNOBS[knob] : null
  const key = useCommandKey({ id: `set:${knob}`, hotkey: k?.hotkey })
  if (!k) return null
  const { listening, held, say, value } = key
  const { className: _, children: __, ...box } = key.box
  return (
    <button
      type="button"
      {...box}
      className={`scope-mark key-mark ${listening ? 'is-listening' : ''} ${value ? 'is-turned' : ''}`}
      aria-label={`${k.title}: ${value ? hotkeyLabel(value) : 'no shortcut'}. Click and press the keys`}
      title={value ? 'Its shortcut, from any app. Click, then press others; Backspace takes it away' : 'Give it a shortcut: click, then press the keys'}
    >
      <Keyboard size={14} aria-hidden />
      <span role={say ? 'alert' : undefined}>{say ?? (listening ? (held ? `${hotkeyLabel(held)}+` : 'Press the keys') : value ? hotkeyLabel(value) : 'Key')}</span>
    </button>
  )
}

/** What stands beside a control: its shortcut, and whose the setting is. `knob`: its place, where that is not its `scope`; null for one whose shortcut is shown elsewhere. */
interface Marked { scope?: ScopedKey; knob?: string | null }
export function Marks({ scope, knob = scope, what }: Marked & { what: string }) {
  return <span className="marks">{knob && <KeyMark knob={knob} />}{scope && <ScopeMark k={scope} what={what} />}</span>
}

/** A choice of a few, side by side. */
export function Seg<T extends string>({ label, value, options, onChange, scope, knob }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void } & Marked) {
  const field = (
    <div className="field">
      <span className="field-label caps">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
        ))}
      </div>
    </div>
  )
  return scope || knob ? <div className="scoped-field">{field}<Marks scope={scope} knob={knob} what={label} /></div> : field
}

export function Check({ label, value, onChange, tip: tipAttrs, scope, knob }: { label: string; value: boolean; onChange: (v: boolean) => void; tip?: Record<string, string> } & Marked) {
  const box = (
    <label className="check" {...tipAttrs}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="check-box" aria-hidden />
      <span>{label}</span>
    </label>
  )
  return scope || knob ? <div className="scoped">{box}<Marks scope={scope} knob={knob} what={label} /></div> : box
}
