import { dayText, dayTime, epochOf, foldSearch, searchWords, type Action, type ClerkAllow, type HotkeyAction, type MayorlyState, type Recipe, type RecipeWhen } from '../core/index'
import { CALLED, KNOBS, patchOf, saidOf, valueFrom, valueOf, type On, type Value } from './commands'
import { recipeSaid, recipeWhen } from './recipes'
import { byItself, dayKey, wallClock, workOn, zonedEpoch } from './windows'

// An instruction typed into Alt+N: the clerk reads it into a few typed steps, and this file
// turns those into reducer actions, each with its undo, under the permission for its kind.
// Nothing here writes state; main applies what may be done at once and the capture box asks
// about the rest. A calendar request goes to the calendar's own clerk, which shows its plan.

// Hours and days as people type them, for a line that is about them and nothing else: with whatever it is for behind them
// ("block 2 to 4pm for the report") it is something to do, and goes the way every task does.
const HOUR = String.raw`\d{1,2}(?::\d\d)?\s*(?:am|pm|a\.m\.|p\.m\.)?`
/** 9 to 5, 8:30am-4. */
const HOURS_SAID = String.raw`(?:from )?${HOUR}\s*(?:to|until|till|-)\s*${HOUR}`
const WEEKDAY = String.raw`(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?`
/** Days that come again: weekdays, on mondays, mon-fri, every day. */
const DAYS_SAID = String.raw`(?:on )?(?:weekdays|workdays|weekends|${WEEKDAY}s|${WEEKDAY}\s*(?:to|through|thru|until|till|-)\s*${WEEKDAY}|(?:every|each) (?:day|weekday|workday|${WEEKDAY})|daily|all week)`
/** When nothing is to be planned: on sundays, before 9, while I am at work, in the evenings, next week. */
const SPAN = String.raw`(?:(?:the|my|all) )?(?:(?:work(?:ing)?|office|school|blocked) hours|mornings?|afternoons?|evenings?|nights?|weekends?|weekdays|workdays|holidays|vacation|work|days? off|${WEEKDAY}s?|\d{1,2}(?:st|nd|rd|th))`
const WHEN = String.raw`\s+(?:(?:on |in |during |at |over |for )?(?:${SPAN}|today|tonight|tomorrow|(?:this|next) (?:week|weekend|month|${SPAN}))|(?:before|after|until|till|past) (?:${HOUR}|noon|midnight|breakfast|lunch|dinner|work)|between ${HOUR} (?:and|to) ${HOUR}|(?:while|when) i(?:'m| am) (?:at work|at school|at the office|working|off|away|asleep))`
/** What those hours are blocked for, where that is no single thing. */
const FOR_WORK = String.raw`(?: for (?:my )?(?:work|job|day job|school))?`
const END = String.raw`\s*[.!]?$`
/**
 * Lines that read as orders about how Mayorly works, not things to do. A bare verb is not enough:
 * "make an app for the stream overlay" and "switch phone plans" are tasks, so a verb counts only
 * with something of Mayorly's after it (work, sessions, a recipe, a hotkey). A line that only looks
 * like one is filed as a task by the clerk.
 */
const MAYORLY_THING = String.raw`(work|session|sessions|schedule|hours|calendar|recipe|recipes|rule|rules|shortcut|shortcuts|hotkey|hotkeys|day off|days off)\b`
const LOOKS_LIKE = new RegExp(
  String.raw`^((set|change|make|turn|switch|update)\s+((my|the|a|an)\s+)?${MAYORLY_THING}` +
    String.raw`|add a (recipe|rule|shortcut|hotkey)|auto(matically)?\s+(create|add|make|start|file|schedule)\b` +
    String.raw`|(every|each)\s+(day|workday|weekday|morning|evening|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b.*\b(create|add|make|start|remind)\b` +
    String.raw`|whenever|from now on|in the future|when i press|create a (shortcut|hotkey|recipe|rule)|no work|i('m| am)? off|take (today|tomorrow|[a-z]+day) off|clear my (day|calendar|schedule)|move my (work|schedule|calendar)|my work (schedule|hours|days)\b|work (schedule|hours) ` +
    // The hours of a job, and that nothing is to be planned in them.
    String.raw`|(un)?block (off )?((my|the|these|all|all my) )?((work|working|office|school|job|blocked) )?hours( ${HOURS_SAID})?( ${DAYS_SAID})?${FOR_WORK}${END}` +
    String.raw`|(un)?block (off )?(${DAYS_SAID} )?${HOURS_SAID}( ${DAYS_SAID})?${FOR_WORK}${END}|i work (${DAYS_SAID} )?${HOURS_SAID}( ${DAYS_SAID})?${END}|no more (blocked|work|working) hours${END}` +
    String.raw`|(don't|dont|do not|never|stop) (plan|planning|schedule|scheduling) (anything|things|stuff|tasks|my tasks|my stuff|work|me)(${WHEN})*${END})`,
  'i',
)

