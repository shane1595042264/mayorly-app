import type { ReactNode } from 'react'
import type { ScopedKey } from '@core/index'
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

/** A choice of a few, side by side. */
export function Seg<T extends string>({ label, value, options, onChange, scope }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; scope?: ScopedKey }) {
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
  return scope ? <div className="scoped-field">{field}<ScopeMark k={scope} what={label} /></div> : field
}

export function Check({ label, value, onChange, tip: tipAttrs, scope }: { label: string; value: boolean; onChange: (v: boolean) => void; tip?: Record<string, string>; scope?: ScopedKey }) {
  const box = (
    <label className="check" {...tipAttrs}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="check-box" aria-hidden />
      <span>{label}</span>
    </label>
  )
  return scope ? <div className="scoped">{box}<ScopeMark k={scope} what={label} /></div> : box
}
