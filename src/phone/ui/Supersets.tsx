import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CaretDown, Play, Plus, Trash, X } from '@phosphor-icons/react'
import { formatSuperset, type Id, type Superset, type SupersetSlot } from '@core/index'
import { EXAMPLES } from '../../shared/words'
import { isEnter } from '../../shared/ime'
import { captured, onFeel, tap } from '../feel'
import { act, current, useMayorly } from '../store'
import { blankSet, setFromLine, setNamed, setSaid, SLOTS, slotAdded, slotFrom, slotMoved, slotOn, slotsSaid, slotStepped, slotTasks, slotValue } from '../supersets'
import { HoldList } from './HoldList'
import { LedgerDot, nudge, Sheet, Stepper, Toggle, useArm, useOpen } from './parts'
import { Over, Pick, useSaid } from './SetupParts'

// Supersets on the iPhone: a round of ledgers or tasks, each for its own minutes, that the timer goes through by itself.
// The deck's editor (deck/Supersets.tsx) for a thumb: a slot is opened with a tap and carried with a hold, and the whole of
// it can be written as one line.

const newId = () => crypto.randomUUID()
const start = (id: Id) => act({ type: 'desk/deploy', mode: 'superset', supersetId: id })

export function Supersets({ onClose }: { onClose: () => void }) {
  const s = useMayorly()
  const [open, show, close] = useOpen<string>()
  const [note, say, clear] = useSaid()
  const running = s.desk.status !== 'idle' && s.desk.plan?.mode === 'superset' ? s.desk.plan.supersetId : null
  return (
    <Sheet title="Supersets" onClose={onClose}>
      <p className="help setup-lead">A round of ledgers or tasks, each for its own minutes. The timer goes through them by itself, with a rest between.</p>
      {note}
      <div className="list">
        {s.supersets.map((ss) => (
          <div key={ss.id} className="row setup-line">
            <button type="button" className="setup-open" onClick={() => { tap(); clear(); show(ss.id) }}>
              <span className="row-main">
                <span className="row-title">{ss.name}{running === ss.id ? ', running' : ''}</span>
                <span className="row-sub">{ss.slots.length ? slotsSaid(s, ss) : 'No slots: nothing to go through yet'}</span>
                {ss.slots.length > 0 && <span className="row-sub setup-next">{setSaid(ss)}</span>}
              </span>
            </button>
            <button type="button" className="btn setup-go" aria-label={`Start ${ss.name}`} disabled={!ss.slots.length || running === ss.id} onClick={() => start(ss.id)}><Play size={18} weight="fill" /></button>
          </div>
        ))}
        {s.supersets.length === 0 && <p className="empty">None yet. One might be 25 minutes of study and 10 of the house, three times over.</p>}
      </div>
      {s.ledgers.length > 0
        ? <button type="button" className="btn white setup-new" onClick={() => { tap(); clear(); show('new') }}><Plus size={18} />New superset</button>
        : <p className="help">A superset goes through your ledgers. Start one on the Ledgers tab first.</p>}
      <Over>
        {open && <SupersetSheet key={`set-${open.n}`} superset={s.supersets.find((x) => x.id === open.it)} onClose={close} onKept={(what) => say(what)} onRemoved={(ss) => say(`Removed: ${ss.name}.`, () => act({ type: 'superset/save', superset: ss }))} />}
      </Over>
    </Sheet>
  )
}