/** True when a captured line should go to the clerk as an instruction first. A leading "!" forces it; "do:" too. */
export function looksLikeInstruction(text: string): boolean {
  // An iPhone's keyboard writes don't with a curly one.
  const t = text.trim().replace(/[\u2018\u2019]/g, "'")
  return /^(!|do:)/i.test(t) || LOOKS_LIKE.test(t)
}

export const stripInstruction = (text: string) => text.trim().replace(/^(!|do:)\s*/i, '')

// ---- Which way a line goes ----

/**
 * What becomes of a line that is said to Mayorly and is no task. `set`: one setting, named so plainly that nobody has to
 * read it. `clerk`: blocked hours, days off, sessions, recipes, the calendar, which the clerk reads into steps. `tell`: all
 * else, the way a sentence typed into Do anything goes (tell.ts).
 */
export type OrderWay = { way: 'set'; path: string; value: Value } | { way: 'clerk' } | { way: 'tell' }

const one = (w: string) => (w.length > 3 ? w.replace(/s$/, '') : w)
/** Whether that is what the setting is called: by one of its names, or by its title or most of it, and nothing beside it. */
function calls(path: string, said: string): boolean {
  if (CALLED[path]?.test(said)) return true
  const title = searchWords(foldSearch(KNOBS[path].title)).map(one)
  const words = searchWords(said).map(one)
  return words.length > 1 && words.every((w) => title.includes(w)) && words.length * 2 > title.length
}

/** "Turn off the sounds", "make my blocks 45 minutes": the one setting that is meant, and what it is to be. */
function settingSaid(line: string, on: On): { path: string; value: Value } | null {
  const q = foldSearch(line)
  const turn = /^(?:turn|switch) (on|off) (?:the |my )?(.+)$/.exec(q) ?? /^(enable|disable) (?:the |my )?(.+)$/.exec(q)
  const tail = turn ? null : /^(?:turn|switch) (?:the |my )?(.+) (on|off)$/.exec(q)
  const num = turn || tail ? null : /^(?:set|make|change) (?:the |my )?(.+?) (?:to |be )?(\d{1,3}) ?(?:min|mins|minutes?|m|percent)?(?: long| each)?$/.exec(q)
  const [name, v]: [string, Value] = turn ? [turn[2], /^(?:on|enable)$/.test(turn[1])] : tail ? [tail[1], tail[2] === 'on'] : num ? [num[1], Number(num[2])] : ['', '']
  if (!name) return null
  const all = Object.entries(KNOBS).filter(([path, k]) => k.is.kind === (typeof v === 'number' ? 'number' : 'on') && (!k.only || (k.only === 'mac' ? on.mac && on.app : on.app)) && calls(path, name))
  // "Pet size" is that, though the size of the pet's text has both words as well.
  const hits = all.length > 1 ? all.filter(([path, k]) => CALLED[path]?.test(name) || foldSearch(k.title) === name) : all
  if (hits.length !== 1) return null
  const [path, { is }] = hits[0]
  // Out of what it can be is no such order: "make the rest 300".
  if (is.kind === 'number' && ((v as number) < is.min || (v as number) > is.max)) return null
  const value = valueFrom(is, v)
  return value === null ? null : { path, value }
}

