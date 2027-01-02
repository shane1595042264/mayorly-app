import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { PlanId } from '../shared/ai/plans'
import { agyUsage, claudeUsage, codexUsage, endsSoon, geminiOf, geminiUsage, heardOn, isSkydive, newer, USAGE_IDS, USAGE_NAME, usageUnknown, wasteWord, type PlanUsage, type Said, type Spell, type UsageId, type UsageView } from '../shared/usage'
import { log } from './log'
import { pace } from './pace'

// What is left of the AI plans (MAYOR-122, shared/usage.ts), read here from the makers' own programs (plans.ts), and what is
// left in the Gemini app, which Google counts apart, from its page of usage limits, in Aside, where the person is signed in.
// None of it asks a model, so none of it uses anything up. And when Skydive listens, since nobody says how much of
// ChatGPT's week that took: which apps have the microphone is what the eye break's reader tells anyway (busywatch.ts).
// Read when the AI tab opens, else every half hour while somebody is there, and more often as a week ends or while one of
// them works for another (team.ts). A lone wolf, whom the others wait for, is read with nobody there too, for as long as it
// goes on being used. What was read is kept beside the save (usage.json), and goes to the phone by way of the server while that is on (aireport.ts).

const MIN = 60_000
/** The tab is open, or Read again was pressed: a reading this old is made again. */
const OPEN_MS: Record<UsageId, number> = { claude: 3 * MIN, chatgpt: MIN, gemini: MIN }
/** By itself, half as often on a battery (each reading starts three programs), and as a week ends. */
const ALONE_MS = 30 * MIN
const SOON_MS = 15 * MIN
/** While it works for another one: a good part of a week can go in an hour. A little under the round, which comes a moment early now and then. */
const BUSY_MS = 4 * MIN
/** One whose figures have not moved for this long is not at work: they come in whole percents of a week. */
const USED_MS = 2 * 60 * MIN
/** The Gemini app's page opens a tab for a few seconds, in the back, so that is seldom: the tab is open, by itself, as its week ends. */
const PAGE_MS = { open: 10 * MIN, alone: 6 * 60 * MIN, soon: 90 * MIN }
/** Pressed again and again it reads no oftener. */
const PRESSED_MS = 10_000
const LOOK_MS = 5 * MIN
/** How often it is looked at whether Skydive listens. */
export const SKYDIVE_MS = 10_000

export interface UsageDeps {
  dataDir: string
  /** A plan's program, asked; null where there is none. */
  ask(id: PlanId): Promise<unknown>
  /** What the Gemini app's page says; null where there is nobody here to open it. */
  gemini?(): Promise<{ text: string } | { why: string } | null>
  changed(v: UsageView): void
  /** Those that work for another one now, or did a moment ago. */
  busy?(): UsageId[]
  /** The one that works alone until it is past its mark (vacation.ts), and whether that may be soon. */
  wolf?(): { id: UsageId; near: boolean } | null
  /** Somebody is there and may be told something now. */
  free(): boolean
  /** They want a word before a week resets unused. */
  wants(): boolean
  say(text: string): void
  /** The reader of who has the microphone, where there is one: started with this, told each time. Gives how to stop it. */
  listen?(seen: (mic: string[] | null) => void): () => void
  now?(): number
  battery?(): boolean
}
export interface Usage {
  view(): UsageView
  /** The tab shows it: what is no longer fresh is read again. `anew`: all of it; 'plans': but for the page, which opens a tab. */
  look(anew?: boolean | 'plans'): Promise<UsageView>
  /** These, read again where that was tried longer ago than this: something is decided by them now. Never the page. */
  fresh(ids: UsageId[], after: number): Promise<void>
  start(): void
  stop(): void
}

interface Kept { plans?: PlanUsage[]; spells?: Spell[]; said?: Said }

