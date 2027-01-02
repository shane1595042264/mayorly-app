import type { NewsSection } from './notes'
import type { AddOp } from './adding'
import type { ExportKind } from './export'
import type { FilesHere } from './files'
import type { ImportFile, PlanAction, RemindersRead } from './import'
import type { DatesView } from './datesread'
import type { Told } from './tell'
import type { UndoNote } from './undo'
import type { RingAnswer, RingsShow } from './ringer'
import type { GoogleAccount } from './gcal'
import type { PlanId } from './ai/plans'
import type { TeamView } from './team'
import type { UsageId, UsageView } from './usage'
import type { SyncStatus } from './sync-client'
import type { HelperId, HelperView } from './helpers'
import type { UpdateView } from './updateview'
import type { Action, AlarmKind, HudEvent, ImpactMoment, ImpactStyle, MayorlyState, VoiceSettings } from '../core/index'
import type { AgentApp } from './aiswitch'
import type { ChromeStatus } from './chromecopy'
import type { SystemSays } from './clock'
import type { CopyList, CopyLook } from './copies'
import type { AskView, AskWho } from './ask'
import type { EyeRing } from './eyes'
import type { InstructionPlan } from './instruct'
import type { KeyGuardStatus } from './keyguard'
import type { StreamStatus } from './streamdeath'
import type { SwitchRecord } from './switchlog'
import type { Conductors, Impact, Walls, Strike } from './impact'
import type { PanelWhere, Rect } from './pet'
import type { Premium } from './premium'

// The contract between a Mayorly client (the HUD) and whatever owns the state.
// In Electron that is the main process over IPC; in a plain browser it is an
// in-page engine. A future local sync API would implement the same shape.

/** field: the passive HUD, clicks fall through to your apps. The rest take focus. */
/** drawer: the quick drawer beside the pet, for what is on the desk. On a Mac it is the shell's own window (?drawer), never this one. */
/** switchLog: the recent switches of the desk under the pet, the same way (?switchlog on a Mac). */
export type UiMode = 'field' | 'plus' | 'deck' | 'capture' | 'find' | 'palette' | 'switcher' | 'drawer' | 'switchLog'

