import { useEffect, useState } from 'react'
import { rowAfter } from '../lib/count'
import { actionFor, keymapOpen, recordUse } from '../lib/keymap'
import { ArrowCounterClockwise, ArrowLeft, Minus, Plus, Repeat, Rocket, Trash, X } from '@phosphor-icons/react'
import {
  formatSuperset, parseSuperset, span, type Id, type MayorlyState, type Superset,
} from '@core/index'
import { bridge } from '../bridge'
import { field, lettered } from '../lib/letters'
import { pressesControl } from '../lib/listkeys'
import { useSteered, walkKey } from '../lib/steps'
import { NumberBox } from '../lib/NumberBox'
import { tip } from '../lib/tips'
import { draftOf, keepDraft } from '../lib/useDraft'
import { current, dispatch } from '../store'
import { EXAMPLES } from '../../../shared/words'

// Superset = your own rotation rule. The desk moves through the slots by itself:
// legal, then dance, then career, rest between, round after round. Part of the Flow tab, whose place it takes while
// one is made or changed.

const blank = (s: MayorlyState): Superset => ({
  id: crypto.randomUUID(),
  name: 'New superset',
  slots: s.ledgers.slice(0, 2).map((l) => ({ id: crypto.randomUUID(), target: { kind: 'ledger', ledgerId: l.id }, minutes: 25 })),
  rounds: 3,
  restMin: 5,
  roundRestMin: 15,
  order: 'fixed',
  onClear: 'next-in-ledger',
})

// What was changed of one and not saved yet, kept while its editor is away: another one picked, the deck closed, an app
// looked at. Of one not made yet there is one draft.
const NEW = 'superset:new'
const keyOf = (s: MayorlyState, id: Id) => (s.supersets.some((x) => x.id === id) ? `superset:${id}` : NEW)
const asLeft = (s: MayorlyState, x: Superset | undefined): Superset | null => (x ? draftOf<Superset>(keyOf(s, x.id)) ?? x : null)
const fresh = (s: MayorlyState): Superset => draftOf<Superset>(NEW) ?? blank(s)

