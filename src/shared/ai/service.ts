import { ARRANGE_SYSTEM } from './arrange'
import { chooseThreshold, describeTrials, TRIAL_LEDGERS, TRIALS, type Trial } from './tuning'
import type { Filing, Ledger } from '@core/index'
import type { AiKeyPublic, AiKeySync, AiPublic } from '../bridge'
import { costMicroUsd, rankModels } from './catalog'
import { AI_PROVIDERS, PROVIDER_LABEL, detectProvider, keyHint, type AiProvider } from './detect'
import { ProviderError, generate, listModels, type GenerateResult } from './providers'
import type { VaultSecret } from './keysync'
import type { LocalKey, LocalRemoval } from './vault'

// The AI clerk, the same on every platform. Keys are the user's own, any number per provider,
// kept where the platform's ClerkStore puts them: on a computer sealed in ai.bin beside the state
// file (src/main/ai/store.ts, seal.ts), on the phone in the app's Library folder. They leave the machine only to call their provider, and, when the user
// sets a sync passphrase, sealed again with a key made from it for their other computers
// (keysync.ts); the server never sees a key. Adding a key proves it the shanejli.com way: detect
// the provider from its shape, list its models, then spend one token on the cheapest until one
// answers. Filing an entry is one small call.

interface KeyRecord extends AiKeyPublic {
  key: string
}

interface UsageEvent {
  at: number
  provider: AiProvider
  model: string
  feature: 'validate' | 'file'
  inputTokens: number
  outputTokens: number
  costMicroUsd: number
}

interface Saved {
  keys: KeyRecord[]
  preferredProvider: AiProvider | null
  usage: UsageEvent[]
  /** The sync passphrase's keys, once typed on this computer. Never the passphrase. */
  vault: VaultSecret | null
  /** Keys removed here that the server has not heard about yet. */
  removed: LocalRemoval[]
  /** The level for starting a ledger, found by trial for each provider and model (tuning.ts). */
  tuning: Record<string, { model: string; threshold: number; correct: number; total: number; at: number; v?: number }>
}

/** Bumped when the trial changes enough that an older result should be tried again. 2: paced, one line at a time. */
const TUNING_VERSION = 2

/**
 * A key a provider turned away rests; it is not dropped. `heal` tries it again on its own when the
 * rest is over, the way a monitor keeps cycling its inputs, so nobody has to press Check again.
 * A rate limit rests ten minutes (Gemini answers a per-minute limit with "You exceeded your current
 * quota" too); anything else, such as no credit, a key switched off or no model answering, rests a day.
 */
const BRIEF = /quota|exceeded|rate.?limit|resource.?exhausted|too many requests|overloaded|high demand/i
const BRIEF_REST_MS = 10 * 60_000
const DAY_REST_MS = 24 * 3_600_000

