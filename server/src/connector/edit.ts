import { randomUUID } from 'node:crypto'
import { onDeskId, relabelled, type Ctx, type MayorlyState } from './core.js'
import * as edits from '../../../src/shared/edits'
import { Sketch, type Draft } from '../../../src/shared/edits'
import { asOwner, asRun, ctxAt, deskStep, deskView, done, load, ToolError } from './account.js'

// Changing what is already in Mayorly, through the connector: entries, ledgers, the couch, the market, supersets, the
// calendar, house rules and recipes. What each edit does and refuses is src/shared/edits.ts, on a draft; here is whose
// edit it is, on the account's document as every device will have it.

/** Which ledger a sitting goes on in is not where the desk is: one folded into another takes that along. */
const stands = (desk: MayorlyState['desk']) => JSON.stringify(desk, (key, v) => (key === 'anchorLedgerId' ? null : key === 'previous' && v ? { ...v, ledgerId: null } : v))
/** Whether a change leaves the desk where it is. */
export const deskStays = (from: MayorlyState, to: MayorlyState): boolean => stands(relabelled({ ...to, desk: from.desk }).desk) === stands(relabelled(to).desk)

/**
 * A change made of actions, on the account as it is now: what is said, and what is refused, is by that (a couch on a
 * locked phone has taken coins since the document came). Most leave the desk where it is, and are written as the
 * connector's own edits, which claim nothing: renaming what is being worked on, or filing it elsewhere, too. One that
 * moves it (deleting that) is made as the computer that runs the desk (account.ts, asOwner), as it stands; one that
 * puts another task there, or `finishes` the one the agent's prompt was typed on, from where the desk was then.
 */
export function change<T>(raw: unknown, now: number, fn: (d: Draft) => T, finishes?: string) {
  const before = load(raw)
  // Made twice, a new thing has the same id both times.
  const ids: string[] = []
  const make = (s: MayorlyState, ctx: Ctx) => {
    let i = 0
    const d = new Sketch(s, { ...ctx, newId: () => (ids[i++] ??= randomUUID()) })
    const said = fn(d)
    return { from: s, to: d.s, said }
  }
  const on = (s: MayorlyState) => `${s.desk.sittingId} ${onDeskId(s)}`
  const leaves = (x: { from: MayorlyState; to: MayorlyState }) => deskStays(x.from, x.to)

  const [here, asked] = [asOwner(before, now, false), asOwner(before, now)]
  if (!here || !asked) {
    const { to, said } = make(before, ctxAt(now))
    return done(raw, before, to, now, said)
  }
  let made = make(here.s, here.ctx)
  if (on(made.from) !== on(made.to) || (finishes && onDeskId(asked.s) === finishes)) made = make(asked.s, asked.ctx)
  if (leaves(made)) {
    try {
      const own = make(asRun(before, now), ctxAt(now))
      // One that changes nothing writes nothing, a phone's blocks run on or not.
      if (leaves(own)) return done(raw, before, own.from !== before && JSON.stringify(own.to) === JSON.stringify(own.from) ? before : own.to, now, made.said)
    } catch (err) {
      // Refused by the account as it was last sent, which has moved on.
      if (!(err instanceof ToolError)) throw err
    }
  }
  return done(raw, before, made.to, now, made.said)
}

export { historyView, marketView, choresView, parseTime, recordView, rulesView, supersetsView, type ChoreEdit, type DrawerEdit, type EntryEdit, type EventEdit, type LedgerEdit, type MarketEdit, type RecipeEdit, type SupersetEdit } from '../../../src/shared/edits'

export const updateEntry = (raw: unknown, id: string, p: edits.EntryEdit, now: number) => change(raw, now, (d) => edits.updateEntry(d, id, p))
export const createEntry = (raw: unknown, p: edits.EntryEdit & { title: string }, start: boolean, now: number) =>
  change(raw, now, (d) => {
    const made = edits.createEntry(d, p, start)
    if (!start) return made
    const desk = deskView(d.s, now)
    return { ...made, summary: `${made.summary} ${desk.summary}`, desk }
  })