/** `open`: this one, a new one, or 'last', the one on the desk and else the first. */
export function Supersets({ s, open, back }: { s: MayorlyState; open: Id | 'new' | 'last'; back: () => void }) {
  const [draft, setDraft] = useState<Superset | null>(() => (open === 'new' && s.ledgers.length ? fresh(s) : asLeft(s, s.supersets.find((x) => x.id === (open === 'last' ? s.desk.plan?.supersetId : open)) ?? s.supersets[0])))
  const [selected, setSelected] = useState<Id | null>(draft?.id ?? null)
  const saved = s.supersets.find((x) => x.id === draft?.id)
  const dirty = !!draft && JSON.stringify(saved) !== JSON.stringify(draft)
  // Kept as it is changed and not as the editor goes: a box in it says what was typed there only once it goes itself.
  const change = (d: Superset) => {
    keepDraft(keyOf(s, d.id), JSON.stringify(s.supersets.find((x) => x.id === d.id)) === JSON.stringify(d) ? null : d)
    setDraft(d)
  }
  const pick = (ss: Superset | undefined) => {
    if (!ss) return
    setSelected(ss.id)
    setDraft(asLeft(s, ss))
  }
  const make = () => {
    if (!s.ledgers.length) return
    const b = fresh(s)
    setDraft(b)
    setSelected(b.id)
  }
  const save = () => {
    if (!draft || !draft.slots.length) return
    keepDraft(keyOf(s, draft.id), null)
    dispatch({ type: 'superset/save', superset: draft })
  }
  const start = () => {
    if (!draft || !draft.slots.length) return
    save()
    dispatch({ type: 'desk/deploy', mode: 'superset', supersetId: draft.id })
  }
  /** As it was saved last; one not made yet goes altogether. */
  const revert = () => {
    if (!draft || !dirty) return
    keepDraft(keyOf(s, draft.id), null)
    setDraft(saved ?? null)
    if (!saved) setSelected(null)
  }
  const remove = () => {
    if (!draft || !saved) return
    keepDraft(keyOf(s, draft.id), null)
    dispatch({ type: 'superset/delete', id: draft.id })
    setDraft(null)
  }

  useEffect(() => {
    if (!dirty) setDraft(s.supersets.find((x) => x.id === selected) ?? null)
  }, [selected, s.supersets])

  const running = s.desk.plan?.mode === 'superset' ? s.desk.plan.supersetId : null

  // The keyboard: j and k pick a superset, Enter deploys it, S saves it, u puts it back as it was saved, x deletes it, n
  // starts a new one at its name, r goes to a name; m or Backspace goes back to the flow.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keymapOpen() || e.altKey || e.ctrlKey || e.metaKey) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select') || pressesControl(e)) return
      const st = current()
      const list = s.supersets
      const i = list.findIndex((x) => x.id === selected)
      const a = st ? (actionFor(e, 'shelf', st.settings) === 'shelf.back' ? 'shelf.back' : actionFor(e, 'list', st.settings)) : null
      if (list.length && walkKey(e, a, { at: i, go: (n) => pick(list[n]), reach: (from, dir, by) => rowAfter(from, dir, by, list.length) })) {
        e.preventDefault()
        if (a) recordUse(a)
        return
      }
      if (!a) return
      if (a === 'shelf.back' || a === 'list.market') back()
      else if (a === 'list.top') pick(list[0])
      else if (a === 'list.bottom') pick(list[list.length - 1])
      else if (a === 'list.new') {
        make()
        // The next thing is its name.
        requestAnimationFrame(() => { const name = document.getElementById('ss-name') as HTMLInputElement | null; name?.focus(); name?.select() })
      }
      else if (a === 'list.go') start()
      else if (a === 'list.keep') save()
      // Nothing changed here: what was done last, as in any list.
      else if (a === 'list.restore') { if (dirty) revert(); else void bridge.undo() }
      else if (a === 'list.delete') remove()
      else if (a === 'list.rename') {
        if (!draft) return
        document.getElementById('ss-name')?.focus()
      } else return
      e.preventDefault()
      recordUse(a)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [s, selected, draft, saved, back, dirty])
  useSteered(s.supersets.map((x) => x.id), s.supersets.findIndex((x) => x.id === selected))

  return (
    <section className="history" aria-label="Supersets">
    <header className="history-head">
      <button type="button" className="btn ghost" onClick={back} {...tip('shelf.back', 'go back to the flow')}><ArrowLeft size={14} /> Back</button>
      <h3 className="side-title caps">Supersets</h3>
    </header>
    <div className="supersets">
      <aside className="ss-list">
        {s.supersets.map((ss) => (
          <button
            key={ss.id}
            data-row={ss.id}
            className={`ss-item ${ss.id === draft?.id ? 'on' : ''}`}
            onClick={() => pick(ss)}
          >
            <span className="ss-item-name">
              <Repeat size={14} />
              {ss.name}
              {running === ss.id && <span className="live-tag caps">Live</span>}
              {(ss.id === draft?.id ? dirty : !!draftOf(`superset:${ss.id}`)) && <span className="ss-unsaved dim small">not saved</span>}
            </span>
            <span className="mono dim small">{formatSuperset(ss, s.ledgers, s.entries)}</span>
          </button>
        ))}
        <button
          className="ss-item ss-new"
          disabled={s.ledgers.length === 0}
          onClick={make}
          {...tip('list.new', 'make a new superset')}
        >
          <Plus size={14} /> New superset{!!draftOf(NEW) && !!saved && <span className="ss-unsaved dim small">not saved</span>}
        </button>
      </aside>

      {draft ? <Editor key={draft.id} s={s} draft={draft} setDraft={change} dirty={dirty} isNew={!saved} running={running === draft.id} start={start} save={save} revert={revert} remove={remove} /> : (
        <div className="empty">
          <p className="empty-title">No superset selected.</p>
          <p>A superset is a round of ledgers or tasks, each for its own minutes, that the timer goes through by itself. Make one, or type /ss {EXAMPLES.superset} in the capture box.</p>
        </div>
      )}
    </div>
    </section>
  )
}