/** One superset, whole. Nothing of it is kept before Save or Start, or before the sheet is swiped away; Cancel throws it away. */
export function SupersetSheet({ superset, onClose, onKept, onRemoved }: { superset?: Superset; onClose: () => void; onKept?: (what: string) => void; onRemoved?: (ss: Superset) => void }) {
  const s = useMayorly()
  const [was] = useState(superset)
  const [first] = useState(() => was ?? blankSet(s, newId))
  const [ss, setSs] = useState(first)
  const patch = (p: Partial<Superset>) => setSs((x) => ({ ...x, ...p }))
  const setSlots = (slots: SupersetSlot[]) => patch({ slots })
  const [at, setAt] = useState<Id | null>(null)
  const [armed, yes] = useArm()
  const done = useRef(false)
  const foot = useRef<HTMLButtonElement>(null)
  // A start takes you to the timer, from whichever sheet this one stands over.
  useEffect(() => onFeel((f) => { if (f === 'start') onClose() }), [onClose])
  const changed = JSON.stringify(ss) !== JSON.stringify(first)
  const running = !!was && s.desk.status !== 'idle' && s.desk.plan?.supersetId === was.id
  const ready = ss.slots.some((x) => slotOn(s, x.target).ledger || x.target.kind === 'entry')

  const keep = (): Superset | null => {
    if (!ready || done.current) return null
    done.current = true
    const next = setNamed(s, ss)
    act({ type: 'superset/save', superset: next })
    captured()
    return next
  }
  const save = () => {
    const next = keep()
    if (!next) return nudge(foot.current)
    onKept?.(`${was ? 'Saved' : 'Added'}: ${next.name}.`)
    onClose()
  }
  const go = () => {
    const next = keep()
    if (!next) return nudge(foot.current)
    onClose()
    start(next.id)
  }
  // A swipe down or a tap outside keeps it, as Save does. One that has lost its slots is let go: there is nothing to keep.
  const leave = () => (changed && ready ? save() : onClose())

  return (
    <Sheet title={was ? was.name : 'New superset'} label="Superset" onClose={leave} onDone={onClose} done="Cancel">
      <label className="label" htmlFor="set-name">Name</label>
      <input id="set-name" data-field="title" className="field" maxLength={32} value={ss.name} placeholder={setNamed(s, { ...ss, name: '' }).name || 'Its slots'} enterKeyHint="done" autoComplete="off" onChange={(e) => patch({ name: e.target.value })} onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur() }} />

      <h3 className="section-title">Slots</h3>
      {/* A hold on a slot carries it: a finger there is no pull on the sheet. */}
      <div onPointerDown={(e) => e.stopPropagation()}>
        <HoldList
          ids={ss.slots.map((x) => x.id)}
          onMove={(id, over) => setSlots(slotMoved(ss.slots, id, over))}
          row={(id, i) => <Slot key={id} slot={ss.slots[i]} i={i} of={ss.slots.length} open={at === id} onOpen={() => { tap(); setAt(at === id ? null : id) }} onChange={(p) => setSlots(ss.slots.map((x) => (x.id === id ? { ...x, ...p } : x)))} onStep={(by) => { tap(); setSlots(slotStepped(ss.slots, i, by)) }} onRemove={() => { tap(); setAt(null); setSlots(ss.slots.filter((x) => x.id !== id)) }} />}
        />
      </div>
      {ss.slots.length === 0 && <p className="empty">No slots. Add one: a ledger or a task, and its minutes.</p>}
      <button type="button" className="btn setup-new" disabled={!s.ledgers.length || ss.slots.length >= SLOTS} onClick={() => { tap(); setSlots(slotAdded(s, ss.slots, newId)) }}><Plus size={18} />{ss.slots.length >= SLOTS ? `${SLOTS} slots are the most` : 'Add a slot'}</button>
      {ss.slots.length > 1 && <p className="help">Hold a slot to carry it to another place.</p>}
      <OneLine ss={ss} onRead={(r) => setSs((x) => ({ ...r, id: x.id, name: x.name }))} />

      <h3 className="section-title">Rounds and rests</h3>
      <div className="list">
        <div className="row setup-num"><span className="row-main"><span className="row-title">Rounds</span><span className="row-sub wrap">0 goes on until you stand down</span></span><Stepper label="rounds" value={ss.rounds} min={0} max={24} onChange={(rounds) => patch({ rounds })} /></div>
        <div className="row setup-num"><span className="row-main"><span className="row-title">Rest between slots</span></span><Stepper label="rest between slots" unit="min" value={ss.restMin} min={0} max={120} onChange={(restMin) => patch({ restMin })} /></div>
        <div className="row setup-num"><span className="row-main"><span className="row-title">Rest between rounds</span></span><Stepper label="rest between rounds" unit="min" step={5} value={ss.roundRestMin} min={0} max={180} onChange={(roundRestMin) => patch({ roundRestMin })} /></div>
        <div className="row"><span className="row-main"><span className="row-title">Shuffle each round</span></span><Toggle label="Shuffle each round" on={ss.order === 'shuffle'} onChange={(on) => patch({ order: on ? 'shuffle' : 'fixed' })} /></div>
        <div className="row"><span className="row-main"><span className="row-title">Next slot as a task is cleared</span><span className="row-sub wrap">Off, the ledger's next task takes the rest of its time</span></span><Toggle label="Next slot as a task is cleared" on={ss.onClear === 'next-slot'} onChange={(on) => patch({ onClear: on ? 'next-slot' : 'next-in-ledger' })} /></div>
      </div>
      <p className={`setup-makes ${ready ? '' : 'is-missing'}`} role="status">{ready ? `${setSaid(ss)}.` : 'Add a slot to start or save it.'}</p>

      <div className="setup-acts" style={{ marginTop: 16 }}>
        <button ref={foot} type="button" className="btn white" data-field="go" disabled={!ready} onClick={save}>{was ? 'Save' : 'Add it'}</button>
        <button type="button" className="btn" disabled={!ready || running} onClick={go}><Play size={18} weight="fill" />{running ? 'Running now' : changed || !was ? 'Save and start' : 'Start it'}</button>
      </div>
      {was && onRemoved && (
        <div className="menu setup-end">
          {/* There is an Undo for it, but not for the sitting it ends. */}
          <button type="button" className="danger" data-armed={(running && armed) || undefined} onClick={() => { if (running && !yes()) return; onClose(); act({ type: 'superset/delete', id: was.id }); onRemoved(was) }}><Trash size={20} />{running && armed ? 'Tap again: the timer stops too' : 'Remove the superset'}</button>
        </div>
      )}
    </Sheet>
  )
}

