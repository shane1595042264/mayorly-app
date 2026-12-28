import { App as CapApp } from '@capacitor/app'
import { dayAt, wallClock, type Epoch, type MayorlyState, type Recipe } from '@core/index'
import { repeatText } from '../core/chorewords'
import { recipeMakes, recipeSaid, recipesDue } from '../shared/recipes'
import { freshAccount } from './account'
import type { PhoneEngine } from './engine'

// Recipes on this phone (ui/Recipes.tsx): what their list says, one made by hand, and the ones that are due, which the
// phone makes too while it is open. Any number of devices may: an entry's id is the recipe and its day, so a merge keeps one.

/** So long at most for the account to say what the computers have made already, as the app comes up or back. */
const HEARS_MS = 8000

/** Whatever is due now, each once, by the app itself: it claims no desk. */
export function runDue(engine: Pick<PhoneEngine, 'state' | 'dispatch'>, now: Epoch): void {
  for (const { id, day } of recipesDue(engine.state, now)) engine.dispatch({ type: 'recipe/run', id, day })
}

/**
 * The recipes run here while Mayorly is looked at: once as it comes up or back, and then each minute, as on a computer.
 * The account is heard first. One made and thrown away on a computer this morning is in its trash, which is why it stays
 * away; made here again before the phone knew, it would be the newer one.
 */
export function startRecipes(engine: PhoneEngine): void {
  let turn = 0
  let shown = true
  let heard = false
  const front = async () => {
    const mine = ++turn
    heard = false
    if (!shown) return
    await freshAccount(HEARS_MS)
    if (mine !== turn) return
    heard = true
    runDue(engine, Date.now())
  }
  void CapApp.addListener('appStateChange', ({ isActive }) => { shown = isActive; void front() }).catch(() => {})
  setInterval(() => { if (heard) runDue(engine, Date.now()) }, 60_000)
  void front()
}

// ------------------------------------------------------------------ what the list says

/** When one runs: "Every Friday at 9:00 AM", "When you ask", and one on a key by the key, which is a computer's. */
export const recipeWhenText = (r: Pick<Recipe, 'enabled' | 'when'>): string =>
  !r.enabled ? 'When you ask' : r.when.kind === 'key' ? `${keyName(r.when.key)} on a computer` : recipeSaid(r.when)

/** A key as a Mac and a PC both have it: neither is here to say which. */
export const keyName = (accelerator: string): string => accelerator.replace(/CmdOrCtrl|CommandOrControl/g, 'Cmd or Ctrl').replace(/\bAlt\b/g, 'Alt or Option').replace(/\+/g, ' + ')

/** What it would make next, whole; for one that waits to be asked, what it makes when it is. */
export function recipeNextText(s: MayorlyState, r: Recipe, now: Epoch): string {
  if (r.enabled && r.when.kind !== 'key') return recipeMakes(s, r, now)
  // As if pressed today, without the word for that.
  return recipeMakes(s, { ...r, when: { kind: 'key', key: '' }, start: false }, now).replace(/^Pressed today: /, 'Makes ')
}

/** Settings' line about them all: how many, and what comes next. */
export function recipesLine(s: MayorlyState): string {
  const n = s.recipes.length
  if (!n) return 'Tasks that make themselves on their days'
  const on = s.recipes.filter((r) => r.enabled && r.when.kind !== 'key').length
  return `${n} ${n === 1 ? 'recipe' : 'recipes'}, ${on === 0 ? 'none on days of its own' : on === n ? 'all on their days' : `${on} on ${on === 1 ? 'its' : 'their'} days`}`
}

/** How often, with one tap, in the words the box reads: what most people want, by what day it is. */
export function oftenWords(now: Epoch, tz: string): { label: string; text: string }[] {
  const { weekday, d } = wallClock(now, tz)
  const small = (t: string) => t[0].toLowerCase() + t.slice(1)
  const week = repeatText({ every: 'week', n: 1, days: [weekday] })
  const month = repeatText({ every: 'month', n: 1, day: d > 28 ? 31 : d })
  return [
    { label: 'Every day', text: 'every day' }, { label: 'Weekdays', text: 'weekdays' }, { label: 'Work days', text: 'work days' },
    { label: week, text: small(week) }, { label: month, text: small(month) },
  ]
}

// ------------------------------------------------------------------ one made now

/** Why there is no other one for today: one a day, and one thrown away stays away until somebody puts it back. */
export interface NoMore { no: string; entryId: string; thrown: boolean }

/** One for today, made by hand: the act, and the entry's id to go to it. */
export function makeNow(s: MayorlyState, r: Pick<Recipe, 'id'>, now: Epoch): { act: { type: 'recipe/run'; id: string; day: string }; entryId: string } | NoMore {
  const day = dayAt(now, s.settings.calendar.tz)
  const entryId = `recipe:${r.id}:${day}`
  const there = s.entries.find((x) => x.id === entryId)
  if (there) return { no: there.doneAt === null ? "Today's one is there already." : "Today's one is done already.", entryId, thrown: false }
  if (s.trash.some((x) => x.id === entryId)) return { no: "Today's one is in the trash.", entryId, thrown: true }
  return { act: { type: 'recipe/run', id: r.id, day }, entryId }
}