function Editor({ s, draft, setDraft, dirty, isNew, running, start, save, revert, remove }: {
  s: MayorlyState
  draft: Superset
  setDraft: (d: Superset) => void
  dirty: boolean
  isNew: boolean
  running: boolean
  start: () => void
  save: () => void
  revert: () => void
  remove: () => void
}) {
  const [quick, setQuick] = useState(() => formatSuperset(draft, s.ledgers, s.entries))
  const [quickErr, setQuickErr] = useState<string | null>(null)
  const [quickFocus, setQuickFocus] = useState(false)

  // Keep the one-liner in step with the visual editor unless you are typing in it.
  useEffect(() => {
    if (!quickFocus) setQuick(formatSuperset(draft, s.ledgers, s.entries))
  }, [draft, quickFocus, s.ledgers, s.entries])

  const patch = (p: Partial<Superset>) => setDraft({ ...draft, ...p })
  const slotLedger = (i: number) => {
    const t = draft.slots[i].target
    return t.kind === 'ledger' ? t.ledgerId : s.entries.find((e) => e.id === t.entryId)?.ledgerId ?? ''
  }

  const perRound = draft.slots.reduce((n, sl) => n + sl.minutes, 0) + draft.restMin * Math.max(0, draft.slots.length - 1)
  const rounds = draft.rounds || 1
  const total = perRound * rounds + draft.roundRestMin * Math.max(0, rounds - 1)
  const focusTotal = draft.slots.reduce((n, sl) => n + sl.minutes, 0) * rounds

  return (
    <section className="ss-editor" {...lettered(true, 'superset', ['list.rename', 'list.new', 'list.delete', 'list.restore', 'list.keep', 'list.market', 'list.blitz', 'list.top', 'list.bottom'])}>
      <div className="form-row">
        <label className="field grow" {...field('title')}>
          <span className="field-label caps">Name</span>
          <input id="ss-name" value={draft.name} onChange={(e) => patch({ name: e.target.value })} maxLength={32} />
        </label>
      </div>

      <label className="field">
        <span className="field-label caps">One line</span>
        <input
          className={`mono ${quickErr ? 'invalid' : ''}`}
          value={quick}
          spellCheck={false}
          onFocus={() => setQuickFocus(true)}
          onBlur={() => {
            setQuickFocus(false)
            setQuickErr(null)
          }}
          onChange={(e) => {
            setQuick(e.target.value)
            const r = parseSuperset(e.target.value, s.ledgers, () => crypto.randomUUID(), draft.name)
            if (r.ok) {
              setQuickErr(null)
              setDraft({ ...r.superset, id: draft.id, name: draft.name })
            } else setQuickErr(r.error)
          }}
        />
        <span className={quickErr ? 'field-error' : 'field-help'}>
          {quickErr ?? 'ledger minutes, comma separated. Options: x3 rounds, loop, rest 5, rr 15, shuffle, clear-next.'}
        </span>
      </label>

      <ol className="slots">
        {draft.slots.map((sl, i) => (
          <li key={sl.id} className="slot">
            <span className="slot-letter">{String.fromCharCode(65 + i)}</span>
            <select
              {...field('')}
              value={slotLedger(i)}
              aria-label={`Slot ${i + 1} ledger`}
              onChange={(e) => {
                const slots = draft.slots.map((x, j) => (j === i ? { ...x, target: { kind: 'ledger' as const, ledgerId: e.target.value } } : x))
                patch({ slots })
              }}
            >
              {s.ledgers.map((l) => (
                <option key={l.id} value={l.id}>{l.code}  {l.name}</option>
              ))}
            </select>
            <span className="stepper">
              <button className="icon-btn" aria-label="Five minutes less" onClick={() => patch({ slots: draft.slots.map((x, j) => (j === i ? { ...x, minutes: Math.max(5, x.minutes - 5) } : x)) })}>
                <Minus size={12} />
              </button>
              <span className="mono num">{sl.minutes}m</span>
              <button className="icon-btn" aria-label="Five minutes more" onClick={() => patch({ slots: draft.slots.map((x, j) => (j === i ? { ...x, minutes: Math.min(240, x.minutes + 5) } : x)) })}>
                <Plus size={12} />
              </button>
            </span>
            <button className="icon-btn" aria-label={`Remove slot ${i + 1}`} onClick={() => patch({ slots: draft.slots.filter((_, j) => j !== i) })}>
              <X size={14} />
            </button>
          </li>
        ))}
        <li>
          <button
            className="btn ghost"
            {...field('')}
            disabled={s.ledgers.length === 0 || draft.slots.length >= 12}
            onClick={() => {
              const used = new Set(draft.slots.map((_, i) => slotLedger(i)))
              const l = s.ledgers.find((x) => !used.has(x.id)) ?? s.ledgers[0]
              patch({ slots: [...draft.slots, { id: crypto.randomUUID(), target: { kind: 'ledger', ledgerId: l.id }, minutes: 25 }] })
            }}
          >
            <Plus size={14} /> Add slot
          </button>
        </li>
      </ol>

      <div className="rules">
        <Num label="Rounds" help="0 loops until you stand down" value={draft.rounds} min={0} max={24} onChange={(rounds) => patch({ rounds })} />
        <Num label="Rest" help="minutes between slots" value={draft.restMin} min={0} max={120} onChange={(restMin) => patch({ restMin })} />
        <Num label="Round rest" help="minutes between rounds" value={draft.roundRestMin} min={0} max={180} onChange={(roundRestMin) => patch({ roundRestMin })} />
        <Toggle label="Order" value={draft.order} options={[['fixed', 'Fixed'], ['shuffle', 'Shuffle each round']]} onChange={(order) => patch({ order })} />
        <Toggle label="When an entry is cleared" value={draft.onClear} options={[['next-in-ledger', 'Next in the same ledger'], ['next-slot', 'Jump to the next slot']]} onChange={(onClear) => patch({ onClear })} />
      </div>

      <Timeline s={s} draft={draft} />
      <p className="ss-total mono num dim">
        {draft.rounds ? `${draft.rounds} rounds` : 'Loops'}  {span(focusTotal * 60_000)} focus  {draft.rounds ? `${span(total * 60_000)} total` : `${span(perRound * 60_000)} a round`}
      </p>

      <div className="form-actions">
        <button className="btn primary" disabled={draft.slots.length === 0} onClick={start} {...tip('list.go', 'start it')}>
          <Rocket size={16} /> {running ? 'Start over' : 'Start'}
        </button>
        <button className="btn" disabled={!dirty || draft.slots.length === 0} onClick={save} {...tip('list.keep', 'save it')}>Save</button>
        {dirty && <button className="btn ghost" title={isNew ? 'It was never saved' : 'What was changed here and not saved goes'} onClick={revert} {...tip('list.restore', isNew ? 'throw it away' : 'put it back as it was saved')}><ArrowCounterClockwise size={14} /> {isNew ? 'Throw it away' : 'As it was saved'}</button>}
        {!isNew && (
          <button className="btn ghost" onClick={remove} {...tip('list.delete', 'delete it')}>
            <Trash size={14} /> Delete
          </button>
        )}
      </div>
    </section>
  )
}

