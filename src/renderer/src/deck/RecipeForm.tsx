import { useState } from 'react'
import { PencilSimple, Play, Plus, Trash } from '@phosphor-icons/react'
import { RECIPE_CAP, type MayorlyState, type Recipe, type RecipeWhen } from '@core/index'
import { keyTaken } from '../../../shared/commands'
import { normaliseKey } from '../../../shared/instruct'
import { recipeAgain, recipeMakes, recipeSaid, recipeTyped, recipeWhen } from '../../../shared/recipes'
import { dayKey } from '../../../shared/windows'
import { HERE, useKeyCapture } from '../lib/keyCapture'
import { hotkeyLabel } from '../lib/keys'
import { current, dispatch } from '../store'
import { Check, Row, Seg } from './SettingsParts'
import '../styles/series.css'

// Recipes: entries that make themselves, on days or on a key, whether the clerk set them up or a hand did. Each is made
// and changed here in full, with the next one it would make under the boxes, so nothing has to be waited for to see
// whether it is right.

export function RecipesRow({ s }: { s: MayorlyState }) {
  /** The one open: an id, or 'new'. */
  const [open, setOpen] = useState<string | null>(null)
  const full = s.recipes.length >= RECIPE_CAP
  return (
    <Row
      title="Recipes"
      desc={<>Entries that make themselves, on their days, on a key, or when you ask for one in Do anything. Make one here, or ask for it in Capture: "every workday, not on holidays, add Water the ferns {'{date}'}". {'{date}'} is the month and day.</>}
      setting="recipes, shortcuts, recurring, daily, every day, weekly, monthly, template, checklist, automation"
    >
      <div className="sources">
        {s.recipes.map((r) => (open === r.id ? <RecipeForm key={r.id} s={s} recipe={r} done={() => setOpen(null)} /> : (
          <div key={r.id} className={`source-row recipe-row ${r.enabled ? '' : 'dim'}`}>
            <label className="check" title={r.enabled ? 'On' : 'Only when you ask for it'}>
              <input type="checkbox" checked={r.enabled} onChange={(e) => dispatch({ type: 'recipe/update', id: r.id, patch: { enabled: e.target.checked } })} aria-label={`${r.name} on`} />
              <span className="check-box" aria-hidden />
            </label>
            <span className="recipe-about">
              <span className="source-label">{r.name}</span>
              <span className="field-help">
                {!r.enabled ? 'When you ask' : r.when.kind === 'key' ? <span className="mono">{hotkeyLabel(r.when.key)}</span> : recipeSaid(r.when)}
                {r.line === r.name ? '' : `: ${r.line}`}{r.estimateMin ? `, ${r.estimateMin} min` : ''}{r.steps?.length ? `, ${r.steps.length} ${r.steps.length === 1 ? 'step' : 'steps'}` : ''}{r.when.kind === 'key' && r.start ? ', started' : ''}
              </span>
            </span>
            <button type="button" className="btn ghost small" title="Make today's entry now" onClick={() => dispatch({ type: 'recipe/run', id: r.id, day: dayKey(Date.now(), s.settings.calendar.tz) })}><Play size={12} /> Today</button>
            <button type="button" className="icon-btn" aria-label={`Change ${r.name}`} title="Change" onClick={() => setOpen(r.id)}><PencilSimple size={14} /></button>
            <button type="button" className="icon-btn" aria-label={`Remove ${r.name}`} title="Remove" onClick={() => dispatch({ type: 'recipe/remove', id: r.id })}><Trash size={14} /></button>
          </div>
        )))}
        {open === 'new'
          ? <RecipeForm s={s} done={() => setOpen(null)} />
          : full ? <p className="field-help">There is room for {RECIPE_CAP}. Remove one to add another.</p>
            : <div className="form-actions"><button type="button" className="btn" onClick={() => setOpen('new')}><Plus size={14} /> Add a recipe</button></div>}
      </div>
    </Row>
  )
}

const two = (n: number) => String(n).padStart(2, '0')

