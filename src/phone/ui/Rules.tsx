import { X } from '@phosphor-icons/react'
import { FILL_KINDS, FILL_NAMES, type ClerkSettings, type HouseRule } from '@core/index'
import { tap } from '../feel'
import { ALLOW, ALLOWED } from '../rules'
import { act, useMayorly } from '../store'
import { ScopedRow } from './ScopedRow'
import { PremiumOnly, PremiumTag } from './Premium'
import { AddLine, Kept, Seg, SettingRow, Sheet, Toggle } from './parts'
import { useSaid } from './SetupParts'

// The clerk's standing instructions, and what it may do without asking. Most rules are learned: something it filed is
// moved, and the correction is written here in words, which can be changed like any other.

const MAX = 300

export function Rules({ onClose }: { onClose: () => void }) {
  const s = useMayorly()
  const { clerk } = s.settings
  const [note, say] = useSaid()
  const set = (p: Partial<ClerkSettings>) => act({ type: 'settings/update', patch: { clerk: { ...clerk, ...p } } })
  const remove = (r: HouseRule) => {
    tap()
    act({ type: 'rule/delete', id: r.id })
    say('Taken off the list.', () => act({ type: 'rule/add', text: r.text }))
  }
  const allow = (scope: 'settings' | 'recipes', title: string, sub: string) => (
    <div className="setup-allow">
      <span className="label">{title}</span>
      <Seg label={title} value={clerk.allow[scope]} options={ALLOW} onChange={(v) => { if (v !== clerk.allow[scope]) { tap(); set({ allow: { ...clerk.allow, [scope]: v } }) } }} />
      <p className="help">{sub} {ALLOWED[clerk.allow[scope]]}</p>
    </div>
  )
  return (
    <Sheet title="House rules" onClose={onClose}>
      <p className="help setup-lead">The clerk reads these before it files anything, ahead of what each ledger says belongs in it. Move something it filed, and the correction is written here by itself.</p>
      {note}
      <div className="list">
        {s.houseRules.map((r) => (
          <div key={r.id} className="row setup-rule">
            <span className="row-main">
              <Kept className="setup-rule-text" label="House rule" value={r.text} max={MAX} onKeep={(v) => { const text = v.trim(); if (!text) return false; act({ type: 'rule/update', id: r.id, text }) }} />
              {r.learnedFrom && <span className="row-sub">Learned from a correction</span>}
            </span>
            <button type="button" className="setup-x" aria-label={`Take off: ${r.text}`} onClick={() => remove(r)}><X size={16} /></button>
          </div>
        ))}
        {s.houseRules.length === 0 && <p className="empty">No rules yet. Correct the clerk once, or write one below.</p>}
        <AddLine label="Another house rule" placeholder="Anything about visas goes to Legal" onAdd={(text) => { tap(); act({ type: 'rule/add', text }) }} />
      </div>

      <h3 className="section-title">When you tell it to do something <PremiumTag /></h3>
      <PremiumOnly part="orders">
      <p className="help setup-lead">In Capture, as you would say it: "set work to weekdays 7am to 4pm", or "every workday add Water the ferns". A line that begins with ! is always read as one.</p>
      {allow('settings', 'Settings', 'Blocked hours, days off, how long a session is.')}
      {allow('recipes', 'Recipes', 'Tasks it adds on their days.')}
      </PremiumOnly>

      <h3 className="section-title">New tasks <PremiumTag /></h3>
      <PremiumOnly part="fill">
      <p className="help setup-lead">What your line leaves out, the AI fills in. What you write yourself always stands, and changing what it filled in teaches it.</p>
      <div className="list">
        <ScopedRow k="clerk.fill" title="Fill in new tasks"><Toggle label="Fill in new tasks" on={clerk.fill} onChange={(fill) => set({ fill })} /></ScopedRow>
        {clerk.fill && <ScopedRow k="clerk.fills" title="What it fills in">{null}</ScopedRow>}
        {clerk.fill && FILL_KINDS.map((k) => <SettingRow key={k} title={FILL_NAMES[k]}><Toggle label={`Fill in: ${FILL_NAMES[k]}`} on={clerk.fills[k]} onChange={(v) => set({ fills: { ...clerk.fills, [k]: v } })} /></SettingRow>)}
      </div>
      </PremiumOnly>

      <h3 className="section-title">What it may do with ledgers <PremiumTag /></h3>
      <PremiumOnly part="clerk">
      <div className="list">
        <ScopedRow k="clerk.createLedgers" title="Start a ledger when nothing fits"><Toggle label="Start a ledger when nothing fits" on={clerk.createLedgers} onChange={(createLedgers) => set({ createLedgers })} /></ScopedRow>
        <ScopedRow k="clerk.consolidate" title="Fold its own ledgers into ones that overlap" sub="Only those it started, never one of yours"><Toggle label="Fold its own ledgers into ones that overlap" on={clerk.consolidate} onChange={(consolidate) => set({ consolidate })} /></ScopedRow>
      </div>
      </PremiumOnly>
    </Sheet>
  )
}