const DOES = '(?:delete|remove|trash|rename|reschedule|postpone|move|push|put|clear|finish|complete|mark|tick off|cross off|check off|start|pause|resume)'
/** "Delete the dentist task", "move the ferns chore to Friday": what is done to something, and what Mayorly calls it. */
const TO_IT = new RegExp(`^${DOES} (?:off )?(?:the |my )?(.+?) (task|entry|chore|event|couch item|ledger|superset|recipe)(?: (?:to|until|till|by|off|as|into|onto|on|in|for|done|for good)\\b.*)?$`)
/** Whether something of that kind, by that name, is here: without it the line is a thing to do like any other. */
function isHere(s: MayorlyState, kind: string, name: string): boolean {
  const words = searchWords(name).map(one)
  const has = (title: string) => { const t = foldSearch(title).split(' ').map(one); return words.every((w) => t.includes(w)) }
  const titles = kind === 'chore' ? s.chores.filter((c) => c.removedAt == null).map((c) => c.title)
    : kind === 'event' ? s.calendar.events.map((e) => e.title)
      : kind === 'ledger' ? s.ledgers.map((l) => l.name) : kind === 'superset' ? s.supersets.map((x) => x.name) : kind === 'recipe' ? s.recipes.map((r) => r.name)
        : [...(kind === 'couch item' ? [] : s.entries.filter((e) => e.doneAt === null).map((e) => e.title)), ...s.leisure.filter((l) => l.archivedAt === null).map((l) => l.title)]
  return words.length > 0 && titles.some(has)
}

/**
 * Where a captured line goes when it is said to Mayorly, or null for a task, which is what a line is unless it is plain
 * that it is not. `ai`: somebody is there to read it; without one only a setting by its name is understood.
 */
export function orderWay(text: string, s: MayorlyState, on: On, ai: boolean): OrderWay | null {
  const line = stripInstruction(text)
  if (!line) return null
  const set = settingSaid(line, on)
  if (set) return { way: 'set', ...set }
  if (!ai) return null
  if (LOOKS_LIKE.test(line)) return { way: 'clerk' }
  if (looksLikeInstruction(text)) return { way: 'tell' }
  const to = TO_IT.exec(foldSearch(line))
  return to && isHere(s, to[2], to[1]) ? { way: 'tell' } : null
}

export type InstructionScope = 'settings' | 'recipes'

export interface InstructionStep {
  scope: InstructionScope
  /** What it does, in plain words. */
  says: string
  actions: Action[]
  undo: Action[]
  /** Filled in by main: done (applied, may be undone), ask (waiting for Apply), never (not allowed). */
  status?: 'done' | 'ask' | 'never'
}

export interface InstructionPlan {
  /** task: the clerk read the line as something to do; it is filed as one. */
  kind: 'steps' | 'task' | 'none'
  say: string
  steps: InstructionStep[]
  /** For the calendar's own clerk, which shows what it would do before doing it. */
  calendarAsk: string | null
  /** Things the clerk could not do, in plain words. */
  refused: string[]
  /** What else was asked for that is none of the clerk's own business, in the person's words: it goes the way of Do anything. */
  rest?: string
  model?: string
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const minutesOf = (v: unknown): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim())
  if (!m) return null
  const n = Number(m[1]) * 60 + Number(m[2])
  return n >= 0 && n <= 1440 ? n : null
}
const clock = (m: number) => dayTime(m)