/** One round, to scale: focus slots as bars, rests as gaps. */
function Timeline({ s, draft }: { s: MayorlyState; draft: Superset }) {
  const parts: { key: string; kind: 'focus' | 'rest'; min: number; code?: string }[] = []
  draft.slots.forEach((sl, i) => {
    if (i > 0 && draft.restMin > 0) parts.push({ key: `r${i}`, kind: 'rest', min: draft.restMin })
    const id = sl.target.kind === 'ledger' ? sl.target.ledgerId : s.entries.find((e) => e.id === (sl.target as { entryId: Id }).entryId)?.ledgerId
    parts.push({ key: sl.id, kind: 'focus', min: sl.minutes, code: s.ledgers.find((l) => l.id === id)?.code })
  })
  if (draft.roundRestMin > 0 && draft.rounds !== 1) parts.push({ key: 'rr', kind: 'rest', min: draft.roundRestMin })
  const total = parts.reduce((n, p) => n + p.min, 0) || 1
  return (
    <div className="timeline" role="img" aria-label={`One round: ${parts.map((p) => (p.kind === 'focus' ? `${p.code} ${p.min} minutes` : `rest ${p.min}`)).join(', ')}`}>
      {parts.map((p) => (
        <span key={p.key} className={`tl tl-${p.kind}`} style={{ flexGrow: p.min }} title={`${p.kind === 'focus' ? p.code : 'Rest'} ${p.min}m`}>
          {p.kind === 'focus' && p.min / total > 0.08 && <b className="mono">{p.code}</b>}
        </span>
      ))}
    </div>
  )
}

function Num({ label, help, value, min, max, onChange }: { label: string; help: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="field">
      <span className="field-label caps">{label}</span>
      <NumberBox className="mono num" value={value} min={min} max={max} step={1} label={label} set={(n) => onChange(n ?? min)} />
      <span className="field-help">{help}</span>
    </label>
  )
}

function Toggle<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="field">
      <span className="field-label caps">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}