/** When a failing key is tried again on its own. */
export function retryAt(k: { lastError: string | null; lastCheckedAt: number }): number {
  return (k.lastCheckedAt ?? 0) + (BRIEF.test(k.lastError ?? '') ? BRIEF_REST_MS : DAY_REST_MS)
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** A tray entry as the clerk filed it. */
export interface TrayFiling {
  ledgerId: string | null
  estimateMin: number | null
  log: string
  model: string
  confidence: 'sure' | 'unsure'
  leisure?: boolean
  newLedger?: { name: string; criterion: string; confidence: number }
  sessionMin?: number | null
}

/** What the filing calls may do beyond picking a ledger. */
export interface FileOptions {
  /** The clerk may propose a ledger when none fits. */
  newLedgers?: boolean
  /** The calendar's shortest and longest session: the clerk picks one sitting's length between them. */
  sessions?: { min: number; max: number }
  /** Where the person's earlier lines with the same first word went (`precedent.ts`). */
  precedents?: string[]
}

const sessionField = (o: FileOptions) => (o.sessions ? `, "sessionMin": number from ${o.sessions.min} to ${o.sessions.max}` : '')
const SESSION_RULE = 'sessionMin: how long one sitting on it should last in minutes, within the range: short for errands and admin, longer for deep work such as study, writing or building.'
/** The model's session length kept inside the calendar's range, on the five-minute grid; null when it gave none. */
const sessionOf = (v: unknown, o: FileOptions): number | null => {
  const n = Number(v)
  if (!o.sessions || v === null || v === undefined || !Number.isFinite(n) || n <= 0) return null
  return Math.min(o.sessions.max, Math.max(o.sessions.min, Math.round(n / 5) * 5))
}

const NEW_LEDGER_RULE =
  'Prefer an existing ledger. Only when no ledger fits and the line belongs to a lasting area of the user\'s life that would keep collecting entries (not a one-off that fits loosely somewhere), answer ledgerCode NEW with newLedger: {"name": one or two words, "criterion": one sentence of what belongs in it}, and fallbackCode: the closest existing ledger. For NEW, confidence is how sure you are that a new ledger is right.'

const REMOVED_KEEP = 50

const MAX_PROBES = 4
const USAGE_KEEP = 500
const FILE_TIMEOUT_MS = 9_000
/** What a person sees when the free uses are gone. */
export const FREE_USED_UP = 'The 10 free AI uses are used up. Add your own AI key in Settings to keep the clerk filing.'
/** How long a capture waits on the clerk across every model and key it tries. */
const FILE_BUDGET_MS = 15_000
const MAX_FILE_TRIES = 4

/** Where the clerk's keys and usage live. The text is the clerk's own JSON; the store seals it. */
export interface ClerkStore {
  /** What was saved, or null; `reseal` asks for it to be written again in the store's current form. */
  load(): { text: string; reseal?: boolean } | null
  /** False when nothing can keep a secret here: the keys then live for this run only. */
  available(): boolean
  save(text: string): void
}

export class KeyCheckError extends Error {
  constructor(readonly code: 'unknown_provider' | 'auth' | 'quota' | 'no_models' | 'unreachable', message: string) {
    super(message)
    this.name = 'KeyCheckError'
  }
}

/** Where the free uses come from: the account's server, and the session that names the account. */
export interface FreeLink {
  apiUrl: string
  token: () => string | null
}

export class AiClerk {
  /** The free uses on Mayorly's own key: null until asked, or when no one is signed in. */
  private free: { used: number; limit: number; available: boolean; unlimited: boolean; admin: boolean } | null = null
  private freeLink: FreeLink | null = null
  private data: Saved = { keys: [], preferredProvider: null, usage: [], vault: null, removed: [], tuning: {} }
  private tuningNow: Promise<void> | null = null
  private tuningDone = 0
  /** The trial's pace: one line at a time, this far apart, so a free tier's per-minute limit is never met; a refused line waits and is tried once more. */
  pace = { gapMs: 4_500, retryMs: 30_000 }
  /** Set by the shell: the trial run finished; one line for the log, then one per trial. */
  onTuned: ((lines: string[]) => void) | null = null
  private sync: AiKeySync = { phase: 'off', at: null, message: null }
  /** Set by KeySync: a key was added or removed here. */
  onKeysChanged: (() => void) | null = null

  constructor(private readonly store: ClerkStore, private readonly onChange: (pub: AiPublic) => void) {
    this.load()
    // Keys that came from another computer and were still being checked when the app quit.
    void this.checkArrivals(this.data.keys.filter((k) => k.status === 'checking').map((k) => k.id))
  }

  enabled(): boolean {
    return this.data.keys.some((k) => k.status === 'ok')
  }

  /**
   * The clerk can file a line a person just typed: with a key of their own, or with a free use
   * left on Mayorly's key. Background work (the tray sweep, tidying the shelf, the trial) asks
   * enabled() instead, so it never spends a free use behind anyone's back.
   */
  canFile(): boolean {
    return this.enabled() || this.freeReady()
  }

  /** A free use is left for this signed-in account (whether or not it has keys of its own). */
  private freeReady(): boolean {
    return !!this.freeLink?.token() && !!this.free?.available && (this.free.unlimited || this.free.used < this.free.limit)
  }

  /** The shell says where the account lives; the count is asked for now and on every sign-in. */
  setFreeLink(link: FreeLink | null) {
    this.freeLink = link
    void this.refreshFree()
  }

  /** Asks the server how many free uses this account has spent. Quiet when it cannot reach it. */
  async refreshFree(): Promise<void> {
    const token = this.freeLink?.token()
    if (!this.freeLink || !token) {
      this.free = null
      this.onChange(this.public())
      return
    }
    try {
      const res = await fetch(`${this.freeLink.apiUrl}/ai/allowance`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
      if (!res.ok) return
      const b = (await res.json()) as { used?: number; limit?: number; available?: boolean; unlimited?: boolean; admin?: boolean }
      this.free = { used: Number(b.used ?? 0), limit: Number(b.limit ?? 0), available: !!b.available, unlimited: b.unlimited === true, admin: b.admin === true }
      this.onChange(this.public())
    } catch {
      // Offline: the last count stands.
    }
  }

  /** One answer on a free use: the same system and prompt a provider would get, through the server. */
  private async askFree(input: { system: string; prompt: string; maxTokens: number }, timeoutMs: number, readable: (text: string) => boolean = () => true): Promise<{ r: GenerateResult; model: string }> {
    const token = this.freeLink?.token()
    if (!this.freeLink || !token) throw new ProviderError('auth', 401, 'Sign in to use the free AI uses')
    let res: Response
    try {
      res = await fetch(`${this.freeLink.apiUrl}/ai/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (err) {
      throw new ProviderError('other', 0, `Could not reach Mayorly: ${(err as Error).message}`)
    }
    const b = (await res.json().catch(() => null)) as { text?: string; inputTokens?: number; outputTokens?: number; model?: string; used?: number; limit?: number; error?: string } | null
    if (typeof b?.used === 'number' && typeof b?.limit === 'number' && this.free) {
      this.free = { ...this.free, used: b.used, limit: b.limit }
      this.onChange(this.public())
    }
    if (res.status === 402) throw new ProviderError('quota', 402, b?.error ?? FREE_USED_UP)
    if (!res.ok || typeof b?.text !== 'string') throw new ProviderError(res.status === 401 ? 'auth' : 'other', res.status, b?.error ?? 'The free AI did not answer')
    const model = b.model ?? 'mayorly'
    if (!readable(b.text)) throw new ProviderError('other', 200, `${model} answered something that is not a filing: ${b.text.slice(0, 80)}`)
    return { r: { text: b.text, inputTokens: b.inputTokens ?? 0, outputTokens: b.outputTokens ?? 0 }, model }
  }

  public(): AiPublic {
    const since = Date.now() - 30 * 86_400_000
    const recent = this.data.usage.filter((u) => u.at >= since)
    return {
      keys: this.data.keys.map(({ key: _k, ...pub }) => ({ ...pub, retryAt: pub.status === 'failing' ? retryAt(pub) : null })),
      preferredProvider: this.data.preferredProvider,
      providers: PROVIDER_LABEL,
      sync: this.sync,
      free: this.free ? { ...this.free, signedIn: !!this.freeLink?.token() } : { used: 0, limit: 0, available: false, signedIn: !!this.freeLink?.token(), unlimited: false, admin: false },
      tuning: this.tuned(),
      tuningNow: this.tuningNow !== null,
      tuningDone: this.tuningNow !== null ? this.tuningDone : undefined,
      usage: {
        days: 30,
        calls: recent.filter((u) => u.feature === 'file').length,
        costMicroUsd: recent.reduce((n, u) => n + u.costMicroUsd, 0),
      },
    }
  }

  async addKey(raw: string): Promise<AiPublic> {
    const key = raw.trim()
    const d = detectProvider(key)
    if (!d.provider) throw new KeyCheckError('unknown_provider', d.reason)
    const provider = d.provider
    const { models, defaultModel } = await this.checkKey(provider, key)
    const now = Date.now()
    // The same key again is the same key, checked again. Another key, even for a provider that
    // already has one, is kept beside it: the clerk moves on to it when the first one fails.
    const existing = this.data.keys.find((k) => k.provider === provider && k.key === key)
    const record: KeyRecord = {
      id: existing?.id ?? globalThis.crypto.randomUUID(),
      provider,
      key,
      keyHint: keyHint(key),
      models,
      defaultModel,
      preferredModel: existing?.preferredModel && models.includes(existing.preferredModel) ? existing.preferredModel : null,
      status: 'ok',
      lastError: null,
      lastCheckedAt: now,
      createdAt: existing?.createdAt ?? now,
    }
    this.data.keys = existing ? this.data.keys.map((k) => (k === existing ? record : k)) : [...this.data.keys, record]
    this.data.removed = this.data.removed.filter((r) => !(r.provider === provider && r.key === key))
    this.save()
    this.onKeysChanged?.()
    return this.public()
  }

  async recheckKey(id: string): Promise<AiPublic> {
    const k = this.data.keys.find((x) => x.id === id)
    if (!k) return this.public()
    try {
      const { models, defaultModel } = await this.checkKey(k.provider, k.key)
      Object.assign(k, { models, defaultModel, preferredModel: k.preferredModel && models.includes(k.preferredModel) ? k.preferredModel : null, status: 'ok', lastError: null, lastCheckedAt: Date.now() })
    } catch (err) {
      Object.assign(k, { status: 'failing', lastError: err instanceof Error ? err.message : 'Check failed', lastCheckedAt: Date.now() })
    }
    this.save()
    return this.public()
  }

  removeKey(id: string): AiPublic {
    const gone = this.data.keys.find((k) => k.id === id)
    if (!gone) return this.public()
    this.data.keys = this.data.keys.filter((k) => k !== gone)
    // Remembered until the server has it, so the key does not come back from another computer.
    this.data.removed = [...this.data.removed, { provider: gone.provider, key: gone.key, at: Date.now() }].slice(-REMOVED_KEEP)
    this.save()
    this.onKeysChanged?.()
    return this.public()
  }

  // ---- key sync (keysync.ts) ----

  localKeys(): LocalKey[] {
    return this.data.keys.map((k) => ({ provider: k.provider, key: k.key, addedAt: k.createdAt }))
  }

  pendingRemovals(): LocalRemoval[] {
    return [...this.data.removed]
  }

  vaultSecret(): VaultSecret | null {
    return this.data.vault
  }

  setVaultSecret(v: VaultSecret | null) {
    this.data.vault = v
    this.save()
  }

  keySync(): AiKeySync {
    return this.sync
  }

  setKeySync(s: AiKeySync) {
    this.sync = s
    this.onChange(this.public())
  }

  /**
   * The server's merged list, applied here: keys from other computers arrive and are checked
   * on this one (their models and status are this computer's own), keys removed elsewhere go,
   * and the removals the server now has are forgotten.
   */
  applySync(add: LocalKey[], drop: LocalKey[], told: LocalRemoval[]) {
    if (add.length === 0 && drop.length === 0 && told.length === 0) return
    const same = (a: { provider: AiProvider; key: string }, b: { provider: AiProvider; key: string }) => a.provider === b.provider && a.key === b.key
    this.data.keys = this.data.keys.filter((k) => !drop.some((d) => same(d, k)))
    const arrived: KeyRecord[] = add
      .filter((a) => !this.data.keys.some((k) => same(a, k)))
      .map((a) => ({
        id: globalThis.crypto.randomUUID(),
        provider: a.provider,
        key: a.key,
        keyHint: keyHint(a.key),
        models: [],
        defaultModel: '',
        preferredModel: null,
        status: 'checking' as const,
        lastError: null,
        lastCheckedAt: 0,
        createdAt: a.addedAt,
      }))
    this.data.keys = [...this.data.keys, ...arrived]
    this.data.removed = this.data.removed.filter((r) => !told.some((t) => same(t, r) && t.at === r.at))
    this.save()
    void this.checkArrivals(arrived.map((k) => k.id))
  }

  /** One at a time, so a handful of arriving keys is a handful of tiny calls, not a burst. */
  private async checkArrivals(ids: string[]) {
    for (const id of ids) await this.recheckKey(id)
  }

  setPreferredModel(id: string, model: string | null): AiPublic {
    const k = this.data.keys.find((x) => x.id === id)
    if (k && (model === null || k.models.includes(model))) {
      k.preferredModel = model
      this.save()
    }
    return this.public()
  }

  setPreferredProvider(provider: AiProvider | null): AiPublic {
    this.data.preferredProvider = provider && AI_PROVIDERS.includes(provider) ? provider : null
    this.save()
    return this.public()
  }

  /**
   * Files one captured line. Null when there is no working key or the model answers nonsense;
   * throws when no model could be reached. The caller then files by prefix as before.
   */
  async fileEntry(text: string, ledgers: Ledger[], rules: string[] = [], opts: FileOptions = {}): Promise<Filing | null> {
    if (!this.canFile()) return null
    const codes = ledgers.map((l) => l.code).join(', ')
    const sess = sessionField(opts)
    const system = [
      'You are the clerk of Mayorly, a personal ledger system. The user typed one line into the capture tray.',
      `Decide which ledger it belongs to from the list, by each ledger\'s criterion. ${opts.newLedgers ? NEW_LEDGER_RULE : 'Never invent a ledger.'}`,
      'Always pick the best-fitting ledger, even when the fit is poor; say how sure you are with the confidence field instead of leaving it out.',
      'Entertainment is not a ledger: games, shows, streams, films, scrolling, anything with no productive value gets ledgerCode LEISURE. Exercise, study and work are not entertainment.',
      'The house rules are the user\'s own corrections and come before the criteria.',
      opts.newLedgers
        ? `Reply with JSON only, no prose: {"ledgerCode": one of ${codes}, LEISURE or NEW, "confidence": number from 0 to 1, "title": string, "estimateMin": number or null${sess}, "newLedger": {"name": string, "criterion": string} or null, "fallbackCode": one of ${codes} or null}. ledgerCode is never null.`
        : `Reply with JSON only, no prose: {"ledgerCode": one of ${codes}, LEISURE, "confidence": number from 0 to 1, "title": string, "estimateMin": number or null${sess}}. ledgerCode is never null.`,
      CONFIDENCE_RULE,
      'title: the entry as a short line in the user\'s own words, without the ledger name, tags such as #dance, or the time estimate.',
      'estimateMin: the minutes if the line states a duration (~20, 20 min, 1h), otherwise null.',
      opts.sessions ? SESSION_RULE : '',
    ].join(' ')
    const prompt = `${ledgerList(ledgers)}${houseRules(rules)}${precedentList(opts)}\nLine: ${text}`
    const { r, model } = await this.ask({ system, prompt, maxTokens: (opts.newLedgers ? 260 : 160) + (opts.sessions ? 20 : 0) }, FILE_TIMEOUT_MS, FILE_BUDGET_MS, true, (t) => parseFiling(t) !== null)
    {
      const parsed = parseFiling(r.text)
      if (!parsed) return null
      const sessionMin = sessionOf(parsed.sessionMin, opts)
      const title = parsed.title.trim() || text.trim()
      const quoted = `'${title.length > 40 ? title.slice(0, 39) + '…' : title}'`
      if (parsed.ledgerCode?.toUpperCase() === 'LEISURE') {
        return { title, ledgerId: null, estimateMin: parsed.estimateMin, log: `couch ${quoted}: entertainment (clerk, ${model})`, model, confidence: confidenceOf(parsed.confidence), leisure: true }
      }
      const proposal = opts.newLedgers && parsed.ledgerCode?.toUpperCase() === 'NEW' ? proposedLedger(parsed.newLedger, parsed.confidence) : null
      if (proposal) {
        const fallback = (parsed.fallbackCode ? ledgers.find((l) => l.code.toLowerCase() === parsed.fallbackCode!.toLowerCase()) : null) ?? bestGuess(text, ledgers)
        const est = parsed.estimateMin ? ` est ${parsed.estimateMin}m` : ''
        return {
          title,
          ledgerId: fallback?.id ?? null,
          estimateMin: parsed.estimateMin,
          log: `${fallback ? `filed ${quoted} -> ${fallback.code}` : `tray ${quoted}`} (clerk, ${model}, unsure; proposes ledger ${proposal.name})${est}`,
          model,
          confidence: 'unsure',
          newLedger: proposal,
          sessionMin,
        }
      }
      const named = parsed.ledgerCode ? ledgers.find((l) => l.code.toLowerCase() === parsed.ledgerCode!.toLowerCase()) ?? null : null
      const ledger = named ?? bestGuess(text, ledgers)
      const est = parsed.estimateMin ? ` est ${parsed.estimateMin}m` : ''
      const confidence = named ? confidenceOf(parsed.confidence) : 'unsure'
      return {
        title,
        ledgerId: ledger?.id ?? null,
        estimateMin: parsed.estimateMin,
        log: ledger ? `filed ${quoted} -> ${ledger.code} (clerk, ${model}${confidence === 'unsure' ? ', unsure' : ''})${est}${sessionMin ? ` sessions ${sessionMin}m` : ''}` : `tray ${quoted}: clerk found no ledger (${model})${est}`,
        model,
        confidence,
        sessionMin,
      }
    }
  }

  /**
   * Files several existing tray entries in one call. Titles are kept as they are;
   * only the ledger and a missing estimate come back. Entries the model leaves out
   * or answers nonsense for stay where they are.
   */
  async fileMany(entries: { id: string; title: string }[], ledgers: Ledger[], rules: string[] = [], opts: FileOptions = {}): Promise<Map<string, TrayFiling>> {
    const out = new Map<string, TrayFiling>()
    if (!this.pick() || entries.length === 0) return out
    const codes = ledgers.map((l) => l.code).join(', ')
    const sess = sessionField(opts)
    const system = [
      'You are the clerk of Mayorly, a personal ledger system. Here are entries waiting in the tray, each with a number.',
      `For each, decide which ledger it belongs to by each ledger\'s criterion. ${opts.newLedgers ? `${NEW_LEDGER_RULE} Entries that need the same new ledger give it the same name.` : 'Never invent a ledger.'}`,
      'Always pick the best-fitting ledger, even when the fit is poor; say how sure you are with the confidence field instead of leaving it out.',
      'Entertainment is not a ledger: games, shows, streams, films, scrolling, anything with no productive value gets ledgerCode LEISURE. Exercise, study and work are not entertainment.',
      'The house rules are the user\'s own corrections and come before the criteria.',
      opts.newLedgers
        ? `Reply with JSON only, no prose and no wrapper object: an array of {"n": number, "ledgerCode": one of ${codes}, LEISURE or NEW, "confidence": number from 0 to 1, "estimateMin": number or null${sess}, "newLedger": {"name": string, "criterion": string} or null, "fallbackCode": one of ${codes} or null}, one per entry. ledgerCode is never null.`
        : `Reply with JSON only, no prose and no wrapper object: an array of {"n": number, "ledgerCode": one of ${codes}, LEISURE, "confidence": number from 0 to 1, "estimateMin": number or null${sess}}, one per entry. ledgerCode is never null.`,
      CONFIDENCE_RULE,
      'estimateMin: the minutes if the entry states a duration, otherwise null.',
      opts.sessions ? SESSION_RULE : '',
    ].join(' ')
    const prompt = `${ledgerList(ledgers)}${houseRules(rules)}${precedentList(opts)}\nEntries:\n${entries.map((e, i) => `- ${i + 1}: ${e.title}`).join('\n')}`
    // An answer with no rows in it (an empty one, prose) hands over to the next model, as a single line's does.
    const { r, model } = await this.ask({ system, prompt, maxTokens: 200 + ((opts.newLedgers ? 80 : 40) + (opts.sessions ? 12 : 0)) * entries.length }, FILE_TIMEOUT_MS * 2, FILE_BUDGET_MS * 2, false, (t) => parseRows(t) !== null)
    {
      if (process.env.MAYORLY_DEBUG) console.error('[clerk] sweep answer:', r.text.slice(0, 600))
      const rows = parseRows(r.text)
      if (!rows) {
        console.error('[clerk] the sweep answer had no usable JSON:', r.text.slice(0, 200))
        return out
      }
      for (const row of rows) {
        const n = typeof row.n === 'number' ? row.n : typeof row.n === 'string' ? Number(row.n) : NaN
        const entry = entries[n - 1]
        if (!entry) continue
        const code = typeof row.ledgerCode === 'string' ? row.ledgerCode : null
        if (code?.toUpperCase() === 'LEISURE') {
          out.set(entry.id, { ledgerId: null, estimateMin: null, log: `couch '${entry.title.length > 40 ? entry.title.slice(0, 39) + '…' : entry.title}': entertainment (clerk, ${model}, from the tray)`, model, confidence: 'sure', leisure: true })
          continue
        }
        const proposal = opts.newLedgers && code?.toUpperCase() === 'NEW' ? proposedLedger(row.newLedger, row.confidence) : null
        if (proposal) {
          const fb = typeof row.fallbackCode === 'string' ? row.fallbackCode.toLowerCase() : ''
          const fallback = ledgers.find((l) => l.code.toLowerCase() === fb) ?? bestGuess(entry.title, ledgers)
          const quoted = `'${entry.title.length > 40 ? entry.title.slice(0, 39) + '…' : entry.title}'`
          out.set(entry.id, { ledgerId: fallback?.id ?? null, estimateMin: null, log: `${fallback ? `filed ${quoted} -> ${fallback.code}` : `tray ${quoted}`} (clerk, ${model}, from the tray, unsure; proposes ledger ${proposal.name})`, model, confidence: 'unsure', newLedger: proposal, sessionMin: sessionOf(row.sessionMin, opts) })
          continue
        }
        const named = code ? ledgers.find((l) => l.code.toLowerCase() === code.toLowerCase()) ?? null : null
        const ledger = named ?? bestGuess(entry.title, ledgers)
        if (!ledger) continue
        const est = typeof row.estimateMin === 'number' && row.estimateMin > 0 ? Math.round(row.estimateMin) : null
        const confidence = named ? confidenceOf(row.confidence) : 'unsure'
        const quoted = `'${entry.title.length > 40 ? entry.title.slice(0, 39) + '…' : entry.title}'`
        out.set(entry.id, { ledgerId: ledger.id, estimateMin: est, log: `filed ${quoted} -> ${ledger.code} (clerk, ${model}, from the tray${confidence === 'unsure' ? ', unsure' : ''})${est ? ` est ${est}m` : ''}`, model, confidence, sessionMin: sessionOf(row.sessionMin, opts) })
      }
      return out
    }
  }

  /**
   * One short, natural question about an entry the user just corrected or confirmed,
   * so the answer can sharpen the house rule. Null when no key works or the model is slow.
   */
  async askAbout(title: string, to: string, from: string | null, reason: 'moved' | 'confirmed'): Promise<string | null> {
    const k = this.pick()
    if (!k) return null
    const model = k.preferredModel ?? k.defaultModel
    const system = 'You are the clerk of Mayorly, a personal ledger system, and you file the user\'s entries. You were just corrected or confirmed. Ask the user one short, natural question, at most twelve words, about what the entry means or why it belongs there, so you file better next time. Plain words, no preamble, no quotation marks, just the question.'
    const prompt = reason === 'moved'
      ? `You filed "${title}" under ${from ?? 'the tray'}; the user moved it to ${to}.`
      : `You filed "${title}" under ${to} but were not sure; the user said it is right.`
    try {
      const r = await Promise.race([
        generate(k.provider, k.key, model, { system, prompt, maxTokens: 60 }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new ProviderError('other', 0, 'slow')), 6_000)),
      ])
      this.record({ at: Date.now(), provider: k.provider, model, feature: 'file', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: costMicroUsd(k.provider, model, r.inputTokens, r.outputTokens) })
      const q = r.text.trim().split('\n')[0].replace(/^["'\s]+|["'\s]+$/g, '')
      return q && q.length <= 140 ? q : null
    } catch {
      return null
    }
  }

  /** A calendar request in words: the raw answer and the model that gave it. Null without a key, on a slow call, or when the model said nothing. */
  /** An instruction typed into Alt+N, read into the clerk's own JSON (`shared/instruct.ts`), through every working key. Null without one. */
  async instruct(system: string, prompt: string): Promise<{ text: string; model: string } | null> {
    if (!this.canFile()) return null
    const { r, model } = await this.ask({ system, prompt, maxTokens: 700 }, FILE_TIMEOUT_MS * 2, FILE_BUDGET_MS * 2, true)
    return { text: r.text, model }
  }

  async arrange(request: string, context: string, rules: string[]): Promise<{ text: string; model: string } | null> {
    const k = this.pick()
    if (!k) return null
    const model = k.preferredModel ?? k.defaultModel
    const system = `${ARRANGE_SYSTEM}${houseRules(rules)}`
    const prompt = `${context}\n\nRequest: ${request.trim().slice(0, 500)}`
    try {
      const r = await Promise.race([
        generate(k.provider, k.key, model, { system, prompt, maxTokens: 600 }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new ProviderError('other', 0, 'The clerk took too long')), 15_000)),
      ])
      this.record({ at: Date.now(), provider: k.provider, model, feature: 'file', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: costMicroUsd(k.provider, model, r.inputTokens, r.outputTokens) })
      return r.text.trim() ? { text: r.text, model } : null
    } catch (err) {
      console.error('[clerk] could not arrange:', err instanceof Error ? err.message : err)
      return null
    }
  }

  /**
   * A glyph for a ledger: the clerk picks one name from the catalogue, the way a person would
   * choose an icon, never drawing one. Names other ledgers wear are off the table. Null when
   * there is no key, the call is slow, or the answer is not in the list.
   */
  /**
   * Ledgers the clerk started that cover the same ground as another and would be better folded
   * into it. Only codes in `movable` may be folded away. Throws when no model could be reached.
   */
  async consolidate(ledgers: Ledger[], movable: Set<string>, samples: Map<string, string[]>): Promise<{ from: string; into: string; confidence: number; reason: string }[]> {
    if (!this.pick() || movable.size === 0 || ledgers.length < 2) return []
    const system = [
      'You keep the shelf of Mayorly, a personal ledger system, tidy. Some ledgers were started by the clerk and are marked clerk-made.',
      'Find clerk-made ledgers that cover the same ground as another ledger, or that belong inside one, so their entries would be better kept there. Ledgers that are only related stay apart.',
      'Reply with JSON only: an array of {"from": the clerk-made ledger\'s code, "into": the code to fold it into, "confidence": number from 0 to 1, "reason": a few words}. An empty array when nothing should be folded.',
      'confidence: how sure you are the fold is right. A fold you would argue for is 0.7 or more.',
    ].join(' ')
    const lines = ledgers.map((l) => {
      const seen = (samples.get(l.id) ?? []).slice(0, 5).map((t) => `"${t}"`).join(', ')
      return `- ${l.code}${movable.has(l.id) ? ' (clerk-made)' : ''}: ${l.name}. ${l.criterion || '(no criterion)'}${seen ? ` Holds: ${seen}.` : ''}`
    })
    const { r } = await this.ask({ system, prompt: `Ledgers:\n${lines.join('\n')}`, maxTokens: 300 }, FILE_TIMEOUT_MS * 2, FILE_BUDGET_MS * 2)
    const rows = parseRows(r.text) as { from?: unknown; into?: unknown; confidence?: unknown; reason?: unknown }[] | null
    if (!rows) return []
    const byCode = (c: unknown) => (typeof c === 'string' ? ledgers.find((l) => l.code.toLowerCase() === c.toLowerCase()) : undefined)
    const out: { from: string; into: string; confidence: number; reason: string }[] = []
    for (const row of rows) {
      const from = byCode(row.from)
      const into = byCode(row.into)
      const confidence = confidenceValue(row.confidence)
      if (!from || !into || from.id === into.id || !movable.has(from.id) || confidence === null) continue
      out.push({ from: from.id, into: into.id, confidence, reason: typeof row.reason === 'string' ? row.reason.slice(0, 80) : '' })
    }
    return out
  }

  /** The level tuned by trial for the model this machine would file with, or null before it has been tried. */
  tuned(): { model: string; threshold: number; correct: number; total: number; at: number } | null {
    const k = this.pick()
    const t = k ? this.data.tuning[tuneKey(k)] : undefined
    return t && (t.v ?? 1) >= TUNING_VERSION ? t : null
  }

  /**
   * Tries again every failing key whose rest is over (`retryAt`). `now` cuts a rate limit's ten
   * minutes short (a fresh launch, or the trial waiting out a limit), never a day's rest. A key still
   * refused rests again from now. Resolves to how many keys came back.
   */
  async heal(now = false): Promise<number> {
    const t = Date.now()
    const due = this.data.keys.filter((k) => k.status === 'failing' && (t >= retryAt(k) || (now && BRIEF.test(k.lastError ?? ''))))
    if (due.length === 0) return 0
    const day = new Set(due.filter((k) => !BRIEF.test(k.lastError ?? '')))
    for (const k of due) await this.recheckKey(k.id)
    let back = 0
    for (const k of due) {
      const name = `${PROVIDER_LABEL[k.provider]} key …${k.keyHint}`
      if (k.status === 'ok') {
        back++
        console.warn(`[clerk] ${name} rested and is working again`)
      } else if (day.has(k)) {
        console.warn(`[clerk] ${name} rested a day and is still refused, trying again ${new Date(retryAt(k)).toISOString()}: ${k.lastError}`)
      }
    }
    this.onChange(this.public())
    return back
  }

  /** Tries the model once, in the background, if it has not been tried. */
  ensureTuned(): void {
    if (this.tuningNow || !this.enabled() || this.tuned()) return
    void this.calibrate().catch((err) => console.warn('[clerk] could not tune:', err instanceof Error ? err.message : String(err)))
  }

  /**
   * Trial and error: files the trial lines against the sample ledgers with new ledgers allowed,
   * then keeps the level that does best (tuning.ts). One line at a time (`pace`); a line nothing answered
   * for is left out, and too few answers keep whatever level there was.
   */
  async calibrate(): Promise<AiPublic> {
    if (this.tuningNow) {
      await this.tuningNow
      return this.public()
    }
    const k = this.pick()
    if (!k) return this.public()
    const model = k.preferredModel ?? k.defaultModel
    this.tuningDone = 0
    this.tuningNow = (async () => {
      this.onChange(this.public())
      const trials: Trial[] = []
      // Undefined: the call was refused (busy, rate, quota); null: the model answered nonsense.
      const once = async (t: (typeof TRIALS)[number]): Promise<Trial | null | undefined> => {
        try {
          const f = await this.fileEntry(t.line, TRIAL_LEDGERS, [], { newLedgers: true })
          return f ? { line: t.line, wantsNew: t.wantsNew, proposed: !!f.newLedger, confidence: f.newLedger?.confidence ?? 0 } : null
        } catch {
          return undefined
        }
      }
      for (const t of TRIALS) {
        const started = Date.now()
        let r = this.pick() ? await once(t) : undefined
        if (r === undefined) {
          await sleep(this.pace.retryMs)
          await this.heal(true)
          if (this.pick()) r = await once(t)
        }
        if (r) trials.push(r)
        this.tuningDone++
        this.onChange(this.public())
        if (!this.pick()) break
        await sleep(Math.max(0, this.pace.gapMs - (Date.now() - started)))
      }
      if (trials.length < TRIALS.length / 2) {
        this.onTuned?.([`tuning ${model}: only ${trials.length} of ${TRIALS.length} trial lines answered, level unchanged`])
        return
      }
      const best = chooseThreshold(trials)
      this.data.tuning = { ...this.data.tuning, [tuneKey(k)]: { model, ...best, at: Date.now(), v: TUNING_VERSION } }
      this.save()
      this.onTuned?.([`tuned ${model}: starts a ledger at ${Math.round(best.threshold * 100)}% sure, ${best.correct} of ${best.total} trial lines right`, ...describeTrials(trials, best.threshold)])
    })()
    try {
      await this.tuningNow
    } finally {
      this.tuningNow = null
      this.onChange(this.public())
    }
    return this.public()
  }

  async pickGlyph(name: string, criterion: string, options: string[], taken: string[]): Promise<string | null> {
    const k = this.pick()
    if (!k || options.length === 0) return null
    const model = k.preferredModel ?? k.defaultModel
    const free = options.filter((o) => !taken.includes(o))
    const system = 'You choose one icon for a ledger in a personal ledger system. The icons are minimalist line icons named in the list. Pick the one that depicts what this ledger is about most specifically, not the most generic match. Reply with the icon name only, exactly as written in the list, nothing else.'
    const prompt = `Ledger: ${name}\nWhat belongs in it: ${criterion || '(not written)'}\nIcons: ${free.join(', ')}`
    try {
      const r = await Promise.race([
        generate(k.provider, k.key, model, { system, prompt, maxTokens: 20 }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new ProviderError('other', 0, 'slow')), 8_000)),
      ])
      this.record({ at: Date.now(), provider: k.provider, model, feature: 'file', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: costMicroUsd(k.provider, model, r.inputTokens, r.outputTokens) })
      const said = r.text.trim().toLowerCase().replace(/[^a-z0-9-]+/g, ' ').trim().split(/\s+/)
      return said.find((w) => free.includes(w)) ?? null
    } catch {
      return null
    }
  }

  // ---- internals ----

  /**
   * One prompt for the filing calls, through every way this machine has of answering it: the
   * key's own model, then its next cheapest, then each other working key. A model that is busy
   * or slow (Gemini's "high demand", a 5xx, a rate limit) hands over to the next; a key the
   * provider refuses is marked failing and skipped. Throws the last error when nothing answered
   * within the budget, so the caller knows the clerk was unreachable rather than undecided.
   */
  private async ask(input: { system: string; prompt: string; maxTokens: number }, timeoutMs: number, budgetMs: number, free = false, readable: (text: string) => boolean = () => true): Promise<{ r: GenerateResult; model: string }> {
    const ok = this.data.keys.filter((k) => k.status === 'ok')
    // No key of the person's own: a line they just typed may spend one of the free uses.
    if (ok.length === 0 && free && this.freeReady()) return this.askFree(input, timeoutMs, readable)
    const first = this.pick()
    const keys = first ? [first, ...ok.filter((k) => k !== first)] : ok
    const tries: { k: KeyRecord; model: string }[] = []
    for (const k of keys) {
      const own = k.preferredModel ?? k.defaultModel
      tries.push({ k, model: own })
      if (k === first) {
        const next = k.models.find((m) => m !== own)
        if (next) tries.push({ k, model: next })
      }
    }
    const started = Date.now()
    let last: unknown = new ProviderError('other', 0, 'No working AI key')
    const refused = new Set<KeyRecord>()
    for (const { k, model } of tries.slice(0, MAX_FILE_TRIES)) {
      if (refused.has(k)) continue
      if (Date.now() - started > budgetMs) break
      try {
        const r = await Promise.race([
          generate(k.provider, k.key, model, input),
          new Promise<never>((_, reject) => setTimeout(() => reject(new ProviderError('other', 0, 'The clerk took too long')), timeoutMs)),
        ])
        this.record({ at: Date.now(), provider: k.provider, model, feature: 'file', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: costMicroUsd(k.provider, model, r.inputTokens, r.outputTokens) })
        // An answer that is not the JSON asked for is a miss like a busy model: the next one tries.
        if (!readable(r.text)) throw new ProviderError('other', 200, `${model} answered something that is not a filing: ${r.text.slice(0, 80)}`)
        return { r, model }
      } catch (err) {
        last = err
        console.error('[clerk]', `${k.provider} ${model}:`, err instanceof Error ? err.message : err)
        if (err instanceof ProviderError && (err.kind === 'auth' || err.kind === 'quota')) {
          Object.assign(k, { status: 'failing', lastError: err.message, lastCheckedAt: Date.now() })
          this.save()
          refused.add(k)
        }
      }
    }
    // Every key of the person's own failed on a line they just typed: a free use answers instead,
    // so a key out of credit or a model that answered nothing does not leave the line in the tray.
    if (free && this.freeReady()) {
      try {
        const answer = await this.askFree(input, timeoutMs, readable)
        console.error('[clerk] own keys failed, filed on a free use')
        return answer
      } catch (err) {
        console.error('[clerk] the free use failed too:', err instanceof Error ? err.message : err)
      }
    }
    throw last
  }

  private pick(): KeyRecord | null {
    // With several keys for one provider, the first that still works; one that fails is marked
    // failing, so the next call moves on to the next.
    const ok = this.data.keys.filter((k) => k.status === 'ok')
    return ok.find((k) => k.provider === this.data.preferredProvider) ?? ok[0] ?? null
  }

  private async checkKey(provider: AiProvider, key: string) {
    let listed: string[]
    try {
      listed = await listModels(provider, key)
    } catch (err) {
      if (err instanceof ProviderError && err.kind === 'auth') throw new KeyCheckError('auth', `The provider rejected this key: ${err.message}`)
      throw new KeyCheckError('unreachable', err instanceof Error ? err.message : 'Could not reach the provider')
    }
    const models = rankModels(provider, listed)
    if (models.length === 0) throw new KeyCheckError('no_models', 'This key cannot use any text model.')
    let last: ProviderError | null = null
    for (const model of models.slice(0, MAX_PROBES)) {
      try {
        const r = await generate(provider, key, model, { system: 'Reply with one word.', prompt: 'ok', maxTokens: 8 })
        if (!r.text.trim()) throw new ProviderError('model', 200, `${model} returned no answer.`)
        this.record({ at: Date.now(), provider, model, feature: 'validate', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: costMicroUsd(provider, model, r.inputTokens, r.outputTokens) })
        return { models, defaultModel: model }
      } catch (err) {
        if (!(err instanceof ProviderError)) throw err
        last = err
        if (err.kind === 'auth') throw new KeyCheckError('auth', `The provider rejected this key: ${err.message}`)
        if (err.kind === 'quota') throw new KeyCheckError('quota', `The key is valid but the account cannot run models: ${err.message}`)
      }
    }
    throw new KeyCheckError('no_models', `None of the cheapest models answered${last ? `: ${last.message}` : '.'}`)
  }

  private record(u: UsageEvent) {
    this.data.usage = [...this.data.usage.slice(-(USAGE_KEEP - 1)), u]
    this.save()
  }

  private load() {
    try {
      const opened = this.store.load()
      if (!opened) return
      const d = JSON.parse(opened.text) as Partial<Saved>
      this.data = {
        keys: Array.isArray(d.keys) ? d.keys : [],
        preferredProvider: d.preferredProvider ?? null,
        usage: Array.isArray(d.usage) ? d.usage : [],
        vault: d.vault && typeof d.vault === 'object' ? d.vault : null,
        removed: Array.isArray(d.removed) ? d.removed : [],
        tuning: d.tuning && typeof d.tuning === 'object' ? d.tuning : {},
      }
      // Sealed by the keychain before: move it to the local seal so it never asks again.
      if (opened.reseal) this.store.save(JSON.stringify(this.data))
    } catch (err) {
      console.error('[clerk] could not read the AI keys:', err)
    }
  }

  private save() {
    try {
      const text = JSON.stringify(this.data)
      if (!this.store.available()) {
        // Keys in the clear on disk would break the promise in Settings; they live for this run only.
        console.warn('[ai] nothing to seal with; keys are kept for this run only')
        return
      }
      this.store.save(text)
    } catch (err) {
      console.error('[clerk] could not save the AI keys:', err)
    }
    this.onChange(this.public())
  }
}