export const INSTRUCT_SYSTEM = [
  'You are the clerk of Mayorly, a personal task app whose first rule is zero friction. The user typed an instruction into the capture line.',
  'Turn it into operations. Reply with JSON only: {"kind": "ops" or "task", "say": one short line in machine-log voice, "ops": [...]}.',
  'kind is "task" when the line is something the user has to do rather than an instruction about how Mayorly works; ops is then empty.',
  'Operations:',
  '{"op": "work", "days": [weekday numbers, 0 is Sunday], "start": "HH:MM", "end": "HH:MM", "tasks": "around", "inside", "off" or null, "ledgers": [ledger codes] or null}: the blocked hours, when the user is at work and nothing is planned; days not listed are not blocked, and days is [] when nothing is to be blocked any more. tasks is what becomes of the tasks of their job: around, planned like all others outside these hours; inside, planned in them, only when the user asks for work tasks there; off, not planned at all; null keeps it. ledgers are the work ledgers, null keeps them.',
  '{"op": "dayOff", "date": "YYYY-MM-DD", "off": true or false}: a day off work, so nothing is blocked that day, or blocked again.',
  '{"op": "sessions", "min": minutes or null, "max": minutes or null}: the shortest and longest planned session.',
  '{"op": "recipe", "name": a few words, "when": {"kind": "daily", "days": "workdays", "weekdays" or "everyday", "at": "HH:MM", "holidays": true or false} or {"kind": "repeat", "often": "every friday", "at": "HH:MM"} or {"kind": "key", "key": "Alt+H"}, "line": the entry as typed into the capture line, "estimateMin": minutes or null, "start": true or false, "notes": text or left out, "steps": [the checklist, one text each] or left out}: something to add again on its own.',
  'For a recipe: line keeps a ledger prefix such as "PRO: " when the user gave one, and writes the date as {date} wherever the user wants today\'s date (date.today(), today, the date). workdays means the work schedule\'s days (Monday to Friday without one); holidays false skips US federal holidays. Any other days are kind repeat, with often in words such as "every friday", "every mon and thu", "every 3 days", "every 2 weeks on mon", "every month on the 1st", "every year". at is when the entry is added; without a time given use 06:00. A key recipe has start true unless the user says otherwise, and its key is written like Alt+H. One tomato is the focus length given below; an estimate in tomatoes is that many times it, in minutes.',
  '{"op": "calendar", "ask": the request in the user\'s words}: anything about placing, moving or blocking time on the calendar.',
  '{"op": "other", "ask": that part in the user\'s words}: whatever else Mayorly is asked to do or to tell: any other setting (how long a focus block or a rest is, sounds, the size of things), a task, chore, event or couch item that is there already, the timer.',
  'Use only these operations, and leave no part of the instruction out: a part that none of the others covers is an "other" of its own.',
].join(' ')

/** What the clerk needs to know to read an instruction: today, the shelf, the schedule, the keys in use. */
export function instructContext(s: MayorlyState, now: number): string {
  const cal = s.settings.calendar
  const w = wallClock(now, cal.tz)
  const week = (days: { start: number; end: number }[][]) => days.map((d, i) => (d.length ? `${DAY[i]} ${d.map((h) => `${hhmm(h.start)}-${hhmm(h.end)}`).join(',')}` : null)).filter(Boolean).join('; ')
  const codes = (ids: string[]) => ids.map((id) => s.ledgers.find((l) => l.id === id)?.code).filter(Boolean).join(', ')
  // Counted out here: a small model asked for Friday's date gave one two weeks off.
  const ahead = Array.from({ length: 14 }, (_, i) => `${DAY[(w.weekday + i + 1) % 7]} ${dayKey(zonedEpoch(cal.tz, w.y, w.m, w.d + i + 1, 12 * 60), cal.tz)}`)
  return [
    `Today: ${DAY[w.weekday]} ${dayKey(now, cal.tz)}, ${hhmm(w.minutes)} (${cal.tz || 'local time'}).`,
    `The days ahead: ${ahead.join(', ')}.`,
    `Ledgers: ${s.ledgers.map((l) => `${l.code} (${l.name})`).join(', ') || 'none'}.`,
    `Blocked hours: ${week(cal.work.hours) || 'none set'}; tasks for work are ${{ around: 'planned around them', inside: 'planned in them', off: 'not planned' }[cal.work.tasks]}; work ledgers: ${codes(cal.work.ledgerIds) || 'none'}; ${cal.work.usHolidays ? 'nothing blocked on US federal holidays' : 'holidays are workdays'}.`,
    `Sessions: ${cal.sessionMin} to ${cal.sessionMax} minutes. One tomato is ${s.settings.focusMin} minutes.`,
    `Keys in use: ${Object.values(s.settings.hotkeys).join(', ')}${s.recipes.some((r) => r.when.kind === 'key') ? `, ${s.recipes.flatMap((r) => (r.when.kind === 'key' ? [r.when.key] : [])).join(', ')}` : ''}.`,
    s.recipes.length ? `Recipes: ${s.recipes.map((r) => r.name).join('; ')}.` : '',
  ].filter(Boolean).join('\n')
}