export const deleteEntry = (raw: unknown, id: string, now: number) => change(raw, now, (d) => edits.deleteEntry(d, id))
export const restoreEntry = (raw: unknown, idIn: string, now: number) => change(raw, now, (d) => edits.restoreEntry(d, idIn))
export const emptyTrash = (raw: unknown, id: string | undefined, now: number) => change(raw, now, (d) => edits.emptyTrash(d, id))
export const moveToCouch = (raw: unknown, id: string, now: number) => change(raw, now, (d) => edits.moveToCouch(d, id))
export const updateCouchItem = (raw: unknown, id: string, p: edits.DrawerEdit & { title?: string; put_back?: boolean }, now: number) => change(raw, now, (d) => edits.updateCouchItem(d, id, p))
export const removeCouchItem = (raw: unknown, id: string, finished: boolean, now: number) => change(raw, now, (d) => edits.removeCouchItem(d, id, finished), finished ? id.replace(/^couch:/, '') : undefined)
export const createLedger = (raw: unknown, p: edits.LedgerEdit & { name: string; criterion: string }, now: number) => change(raw, now, (d) => edits.createLedger(d, p))
export const updateLedger = (raw: unknown, name: string, p: edits.LedgerEdit, now: number) => change(raw, now, (d) => edits.updateLedger(d, name, p))
export const deleteLedger = (raw: unknown, name: string, into: string | undefined, now: number) => change(raw, now, (d) => edits.deleteLedger(d, name, into))
export const saveSuperset = (raw: unknown, ref: string | undefined, p: edits.SupersetEdit, now: number) => change(raw, now, (d) => edits.saveSuperset(d, ref, p))
export const deleteSuperset = (raw: unknown, ref: string, now: number) => change(raw, now, (d) => edits.deleteSuperset(d, ref))
export const market = (raw: unknown, p: edits.MarketEdit, now: number) => change(raw, now, (d) => edits.market(d, p))
export const addEvent = (raw: unknown, p: edits.EventEdit, now: number) => change(raw, now, (d) => edits.addEvent(d, p))
export const updateEvent = (raw: unknown, id: string, p: edits.EventEdit, now: number) => change(raw, now, (d) => edits.updateEvent(d, id, p))
export const deleteEvent = (raw: unknown, id: string, which: edits.EventEdit['which'], now: number) => change(raw, now, (d) => edits.deleteEvent(d, id, which))
export const setWorkDay = (raw: unknown, day: string, off: boolean, now: number) => change(raw, now, (d) => edits.setWorkDay(d, day, off))
export const outsideCalendar = (raw: unknown, id: string, p: { label?: string; keep_titles?: boolean; remove?: boolean }, now: number) => change(raw, now, (d) => edits.outsideCalendar(d, id, p))
export const houseRule = (raw: unknown, p: { action: 'add' | 'update' | 'delete'; id?: string; text?: string }, now: number) => change(raw, now, (d) => edits.houseRule(d, p))
export const chore = (raw: unknown, p: edits.ChoreEdit, now: number) => change(raw, now, (d) => edits.chore(d, p))
export const recipe = (raw: unknown, p: edits.RecipeEdit, now: number) => change(raw, now, (d) => edits.recipe(d, p))

// ---- The desk ----

export const controlDesk = (raw: unknown, what: 'skip' | 'skip_rest' | 'switch_back' | 'stand_down', now: number) => deskStep(raw, now, (s) => edits.deskAction(s, what), () => {})

export const startMode = (raw: unknown, mode: 'ledger' | 'blitz' | 'today' | 'superset', p: { ledger?: string; superset?: string }, now: number) =>
  deskStep(raw, now, (s) => edits.modeAction(s, mode, p), (_b, after) => {
    if (after.desk.status === 'idle') throw new ToolError('Mayorly would not start that. Try it in the app.')
  })

