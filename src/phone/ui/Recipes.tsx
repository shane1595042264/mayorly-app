import { useRef, useState } from 'react'
import { Plus, Repeat, Trash } from '@phosphor-icons/react'
import { RECIPE_CAP, type Entry, type Recipe } from '@core/index'
import { recipeBoxes, recipeLike, recipePatch, recipeSeen, settledBoxes, type RecipeBoxes, type RecipeKind, type RecipeLike } from '../../shared/recipeform'
import { isEnter } from '../../shared/ime'
import { captured, tap } from '../feel'
import { keyName, makeNow, oftenWords, recipeNextText, recipeWhenText } from '../recipes'
import { act, current, useMayorly, useNow } from '../store'
import { openTask } from '../taskacts'
import { showToast } from '../toast'
import { nudge, Seg, Sheet, Toggle, useOpen, useWhileUp } from './parts'
import { Over, useSaid, type Say } from './SetupParts'

// Recipes on the iPhone: entries that make themselves on their days, or when somebody asks for one, which is a template.
// The same as the deck's (deck/RecipeForm.tsx) and read by the same words; a key is a computer's own, so one that has a key
// says so here and keeps it. Under the boxes stands the next one it would make, so nothing has to be waited for.

/** Makes today's, says what came of it, and offers the way to it. */
function make(r: Recipe, say: Say) {
  const s = current()
  const one = makeNow(s, r, Date.now())
  if ('no' in one) {
    tap()
    return one.thrown ? say(one.no, () => act({ type: 'entry/restore', id: one.entryId }), 'Put it back') : say(one.no, () => openTask(one.entryId), 'Open')
  }
  act(one.act)
  const made = current().entries.find((e) => e.id === one.entryId)
  if (!made) return say('Nothing was made: that line goes to the couch, which has no recipes.')
  captured()
  const ledger = current().ledgers.find((l) => l.id === made.ledgerId)
  say(`Made: ${made.title}, ${ledger ? `in ${ledger.name}` : 'in the tray'}.`, () => openTask(made.id), 'Open')
}

export function Recipes({ onClose }: { onClose: () => void }) {
  const s = useMayorly()
  const now = useNow(30_000)
  const [open, show, close] = useOpen<string>()
  const [note, say, clear] = useSaid()
  const full = s.recipes.length >= RECIPE_CAP
  const remove = (r: Recipe) => {
    act({ type: 'recipe/remove', id: r.id })
    say(`Removed: ${r.name}.`, () => act({ type: 'recipe/add', recipe: r }))
  }
  return (
    <Sheet title="Recipes" onClose={onClose}>
      <p className="help setup-lead">Tasks that make themselves on their days, or when you ask for one. What a recipe has made already stays as it is.</p>
      {note}
      <div className="list">
        {s.recipes.map((r) => (
          <div key={r.id} className="setup-item">
            <div className="row setup-line">
              <button type="button" className="setup-open" onClick={() => { tap(); clear(); show(r.id) }}>
                <span className="row-main">
                  <span className="row-title">{r.name}</span>
                  <span className="row-sub">{recipeWhenText(r)}</span>
                  <span className="row-sub setup-next">{recipeNextText(s, r, now)}</span>
                </span>
              </button>
              <Toggle on={r.enabled} label={`${r.name}, by itself`} onChange={(enabled) => act({ type: 'recipe/update', id: r.id, patch: { enabled } })} />
            </div>
            {/* One that never makes itself on this phone is there to be asked. */}
            {(!r.enabled || r.when.kind === 'key') && <button type="button" className="setup-make" aria-label={`Make one now: ${r.name}`} onClick={() => make(r, say)}><Plus size={16} />Make one now</button>}
          </div>
        ))}
        {s.recipes.length === 0 && <p className="empty">None yet. One might water the ferns every Friday, or hold the checklist for a trip until you ask for it.</p>}
      </div>
      {full
        ? <p className="help">There is room for {RECIPE_CAP}. Remove one to add another.</p>
        : <button type="button" className="btn white setup-new" onClick={() => { tap(); clear(); show('new') }}><Plus size={18} />New recipe</button>}
      <p className="help">A phone makes them while Mayorly is open on it, a computer with Mayorly running at any time. No day gets two.</p>
      <Over>
        {open && <RecipeSheet key={`recipe-${open.n}`} recipe={s.recipes.find((r) => r.id === open.it)} onClose={close} onKept={(what) => say(what)} onRemove={remove} onMake={(r) => make(r, say)} />}
      </Over>
    </Sheet>
  )
}

