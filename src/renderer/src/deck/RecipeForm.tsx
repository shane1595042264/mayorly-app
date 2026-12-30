import { useState } from 'react'
import { PencilSimple, Play, Plus, Trash } from '@phosphor-icons/react'
import { RECIPE_CAP, type MayorlyState, type Recipe } from '@core/index'
import { keyTaken } from '../../../shared/commands'
import { normaliseKey } from '../../../shared/instruct'
import { recipeBoxes, recipePatch, recipeSeen, settledBoxes, type RecipeBoxes, type RecipeLike } from '../../../shared/recipeform'
import { recipeSaid } from '../../../shared/recipes'
import { dayKey } from '../../../shared/windows'
import { HERE, useKeyCapture } from '../lib/keyCapture'
import { hotkeyLabel } from '../lib/keys'
import { lettered } from '../lib/letters'
import { useEscape } from '../lib/marks'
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

/** One recipe in its boxes. Nothing is kept before it is saved. `like`: a new one that begins as a task is. */
export function RecipeForm({ s, recipe: was, like, done }: { s: MayorlyState; recipe?: Recipe; like?: RecipeLike; done: (kept?: boolean) => void }) {
  const [id] = useState(() => was?.id ?? crypto.randomUUID())
  // What is in the boxes, and what it comes to, is worked out where the iPhone's form does it too (shared/recipeform.ts).
  const [b, setB] = useState(() => recipeBoxes(was, like))
  const set = (p: Partial<RecipeBoxes>) => setB((x) => ({ ...x, ...p }))
  const { kind, key } = b
  const [odd, setOdd] = useState(false)
  const ask = `${hotkeyLabel(s.settings.hotkeys.palette) || 'Do anything'}, then "make ${(b.name.trim() || b.line.trim()).slice(0, 40)}": it is there`
  const { read, next, problem, makes } = recipeSeen(s, b, { id, was, now: Date.now(), ask })

  const capture = useKeyCapture({
    value: key,
    taken: (accel) => {
      const st = current()
      return st && keyTaken({ ...st, recipes: st.recipes.filter((r) => r.id !== id) }, accel, { id: `recipe:${id}` }, HERE)
    },
    onCommit: (accel) => {
      // One letter or digit, as every recipe's key is.
      setOdd(!!accel && !normaliseKey(accel))
      if (!accel || normaliseKey(accel)) set({ key: accel })
    },
  })
  useEscape(true, () => done())
  const save = () => {
    if (!next || !next.line) return
    if (was) dispatch({ type: 'recipe/update', id, patch: recipePatch(next) })
    else dispatch({ type: 'recipe/add', recipe: next })
    done(true)
  }
  /** A time typed with how often goes into the box for it as the cursor leaves. */
  const settle = () => { if (read) set(settledBoxes(read)) }

  return (
    <form
      className="recipe-form" aria-label={was ? `Change ${was.name}` : 'New recipe'}
      onSubmit={(e) => { e.preventDefault(); save() }}
      {...lettered(true)}
    >
      <label className="field recipe-wide"><span className="field-label caps">What it adds</span>
        <input autoFocus value={b.line} onChange={(e) => set({ line: e.target.value })} placeholder={`${s.ledgers[0]?.code ?? 'HOM'}: Water the ferns {date}`} maxLength={160} spellCheck={false} />
        <span className="field-help">As you would type it into Capture, a ledger's code in front if you like. {'{date}'} is the month and day.</span>
      </label>
      <div className="recipe-wide">
        <Seg label="Made" value={kind} onChange={(k) => set({ kind: k })} options={[{ id: 'days', label: 'On its days' }, { id: 'key', label: 'With a key' }, { id: 'ask', label: 'When I ask' }]} />
      </div>
      {kind === 'days' ? (
        <>
          <label className="field"><span className="field-label caps">How often</span>
            <input value={b.often} onChange={(e) => set({ often: e.target.value })} onFocus={(e) => e.target.select()} onBlur={settle} placeholder="every friday" spellCheck={false} autoComplete="off" />
          </label>
          <label className="field"><span className="field-label caps">At</span><input type="time" value={b.time} onChange={(e) => set({ time: e.target.value })} /></label>
          {read?.kind === 'daily' && read.days !== 'everyday' && <div className="recipe-wide"><Check label="On US holidays too" value={b.holidays} onChange={(holidays) => set({ holidays })} /></div>}
        </>
      ) : kind === 'key' && (
        <>
          <div className="field"><span className="field-label caps">Key</span>
            <button type="button" {...capture.box} aria-label={`Its key: ${key ? hotkeyLabel(key) : 'none'}. Click and press the new keys`} />
            {capture.note ?? (odd ? <span className="field-error">A recipe's key has a letter or a digit in it. Press another.</span> : null)}
          </div>
          <div className="field recipe-start"><Check label="Start it at once" value={b.start} onChange={(start) => set({ start })} /></div>
        </>
      )}
      <label className="field"><span className="field-label caps">Estimate, minutes</span><input inputMode="numeric" className="num" value={b.estimate} onChange={(e) => set({ estimate: e.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="none" /></label>
      <label className="field"><span className="field-label caps">Name</span><input value={b.name} onChange={(e) => set({ name: e.target.value })} placeholder="as its line" maxLength={120} /></label>
      <label className="field"><span className="field-label caps">Notes</span><textarea rows={3} value={b.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="optional" maxLength={2000} /></label>
      <label className="field"><span className="field-label caps">Checklist</span><textarea rows={3} value={b.steps} onChange={(e) => set({ steps: e.target.value })} placeholder="one to a line" /></label>
      <p className={`recipe-wide ${problem ? 'field-help' : 'when-read'}`} role="status">{problem || (makes ? `${makes}.` : 'What it will make next shows here.')}</p>
      <div className="form-actions recipe-wide">
        <button type="submit" className="btn primary" disabled={!next || !next.line}>{was ? 'Save' : 'Add it'}</button>
        <button type="button" className="btn ghost" onClick={() => done()}>Cancel</button>
      </div>
    </form>
  )
}
