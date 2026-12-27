import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { PlanId } from '../shared/ai/plans'
import { claudeUsage, codexUsage, endsSoon, geminiUsage, heardOn, isSkydive, newer, USAGE_IDS, USAGE_NAME, usageUnknown, wasteWord, type PlanUsage, type Said, type Spell, type UsageId, type UsageView } from '../shared/usage'
import { log } from './log'

// What is left of the AI plans (MAYOR-122, shared/usage.ts), read here: Claude's and ChatGPT's from the makers' own programs
// (plans.ts), Gemini's from its page of usage limits, in Aside, where the person is signed in: Gemini has no program that
// says it. None of it asks a model, so none of it uses anything up. And when Skydive listens, since nobody says how much of
// ChatGPT's week that took: which apps have the microphone is what the eye break's reader tells anyway (busywatch.ts).
// Read when the AI tab opens, else every half hour while somebody is there, and more often as a week ends. What was read
// is kept beside the save (usage.json), on this computer alone.

const MIN = 60_000
/** The tab is open, or Read again was pressed: a reading this old is made again. */
const OPEN_MS: Record<UsageId, number> = { claude: 3 * MIN, chatgpt: MIN, gemini: 10 * MIN }
/** By itself: Gemini's opens a tab for a few seconds, in the back, so that is seldom. */
const ALONE_MS: Record<UsageId, number> = { claude: 30 * MIN, chatgpt: 30 * MIN, gemini: 6 * 60 * MIN }
/** The same as a week ends. */
const SOON_MS: Record<UsageId, number> = { claude: 15 * MIN, chatgpt: 15 * MIN, gemini: 90 * MIN }
/** Pressed again and again it reads no oftener. */
const PRESSED_MS = 10_000
const LOOK_MS = 5 * MIN
/** How often it is looked at whether Skydive listens. */
export const SKYDIVE_MS = 10_000

export interface UsageDeps {
  dataDir: string
  /** A plan's program, asked; null where there is none. */
  ask(id: PlanId): Promise<unknown>
  /** What Gemini's page says; null where there is nobody here to open it. */
  gemini?(): Promise<{ text: string } | { why: string } | null>
  changed(v: UsageView): void
  /** Somebody is there and may be told something now. */
  free(): boolean
  /** They want a word before a week resets unused. */
  wants(): boolean
  say(text: string): void
  /** The reader of who has the microphone, where there is one: started with this, told each time. Gives how to stop it. */
  listen?(seen: (mic: string[] | null) => void): () => void
  now?(): number
}
export interface Usage {
  view(): UsageView
  /** The tab shows it: what is no longer fresh is read again. `anew`: all of it. */
  look(anew?: boolean): Promise<UsageView>
  start(): void
  stop(): void
}

interface Kept { plans?: PlanUsage[]; spells?: Spell[]; said?: Said }

export function makeUsage(o: UsageDeps): Usage {
  const now = o.now ?? Date.now
  const file = join(o.dataDir, 'usage.json')
  const kept = read()
  let plans: Record<UsageId, PlanUsage> = Object.fromEntries(USAGE_IDS.map((id) => [id, kept.plans?.find((p) => p?.id === id && Array.isArray(p.limits)) ?? usageUnknown(id)])) as Record<UsageId, PlanUsage>
  let spells: Spell[] = Array.isArray(kept.spells) ? kept.spells.filter((x) => Array.isArray(x) && x.length === 2) : []
  let said: Said = kept.said && typeof kept.said === 'object' ? kept.said : {}
  const tried: Record<UsageId, number> = { claude: -Infinity, chatgpt: -Infinity, gemini: -Infinity }
  const reading = new Map<UsageId, Promise<void>>()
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

  async function ask(id: UsageId): Promise<PlanUsage> {
    const none = usageUnknown(id)
    if (id === 'gemini') {
      const page = o.gemini ? await o.gemini() : null
      if (!page) return { ...none, is: 'missing' }
      return 'why' in page ? { ...none, is: 'failed', why: page.why } : geminiUsage(page.text, now())
    }
    const answer = await o.ask(id)
    if (answer === null) return { ...none, is: 'missing' }
    return id === 'claude' ? claudeUsage(answer, now()) : codexUsage(answer, now())
  }
  function one(id: UsageId): Promise<void> {
    const at = reading.get(id)
    if (at) return at
    tried[id] = now()
    const p = ask(id).catch((err: unknown): PlanUsage => ({ ...usageUnknown(id), is: 'failed', why: err instanceof Error ? err.message : String(err) })).then((is) => {
      const was = plans[id]
      const next = newer(was, is)
      plans = { ...plans, [id]: next }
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
  async function some(ids: UsageId[]) {
    if (!ids.length) return
    const all = ids.map(one)
    tell()
    await Promise.all(all)
  }

  async function round() {
    if (!o.free()) return
    await some(stale((id) => (endsSoon(plans[id], now()) ? SOON_MS : ALONE_MS)[id]))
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
  const again = () => void round().catch((err: unknown) => log.warn('[usage]', err instanceof Error ? err.message : String(err)))

  return {
    view,
    async look(anew = false) {
      await some(stale((id) => (anew ? PRESSED_MS : OPEN_MS[id])))
      return view()
    },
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

// ---- Gemini's page, in Aside ----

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