export function makeUsage(o: UsageDeps): Usage {
  const now = o.now ?? Date.now
  const battery = o.battery ?? pace.battery
  const file = join(o.dataDir, 'usage.json')
  const kept = read()
  let plans: Record<UsageId, PlanUsage> = Object.fromEntries(USAGE_IDS.map((id) => [id, kept.plans?.find((p) => p?.id === id && Array.isArray(p.limits)) ?? usageUnknown(id)])) as Record<UsageId, PlanUsage>
  let spells: Spell[] = Array.isArray(kept.spells) ? kept.spells.filter((x) => Array.isArray(x) && x.length === 2) : []
  let said: Said = kept.said && typeof kept.said === 'object' ? kept.said : {}
  const tried: Record<UsageId, number> = { claude: -Infinity, chatgpt: -Infinity, gemini: -Infinity }
  const reading = new Map<UsageId, Promise<void>>()
  /** When more of it was seen used than before; a start says nothing of whether it is at work, so it may be. */
  const grew: Record<UsageId, number> = { claude: now(), chatgpt: now(), gemini: now() }
  /** When the Gemini app's page was opened last. */
  let paged = -Infinity
  let timer: NodeJS.Timeout | undefined
  let deaf: (() => void) | undefined
  let savedAt = 0

  function read(): Kept {
    try {
      return (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) as Kept
    } catch {
      return {}
    }
  }
  function save() {
    savedAt = now()
    try {
      writeFileSync(file, JSON.stringify({ plans: USAGE_IDS.map((id) => plans[id]), spells, said } satisfies Kept))
    } catch (err) {
      log.warn('[usage]', 'not kept:', err instanceof Error ? err.message : String(err))
    }
  }
  const view = (): UsageView => ({ plans: USAGE_IDS.map((id) => plans[id]), spells: o.listen ? spells : null, reading: [...reading.keys()] })
  const tell = () => o.changed(view())

  const READ = { claude: claudeUsage, chatgpt: codexUsage, gemini: agyUsage }
  const program = (id: UsageId): Promise<PlanUsage> => o.ask(id).then((a): PlanUsage => (a === null ? { ...usageUnknown(id), is: 'missing' } : READ[id](a, now())))
    .catch((err: unknown): PlanUsage => ({ ...usageUnknown(id), is: 'failed', why: err instanceof Error ? err.message : String(err) }))
  /** The Gemini app's allowance, where it was last read longer ago than this; null where it was not looked at. */
  async function app(after: number): Promise<PlanUsage | null> {
    if (now() - paged < after) return null
    paged = now()
    const page = await o.gemini?.().catch((err: unknown) => ({ why: err instanceof Error ? err.message : String(err) }))
    return !page ? { ...usageUnknown('gemini'), is: 'missing' } : 'why' in page ? { ...usageUnknown('gemini'), is: 'failed', why: page.why } : geminiUsage(page.text, now())
  }
  async function ask(id: UsageId, page: number): Promise<PlanUsage> {
    if (id !== 'gemini') return program(id)
    const [by, beside] = await Promise.all([program(id), app(page)])
    return geminiOf(by, beside, plans.gemini)
  }
  function one(id: UsageId, page: number): Promise<void> {
    const at = reading.get(id)
    if (at) return at
    tried[id] = now()
    const p = ask(id, page).then((is) => {
      const was = plans[id]
      const next = newer(was, is)
      plans = { ...plans, [id]: next }
      const [had, has] = [was, next].map((x) => x.limits.find((l) => l.main)?.used)
      if (had !== undefined && has !== undefined && has > had) grew[id] = now()
      for (const l of next.limits) {
        if (l.early && l.early.at !== was.limits.find((x) => x.id === l.id)?.early?.at) log.info('[usage]', `${USAGE_NAME[id]}'s ${l.name.toLowerCase()} began anew early, ${Math.round(l.early.used)}% was used.`)
      }
      if (is.is !== was.is || is.why !== was.why) log.info('[usage]', `${USAGE_NAME[id]}: ${is.is}${is.plan ? ` (${is.plan})` : ''}${is.why ? `, ${is.why}` : ''}`)
      reading.delete(id)
      save()
      tell()
    })
    reading.set(id, p)
    return p
  }
  /** Those that were last tried longer ago than this. */
  const stale = (after: (id: UsageId) => number) => USAGE_IDS.filter((id) => now() - tried[id] >= after(id))
  async function some(ids: UsageId[], page: number) {
    if (!ids.length) return
    const all = ids.map((id) => one(id, page))
    tell()
    await Promise.all(all)
  }

  async function round() {
    const free = o.free()
    const wolf = o.wolf?.() ?? null
    const used = wolf && now() - grew[wolf.id] < USED_MS ? wolf : null
    if (!free && !used) return
    const busy = [...(o.busy?.() ?? []), ...(used?.near ? [used.id] : [])]
    const alone = battery() ? 2 * ALONE_MS : ALONE_MS
    await some(stale((id) => (busy.includes(id) ? BUSY_MS : endsSoon(plans[id], now()) ? SOON_MS : alone)).filter((id) => free || id === used!.id), byItself())
    if (!o.free() || !o.wants()) return
    // Never by a reading that is hours old: it may all have been used since.
    const fresh = USAGE_IDS.map((id) => plans[id]).filter((p) => p.is === 'ready' && p.at !== null && now() - p.at < 2 * 60 * MIN)
    const word = wasteWord(fresh, said, now())
    if (!word) return
    said = word.said
    save()
    log.info('[usage]', word.text)
    o.say(word.text)
  }
  /** How old the page may be with nobody looking. */
  const byItself = () => {
    const l = plans.gemini.limits.find((x) => x.id === 'app-week')
    return l && endsSoon({ ...plans.gemini, limits: [{ ...l, main: true }] }, now()) ? PAGE_MS.soon : PAGE_MS.alone
  }
  const again = () => void round().catch((err: unknown) => log.warn('[usage]', err instanceof Error ? err.message : String(err)))

  return {
    view,
    async look(anew = false) {
      await some(stale((id) => (anew ? PRESSED_MS : OPEN_MS[id])), anew === true ? PRESSED_MS : anew ? byItself() : PAGE_MS.open)
      return view()
    },
    // One that is being read already is waited for.
    fresh: (ids, after) => Promise.all(ids.map((id) => (now() - tried[id] >= after ? one(id, Infinity) : reading.get(id)))).then(() => {}),
    start() {
      timer = setInterval(again, LOOK_MS)
      again()
      deaf = o.listen?.((mic) => {
        if (!mic?.some(isSkydive)) return
        const began = spells.length
        spells = heardOn(spells, now(), SKYDIVE_MS)
        // Kept once a minute, or as one begins: this is written to disk for as long as it listens.
        if (spells.length > began) log.info('[usage]', 'Skydive listens')
        if (spells.length !== began || now() - savedAt > MIN) {
          save()
          tell()
        }
      })
    },
    stop() {
      clearInterval(timer)
      deaf?.()
      save()
    },
  }
}