interface RawAnswer { kind?: unknown; say?: unknown; ops?: unknown }

/** The model's JSON, or null when there was none. */
export function parseInstruction(text: string): RawAnswer | null {
  const body = text.replace(/```(?:json)?/gi, '')
  const m = body.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const j = JSON.parse(m[0]) as RawAnswer
    return j && typeof j === 'object' ? j : null
  } catch {
    return null
  }
}

/** The built-in action a key belongs to on this machine, if any. */
export function keyOwner(s: MayorlyState, key: string): HotkeyAction | null {
  const k = key.toLowerCase()
  const hit = (Object.entries(s.settings.hotkeys) as [HotkeyAction, string][]).find(([, v]) => v.toLowerCase() === k)
  return hit ? hit[0] : null
}

const HOTKEY_NAMES: Partial<Record<HotkeyAction, string>> = { undo: 'Undo', hide: 'Hide the tomato', clear: 'Clear the entry', pause: 'Hold and resume', find: 'Find', palette: 'Do anything', ask: 'Ask AI', deck: 'Deck', capture: 'Capture', grab: 'Selected text as a task', plus: 'Swap menu', switch: 'Switch tasks', move: 'Move the tomato', skipRest: 'Skip rest', drawer: 'Quick drawer', schedule: 'The schedule', scheduled: 'Go to what is scheduled', switchLog: 'The switch log' }

/**
 * The clerk's answer as steps: each op checked against the state, turned into actions with
 * their undo. `newId` names a new recipe. Ops that make no sense are refused in words.
 */
export function resolveInstruction(raw: RawAnswer, s: MayorlyState, now: number, newId: () => string, on: On = { mac: false, app: true }): InstructionPlan {
  const say = typeof raw.say === 'string' ? raw.say.trim().slice(0, 200) : ''
  if (raw.kind === 'task') return { kind: 'task', say, steps: [], calendarAsk: null, refused: [] }
  const ops = Array.isArray(raw.ops) ? raw.ops.slice(0, 6) : []
  const steps: InstructionStep[] = []
  const refused: string[] = []
  let calendarAsk: string | null = null
  let rest = ''
  const cal = s.settings.calendar
  const code = (c: unknown) => s.ledgers.find((l) => l.code.toLowerCase() === String(c ?? '').toLowerCase()) ?? null
  const calendarAction = (next: typeof cal): Action => ({ type: 'settings/update', patch: { calendar: next } })
  let working = cal
  for (const o of ops as Record<string, unknown>[]) {
    if (!o || typeof o !== 'object') continue
    if (o.op === 'work') {
      const days = Array.isArray(o.days) ? [...new Set(o.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : []
      const start = minutesOf(o.start)
      const end = minutesOf(o.end)
      if (Array.isArray(o.days) && !o.days.length && working.work.hours.some((d) => d.length)) {
        const next = { ...working, work: { ...working.work, hours: Array.from({ length: 7 }, () => []) } }
        steps.push({ scope: 'settings', says: 'No hours blocked any more', actions: [calendarAction(next)], undo: [calendarAction(working)] })
        working = next
        continue
      }
      if (!days.length || start === null || end === null || end <= start) {
        refused.push('blocked hours I could not read')
        continue
      }
      const ledgerIds = Array.isArray(o.ledgers) ? o.ledgers.map(code).filter((l) => l !== null).map((l) => l!.id) : null
      const hours = Array.from({ length: 7 }, (_, d) => (days.includes(d) ? [{ start, end }] : []))
      const keep = ledgerIds && ledgerIds.length ? ledgerIds : working.work.ledgerIds.length ? working.work.ledgerIds : s.ledgers.filter((l) => l.pays === false).map((l) => l.id)
      const tasks = o.tasks === 'around' || o.tasks === 'inside' || o.tasks === 'off' ? o.tasks : working.work.tasks
      const next = { ...working, work: { ...working.work, hours, tasks, ledgerIds: keep } }
      const names = days.length === 5 && days.join() === '1,2,3,4,5' ? 'Monday to Friday' : days.map((d) => DAY[d]).join(', ')
      const ledgers = keep.map((id) => s.ledgers.find((l) => l.id === id)?.code).filter(Boolean).join(', ')
      const forWork = tasks === 'inside' ? (ledgers ? `; only tasks of ${ledgers} are planned in them` : '; no work ledgers yet') : tasks === 'off' && ledgers ? `; ${ledgers} left off the plan` : ''
      steps.push({ scope: 'settings', says: `Blocked ${names}, ${clock(start)} to ${clock(end)}${forWork}`, actions: [calendarAction(next)], undo: [calendarAction(working)] })
      working = next
    } else if (o.op === 'dayOff') {
      const day = String(o.date ?? '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        refused.push('a day I could not read')
        continue
      }
      const off = o.off !== false
      const noon = epochOf({ day, min: 12 * 60 }, cal.tz)
      const [h] = workOn(working, [{ day, off, at: now }], noon).hours
      const said = dayText(day, dayKey(now, cal.tz))
      const on = /^To/.test(said) ? said.toLowerCase() : `on ${said}`
      if (!off && !h) {
        refused.push(`a work day ${on}: no hours are blocked in your week yet`)
        continue
      }
      const had = s.calendar.workMarks?.find((m) => m.day === day)
      steps.push({
        scope: 'settings',
        says: off ? `A day off: nothing blocked ${on}` : `Blocked ${on}, ${clock(h.start)} to ${clock(h.end)}`,
        actions: [{ type: 'calendar/work-day', day, off }],
        undo: [{ type: 'calendar/work-day', day, off: had ? had.off : byItself(cal, noon) }],
      })
    } else if (o.op === 'sessions') {
      const n = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) / 5) * 5)
      const min = n(o.min) ?? working.sessionMin
      const max = n(o.max) ?? working.sessionMax
      if (min < 5 || max < min || max > 480) {
        refused.push('session lengths out of range')
        continue
      }
      const next = { ...working, sessionMin: min, sessionMax: max }
      steps.push({ scope: 'settings', says: `Sessions ${min} to ${max} minutes`, actions: [calendarAction(next)], undo: [calendarAction(working)] })
      working = next
    } else if (o.op === 'recipe') {
      const r = recipeOf(o, now, s.settings.calendar.tz, newId)
      if (!r) {
        refused.push('a recipe I could not read')
        continue
      }
      let says = r.when.kind === 'daily'
        ? `${r.when.days === 'workdays' ? 'Every workday' : r.when.days === 'weekdays' ? 'Every weekday' : 'Every day'}${r.when.days !== 'everyday' && !r.when.holidays ? ', not on holidays,' : ''} at ${clock(r.when.at)}: add "${r.line}"`
        : r.when.kind === 'repeat' ? `${recipeSaid(r.when)}: add "${r.line}"`
          : `${r.when.key.replace(/^Alt\+/, 'Alt+')}: add "${r.line}"${r.start ? ' and start it' : ''}`
      if (r.steps?.length) says += `, with ${r.steps.length} ${r.steps.length === 1 ? 'step' : 'steps'}`
      if (r.estimateMin) says += `, ${r.estimateMin % s.settings.focusMin === 0 ? `${r.estimateMin / s.settings.focusMin} tomatoes` : `${r.estimateMin} minutes`}`
      if (r.when.kind === 'key') {
        const owner = keyOwner(s, r.when.key)
        if (owner) says += `. ${r.when.key} is ${HOTKEY_NAMES[owner] ?? owner} on this computer now; the recipe takes it, so give that another key in Settings`
      }
      steps.push({ scope: 'recipes', says, actions: [{ type: 'recipe/add', recipe: r }], undo: [{ type: 'recipe/remove', id: r.id }] })
    } else if (o.op === 'calendar') {
      const ask = String(o.ask ?? '').trim().slice(0, 300)
      if (ask) calendarAsk = calendarAsk ? `${calendarAsk}; ${ask}` : ask
    } else if (o.op === 'other') {
      const ask = String(o.ask ?? '').trim().slice(0, 300)
      if (ask) rest = rest ? `${rest}; ${ask}` : ask
    } else if (o.op === 'set') {
      // Never the clerk's answer, which knows no such operation: a setting said by its name (orderWay).
      const path = String(o.path ?? '')
      const k = Object.hasOwn(KNOBS, path) ? KNOBS[path] : null
      const v = k && valueFrom(k.is, o.value)
      if (!k || v === null) continue
      const was = valueOf(s.settings, path, on)
      const patch = (x: Value): Action => ({ type: 'settings/update', patch: patchOf(s.settings, path, x, now) })
      steps.push({ scope: 'settings', says: `${k.title}: ${saidOf(k.is, v as Value).replace(/^O(?=n$|ff$)/, 'o')}${was === v ? ', as it was' : ''}`, actions: [patch(v as Value)], undo: [patch(was)] })
    }
  }
  const kind = steps.length || calendarAsk ? 'steps' : 'none'
  return { kind, say, steps, calendarAsk, refused, ...(rest ? { rest } : {}) }
}

function recipeOf(o: Record<string, unknown>, now: number, tz: string, newId: () => string): Recipe | null {
  const line = String(o.line ?? '').trim().slice(0, 160)
  const w = o.when as Record<string, unknown> | undefined
  let when: RecipeWhen | null = null
  if (w?.kind === 'daily') {
    const at = minutesOf(w.at) ?? 6 * 60
    when = { kind: 'daily', days: w.days === 'weekdays' || w.days === 'everyday' ? w.days : 'workdays', at: Math.min(at, 1439), holidays: !!w.holidays }
  } else if (w?.kind === 'repeat') {
    // Read by the same words a person types into the box; a time in them is only for one that has none of its own.
    const at = minutesOf(w.at)
    const x = recipeWhen(String(w.often ?? ''), now, tz, Math.min(at ?? 6 * 60, 1439))
    if (x) when = at === null ? x : { ...x, at: Math.min(at, 1439) }
  } else if (w?.kind === 'key') {
    const key = normaliseKey(String(w.key ?? ''))
    if (key) when = { kind: 'key', key }
  }
  if (!line || !when) return null
  const est = Number(o.estimateMin)
  const notes = typeof o.notes === 'string' ? o.notes.trim() : ''
  const steps = Array.isArray(o.steps) ? o.steps.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []
  return {
    id: newId(),
    name: String(o.name ?? '').trim().slice(0, 80) || line,
    when,
    line,
    estimateMin: Number.isFinite(est) && est > 0 ? Math.round(est) : null,
    start: when.kind === 'key' ? o.start !== false : false,
    enabled: true,
    createdAt: now,
    ...(notes ? { notes } : {}), ...(steps.length ? { steps } : {}),
  }
}

/** "alt+h", "Option+H", "⌥H" and the like, as Electron's accelerator: Alt+H. One letter or digit, at least one modifier. */
export function normaliseKey(v: string): string | null {
  const parts = v.replace(/⌥/g, 'Alt+').replace(/⌘/g, 'CmdOrCtrl+').replace(/⇧/g, 'Shift+').split('+').map((p) => p.trim()).filter(Boolean)
  const key = parts.pop()
  if (!key || !/^[a-z0-9]$/i.test(key)) return null
  const mods = parts.map((p) => {
    const m = p.toLowerCase()
    return m === 'option' || m === 'opt' || m === 'alt' ? 'Alt' : m === 'shift' ? 'Shift' : m === 'ctrl' || m === 'control' ? 'Ctrl' : m === 'cmd' || m === 'command' || m === 'cmdorctrl' ? 'CmdOrCtrl' : null
  })
  if (!mods.length || mods.some((m) => m === null)) return null
  return [...new Set(mods)].join('+') + '+' + key.toUpperCase()
}

/** Each step's status under the clerk's permissions. */
export function permit(plan: InstructionPlan, allow: Record<InstructionScope, ClerkAllow>): InstructionPlan {
  return { ...plan, steps: plan.steps.map((st) => ({ ...st, status: allow[st.scope] === 'auto' ? 'done' : allow[st.scope] === 'never' ? 'never' : 'ask' })) }
}