/** One recipe in its boxes. Nothing is kept before Save, or before the sheet is swiped away with all of it there; Cancel throws it away. */
export function RecipeSheet({ recipe, like, onClose, onKept, onRemove, onMake }: {
  recipe?: Recipe; like?: RecipeLike; onClose: () => void; onKept?: (what: string) => void; onRemove?: (r: Recipe) => void; onMake?: (r: Recipe) => void
}) {
  const s = useMayorly()
  const now = useNow(30_000)
  // One taken away elsewhere meanwhile is still in the boxes, and Save has it back.
  const [was] = useState(recipe)
  const [id] = useState(() => was?.id ?? crypto.randomUUID())
  const [first] = useState(() => recipeBoxes(was, like))
  const [b, setB] = useState(first)
  const set = (p: Partial<RecipeBoxes>) => setB((x) => ({ ...x, ...p }))
  const { read, next, problem, makes } = useWhileUp(recipeSeen(s, b, { id, was, now, ask: 'Nothing by itself: it is there when you ask for one' }))
  const ready = !!next?.line
  const changed = like ? true : JSON.stringify(b) !== JSON.stringify(first)
  const line = useRef<HTMLTextAreaElement>(null)
  const often = useRef<HTMLInputElement>(null)
  const saved = useRef(false)

  const save = () => {
    if (saved.current) return
    if (!next || !next.line) return nudge(next || !b.line.trim() ? line.current : often.current)
    saved.current = true
    if (was && current().recipes.some((r) => r.id === id)) act({ type: 'recipe/update', id, patch: recipePatch(next) })
    else act({ type: 'recipe/add', recipe: next })
    captured()
    const now = current().recipes.find((r) => r.id === id)
    onKept?.(!now ? `There is room for ${RECIPE_CAP}. Remove one to add another.` : was ? `Saved: ${now.name}.` : `Added: ${now.name}.`)
    onClose()
  }
  // A swipe down or a tap outside keeps it, as Save does, when all of it is there; one that says too little stays up and says what is missing.
  const leave = () => (!changed || (!was && !b.line.trim()) ? onClose() : save())
  const settle = () => { if (read) set(settledBoxes(read)) }
  const kinds: [RecipeKind, string][] = [['days', 'On its days'], ['ask', 'When I ask'], ...(first.kind === 'key' ? [['key', 'With its key'] as [RecipeKind, string]] : [])]
  const box = (k: 'line' | 'name' | 'notes' | 'steps') => ({ value: b[k], onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }), autoComplete: 'off' })

  return (
    <Sheet title={was ? was.name : like ? 'Keep as a recipe' : 'New recipe'} label="Recipe" onClose={leave} onDone={onClose} done="Cancel">
      {was && onMake && (
        <div className="menu">
          <button type="button" disabled={changed} onClick={() => { onClose(); onMake(was) }}><Plus size={20} />{changed ? 'Save it to make one now' : 'Make one now'}</button>
        </div>
      )}
      <label className="label" htmlFor="recipe-line">What it adds</label>
      <textarea id="recipe-line" data-field="title" ref={line} className="field setup-box is-line" rows={1} maxLength={160} placeholder="Water the ferns {date}" {...box('line')} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); e.currentTarget.blur() } }} />
      <p className="help">As you would type it into Capture, a ledger's code in front if you like. {'{date}'} is the month and day.</p>

      <span className="label">Made</span>
      <Seg label="Made" value={b.kind} options={kinds} onChange={(kind) => { if (kind !== b.kind) { tap(); set({ kind }) } }} />
      {b.kind === 'key' && (
        <>
          <p className="help">{keyName(b.key)}, on a computer. The key is changed there, in Settings, Recipes.</p>
          <div className="list" style={{ marginTop: 10 }}>
            <div className="row"><span className="row-main"><span className="row-title">Start it at once</span></span><Toggle on={b.start} label="Start it at once" onChange={(start) => set({ start })} /></div>
          </div>
        </>
      )}
      {b.kind === 'ask' && <p className="help">A template, such as the checklist for a trip.</p>}
      {b.kind === 'days' && (
        <>
          <div className="setup-pair">
            <div>
              <label className="label" htmlFor="recipe-often">How often</label>
              <input id="recipe-often" data-field="often" ref={often} className="field" value={b.often} placeholder="every friday" autoCapitalize="none" autoComplete="off" spellCheck={false} enterKeyHint="done" onChange={(e) => set({ often: e.target.value })} onBlur={settle} onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur() }} />
            </div>
            <div>
              <label className="label" htmlFor="recipe-at">At</label>
              <input id="recipe-at" type="time" className="field num" value={b.time} onChange={(e) => set({ time: e.target.value })} />
            </div>
          </div>
          <div className="cal-chips setup-chips" role="group" aria-label="How often, with one tap">
            {oftenWords(now, s.settings.calendar.tz).map((o) => <button key={o.text} type="button" className="cal-chip pick" aria-pressed={b.often.trim().toLowerCase() === o.text.toLowerCase()} onClick={() => { tap(); set({ often: o.text }) }}><span>{o.label}</span></button>)}
          </div>
          {read?.kind === 'daily' && read.days !== 'everyday' && (
            <div className="list">
              <div className="row"><span className="row-main"><span className="row-title">On US holidays too</span></span><Toggle on={b.holidays} label="On US holidays too" onChange={(holidays) => set({ holidays })} /></div>
            </div>
          )}
        </>
      )}

      <p className={`setup-makes ${problem || !makes ? 'is-missing' : ''}`} role="status">{problem || (makes ? `${makes}.` : 'What it will make next shows here.')}</p>

      <label className="label" htmlFor="recipe-est">Estimate, minutes</label>
      <input id="recipe-est" data-field="takes" className="field num" inputMode="numeric" enterKeyHint="done" value={b.estimate} placeholder="None" onChange={(e) => set({ estimate: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
      <label className="label" htmlFor="recipe-steps">Checklist, one to a line</label>
      <textarea id="recipe-steps" data-field="step" className="field setup-box" placeholder={'Rinse the can\nThe ones by the window'} {...box('steps')} />
      <label className="label" htmlFor="recipe-notes">Notes</label>
      <textarea id="recipe-notes" data-field="note" className="field setup-box" maxLength={2000} placeholder="None" {...box('notes')} />
      <label className="label" htmlFor="recipe-name">Its name in the list</label>
      <input id="recipe-name" className="field" maxLength={120} placeholder="As what it adds" enterKeyHint="done" {...box('name')} />

      <button type="button" className="btn white setup-save" data-field="go" disabled={!ready} onClick={save}>{was ? 'Save' : 'Add it'}</button>
      {was && onRemove && (
        <div className="menu setup-end">
          <button type="button" className="danger" onClick={() => { onClose(); onRemove(was) }}><Trash size={20} />Remove the recipe</button>
        </div>
      )}
    </Sheet>
  )
}

/** On a task's sheet: this one kept to be made again. */
export function KeepAsRecipe({ e }: { e: Entry }) {
  const [open, show, close] = useOpen<RecipeLike>()
  return (
    <>
      <button type="button" data-field="recipe" onClick={() => { tap(); show(recipeLike(current(), e)) }}><Repeat size={20} />Keep as a recipe</button>
      <Over>{open && <RecipeSheet key={`keep-${open.n}`} like={open.it} onClose={close} onKept={(what) => showToast(`${what.replace(/\.$/, '')}, under Recipes in Settings`)} />}</Over>
    </>
  )
}