/** Skydive came with this Mac's ChatGPT app, so there is something to listen for. */
export const skydiveHere = (): boolean =>
  process.platform === 'darwin' && [join(homedir(), '.codex', 'skydive', 'Skydive.app'), '/Applications/ChatGPT.app/Contents/Resources/Skydive.app', join(homedir(), 'Applications', 'ChatGPT.app', 'Contents', 'Resources', 'Skydive.app')].some((x) => existsSync(x))

/** Gemini's own app is on this Mac. */
export const geminiHere = (): boolean => process.platform === 'darwin' && ['/Applications', join(homedir(), 'Applications')].some((x) => existsSync(join(x, 'Gemini.app')))

// ---- the Gemini app's page, in Aside ----

const run = (file: string, args: string[], timeout: number): Promise<{ out: string; err: string; ok: boolean }> =>
  new Promise((done) => {
    execFile(file, args, { timeout, windowsHide: true, cwd: homedir(), maxBuffer: 1 << 20 }, (e, out, err) => done({ out: String(out ?? ''), err: String(err ?? ''), ok: !e }))
  })

/** What is run there: the page in a tab behind the others, closed again, and of it only the part about the limits, never the chats beside it. */
export const GEMINI_SCRIPT = `
const t = await openTab('https://gemini.google.com/usage?hl=en', { waitUntil: 'domcontentloaded' })
try {
  let text = ''
  for (let i = 0; i < 24; i++) {
    text = await t.evaluate(() => {
      const all = document.body ? document.body.innerText : ''
      const from = all.search(/usage limits\\s+(?:free|plus|pro|ultra)?\\s/i), at = all.search(/current usage/i)
      if (at < 0) return /accounts\\.google\\.com/.test(location.host) || !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]') ? 'Sign in' : ''
      return all.slice(from >= 0 && from < at ? from : at, at + 260)
    })
    if (text === 'Sign in' || (text.match(/%\\s*used/gi) || []).length > 1) break
    await sleep(500)
  }
  console.log('MAYORLY' + JSON.stringify(text))
} finally {
  await closeTab(t)
}
`

/** Null without Aside. It is not opened for this: closed, it says so. */
export async function geminiInAside(): Promise<{ text: string } | { why: string } | null> {
  if (process.platform !== 'darwin') return null
  const cli = [join(homedir(), '.local', 'bin', 'aside'), join(homedir(), '.aside', 'cli', 'Aside CLI.app', 'Contents', 'MacOS', 'aside')].find((x) => existsSync(x))
  if (!cli) return null
  if (!(await run('/usr/bin/pgrep', ['-x', 'Aside'], 3_000)).out.trim()) return { why: 'Aside is closed' }
  const { out, err, ok } = await run(cli, ['repl', '--agent', 'other', '--title', 'Mayorly reads the usage limits', GEMINI_SCRIPT], 60_000)
  const said = out.split('\n').find((l) => l.startsWith('MAYORLY'))
  if (!said) return { why: ok ? 'Aside gave no answer' : `Aside: ${(err || out).trim().split('\n').at(-1)?.slice(0, 120) || 'no answer'}` }
  try {
    return { text: String(JSON.parse(said.slice(7))) }
  } catch {
    return { why: 'Aside gave no answer' }
  }
}