/** Hotkey-driven requests from the shell to the HUD. `close` returns to field mode (the window lost focus). */
/** Option+digit while the Plus menu is open: pick that number in the arm you are on; 0 is the couch. */
export type PickCommand = `pick-${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
/** arm-* and pick-*: Option+arrow or digit while the Plus menu is open, taken by the shell so they land even before the window has the keyboard. */
/** `run:` and an id out of shared/commands.ts: what only the page can do of it, for a shortcut of one's own. */
export type Command = `run:${string}` | 'plus' | 'aiKeys' | 'capture' | 'find' | 'palette' | 'switcher' | 'deck' | 'feedback' | 'schedule' | 'drawer' | 'switchLog' | 'immersive' | 'close' | 'move' | 'arm-up' | 'arm-down' | 'arm-left' | 'arm-right' | PickCommand

/** How the pet's caption reads: plain, the schedule's quiet breathing line, or a notice (a switch, a failure), which sits clear of the task's name, and one that must be read over an open panel too. */
export const CAPTION_STYLES = ['scheduled', 'notice', 'must', 'bar', 'eyes', 'away'] as const
/** `eyes`: it is time for an eye break that only tells; `away`: its 20 seconds, counted down. */
export type CaptionStyle = (typeof CAPTION_STYLES)[number]

/** A way the tomato runs or looks, by its place in WAYS (src/shared/pet.ts). */
export interface PetWay {
  run?: number
  look?: number | null
}

/** How the shell lays the HUD out. Compact: the window is only the pet and what it unfolds (macOS). */
export interface Layout {
  compact: boolean
  /** Which screen edge the pet is nearer, so the card unfolds toward the centre. */
  side: 'left' | 'right'
  /** The window is being dragged by its tomato; nothing unfolds until it settles. */
  dragging: boolean
  /**
   * Windows: the tomato's bottom centre in the overlay's own pixels, wherever it was left.
   * Null when the window is the pet (macOS) or nobody has said yet (the browser), where
   * the pet sits at its home corner.
   */
  pet?: { x: number; y: number } | null
  /** Immersive is up: the screen is the timer, and the pet hides until it closes. */
  immersive?: boolean
  /** The chore a rest asks for shows beside the pet, in this box of the window's own pixels. On a Mac it is a window of its own, and this stays away. */
  chore?: Rect & { where: PanelWhere } | null
}

export interface DisplayInfo {
  id: number
  label: string
  primary: boolean
  current: boolean
}

/** Hotkeys that could not be registered, and why when the shell knows. */
export interface HotkeyFailures {
  keys: string[]
  /** macOS 15.0 and 15.1 refused combos whose only modifiers were Option and Shift. */
  reason?: 'option-only'
}

/** The signed-in account, from the sync server. */
export interface Account {
  email: string
  name: string | null
  avatarUrl: string | null
}

export type { SyncStatus } from './sync-client'

/** Bring-your-own-key AI for the clerk. The key itself never crosses the bridge, only its last four. */
export type AiProvider = 'gemini' | 'openai' | 'anthropic' | 'xai'

export interface AiKeyPublic {
  id: string
  provider: AiProvider
  keyHint: string
  /** Text models this key can use, cheapest first. */
  models: string[]
  /** The cheapest model that answered the key check. */
  defaultModel: string
  preferredModel: string | null
  /** checking: arrived from another computer and not yet tried on this one. */
  status: 'ok' | 'failing' | 'checking'
  lastError: string | null
  lastCheckedAt: number
  /** A failing key rests, then is tried again on its own at this time: ten minutes after a rate limit, a day after anything else. */
  retryAt?: number | null
  createdAt: number
}

/** One line of the clerk's proposal for the calendar: what it would do, or why it was refused. */
export interface ArrangementLine {
  text: string
  ok: boolean
  reason?: string
}

/** The clerk's proposal after a request in words, previewed and held by the shell until applied or discarded. */
export interface Arrangement {
  id: string
  /** The clerk's own log line. */
  say: string
  /** What the clerk could not do, in words, or null. */
  ask: string | null
  lines: ArrangementLine[]
  /** Blocks that would move, and blocks that would turn late, if applied. */
  moved: number
  newLate: number
  /** Names it could not pin down: pick one per ref before applying. */
  asks: { ref: string; options: { id: string; title: string }[] }[]
}

/** The clerk's question after you corrected or confirmed a filing. Answering is optional. */
export interface ClerkQuestion {
  entryId: string
  ruleId: string | null
  title: string
  question: string
}

/** A screen effect the shell asks an effects window to play (macOS, and the other screens), or the overlay plays itself (Windows). */
export type Effect = CashInEffect | ImpactEffect | VoiceEffect

/**
 * Something happened on the desk and hits the screen (hud/Impact.tsx). Every screen it plays on gets
 * the same `at` and `reach`, with the tomato placed in its own pixels, so a tsunami leaving one screen
 * runs on into the next.
 */
export interface ImpactEffect {
  kind: 'impact'
  impact: Impact
  /** The tomato's centre in this window's CSS pixels, off it on another screen; null: the page's own tomato. */
  origin: { x: number; y: number } | null
  /** The farthest corner of every screen it plays on, from the tomato; null: this window's own corners. */
  reach: number | null
  /** A sweep's way and length across every screen; null: this window's own. */
  sweep: { dir: 1 | -1; reachX: number } | null
  /** Which of this window's edges a wave crashes into: not one shared with another screen it runs on into. Null: all four. */
  walls: Walls | null
  /** The tomato's screen in this window's pixels: a bolt laid out on it runs on over the others. Null: this window is it. */
  home?: { x: number; y: number; width: number; height: number } | null
  /** Lightning: how it comes down this time, the same on every screen, and what stands on this one for it to hit (shared/impact.ts). */
  strike?: Strike & Conductors
  /** When it started (epoch ms): a window that shows late joins it where it has got to. */
  at: number
  /** This window shows the words: the tomato's screen. */
  words: boolean
  /** This window plays the sound it brings: a style's own, or that of voice falling asleep and waking, which have no other cue. */
  sounds?: boolean
}

/** What voice shows big in the middle of the tomato's screen, or null: it is over. */
export interface VoiceEffect {
  kind: 'voice'
  board: VoiceBoard | null
}

/** Numbered choices waiting for "the second one", a question that wants a yes, one that is answered in any words, or an answer in a line (shared/voice.ts). */
export interface VoiceBoard {
  kind: 'choose' | 'confirm' | 'ask' | 'line'
  says: string
  options: { title: string; where: string; color: string }[]
  /** When it goes by itself, and how long it was given. */
  until: number
  ms: number
  /** It is asked out loud just now, and waits meanwhile: which of the options is being said, -1 for the question itself. */
  saying?: number
  /** Something was said to it, and an AI reads whether that is an answer: its time waits. */
  busy?: true
}

/** What the pet shows of voice: a small microphone with a slash while it does not hear, and why; a hop when it did what it heard. */
export interface VoiceLight {
  deaf: string | null
  heardAt: number
  /** An AI reads what was said, and it was most likely meant for Mayorly: the pet shows that it is at it. */
  thinking?: boolean
}

/** off, or why it does not listen: it cannot here, nobody was asked for the microphone yet, refused, its models are coming, it starts, it rests for a while, something failed. on: it listens. */
export type VoicePhase = 'off' | 'unable' | 'unasked' | 'refused' | 'fetching' | 'starting' | 'resting' | 'failed' | 'on'

/** How voice stands on this computer, for Settings. */
export interface VoiceStatus {
  phase: VoicePhase
  /** Why, in words. */
  why: string | null
  /** How much of the models is here, 0 to 1, while they come. */
  part: number
  /** Told to go to sleep: it waits for "wake up". */
  asleep: boolean
  /** It rests by itself, and waits for "wake up" as well: the app that plays something, empty once that has stopped. Null while it does not. */
  rests: string | null
  /** The microphone that is open, and all there are. */
  mic: string | null
  mics: string[]
  /** The voice it asks with, and whether it is one of the plain ones a computer comes with; null until that is known. */
  speaks: { name: string; plain: boolean } | null
  /** How many sayings it knows this person's voice from; 0: not at all. */
  knows: number
  /** Whether the models are on this disk, all or some of them. */
  models: 'all' | 'some' | 'none'
  /** What may read what is no command by the book, the first to be asked in front: each model and whose it is; a key of the person's, else a plan, else Mayorly's own AI; none where there is nobody, or while all keys are at their limit (`limited`). */
  readers: string[]
  limited: boolean
  /** Whether Mayorly may press keys on this computer, for a shortcut of their own words: false until macOS is told so, null where it cannot. */
  presses: boolean | null
  /** This computer does not say whether somebody is in a call, so nothing is read unless it may be in one, too. */
  blindToCalls: boolean
  /** Learning the voice: which phrase to say, what came instead, how loud it is. */
  teaching: { step: number; of: number; phrase: string; far: boolean; heard: string | null; loud: number } | null
  /** How the last lesson ended, until its page is left. */
  taught: string | null
  /** What it heard lately, the newest first: kept only while Settings asks for it, and never written down. */
  recent: { at: number; heard: string; did: string }[]
}

export interface CashInEffect {
  kind: 'cashin'
  /** Coins just paid out. */
  amount: number
  /** The balance after. */
  balance: number
  /** Where the coins start, in the effect window's CSS pixels: the tomato. */
  from: { x: number; y: number }
  /** Coins taken, not paid: they fly from the counter to the tomato and the balance counts down. */
  out?: boolean
  /** Sound cues are on: this window hears of no setting itself. */
  sound: boolean
}

export interface AppInfo {
  wayland?: boolean
  version: string
  platform: string
  arch: string
  dataDir: string
  packaged: boolean
  /** The commit this build came from, and when it was built. */
  commit: string
  builtAt: number
  /** This computer's id, to tell the active device from this one. */
  device: string
  /** The country this computer is set to, two letters; null where it does not say. */
  region?: string | null
}

/** One section as this device shows it. */
export interface BuildNotes {
  title: string
  lines: string[]
}

export interface BuildInfo {
  version: string
  /** Short commit hash, with a trailing + when the tree was dirty. */
  commit: string
  /** Epoch ms of the build; 0 when unstamped. */
  builtAt: number
  /** The newest sections for the devices this bundle runs on. */
  sections: NewsSection[]
}

/** What a black screen of an eye break shows: when it is over, how full the eye is as it begins (0 to 1), and whether this screen makes the sound that says so. */
export interface EyeShow {
  until: number
  from: number
  sound: boolean
  /** There is a way out of it: Skip on the screen, and Esc. */
  skip: boolean
}

export interface ClerkNotice {
  phase: 'working' | 'done'
  text: string
  /** When it was said, where a screen needs to know whether it is fresh. */
  at?: number
  /** How long it stays up, for one somebody may look up at late; five seconds otherwise. */
  stay?: number
  /** Immersive says it too, in its own line: the pet, which says the rest, is hidden there. */
  immersive?: boolean
  /** It says that something did not work, which the tomato shows too. */
  oops?: boolean
  /** With the bell a reminder has: somebody wrote it down to be told of it. */
  ring?: boolean
  /** What it tells of comes whatever is open: where no place is clear of a panel it goes over it, and is not left out. */
  must?: boolean
}

/**
 * Keys between this account's computers. off: signed out. none: no sync passphrase set yet.
 * locked: one is set, not typed on this computer. on: syncing. message: the last problem.
 */
export interface AiKeySync {
  phase: 'off' | 'checking' | 'none' | 'locked' | 'on'
  at: number | null
  message: string | null
}

export interface AiPublic {
  keys: AiKeyPublic[]
  preferredProvider: AiProvider | null
  providers: Record<AiProvider, string>
  /** What the last days came to: lines filed, things said that were read for voice, and what both cost. */
  usage: { days: number; calls: number; heard: number; /** Questions of the person's own ("ask AI"). */ asked: number; costMicroUsd: number }
  sync: AiKeySync
  /** The account is an admin's (server/src/admin.ts), who sees what Mayorly's own AI costs and who has it. */
  admin?: boolean
  /** Which AI reads the next line that is captured here, and by what: a plan of theirs, a key, or Mayorly's own with Premium (with no model said). Null when none does. */
  reads?: { model: string; by: string; kind: 'plan' | 'key' | 'house' } | null
  /** How Premium stands for this account (shared/premium.ts); null where nobody has said. */
  premium?: Premium | null
  /** What has an AI in it waits here: none of theirs is there to do it, and Premium would (shared/premium.ts). */
  locked?: boolean
  /** So does a question of their own, which more of their AIs answer. */
  askLocked?: boolean
  /** The level for starting a ledger, found by trial for the model this machine files with; null before it has been tried. */
  tuning?: { model: string; threshold: number; correct: number; total: number; at: number } | null
  /** The trial is running. */
  tuningNow?: boolean
  /** How many of the trial lines it has filed so far, while it runs. */
  tuningDone?: number
}

export interface ClaudeHookStatus {
  /** Claude Code's settings run Mayorly's hook on every prompt. Mayorly adds it itself while the AI prompt rule is on. */
  connected: boolean
  /** Why it is not and cannot be, in plain words. */
  error: string | null
  /** Claude Code has never run on this computer (no ~/.claude), so there is nothing to connect. */
  absent?: boolean
  /**
   * The Chrome extension on this computer, kept across launches, or null if never heard from: its
   * version ('' for one older than 1.10.0, which never says hello), when it last spoke, and whether it
   * is the Chrome Web Store's or one loaded by hand.
   */
  chrome?: ChromeStatus | null
  /** Codex's hook, for prompts typed to it in a terminal or in its chats in ChatGPT's app; null when neither has run on this computer. */
  codex?: CodexHookStatus | null
  /**
   * A Mac's app watcher, which sees a prompt in ChatGPT's, Claude's, Claude Duet's or Gemini's app, and
   * on ChatGPT's, Claude's or Gemini's page in a browser: whether macOS lets Mayorly read them (Accessibility),
   * and which of the apps and browsers are installed. null where there is none: not a Mac, or the rule off.
   */
  screen?: { trusted: boolean; installed: AgentApp[]; browsers: string[] } | null
}

export interface CodexHookStatus {
  /** Codex's hooks.json (or its config.toml) runs Mayorly's hook on every prompt. */
  connected: boolean
  /**
   * Codex runs it: its config.toml holds the trust given in ChatGPT (Review hooks, or Settings,
   * Hooks) or Codex's /hooks for the hook as it is now, or a prompt came through since either file
   * last changed. Until then Codex skips it.
   */
  trusted: boolean
  /** Turned off in ChatGPT or Codex (that hook, or every hook), so Codex skips it although trusted. */
  off: boolean
  /** When a prompt last came through it, or null if none has. */
  heardAt: number | null
  /** Why it is not and cannot be, in plain words. */
  error: string | null
}

/** `system`: mac, windows, linux or ios. Times as the server writes them. */
export interface SignedIn {
  devices: { id: string; name: string | null; system: string | null; since: string; seen: string; here: boolean }[]
  assistants: { id: string; name: string; since: string; seen: string; readOnly?: boolean }[]
}

export interface Bridge {
  kind: 'electron' | 'web'
  linux?: boolean
  alarms: {
    pick(): Promise<{ name: string; dataUrl: string } | null>
    save(kind: AlarmKind, name: string, dataUrl: string): Promise<void>
    read(id: string): Promise<string | null>
  }
  /** The pictures and files on tasks, as this device has them. */
  files: FilesHere
  getState(): Promise<MayorlyState>
  /** What the system was set to for a clock, a date and a week, which a page's Intl does not know; absent in a browser. */
  system?: { says(): Promise<SystemSays>; onSays(fn: (says: SystemSays) => void): () => void }
  /** Resolves when the main process has reduced it; rejects when it could not. */
  dispatch(action: Action): Promise<unknown>
  onState(fn: (state: MayorlyState) => void): () => void
  onEvents(fn: (events: HudEvent[]) => void): () => void
  onCommand(fn: (cmd: Command) => void): () => void
  /** What was selected in the app in use, as Capture opens on it (main/grab.ts): the line, and where it came from for the notes. */
  onGrabbed(fn: (taken: { line: string; notes: string }) => void): () => void
  /** An address somebody wrote into a task, opened outside Mayorly; one of Mayorly's own is followed here. */
  openLink(href: string): void
  /** Tell the shell which mode the HUD is in so it can make the window clickable and focused. */
  setMode(mode: UiMode): void
  /** Field mode only: the pointer is over an interactive HUD element. */
  setHit(hit: boolean): void
  /** Windows: the shell took the pointer over the pet, or let it go, on its own; the page's hit test carries on from there. */
  onHit(fn: (hit: boolean) => void): () => void
  /** A right click on the pet: the tray's menu at the pointer (Swap, Deck, Hold, Quit and the rest). */
  petMenu(): void
  /** macOS: the hover caption is its own click-through window beside the pet; null hides it. `scheduled`: the schedule's quiet line, under the tomato when there is room. */
  setCaption(text: string | null, style?: CaptionStyle): void
  /** The caption window's own page: the text to show, which side of the pet it sits on, and how. */
  onCaption(fn: (caption: { text: string; side: 'left' | 'right'; style?: CaptionStyle }) => void): () => void
  /** The shell's layout: asked for on mount, and pushed whenever the pet changes side or is dragged. */
  getLayout(): Promise<Layout>
  onLayout(fn: (layout: Layout) => void): () => void
  /** Which way the tomato is being carried, at each step of it (a Mac's window; elsewhere the page carries it itself), and where the pointer is while it moves near it, null once it has gone or lies still. */
  onPetWay(fn: (way: PetWay) => void): () => void
  /** Accounts: Google sign-in through the system browser, state synced to mayorly-api. */
  accountsAvailable(): Promise<boolean>
  getAccount(): Promise<Account | null>
  signIn(): Promise<Account>
  signOut(): Promise<void>
  /** Removes the account and its document from the server, then signs out here. */
  deleteAccount(): Promise<void>
  /** Every session of the account stops working, this one included. */
  signOutEverywhere(): Promise<void>
  /** The devices signed in to the account and the assistants connected to it; `endSession` signs one of them out. */
  signedIn(): Promise<SignedIn>
  /** The ledgers shared by a link (shared/share.ts): which are, and one shared, changed, given a new link or stopped. */
  share(ask: import('./share').ShareAsk): Promise<import('./share').ShareSaid>
  /** The tokens of the API (shared/api.ts): which there are, one made or ended, and the address one calls. */
  api(ask: import('./api').ApiAsk): Promise<import('./api').ApiSaid>
  endSession(id: string): Promise<void>
  /** A one-time code that signs a phone in to this account: eight characters, ten minutes. */
  linkPhone(): Promise<{ code: string; expiresAt: string }>
  /** The admin page (shared/admin.ts): who files without the free limit, and what Mayorly's own AI costs. Admins only; the server checks. */
  admin: {
    people(): Promise<import('./admin').AdminPeople>
    costs(): Promise<import('./admin').AdminCosts>
    /** What the key has cost so far, kept up to date by the shell for the bars under the tomato; null for whoever is no admin. */
    key: { get(): Promise<import('./admin').KeyCost | null>; onView(fn: (k: import('./admin').KeyCost | null) => void): () => void }
    add(email: string): Promise<void>
    remove(email: string): Promise<void>
  }
  /**
   * Feedback to the makers' board (shared/feedback.ts). Written down here first, which `saved` hears with its id, and then the ticket's key
   * when it comes within a moment; it goes on by itself (shared/outbox.ts). `replace`: one that was refused, sent again in other words.
   */
  sendFeedback(d: import('./feedback').FeedbackDraft, replace?: string, saved?: (id: string) => void): Promise<import('./feedback').FeedbackReply>
  /** The card has gone: the pet says what came of it. */
  feedbackLeft(id: string): void
  /** What is still on its way, or was refused and waits for somebody to change it. */
  pendingFeedback(): Promise<import('./outbox').PendingFeedback[]>
  discardFeedback(id: string): Promise<void>
  /** What this account sent, where it stands, and the rest of the board. Never throws. */
  feedbackHistory(): Promise<import('./feedback').FeedbackAnswer>
  /** A screenshot taken while the deck was open, as a data URL: the deck offers it as feedback. */
  onFeedbackShot(fn: (dataUrl: string) => void): () => void
  /** A line for the shell's log file: the renderer has no file of its own. */
  log(level: 'warn' | 'error', message: string): void
  /** A page fell over (shared/crash.ts): what became of its report. `send`: the person pressed Send a report. Not in a browser. */
  crashed?(report: import('./crash').CrashReport, send?: boolean): Promise<import('./crash').CrashWord>
  /** Version, platform and where the data lives. */
  getInfo(): Promise<AppInfo>
  /** Whether this Mayorly is the newest (updateview.ts), a look now, and the one that is here put in with a restart. Absent in a browser. */
  updates?: { get(): Promise<UpdateView>; onView(fn: (v: UpdateView) => void): () => void; check(): Promise<UpdateView>; install(): void }
  /** The helper programs and how each stands (helpers.ts), told as one is given up or runs again; `again` starts one of those. Absent in a browser. */
  helpers?: { get(): Promise<HelperView[]>; onView(fn: (all: HelperView[]) => void): () => void; again(id: HelperId): void }
  /** This build: version, commit, build time and its notes. */
  getBuild(): Promise<BuildInfo>
  /** Unread lines for this computer, newest section first. */
  whatsNew(): Promise<BuildNotes[]>
  /** True once the notes may come up by themselves, which on a computer is as somebody's hands rest; false where they were seen by then. */
  newsTime(): Promise<boolean>
  /** The card was closed. Remember its lines here. */
  seenBuild(): void
  /** Writes the whole state as JSON where the user says; the path, or null when cancelled. */
  exportState(): Promise<string | null>
  /** A page of its own (shared/printpage.ts) to the system's print dialog. Absent in a browser, which prints a frame. */
  print?(html: string): Promise<void>
  /** Sign-in and discovery are separate from reading local data, which needs an explicit choice. */
  moveIn: import('./import/claim').Connection & {
    found(): Promise<{ platform: string; ids: string[] }>
    local(id: string, here: import('./import').Here): Promise<import('./import').Read>
    /** Keep the deck in front for files and local reads, but yield to browser sign-in. */
    hold(on: boolean): void
  }
  /** The files picked, opened together, or null if the picker was cancelled. */
  pickImport(): Promise<ImportFile[] | null>
  /** What an import comes to, carried out in one go after a copy to backups. */
  runImport(actions: PlanAction[]): Promise<void>
  /** Mayorly's own data out of such a file: put together with what is here, where what is here now wins, or in the place of it. */
  importOwn(state: unknown, how: 'merge' | 'replace'): Promise<{ ok: boolean; message: string }>
  /** The copies kept on this computer and in the account: which there are, what is in one, and one put back in the place of what is here. Absent in a browser. */
  copies?: { list(): Promise<CopyList>; look(id: string): Promise<CopyLook>; putBack(id: string): Promise<{ tasks: number; was: string | null }> }
  /** The tasks or the time log, written where the user says; the path, or null when cancelled. Throws when it cannot be written. */
  exportAs(kind: ExportKind): Promise<string | null>
  onAccount(fn: (account: Account | null) => void): () => void
  onSync(fn: (status: SyncStatus) => void): () => void
  /** The AI clerk's keys and settings. Every call returns the whole public state. */
  ai: {
    get(): Promise<AiPublic>
    addKey(key: string): Promise<AiPublic>
    removeKey(id: string): Promise<AiPublic>
    recheckKey(id: string): Promise<AiPublic>
    setPreferredModel(id: string, model: string | null): Promise<AiPublic>
    setPreferredProvider(provider: AiProvider | null): Promise<AiPublic>
    /** Choose the sync passphrase, on the first computer. */
    syncSetup(passphrase: string): Promise<AiPublic>
    /** Type the sync passphrase on another computer. */
    syncUnlock(passphrase: string): Promise<AiPublic>
    /** Forget the synced keys on the server; every computer keeps its own. */
    syncReset(): Promise<AiPublic>
    /** Send everything in the tray to the clerk now. */
    sweepTray(): Promise<void>
    /** Run the trial again: the clerk files the test lines and keeps the level that does best. */
    calibrate(): Promise<AiPublic>
    /** Premium (shared/premium.ts): buy and manage open Stripe's page in the browser, try begins the trial, look asks the server how it stands. What went wrong, in words, or null. */
    premium(act: 'buy' | 'manage' | 'try' | 'look'): Promise<string | null>
    /** An instruction from Alt+N, read into steps; the ones allowed are already done. */
    instruct(text: string): Promise<InstructionPlan>
    /** The clerk picks a glyph name for a ledger from the catalogue, skipping names other ledgers wear. Null without an answer. */
    pickGlyph(name: string, criterion: string, options: string[], taken: string[]): Promise<string | null>
    /** A request in words about the calendar. The proposal is held by the shell; null when the clerk could not read it. */
    arrange(request: string): Promise<Arrangement | null>
    /** Apply a held proposal, with a pick per unresolved name. False when it expired or a pick is missing. */
    applyArrangement(id: string, picks: Record<string, string>): Promise<boolean>
    discardArrangement(id: string): void
  }
  onAi(fn: (ai: AiPublic) => void): () => void
  /** Outside calendars read as busy time. The address stays on this machine; the events enter the account. */
  calendar: {
    addSource(url: string, label: string, titles: boolean): Promise<{ ok: boolean; message: string }>
    removeSource(id: string): Promise<void>
    refreshSources(): Promise<void>
    /** The Google accounts signed in to on this computer, with their calendars (shared/gcal.ts). */
    google(): Promise<GoogleAccount[]>
    onGoogle(fn: (accounts: GoogleAccount[]) => void): () => void
    /** Google's sign-in in the browser; its calendars are read as it is through. */
    connectGoogle(): Promise<{ ok: boolean; message: string }>
    pickGoogle(account: string, cal: string, on: boolean): Promise<void>
    dropGoogle(account: string): Promise<void>
    /** The plan in a calendar of its own there (shared/gcalout.ts). on: asks Google in the browser; keep and delete: off, and what becomes of that calendar; retry: now, not when it would be tried again. */
    planGoogle(account: string, how: 'on' | 'keep' | 'delete' | 'retry'): Promise<{ ok: boolean; message: string }>
    /** The plan's own feed address on the server, for Google to subscribe to. get: the address or null; create: made if missing; rotate: a fresh one; drop: none. Needs an account. */
    feed(op: 'get' | 'create' | 'rotate' | 'drop'): Promise<string | null>
  }
  /** The account's own address that adds a task (shared/adding.ts), or null for none. Needs an account. */
  addAddress(op: AddOp): Promise<string | null>
  /** Anything out of the list of everything (shared/commands.ts), by its id; `value`: what a setting should be. The pet says what came of it. */
  run(id: string, value?: unknown): void
  /** Asked for in one's own words, typed (shared/tell.ts); `picked`: a task out of those it asked about. */
  tell(text: string, picked?: string): Promise<Told>
  /** Takes back what was done last by hand, or does it again; what was said of it. */
  undo(redo?: boolean): Promise<string>
  /** Something was done by hand that can be taken back, or was just taken back. */
  onUndo(fn: (n: UndoNote) => void): () => void
  /** What rings, until it is answered (shared/ringer.ts). `answer` goes by the ring's id. */
  rings: {
    get(): Promise<RingsShow>
    onShow(fn: (r: RingsShow) => void): () => void
    answer(id: string, how: RingAnswer): void
  }
  /** What the clerk is doing right now, for the pet to say. */
  onClerk(fn: (n: ClerkNotice) => void): () => void
  onClerkAsk(fn: (q: ClerkQuestion) => void): () => void
  /** Keyboard move: on, the pet window takes the keyboard; off, it gives it back. */
  setMoving(on: boolean): void
  /** Move the tomato by this many points. */
  nudge(dx: number, dy: number): void
  /** Windows: the tomato was dragged to this point in the overlay's pixels (it may be past the edge, on another display). */
  /** A drag of the tomato ended: where in this window, and where on the whole desktop when known. */
  placePet(x: number, y: number, screenX?: number, screenY?: number): void
  /** macOS: the hand has the tomato and is this far from where it took it; the shell moves the pet's window along. `done`: it let go. */
  carryPet?(dx: number, dy: number, done: boolean): void
  /** The tomato is held: the overlay follows the pointer between displays, and a Mac's shell makes up no moves for the hover. */
  setPetHeld(held: boolean): void
  /** Put the tomato in a corner of the work area: 1 top left, 2 top right, 3 bottom left, 4 bottom right. */
  snap(corner: 1 | 2 | 3 | 4): void
  /** The effects page: play this. */
  onEffect(fn: (e: Effect) => void): () => void
  /** The effects page is done; the shell may hide the window. */
  effectDone(heard?: number): void
  /** Settings' Try: play this moment now in this style, on every screen it would play on. */
  previewImpact(moment: ImpactMoment, style: ImpactStyle): void
  /** The drawer page (macOS) is done: Esc, or nothing to show. The shell hides its window. */
  closeDrawer(): void
  /** Immersive: the screen the tomato is on becomes the timer, or stops being it. */
  toggleImmersive(): void
  /** Hotkeys that could not be registered (taken by another app, or refused by the OS). */
  onHotkeyFailures(fn: (failures: HotkeyFailures) => void): () => void
  /**
   * A new global hotkey is being pressed in Settings: let go of every global shortcut until it is
   * done, or a combo already in use would run its command instead of reaching the page.
   */
  holdHotkeys?(on: boolean): void
  /** The stream rule's word for the couch list (Watching the stream, No stream seen...). The desktop app only. */
  stream?: { get(): Promise<StreamStatus>; onStatus(fn: (s: StreamStatus) => void): () => void }
  /**
   * The hooks that tell Mayorly of a prompt: whether Claude Code's settings and Codex's hooks (ChatGPT's
   * desktop app) run them, and adding each. The desktop app only.
   */
  claudeHook?: { get(): Promise<ClaudeHookStatus>; connect(): Promise<ClaudeHookStatus>; connectCodex?(): Promise<ClaudeHookStatus>; openStore?(): Promise<void>; openAccessibility?(): Promise<void> }
  /** Whether macOS holds back shortcuts made of Option right now, beside a password box, and each change. A Mac's desktop app only. */
  keyGuard?: { get(): Promise<KeyGuardStatus>; onStatus(fn: (s: KeyGuardStatus) => void): () => void }
  /** The switch log: the recent switches of the desk, newest first, and each new one as it happens; close is the Mac window's. */
  switchLog?: { get(): Promise<SwitchRecord[]>; onAdd(fn: (r: SwitchRecord) => void): () => void; close(): void }
  /**
   * Birthdays from this computer's Contacts (a Mac): how it stands, asking macOS again, its Contacts
   * pane, and the Calendar tab shown (the first time, macOS is asked). The desktop app only.
   */
  birthdays?: { get(): Promise<BirthdayStatus>; ask(): Promise<BirthdayStatus>; openSettings(): Promise<void>; shown(): void }
  /**
   * The calendars this Mac has itself (shared/datesread.ts): how they stand, Allow, one ticked or not, all of them on or
   * off, and macOS's own page for them. `reminders`: the open ones of Apple Reminders, read once for the import. The desktop app only.
   */
  dates?: {
    get(): Promise<DatesView>
    onView(fn: (v: DatesView) => void): () => void
    ask(): Promise<DatesView>
    tick(key: string, on: boolean): Promise<DatesView>
    turn(on: boolean): Promise<DatesView>
    openSettings(of: 'calendars' | 'reminders'): Promise<void>
    reminders(): Promise<RemindersRead>
  }
  /**
   * The eye break (shared/eyes.ts): what this page's black screen shows (null: it is over), one now
   * (Try in Settings), the end of the one that is up, how it stands in a line, and how rested the
   * eyes are, for their stat over the tomato (null: no eye break on this computer). The desktop app and the browser build.
   */
  eyes?: {
    get(): Promise<EyeShow | null>
    onShow(fn: (e: EyeShow | null) => void): () => void
    now(): void
    skip(): void
    says(): Promise<string>
    ring(): Promise<EyeRing | null>
    onRing(fn: (r: EyeRing | null) => void): () => void
  }
  /** Voice (main/voice/service.ts). The desktop app only. */
  voice?: {
    get(): Promise<VoiceStatus>
    onStatus(fn: (s: VoiceStatus) => void): () => void
    /** Settings shows it: what is heard is kept for it to show, until it says no more. */
    watch(on: boolean): void
    /** What its button says: ask for the microphone, open the system's own page for it, or try again. */
    retry(): void
    /** Learn this person's voice, or stop doing so. */
    teach(on: boolean): void
    /** The phrase on screen is left out. */
    skip(): void
    /** Forget the voice it learned, or take its models off the disk. */
    forget(what: 'voice' | 'models'): void
    /** macOS's question whether Mayorly may press keys, the first time, and its page for that after. */
    letPress(): void
    getLight(): Promise<VoiceLight>
    onLight(fn: (l: VoiceLight) => void): () => void
  }
  /**
   * What is left of the AI plans (shared/usage.ts), as it was last read; `look`: read again what is no longer fresh, or all
   * of it; `open`: its maker's own page of it. The desktop app, and sample figures in the browser build.
   */
  usage?: { get(): Promise<UsageView>; look(anew?: boolean): Promise<UsageView>; onView(fn: (v: UsageView) => void): () => void; open(id: UsageId): void }
  /**
   * One AI leading the others, and the sessions of them all on this computer (shared/team.ts). `look` reads the sessions
   * again; `open` goes to one in its own app; `again`: give the lead its tools once more, after that failed.
   */
  team?: { get(): Promise<TeamView>; look(): Promise<TeamView>; onView(fn: (v: TeamView) => void): () => void; stop(id: string): void; open(by: PlanId, id: string): void; again(): void }
  /**
   * Ask AI (shared/ask.ts): what the window with an answer in it shows and what its buttons do. Settings asks its sample
   * question with it. Not on a phone.
   */
  answers?: {
    get(): Promise<AskView>
    onView(fn: (v: AskView) => void): () => void
    /** Something typed there; it goes on from what is up. */
    ask(text: string): void
    /** The last one once more. */
    again(): void
    /** The picture taken as it was opened stays behind. */
    leave(): void
    /** They have begun to write the question, so nothing said meanwhile is one; or they took it all out again. */
    writes(some: boolean): void
    stop(): void
    /** Read the last answer out loud, or no more of it. */
    say(on: boolean): void
    copy(): void
    /** A page of the web, in the browser. */
    open(url: string): void
    /** How tall what it shows is. */
    fit(height: number): void
    /** Settings, where it says who can answer. */
    keys(): void
    /** Who may answer, for Settings. */
    who(): Promise<AskWho>
    onWho(fn: (w: AskWho) => void): () => void
    /** Set in the window itself. */
    set(patch: AskSet): void
    /** Look whether a plan is signed in on this computer, and whether the screen may be seen; `anew`: whatever is known. */
    check(anew: boolean): void
    /** macOS's question whether Mayorly may see the screen, the first time, and its page for that after. */
    letSee(): void
    /** Brings the program one of the plans is asked by onto this computer, or signs it in, whichever is next: in a terminal or the browser, where the person sees it. */
    setUp(id: PlanId): void
    close(): void
  }
}

/** The settings of Ask AI that its own window has a control for. */
export type AskSet = Partial<Pick<VoiceSettings, 'askModel' | 'askScreen' | 'askPlace'>>

/** What macOS (or iOS) says of Mayorly reading Contacts; limited: some contacts only (iOS). */
export type BirthdayAccess = 'notDetermined' | 'restricted' | 'denied' | 'authorized' | 'limited' | 'unknown'

/** Birthdays from this computer's Contacts, for Settings. */
export interface BirthdayStatus {
  /** This computer can read its Contacts (a Mac with the reader). */
  reads: boolean
  /** What macOS said for Mayorly; null before the reader said. */
  access: BirthdayAccess | null
  /** Whether Mayorly has asked macOS on this computer. */
  asked: boolean
  /** The last reading this run: when, and how many birthdays it found. */
  readAt: number | null
  found: number | null
  error: string | null
}

export const IPC = {
  alarmPick: 'mayorly:alarm-pick',
  alarmSave: 'mayorly:alarm-save',
  alarmRead: 'mayorly:alarm-read',
  filesPick: 'mayorly:files-pick',
  filesKeep: 'mayorly:files-keep',
  filesRead: 'mayorly:files-read',
  filesStands: 'mayorly:files-stands',
  filesMoved: 'mayorly:files-moved',
  filesRetry: 'mayorly:files-retry',
  filesSave: 'mayorly:files-save',
  filesShow: 'mayorly:files-show',
  filesOpen: 'mayorly:files-open',
  filesFolder: 'mayorly:files-folder',
  getState: 'mayorly:get-state',
  /** What the system says of a clock, a date and a week (shared/clock.ts): asked as a page begins, and said when it changes. */
  systemSays: 'mayorly:system-says',
  dispatch: 'mayorly:dispatch',
  state: 'mayorly:state',
  events: 'mayorly:events',
  command: 'mayorly:command',
  grabbed: 'mayorly:grabbed',
  openLink: 'mayorly:open-link',
  setMode: 'mayorly:set-mode',
  setHit: 'mayorly:set-hit',
  hit: 'mayorly:hit',
  petMenu: 'mayorly:pet-menu',
  layout: 'mayorly:layout',
  getLayout: 'mayorly:get-layout',
  petWay: 'mayorly:pet-way',
  setCaption: 'mayorly:set-caption',
  caption: 'mayorly:caption',
  accountsAvailable: 'mayorly:accounts-available',
  getAccount: 'mayorly:get-account',
  signIn: 'mayorly:sign-in',
  signOut: 'mayorly:sign-out',
  deleteAccount: 'mayorly:delete-account',
  signOutEverywhere: 'mayorly:sign-out-everywhere',
  signedIn: 'mayorly:signed-in',
  share: 'mayorly:share',
  api: 'mayorly:api',
  endSession: 'mayorly:end-session',
  linkPhone: 'mayorly:link-phone',
  adminPeople: 'mayorly:admin-people',
  adminCosts: 'mayorly:admin-costs',
  adminKey: 'mayorly:admin-key',
  adminKeyGet: 'mayorly:admin-key-get',
  adminAdd: 'mayorly:admin-add',
  adminRemove: 'mayorly:admin-remove',
  sendFeedback: 'mayorly:send-feedback',
  feedbackSaved: 'mayorly:feedback-saved',
  feedbackLeft: 'mayorly:feedback-left',
  pendingFeedback: 'mayorly:pending-feedback',
  discardFeedback: 'mayorly:discard-feedback',
  feedbackHistory: 'mayorly:feedback-history',
  feedbackShot: 'mayorly:feedback-shot',
  log: 'mayorly:log',
  crashed: 'mayorly:crashed',
  getInfo: 'mayorly:get-info',
  updateGet: 'mayorly:update-get',
  updateView: 'mayorly:update-view',
  updateCheck: 'mayorly:update-check',
  updateInstall: 'mayorly:update-install',
  helpersGet: 'mayorly:helpers-get',
  helpersView: 'mayorly:helpers-view',
  helperAgain: 'mayorly:helper-again',
  getBuild: 'mayorly:get-build',
  whatsNew: 'mayorly:whats-new',
  newsTime: 'mayorly:news-time',
  seenBuild: 'mayorly:seen-build',
  exportState: 'mayorly:export-state',
  print: 'mayorly:print',
  found: 'mayorly:found-apps',
  local: 'mayorly:read-app',
  holdImport: 'mayorly:hold-import',
  enabled: 'mayorly:online-apps',
  signImport: 'mayorly:sign-import',
  cancelImport: 'mayorly:cancel-import',
  claimImport: 'mayorly:claim-import',
  pickImport: 'mayorly:pick-import',
  runImport: 'mayorly:run-import',
  importOwn: 'mayorly:import-own',
  copyList: 'mayorly:copy-list',
  copyLook: 'mayorly:copy-look',
  copyPutBack: 'mayorly:copy-put-back',
  exportAs: 'mayorly:export-as',
  account: 'mayorly:account',
  sync: 'mayorly:sync',
  aiGet: 'mayorly:ai-get',
  aiAddKey: 'mayorly:ai-add-key',
  aiRemoveKey: 'mayorly:ai-remove-key',
  aiRecheckKey: 'mayorly:ai-recheck-key',
  aiPreferredModel: 'mayorly:ai-preferred-model',
  aiPreferredProvider: 'mayorly:ai-preferred-provider',
  aiSyncSetup: 'mayorly:ai-sync-setup',
  aiSyncUnlock: 'mayorly:ai-sync-unlock',
  aiSyncReset: 'mayorly:ai-sync-reset',
  aiSweep: 'mayorly:ai-sweep',
  aiCalibrate: 'mayorly:ai-calibrate',
  aiPremium: 'mayorly:ai-premium',
  instruct: 'mayorly:instruct',
  aiPickGlyph: 'mayorly:ai-pick-glyph',
  aiArrange: 'mayorly:ai-arrange',
  calAddSource: 'mayorly:cal-add-source',
  calRemoveSource: 'mayorly:cal-remove-source',
  calRefresh: 'mayorly:cal-refresh',
  calGoogle: 'mayorly:cal-google',
  calGoogleView: 'mayorly:cal-google-view',
  calGoogleConnect: 'mayorly:cal-google-connect',
  calGooglePick: 'mayorly:cal-google-pick',
  calGoogleDrop: 'mayorly:cal-google-drop',
  calGooglePlan: 'mayorly:cal-google-plan',
  calFeed: 'mayorly:cal-feed',
  addAddress: 'mayorly:add-address',
  aiApplyArrangement: 'mayorly:ai-apply-arrangement',
  aiDiscardArrangement: 'mayorly:ai-discard-arrangement',
  ai: 'mayorly:ai',
  clerk: 'mayorly:clerk',
  clerkAsk: 'mayorly:clerk-ask',
  moving: 'mayorly:moving',
  nudge: 'mayorly:nudge',
  snap: 'mayorly:snap',
  placePet: 'mayorly:place-pet',
  carryPet: 'mayorly:carry-pet',
  streamStatus: 'mayorly:stream-status',
  streamGet: 'mayorly:stream-get',
  claudeHookGet: 'mayorly:claude-hook-get',
  claudeHookConnect: 'mayorly:claude-hook-connect',
  accessibilityOpen: 'mayorly:accessibility-open',
  codexHookConnect: 'mayorly:codex-hook-connect',
  extensionStore: 'mayorly:extension-store',
  switchLog: 'mayorly:switch-log',
  switchLogGet: 'mayorly:switch-log-get',
  switchLogClose: 'mayorly:switch-log-close',
  petHeld: 'mayorly:pet-held',
  effect: 'mayorly:effect',
  effectDone: 'mayorly:effect-done',
  impactPreview: 'mayorly:impact-preview',
  drawerClose: 'mayorly:drawer-close',
  immersiveToggle: 'mayorly:immersive-toggle',
  hotkeyFailures: 'mayorly:hotkey-failures',
  hotkeysHold: 'mayorly:hotkeys-hold',
  run: 'mayorly:run',
  tell: 'mayorly:tell',
  undo: 'mayorly:undo',
  undoNote: 'mayorly:undo-note',
  ringsGet: 'mayorly:rings-get',
  rings: 'mayorly:rings',
  ringAnswer: 'mayorly:ring-answer',
  keyGuard: 'mayorly:key-guard',
  keyGuardGet: 'mayorly:key-guard-get',
  birthdaysGet: 'mayorly:birthdays-get',
  birthdaysAsk: 'mayorly:birthdays-ask',
  birthdaysOpen: 'mayorly:birthdays-open',
  birthdaysShown: 'mayorly:birthdays-shown',
  dates: 'mayorly:dates',
  datesGet: 'mayorly:dates-get',
  datesAsk: 'mayorly:dates-ask',
  datesTick: 'mayorly:dates-tick',
  datesTurn: 'mayorly:dates-turn',
  datesOpen: 'mayorly:dates-open',
  datesReminders: 'mayorly:dates-reminders',
  usage: 'mayorly:usage',
  usageGet: 'mayorly:usage-get',
  usageLook: 'mayorly:usage-look',
  usageOpen: 'mayorly:usage-open',
  team: 'mayorly:team',
  teamGet: 'mayorly:team-get',
  teamLook: 'mayorly:team-look',
  teamStop: 'mayorly:team-stop',
  teamOpen: 'mayorly:team-open',
  teamAgain: 'mayorly:team-again',
  eyes: 'mayorly:eyes',
  eyesGet: 'mayorly:eyes-get',
  eyesNow: 'mayorly:eyes-now',
  eyesSkip: 'mayorly:eyes-skip',
  eyesSays: 'mayorly:eyes-says',
  eyesRing: 'mayorly:eyes-ring',
  eyesRingGet: 'mayorly:eyes-ring-get',
  voiceGet: 'mayorly:voice-get',
  voiceStatus: 'mayorly:voice-status',
  voiceWatch: 'mayorly:voice-watch',
  voiceRetry: 'mayorly:voice-retry',
  voiceTeach: 'mayorly:voice-teach',
  voiceSkip: 'mayorly:voice-skip',
  voiceForget: 'mayorly:voice-forget',
  voiceLetPress: 'mayorly:voice-let-press',
  ask: 'mayorly:ask',
  askGet: 'mayorly:ask-get',
  askText: 'mayorly:ask-text',
  askDo: 'mayorly:ask-do',
  askSay: 'mayorly:ask-say',
  askOpen: 'mayorly:ask-open',
  askFit: 'mayorly:ask-fit',
  askSet: 'mayorly:ask-set',
  askCheck: 'mayorly:ask-check',
  askSee: 'mayorly:ask-see',
  askSetUp: 'mayorly:ask-set-up',
  askWho: 'mayorly:ask-who',
  voiceLight: 'mayorly:voice-light',
  voiceLightGet: 'mayorly:voice-light-get',
} as const