/**
 * When the model will not choose, the ledger whose name or criterion shares the most
 * words with the line, or the first ledger. Always reported as unsure: the point is
 * that nothing is left in the tray and the doubt is visible.
 */
function bestGuess(text: string, ledgers: Ledger[]): Ledger | null {
  if (ledgers.length === 0) return null
  const words = new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))
  let best = ledgers[0]
  let score = -1
  for (const l of ledgers) {
    const bag = `${l.name} ${l.criterion}`.toLowerCase().split(/[^a-z0-9]+/)
    const n = bag.filter((w) => w.length > 2 && words.has(w)).length
    if (n > score) {
      score = n
      best = l
    }
  }
  return best
}

const ledgerList = (ledgers: Ledger[]) => `Ledgers:\n${ledgers.map((l) => `- ${l.code}: ${l.name}. ${l.criterion}`).join('\n')}\n`
const houseRules = (rules: string[]) => (rules.length ? `\nHouse rules:\n${rules.map((r) => `- ${r}`).join('\n')}\n` : '')
const precedentList = (o: FileOptions) => (o.precedents?.length ? `\nEarlier lines filed by the user that start the same way; file alike unless a house rule says otherwise:\n${o.precedents.map((p) => `- ${p}`).join('\n')}\n` : '')

/** The array of rows, whether it came bare, wrapped in an object, or fenced in markdown. */
function parseRows(text: string): { n?: unknown; ledgerCode?: unknown; estimateMin?: unknown; confidence?: unknown; newLedger?: unknown; fallbackCode?: unknown; sessionMin?: unknown }[] | null {
  const body = text.replace(/```(?:json)?/gi, '').trim()
  const start = body.search(/[[{]/)
  if (start < 0) return null
  try {
    const j = JSON.parse(body.slice(start, Math.max(body.lastIndexOf(']'), body.lastIndexOf('}')) + 1)) as unknown
    if (Array.isArray(j)) return j as { n?: unknown }[]
    if (j && typeof j === 'object') {
      const inner = Object.values(j as Record<string, unknown>).find((v) => Array.isArray(v))
      if (inner) return inner as { n?: unknown }[]
    }
  } catch {
    /* fall through */
  }
  return null
}

/**
 * The clerk says how sure it is, 0 to 1. A question mark is for a line it is nearly guessing
 * at, not for every loose fit: below this it shows, above it the filing stands.
 */
const UNSURE_BELOW = 0.2
const CONFIDENCE_RULE =
  'confidence: how sure you are of the ledger. A line that plainly belongs somewhere is 0.7 or more, even when the fit is loose. Below 0.2 only when it could belong to any ledger and you are guessing.'

/** A number from the model, or the old "sure"/"unsure" words from one that ignored the format. */
function confidenceOf(v: unknown): 'sure' | 'unsure' {
  const t = typeof v === 'number' ? v : String(v ?? '').trim().toLowerCase()
  if (t === 'unsure') return 'unsure'
  const n = typeof t === 'number' ? t : t === '' ? NaN : Number(t)
  return Number.isFinite(n) && n < UNSURE_BELOW ? 'unsure' : 'sure'
}

const tuneKey = (k: { provider: string; preferredModel?: string | null; defaultModel: string }) => `${k.provider}:${k.preferredModel ?? k.defaultModel}`

/** The model's confidence as a number from 0 to 1, or null when it gave none. */
function confidenceValue(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n)) return null
  return Math.min(1, Math.max(0, n > 1 ? n / 100 : n))
}

/** A ledger the model proposed, tidied: a short name and a criterion, or null when it gave neither. */
function proposedLedger(raw: unknown, confidence: unknown): { name: string; criterion: string; confidence: number } | null {
  const j = raw && typeof raw === 'object' ? (raw as { name?: unknown; criterion?: unknown }) : null
  const name = typeof j?.name === 'string' ? j.name.replace(/["'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24) : ''
  if (!name) return null
  const criterion = typeof j?.criterion === 'string' ? j.criterion.trim().slice(0, 200) : ''
  return { name: name.charAt(0).toUpperCase() + name.slice(1), criterion, confidence: confidenceValue(confidence) ?? 0 }
}

function parseFiling(text: string): { ledgerCode: string | null; title: string; estimateMin: number | null; confidence: unknown; newLedger?: unknown; fallbackCode?: string; sessionMin?: unknown } | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const j = JSON.parse(m[0]) as { ledgerCode?: unknown; title?: unknown; estimateMin?: unknown; confidence?: unknown; newLedger?: unknown; fallbackCode?: unknown; sessionMin?: unknown }
    if (typeof j.title !== 'string') return null
    const est = typeof j.estimateMin === 'number' && j.estimateMin > 0 ? Math.round(j.estimateMin) : null
    return { ledgerCode: typeof j.ledgerCode === 'string' ? j.ledgerCode : null, title: j.title, estimateMin: est, confidence: j.confidence, newLedger: j.newLedger, fallbackCode: typeof j.fallbackCode === 'string' ? j.fallbackCode : undefined, sessionMin: j.sessionMin }
  } catch {
    return null
  }
}