function Slot({ slot, i, of, open, onOpen, onChange, onStep, onRemove }: { slot: SupersetSlot; i: number; of: number; open: boolean; onOpen: () => void; onChange: (p: Partial<SupersetSlot>) => void; onStep: (by: 1 | -1) => void; onRemove: () => void }) {
  const s = useMayorly()
  const { name, ledger, there } = slotOn(s, slot.target)
  const letter = String.fromCharCode(65 + i)
  const value = slotValue(slot.target)
  const tasks = slotTasks(s)
  const listed = slot.target.kind === 'ledger' ? there : tasks.some((g) => g.tasks.some((t) => slotValue({ kind: 'entry', entryId: t.id }) === value))
  return (
    <div className={`setup-slot ${open ? 'is-open' : ''}`}>
      <div className="row">
        <button type="button" className="setup-open" aria-expanded={open} aria-label={`Slot ${letter}: ${name}, ${slot.minutes} minutes. Change`} onClick={onOpen}>
          <b className="setup-letter" aria-hidden>{letter}</b>
          <span className="row-main">
            <span className="row-title">{name}</span>
            <span className="row-sub"><LedgerDot ledger={ledger} />{slot.target.kind === 'ledger' ? 'its next task' : ledger?.name ?? 'the tray'}</span>
          </span>
          <CaretDown size={14} className="setup-caret" />
        </button>
        <Stepper label={`minutes of ${name}`} unit="min" step={5} value={slot.minutes} min={5} max={240} onChange={(minutes) => onChange({ minutes })} />
      </div>
      {open && (
        <div className="setup-slot-more">
          <Pick value={value} aria-label={`What slot ${letter} is on`} onChange={(e) => onChange({ target: slotFrom(e.target.value) })}>
            {!listed && <option value={value}>{name}</option>}
            <optgroup label="A ledger, its next task">
              {s.ledgers.map((l) => <option key={l.id} value={slotValue({ kind: 'ledger', ledgerId: l.id })}>{l.name}</option>)}
            </optgroup>
            {tasks.map((g) => (
              <optgroup key={g.ledger?.id ?? 'tray'} label={`One task of ${g.ledger?.name ?? 'the tray'}`}>
                {g.tasks.map((t) => <option key={t.id} value={slotValue({ kind: 'entry', entryId: t.id })}>{t.title}</option>)}
              </optgroup>
            ))}
          </Pick>
          <div className="setup-acts">
            <button type="button" className="btn" disabled={i === 0} aria-label={`Slot ${letter} earlier`} onClick={() => onStep(-1)}><ArrowUp size={16} />Earlier</button>
            <button type="button" className="btn" disabled={i === of - 1} aria-label={`Slot ${letter} later`} onClick={() => onStep(1)}><ArrowDown size={16} />Later</button>
            <button type="button" className="btn danger" aria-label={`Take slot ${letter} out`} onClick={onRemove}><X size={16} />Remove</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** The whole of it in one line, as Capture on a computer takes it. It goes along with the slots, but for while somebody types in it. */
function OneLine({ ss, onRead }: { ss: Superset; onRead: (r: Superset) => void }) {
  const s = current()
  const [typed, setTyped] = useState<string | null>(null)
  const [no, setNo] = useState<string | null>(null)
  const line = ss.slots.length ? formatSuperset(ss, s.ledgers, s.entries) : ''
  return (
    <>
      <label className="label" htmlFor="set-line">Or all of it in one line</label>
      <textarea
        id="set-line" className="field setup-box is-line" rows={1} value={typed ?? line} placeholder={EXAMPLES.superset} autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done"
        onChange={(e) => {
          setTyped(e.target.value)
          const r = e.target.value.trim() ? setFromLine(e.target.value, s.ledgers, newId, ss.name || undefined) : null
          setNo(r && !r.ok ? r.error : null)
          if (r?.ok) onRead(r.superset)
        }}
        onBlur={() => { setTyped(null); setNo(null) }}
        onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); e.currentTarget.blur() } }}
      />
      {no ? <p className="error" role="status">{no}</p> : <p className="help">Ledger codes or names with minutes, then x3 for the rounds or loop, rest 5, rr 15 between rounds, shuffle.</p>}
    </>
  )
}