/** One recipe in its boxes. Nothing is kept before it is saved. `like`: a new one that begins as a task is. */
export function RecipeForm({ s, recipe: was, like, done }: { s: MayorlyState; recipe?: Recipe; like?: Pick<Recipe, 'line' | 'estimateMin' | 'notes' | 'steps'>; done: (kept?: boolean) => void }) {
  const of = was ?? like
  const [id] = useState(() => was?.id ?? crypto.randomUUID())
  const [line, setLine] = useState(of?.line ?? '')
  const [name, setName] = useState(was && was.name !== was.line ? was.name : '')
  // One that is off makes nothing by itself and still can be asked for, which is a template: its days wait for the day it is on.
  const [kind, setKind] = useState<'days' | 'key' | 'ask'>(was?.when.kind === 'key' ? 'key' : was ? (was.enabled ? 'days' : 'ask') : like ? 'ask' : 'days')
  const timed = was && was.when.kind !== 'key' ? was.when : null
  const [often, setOften] = useState(timed ? recipeTyped(timed) : 'weekdays')
  const [time, setTime] = useState(() => ((m) => `${two(Math.floor(m / 60))}:${two(m % 60)}`)(timed?.at ?? 9 * 60))
  const [holidays, setHolidays] = useState(timed?.kind === 'daily' ? timed.holidays : false)
  const [key, setKey] = useState(was?.when.kind === 'key' ? was.when.key : '')
  const [odd, setOdd] = useState(false)
  const [start, setStart] = useState(was?.when.kind === 'key' ? was.start : true)
  const [estimate, setEstimate] = useState(of?.estimateMin ? String(of.estimateMin) : '')
  const [notes, setNotes] = useState(of?.notes ?? '')
  const [steps, setSteps] = useState(of?.steps?.join('\n') ?? '')

  const now = Date.now()
  const { tz } = s.settings.calendar
  const min = /^(\d\d):(\d\d)/.exec(time)
  const at = min ? Number(min[1]) * 60 + Number(min[2]) : null
  const read = kind !== 'key' && at !== null ? recipeWhen(often, now, tz, at, holidays) : undefined
  const when: RecipeWhen | null = kind === 'key' ? (key ? { kind: 'key', key } : null) : read ? recipeAgain(was?.when, read) : null
  const list = steps.split('\n').map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean)
  const next = when && {
    id, when, line: line.trim(), name: name.trim(), estimateMin: Number(estimate) || null, start: kind === 'key' && start, notes: notes.trim(), steps: list,
    enabled: kind === 'ask' ? false : was?.when.kind === 'key' && kind === 'key' ? was.enabled : true, createdAt: was?.createdAt ?? now,
  }
  const problem = !line.trim() ? '' : kind === 'key' ? (key ? '' : 'Press the key it is made with.')
    : at === null ? 'Say at what time.' : !read ? 'Say how often as every friday, weekdays, every 2 weeks on mon, or monthly on the 1st.' : ''
  const ask = `${hotkeyLabel(s.settings.hotkeys.palette) || 'Do anything'}, then "make ${(name.trim() || line.trim()).slice(0, 40)}": it is there`
  const makes = next && (kind === 'ask' ? ask : recipeMakes(s, next, now))

  const capture = useKeyCapture({
    value: key,
    taken: (accel) => {
      const st = current()
      return st && keyTaken({ ...st, recipes: st.recipes.filter((r) => r.id !== id) }, accel, { id: `recipe:${id}` }, HERE)
    },
    onCommit: (accel) => {
      // One letter or digit, as every recipe's key is.
      setOdd(!!accel && !normaliseKey(accel))
      if (!accel || normaliseKey(accel)) setKey(accel)
    },
  })
  const save = () => {
    if (!next || !next.line) return
    if (was) dispatch({ type: 'recipe/update', id, patch: { line: next.line, name: next.name, when: next.when, estimateMin: next.estimateMin, start: next.start, notes: next.notes, steps: next.steps, enabled: next.enabled } })
    else dispatch({ type: 'recipe/add', recipe: next })
    done(true)
  }
  /** A time typed with how often goes into the box for it as the cursor leaves. */
  const settle = () => {
    if (!read) return
    setTime(`${two(Math.floor(read.at / 60))}:${two(read.at % 60)}`)
    setOften(recipeTyped(read))
  }

  return (
    <form
      className="recipe-form" aria-label={was ? `Change ${was.name}` : 'New recipe'}
      onSubmit={(e) => { e.preventDefault(); save() }}
      onKeyDown={(e) => { if (e.key === 'Escape' && !capture.listening) { e.stopPropagation(); done() } }}
    >
      <label className="field recipe-wide"><span className="field-label caps">What it adds</span>
        <input autoFocus value={line} onChange={(e) => setLine(e.target.value)} placeholder={`${s.ledgers[0]?.code ?? 'HOM'}: Water the ferns {date}`} maxLength={160} spellCheck={false} />
        <span className="field-help">As you would type it into Capture, a ledger's code in front if you like. {'{date}'} is the month and day.</span>
      </label>
      <div className="recipe-wide">
        <Seg label="Made" value={kind} onChange={setKind} options={[{ id: 'days', label: 'On its days' }, { id: 'key', label: 'With a key' }, { id: 'ask', label: 'When I ask' }]} />
      </div>
      {kind === 'days' ? (
        <>
          <label className="field"><span className="field-label caps">How often</span>
            <input value={often} onChange={(e) => setOften(e.target.value)} onFocus={(e) => e.target.select()} onBlur={settle} placeholder="every friday" spellCheck={false} autoComplete="off" />
          </label>
          <label className="field"><span className="field-label caps">At</span><input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          {read?.kind === 'daily' && read.days !== 'everyday' && <div className="recipe-wide"><Check label="On US holidays too" value={holidays} onChange={setHolidays} /></div>}
        </>
      ) : kind === 'key' && (
        <>
          <div className="field"><span className="field-label caps">Key</span>
            <button type="button" {...capture.box} aria-label={`Its key: ${key ? hotkeyLabel(key) : 'none'}. Click and press the new keys`} />
            {capture.note ?? (odd ? <span className="field-error">A recipe's key has a letter or a digit in it. Press another.</span> : null)}
          </div>
          <div className="field recipe-start"><Check label="Start it at once" value={start} onChange={setStart} /></div>
        </>
      )}
      <label className="field"><span className="field-label caps">Estimate, minutes</span><input inputMode="numeric" className="num" value={estimate} onChange={(e) => setEstimate(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="none" /></label>
      <label className="field"><span className="field-label caps">Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="as its line" maxLength={120} /></label>
      <label className="field"><span className="field-label caps">Notes</span><textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="optional" maxLength={2000} /></label>
      <label className="field"><span className="field-label caps">Checklist</span><textarea rows={3} value={steps} onChange={(e) => setSteps(e.target.value)} placeholder="one to a line" /></label>
      <p className={`recipe-wide ${problem ? 'field-help' : 'when-read'}`} role="status">{problem || (makes ? `${makes}.` : 'What it will make next shows here.')}</p>
      <div className="form-actions recipe-wide">
        <button type="submit" className="btn primary" disabled={!next || !next.line}>{was ? 'Save' : 'Add it'}</button>
        <button type="button" className="btn ghost" onClick={() => done()}>Cancel</button>
      </div>
    </form>
  )
}
