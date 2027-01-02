import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { basename, join } from 'node:path'
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeTheme, net, Notification, powerMonitor, shell, systemPreferences, type MessageBoxOptions, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { accountCopy, askedChore, awaySince, blockEndsAt, CHORE_DONE_MS, clearing, DEFAULT_HOTKEYS, FILES_MOST, filesNamed, isDeviceOnly, isFileId, mergeStates, migrate, nextChore, onDeskId, shownChore, type Birthday, type HotkeyAction, randomTask, RULE_HOTKEY, RULE_NAME, scheduledNow, switchToAction, type Action, type AutoSwitchRules, type ClerkCommand, type FileRef, type HudEvent, type ImpactMoment, type ImpactStyle, type MayorlyState, type Settings, ringsAgain, clockHere } from '@core/index'
import { CAPTION_STYLES, IPC, type AiProvider, type Arrangement, type CaptionStyle, type ClaudeHookStatus, type ClerkNotice, type CodexHookStatus, type Command, type UiMode, type SignedIn, type SyncStatus } from '../shared/bridge'
import { acceleratorHere, acceleratorKey, CONTROL_OPTION_APPS, takenBy, twinOf } from '../shared/accelerator'
import { eyeTold } from '../shared/eyes'
import { teller } from '../shared/patch'
import { tellNow, toldOf, twinsUntil, type KeyGuardStatus } from '../shared/keyguard'
import { BUILD } from '../shared/build'
import { KNOBS, ownKeysOf, stepOf, valueOf, type On, type Shell } from '../shared/commands'
import { AiClerk, KeyCheckError } from '../shared/ai/service'
import { modelName } from '../shared/ask'
import { filedSince, makeCapture } from '../shared/capture'
import { exported, type ExportKind } from '../shared/export'
import { claims, signInUrl } from '../shared/import/claim'
import { loopback } from './loopback'
import { signIns } from '../shared/import/apps'
import { openFiles } from '../shared/import/archive'
import { found, inWorker } from './otherapps'
import { IMPORT_TYPES, type ImportFile, type PlanAction } from '../shared/import'
import type { Room } from '../shared/meaning'
import { makeTell } from '../shared/tell'
import { makeUndo } from '../shared/undo'
import { cueStep, type CueWatch } from '../shared/cuetime'
import { asItem } from '../shared/source'
import { openable } from '../shared/links'
import { DECK_PLACE, parseLink, stepOfLink } from '../shared/deeplink'
import { laterMin, mainAnswer, Ringer, type RingAnswer, type RingsShow } from '../shared/ringer'
import { INSTRUCT_SYSTEM, instructContext, parseInstruction, permit, resolveInstruction, stripInstruction, type InstructionPlan } from '../shared/instruct'
import { recipesDue } from '../shared/recipes'
import { dayKey, machineZone } from '../shared/windows'
import { watchAgents } from './agents'
import { openInChrome } from './chrome'
import { grabber } from './grab'
import { STORE_URL, chromeStatus, copiesOf, copyName, heardFrom, pairing, pairQuestion, refusedOf, type ChromeCopy, type Refused } from '../shared/chromecopy'
import { claudeHookStatus, connectClaudeHook } from './claudehook'
import { codexHookStatus, connectCodexHook } from './codexhook'
import { startMacWatch, type MacWatch } from './macwatch'
import { browsersToRead } from '../shared/screenwatch'
import { birthdayReader, contactsBin } from './birthdays'
import { datesBin, macDates } from './dates'
import { soonFor } from '../shared/datesread'
import { leagueRule, ownLeagueMatchNow } from './leaguewatch'
import { newsFor } from '../shared/notes'
import { updateDetail } from '../shared/updatenews'
import { updateNews } from './updatenews'
import { readNews } from './readnews'
import { newsCard, REST_MS } from './newscard'
import { pace } from './pace'
import { streamRule } from './streamwatch'
import { restLine } from './restline'
import { untilText, webAllOff, webAsked, WEB_FOREVER, webNext, webOver, webToggled, webView } from '../shared/weboff'
import { bg3Rule } from './gamewatch'
import { busyWatch, micWatch } from './busywatch'
import { eyeRule } from './eyes'
import { makeVoiceService } from './voice'
import { EyeScreens } from './eyescreens'
import { pauser } from './media'
import { muter } from './mute'
import { SwitchLog } from './switchlog'
import { deskEnd, endLabel, type SwitchWhy } from '../shared/switchlog'
import { addAddress, addRequest, type AddOp } from '../shared/adding'
import { AGENT_NAME, HOOK_OF, PAIR_WAIT_MS, aiOf, askedForYou, hookSaidUntyped, pairedHook, planOfApp, promptStep, type AgentApp, type AgentPrompt } from '../shared/aiswitch'
import { awayLine, LATE_MS } from '../shared/away'
import { lockedNow, watchLock } from './locked'
import { LINUX, linuxKey, readAction, restartX11, wayland } from '../shared/linux'
import { installImageEntry, linuxLogin } from './linux'
import { leagueHolds } from '../shared/leagueplay'
import { loadHolds, onBg3 } from '../shared/gameload'
import { IMPACT_MOMENTS, IMPACT_STYLES, deskSeen, impactFor, previewImpact, voiceImpact, type Impact } from '../shared/impact'
import { sealedClerkStore } from './ai/store'
import { signInWithGoogle } from './auth'
import { accountsConfigured, config } from './config'
import { Engine, type Gone } from './engine'
import { CRASH_ANSWERS, crashQuestion, makeCrashes, type CrashAnswer } from './crashes'
import { installLog, log, onFault } from './log'
import { createHash, randomUUID } from 'node:crypto'
import { describeForClerk, draftCommands, fillDraft, parseAnswer, previewApply, PROPOSAL_TTL_MS, toArrangement, type Draft } from '../shared/ai/arrange'
import { Seal } from './seal'
import { SessionStore } from './session'
import { screenshotWatch } from './screenshots'
import { feedbackHistory, sendFeedback, type FeedbackDraft } from '../shared/feedback'
import { adminAdd, adminCosts, adminPeople, adminRemove } from '../shared/admin'
import { desktopFeedback } from './feedback'
import { Sync } from './sync'
import { KeySync } from '../shared/ai/keysync'
import { dropHotkeys, hearAlso, holdTwins, refusedAsOptionOnly, registerHotkeys, shortcutFor } from './hotkeys'
import { gaveBack } from './keyback'
import { keyGuard, type KeyGuard } from './keyguard'
import { Overlay } from './overlay'
import { lostQuestion, restoredWords, Store } from './store'
import { asBack } from '../shared/copies'
import { copyKeeper } from './restore'
import { regionHere, speakLike, startWays, systemSays } from './ways'
import { usHolidaysHere } from '../shared/region'
import { createTray } from './tray'
import { bootGuard, safeMode, type BootGuard } from './bootguard'
import { BUILD_ID, DID_NOT_INSTALL, installUpdates } from './updates'
import { updateWords } from '../shared/updateview'
import { petOfSync } from '../shared/synctrouble'
import { about } from './about'
import { guardPages } from './guard'
import { firstAsks } from './firstasks'
import { installReplanner } from './calendar/replanner'
import { Feeds } from './calendar/feeds'
import { PlanOut } from './calendar/gcalsync'
import { AlarmFiles, AUDIO_EXTENSIONS } from './alarms'
import { shaOf, TaskFiles } from './files'
import { FileSync } from '../shared/filesync'
import { FILES_ELSEWHERE, KEEP_MAX, safeName, type FileStands } from '../shared/files'
import { makeAnswers } from './answer'
import { askWhoever, makePlans } from './plans'
import { PLAN_IDS, PLAN_NAME, type PlanId } from '../shared/ai/plans'
import { sessionLink } from '../shared/team'
import { addedIn, shareRequest, shareSaid, tellAdded, type ShareAsk, type ShareSaid } from '../shared/share'
import { apiRequest, apiSaid, type ApiAsk, type ApiSaid } from '../shared/api'
import { geminiHere, geminiInAside, makeUsage, SKYDIVE_MS, skydiveHere } from './usage'
import { withNames } from '../shared/ai/round'
import { USAGE_PAGE, planBars, type UsageId } from '../shared/usage'
import { linesUnder } from '../shared/pet'
import { makeHouseCost } from './housecost'
import { nearMark, vacationIn, wolfOf, workOf } from '../shared/vacation'
import { makeAis } from './ais'
import { aiReporter } from './aireport'
import { sentTitles } from '../shared/aireport'
import { allSessions } from './sessions'
import { makeTeam } from './team'
import { shots as screenShots } from './shot'
import { HERE, presser, windowsOf } from './press'

// mayorly:// links (Shortcuts, Raycast, a browser) arrive here on macOS, sometimes before boot.
let onUrl: ((url: string) => void) | null = null
const queuedUrls: string[] = []
app.on('open-url', (e, url) => {
  e.preventDefault()
  if (onUrl) onUrl(url)
  else queuedUrls.push(url)
})

// One Mayorly per computer. The lock is taken in the usual profile before anything else, so a
// second copy is refused however it was started, a test profile included: two would both answer
// the hotkeys, both switch the desk on every AI prompt, and race each other's saves. The second
// says so and quits; the one running says it is the one.
const linux = process.platform === 'linux'
const petWindow = process.platform === 'darwin' || (linux && LINUX.petWindow)
const request = linux ? readAction(process.argv) : null
const restart = linux && restartX11(process.env, process.argv.slice(1))
// Electron chooses Ozone before the main script. Leave the lock free for the corrected launch.
const primary = !restart && !(request && 'error' in request) && app.requestSingleInstanceLock()
let receive: ((argv: string[]) => void) | null = null
const waiting: string[][] = []
if (primary) app.on('second-instance', (_e, argv) => {
  if (receive) receive(argv)
  else waiting.push(argv)
})

// A profile of its own (scripts/e2e-drag.ps1, on a CI runner): its own save, pet place and log.
if (process.env.MAYORLY_DATA_DIR) app.setPath('userData', process.env.MAYORLY_DATA_DIR)

if (request && 'error' in request) {
  console.error(request.error)
  app.exit(2)
} else if (restart) {
  app.relaunch({ execPath: process.env.APPIMAGE || process.execPath, args: restart })
  app.exit(0)
} else if (!primary) {
  // A mayorly:// link opened while Mayorly runs comes here on Windows: the one running has it
  // already (second-instance), so this copy just goes, with nothing to click.
  if (linux || process.argv.some((a) => a.startsWith('mayorly://'))) app.exit(0)
  else void app.whenReady().then(() => {
    dialog.showMessageBoxSync({
      type: 'warning',
      title: 'Mayorly',
      message: 'Mayorly is already running',
      detail: 'Only one Mayorly runs on a computer at a time, so this one will not start. The one already running is the tomato on your screen; right-click it, or the tray icon, for its menu.',
      buttons: ['OK'],
      noLink: true,
    })
    app.quit()
  })
} else {
  app.setAppUserModelId('app.mayorly')
  void app.whenReady().then(boot).catch((err: unknown) => {
    console.error('[boot] broke off:', err)
    // Half an app would stay, with no tomato and no menu, and hold the lock. It starts again instead, and the second time
    // in a row ends in safe mode (bootguard.ts).
    if (!started?.counted) return
    app.relaunch()
    app.exit(1)
  })
}

/** A shortcut as this system's keyboard has it. */
const keyName = (a: string) => (process.platform === 'darwin' ? a.replace('Ctrl', 'Control').replace('Alt', 'Option') : a)

/** This start, until the HUD has been up for half a minute (bootguard.ts). None in a run from the code, which is cut short all day. */
let started: BootGuard | null = null

function boot() {
  if (process.platform === 'darwin') {
    // A menu bar app: no Dock icon, no app switcher entry, no menu bar of its own.
    // Packaged builds also carry LSUIElement; this covers `npm run dev`.
    app.setActivationPolicy('accessory')
    // The HUD has one dark theme. Native popups (the deck's selects) follow this.
    nativeTheme.themeSource = 'dark'
  }
  guardPages()
  const dataDir = app.getPath('userData')
  installLog(dataDir)
  // A build that died at its last two starts runs nothing but the updater now.
  if (app.isPackaged) started = bootGuard(join(dataDir, 'boot.json'), BUILD_ID)
  if (started?.safe) return void safeMode(dataDir)
  const store = new Store(dataDir)
  // This computer's id for the desk: made once, kept beside the save. The id file is ours, so a
  // missing or unreadable one is simply made again (this computer then counts as a new device).
  const deviceFile = join(dataDir, 'device.json')
  let deviceId = ''
  try {
    if (existsSync(deviceFile)) deviceId = String((JSON.parse(readFileSync(deviceFile, 'utf8')) as { id?: unknown }).id ?? '')
  } catch (err) {
    console.warn('[device] unreadable id, making a new one:', err instanceof Error ? err.message : String(err))
  }
  if (!deviceId) {
    deviceId = randomUUID()
    writeFileSync(deviceFile, JSON.stringify({ id: deviceId }))
  }
  const device = { id: deviceId, name: hostname().replace(/\.local$/, '') || (process.platform === 'darwin' ? 'Mac' : linux ? 'This computer' : 'PC') }
  const engine = new Engine(store, device)
  // While macOS guards the keyboard (keyguard.ts) a shortcut pressed in a window of Mayorly's own goes to that window, as
  // any key does, so it runs from there. With no guard macOS takes it first, and no window ever sees it.
  if (process.platform === 'darwin') {
    app.on('web-contents-created', (_e, page) => page.on('before-input-event', (e, input) => {
      const key = input.type === 'keyDown' && input.alt ? acceleratorKey(input) : null
      const run = key && shortcutFor([input.control && 'Ctrl', 'Alt', input.shift && 'Shift', input.meta && 'Cmd', key].filter(Boolean).join('+'), engine.state.settings.controlToo !== 'never')
      if (!run) return
      e.preventDefault()
      if (!input.isAutoRepeat) run()
    }))
  }
  const overlay = new Overlay(dataDir)
  // The pet goes anywhere on both desktops. A first run on Windows starts it on the side the
  // settings name; after that, wherever it is decides `hudSide`, so Settings shows the truth.
  overlay.setScale(engine.state.settings.hudScale)
  overlay.adoptSide(engine.state.settings.hudSide)
  overlay.onLayout = (layout) => {
    if (engine.state.settings.hudSide !== layout.side) engine.dispatch({ type: 'settings/update', patch: { hudSide: layout.side } })
  }

  // Every page of ours gets the broadcast: the drawer is its own window on a Mac and is
  // kept, hidden, between uses, so it must see the desk move while it is away.
  const send = (channel: string, payload: unknown) => {
    for (const wc of overlay.pages()) wc.send(channel, payload)
  }
  // Of the state they hear what changed: all of it is megabytes at some years, and it went to each of them at every act.
  const states = teller(() => engine.state, (p) => send(IPC.state, p))
  // How a time and a date are said on this computer (ways.ts), before anything is put into words, here and in the pages.
  startWays((says) => { speakLike(engine.state.settings); send(IPC.systemSays, says) })
  speakLike(engine.state.settings)
  engine.on((s) => speakLike(s.settings))
  ipcMain.handle(IPC.systemSays, systemSays)
  // The holidays Mayorly knows are those of the US: a list begun elsewhere has work on them. One there was before keeps what it says.
  if (engine.fresh && !usHolidaysHere(regionHere())) {
    const { calendar } = engine.state.settings
    engine.dispatch({ type: 'settings/update', patch: { calendar: { ...calendar, work: { ...calendar.work, usHolidays: false } } } })
  }
  const command = (cmd: Command) => {
    if (!overlay.win.isVisible()) overlay.toggleVisible()
    send(IPC.command, cmd)
  }
  // Whether macOS holds back shortcuts made of Option now, beside a password box (keyguard.ts); a Mac only.
  let guard: KeyGuard | null = null
  const guardStatus = (): KeyGuardStatus => ({ on: guard?.on() ?? null, running: guard?.running() ?? [] })
  /** The shortcuts that answer with Control added now (holdTwins). */
  let twinned: string[] = []
  // While the Plus menu is open, the swap key's modifiers with an arrow point at an arm:
  // Option+T then Option+Left in the same breath. Taken as global shortcuts so the press
  // lands even before the window has the keyboard; registered as the menu opens, released
  // as it closes, so Option+arrows are the system's again the rest of the time.
  const ARM_COMMANDS: Record<string, Command> = { Up: 'arm-up', Down: 'arm-down', Left: 'arm-left', Right: 'arm-right' }
  for (let n = 0; n <= 9; n++) ARM_COMMANDS[String(n)] = `pick-${n}` as Command
  let armAccels: string[] = []
  const armsOff = () => {
    for (const a of armAccels) {
      try {
        globalShortcut.unregister(a)
      } catch {
        // Already gone.
      }
    }
    armAccels = []
  }
  const armsOn = () => {
    armsOff()
    const mac = process.platform === 'darwin'
    const plus = acceleratorHere(engine.state.settings.hotkeys.plus, mac)
    // Opened with Control added (twinOf), Control may still be down.
    const twin = twinned.includes(plus) ? twinOf(plus) : null
    for (const opened of twin ? [plus, twin] : [plus]) {
      const mods = opened.split('+').slice(0, -1).join('+')
      if (!mods) return
      for (const [dir, cmd] of Object.entries(ARM_COMMANDS)) {
        const accel = `${mods}+${dir}`
        if (opened === twin && takenBy(accel, guard?.running() ?? [])) continue
        try {
          if (globalShortcut.register(accel, () => send(IPC.command, cmd))) armAccels.push(accel)
        } catch {
          // Taken by another app: the arrow still works once the menu has the keyboard.
        }
      }
    }
  }
  // After an update the card with what changed comes up by itself, over everything and with the keyboard (newscard.ts).
  const computer = process.platform === 'darwin' ? 'mac' : linux ? 'linux' : 'windows'
  const here = newsFor(BUILD.sections, [computer])
  const notes = readNews(join(dataDir, 'notes.json'), here, engine.fresh)
  const whatsNew = () => app.isPackaged ? notes.pending() : []
  const news = newsCard({
    due: () => whatsNew().length > 0,
    free: () => {
      const { status, block } = engine.state.desk
      return overlay.mode === 'field' && !dialogOpen && !quitting && !engine.away && !eyes.up() && !engine.state.settings.gaming && ownLeagueMatchNow() !== true && !(status === 'running' && block?.kind === 'focus')
    },
    // Wayland tells nobody how long nothing was touched, and says 0.
    idle: () => (linux && wayland(process.env) ? REST_MS : powerMonitor.getSystemIdleTime() * 1000),
    pace,
  })
  /** The log says who did it, for whoever finds Mayorly gone and asks why. */
  const quit = (by: string) => {
    log.info('[quit]', by)
    app.quit()
  }
  const quitKey = () => {
    if (!news.itself()) return quit('Cmd+Q')
    log.info('[notes]', 'Cmd+Q closes what changed, and not Mayorly')
    send(IPC.command, 'close')
    say({ phase: 'done', text: 'Mayorly is still on. Its icon in the menu bar quits it', stay: 9000 })
  }
  // An accessory app has no menu bar, but its menu still gives the panel its key equivalents:
  // Cmd+C, V, X, A, Z in text fields, Cmd+Q to quit, Cmd+W to close what is open.
  // Not the appMenu role: it would give a menu bar app Cmd+H and Hide Others with no way back.
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([
          { label: 'Mayorly', submenu: [{ label: 'Quit Mayorly', accelerator: 'Command+Q', click: quitKey }] },
          { role: 'editMenu' },
          { label: 'Window', submenu: [{ label: 'Close', accelerator: 'Command+W', click: () => (answers.focused() ? answers.close() : send(IPC.command, 'close')) }] },
        ])
      : null,
  )
  // Losing focus (Cmd-Tab, a click into another app's window) closes whatever is open.
  // The first moments after opening are ignored: making the window key can bounce once.
  // A file dialog of our own takes focus too; it is not a reason to close.
  let opened = 0
  let dialogOpen = false
  let importing = false
  // Off macOS the overlay is a topmost window over the whole work area, so a dialog nobody owns
  // opens beneath it; owned by the overlay it stays on top. The Mac panel gets no sheet.
  // On a Mac it is app-modal while the deck floats above everything, so the overlay yields
  // (drops to an ordinary level) until it is answered, or the dialog would be hidden and frozen.
  const underMacDialog = async <T,>(show: () => Promise<T>): Promise<T> => {
    overlay.yieldTo(true)
    answers.yieldTo(true)
    try {
      return await show()
    } finally {
      overlay.yieldTo(false)
      answers.yieldTo(false)
    }
  }
  const openDialog = (options: OpenDialogOptions) => (process.platform === 'darwin' ? underMacDialog(() => dialog.showOpenDialog(options)) : dialog.showOpenDialog(overlay.win, options))
  const saveDialog = (options: SaveDialogOptions) => (process.platform === 'darwin' ? underMacDialog(() => dialog.showSaveDialog(options)) : dialog.showSaveDialog(overlay.win, options))
  const alarmFiles = new AlarmFiles(dataDir)
  ipcMain.handle(IPC.alarmRead, (_e, id: string) => alarmFiles.read(id))
  ipcMain.handle(IPC.alarmPick, async () => {
    dialogOpen = true
    try {
      const result = await openDialog({ title: 'Choose an alarm sound', properties: ['openFile'], filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }] })
      return result.canceled || !result.filePaths[0] ? null : alarmFiles.pickFile(result.filePaths[0])
    } finally { dialogOpen = false }
  })
  ipcMain.handle(IPC.alarmSave, (_e, kind: string, name: string, dataUrl: string) => {
    if (kind !== 'work' && kind !== 'rest') throw new Error('Unknown alarm')
    const choice = alarmFiles.save(name, dataUrl)
    engine.act({ type: 'settings/update', patch: { alarms: { ...engine.state.settings.alarms, [kind]: choice } } })
  })
  ipcMain.on(IPC.setMode, (_e, mode: UiMode) => { if (mode !== 'field') opened = Date.now() })
  overlay.win.on('blur', () => {
    if (!dialogOpen && !importing && overlay.mode !== 'field' && Date.now() - opened > 400) send(IPC.command, 'close')
  })
  const togglePause = () => {
    const st = engine.state.desk.status
    if (st === 'running') engine.act({ type: 'desk/pause' })
    else if (st === 'paused' || st === 'ready') engine.act({ type: 'desk/resume' })
  }
  // A locked screen or a sleeping machine is not a desk: it pauses the moment that starts, or, with Settings'
  // Closed or locked on, runs on to the end of its block and waits there (Engine.leave). Sent at once, since the
  // computer is about to be gone: an AI agent asked something meanwhile acts on the desk as the server has it.
  let goneAt = 0
  const leave = (how: Gone) => {
    const running = engine.state.desk.status === 'running'
    if (!engine.away) goneAt = Date.now()
    engine.leave(how)
    if (running) void sync.flush()
  }
  // What ended meanwhile is said once, when somebody can read it: a moment after the screen is theirs, and after the
  // sync that may know better (the desk was taken over on another device).
  let welcome: NodeJS.Timeout | null = null
  let backAt = 0
  let pageUp = false
  const sayMissed = (ms = 2500) => {
    if (welcome) clearTimeout(welcome)
    welcome = setTimeout(() => {
      welcome = null
      // Somebody coming back starts this again, and so does the page once there is one to say it.
      if (engine.away || !pageUp) return
      const st = sync.current()
      // Nothing heard of the server since: a moment longer, ten seconds at most.
      if (st.phase !== 'off' && (st.at ?? 0) < backAt && Date.now() - backAt < 10_000) return sayMissed(500)
      const missed = engine.takeMissed()
      const line = engine.state.desk.heldAt === null ? awayLine(missed, engine.state, clockHere) : null
      if (!line) return
      log.info('[away]', line)
      sayOut({ phase: 'done', text: line, stay: 12_000, immersive: true })
    }, ms)
  }
  const back = (how?: Gone) => {
    engine.back(how)
    if (engine.away) return
    eyes.locked(false)
    backAt = Date.now()
    sayMissed()
    onFieldMode?.()
  }
  let linuxLocked = false
  powerMonitor.on('suspend', () => leave('asleep'))
  powerMonitor.on('lock-screen', () => leave('locked'))
  powerMonitor.on('resume', () => back('asleep'))
  powerMonitor.on('unlock-screen', () => back('locked'))
  // An unlock the system never told of would leave every block waiting: somebody at the keys says so too. Not in the
  // first minutes, while the keys that locked it still count.
  setInterval(() => {
    if (!linuxLocked && engine.away && Date.now() - goneAt > 2 * 60_000 && powerMonitor.getSystemIdleState(60) === 'active') back()
  }, 5000)

  // The AI clerk: a captured line goes to the user's own model first, when there is
  // one, and arrives at the reducer with its filing. Any failure files by prefix.
  const planner = installReplanner(engine)
  const seal = new Seal(dataDir)
  const feeds: Feeds = new Feeds(engine, seal, dataDir, () => send(IPC.calGoogleView, feeds.accounts()))
  ipcMain.handle(IPC.calAddSource, (_e, url: string, label: string, titles: boolean) => feeds.add(String(url ?? ''), String(label ?? ''), !!titles))
  ipcMain.handle(IPC.calRemoveSource, (_e, id: string) => feeds.remove(String(id)))
  ipcMain.handle(IPC.calRefresh, () => feeds.refresh())
  ipcMain.handle(IPC.calGoogle, () => feeds.accounts())
  ipcMain.handle(IPC.calGoogleConnect, async () => {
    const r = await feeds.connect()
    // The browser took the screen and the deck closed with it: the pet says how it went.
    say({ phase: 'done', text: r.ok ? `Google Calendar: ${r.message.charAt(0).toLowerCase()}${r.message.slice(1)}` : `Google Calendar: ${r.message}`, oops: !r.ok, stay: 9_000 })
    return r
  })
  ipcMain.handle(IPC.calGooglePick, (_e, account: string, cal: string, on: boolean) => feeds.pick(String(account), String(cal), on === true))
  ipcMain.handle(IPC.calGoogleDrop, (_e, account: string) => feeds.drop(String(account)))
  // The plan in a calendar of its own there, and what is changed in it done here: by no hand at this computer, so it takes
  // no desk, and undo has it all the same.
  let fromGoogle = false
  const planOut = new PlanOut({
    engine, feeds, replan: planner.replan, who: () => session?.user.email.toLowerCase() ?? engine.deviceId,
    inStep: () => !session || Date.now() - (sync.current().at ?? 0) < 3 * 60_000,
    did: (acts) => {
      fromGoogle = true
      for (const x of acts) undo.acted(x.action, x.before)
      // After undo has said what it was, which it does as this is over.
      queueMicrotask(() => void (fromGoogle = false))
    },
    say: (text) => say({ phase: 'done', text, stay: 9_000 }),
    log: (line) => log.info('[gcal]', line),
    changed: () => send(IPC.calGoogleView, feeds.accounts()),
  })
  feeds.planThere = (account) => planOut.told(account)
  feeds.planDropped = (account) => planOut.dropped(account)
  ipcMain.handle(IPC.calGooglePlan, async (_e, account: string, how: unknown) => {
    if (how === 'retry') return planOut.retry()
    if (how !== 'on') return planOut.turnOff(how === 'delete')
    const r = await planOut.turnOn(String(account))
    // The deck closed as the browser took the screen.
    say({ phase: 'done', text: r.message, oops: !r.ok, stay: 9_000 })
    return r
  })
  /** Around a question of macOS's own, which takes the focus from the deck and must not close it. */
  const asks = async <T,>(fn: () => Promise<T>): Promise<T> => {
    dialogOpen = true
    try {
      return await underMacDialog(fn)
    } finally {
      dialogOpen = false
    }
  }
  // Birthdays from this Mac's Contacts (birthdays.ts): macOS is asked once, when the Calendar tab
  // first opens. A reading is the app's, not a person's, so it never takes the desk.
  const birthdays = birthdayReader({
    // Never from `npm run dev`: macOS would ask in the name of the terminal that started it, and the
    // one question would be spent for the installed app, which keeps its data in the same folder.
    bin: process.platform === 'darwin' && app.isPackaged ? contactsBin(true, process.resourcesPath, app.getAppPath()) : '',
    dataDir,
    on: () => engine.state.settings.birthdays,
    listed: () => (engine.state.birthdays[device.id]?.people.length ?? 0) > 0,
    keep: (people) => void engine.dispatch({ type: 'birthdays/read', people: people as Birthday[], from: device.name }),
    asking: asks,
    log: (...a) => log.info(...a),
  })
  // The calendars this Mac has itself, and its reminders once they are asked for (dates.ts). Never from `npm run dev`, for
  // the same reason, and nothing is there in the App Store's build or on Windows.
  const dates = macDates({
    bin: process.platform === 'darwin' && app.isPackaged ? datesBin(process.resourcesPath) : '',
    dataDir, engine, name: device.name, newId: randomUUID, known: () => feeds.known(),
    there: () => overlay.mode === 'deck', asking: asks,
    show: (view) => send(IPC.dates, view), log: (...a) => log.info(...a),
  })
  ipcMain.handle(IPC.datesGet, () => dates.status())
  ipcMain.handle(IPC.datesAsk, () => dates.ask('Allow in Settings'))
  ipcMain.handle(IPC.datesTick, (_e, key: string, on: boolean) => dates.tick(String(key), on === true))
  ipcMain.handle(IPC.datesTurn, (_e, on: boolean) => dates.turn(on === true))
  ipcMain.handle(IPC.datesReminders, () => dates.reminders())
  ipcMain.handle(IPC.datesOpen, (_e, of: unknown) => {
    if (process.platform === 'darwin') void shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?Privacy_${of === 'reminders' ? 'Reminders' : 'Calendars'}`)
  })
  let feedsNow = engine.state.calendar.feeds
  engine.onAction(() => {
    const ms = soonFor(feedsNow, engine.state.calendar.feeds)
    feedsNow = engine.state.calendar.feeds
    if (ms !== null) dates.soon('the outside calendars changed', ms)
  })
  ipcMain.handle(IPC.birthdaysGet, () => birthdays.status())
  ipcMain.handle(IPC.birthdaysAsk, () => birthdays.ask('Allow in Settings', true))
  ipcMain.handle(IPC.birthdaysOpen, () => {
    if (process.platform === 'darwin') void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Contacts')
  })
  // One question after the other, never both at once.
  ipcMain.on(IPC.birthdaysShown, () => void dates.shown(birthdays.shown()))
  powerMonitor.on('resume', () => void birthdays.refresh('after a sleep'))
  let birthdaysOn = engine.state.settings.birthdays
  engine.onAction((action) => {
    const on = engine.state.settings.birthdays
    if (on === birthdaysOn) return
    birthdaysOn = on
    // Only somebody here is asked by macOS. Turned on by another device (the setting is universal, core/scope.ts), it
    // reads if it may, and the Calendar tab's first opening asks.
    if (on && !action.type.startsWith('sync/')) void birthdays.ask('turned on in Settings', true)
    else void birthdays.refresh(on ? 'turned on from another device' : 'turned off in Settings')
  })
  /** What shows whether there is a key: the window with an answer. */
  let keysChanged = () => {}
  /** What waits for Premium and runs outside of the clerk: one AI leading the others. */
  let lockChanged = (_locked: boolean) => {}
  /** What an admin alone sees under the tomato. */
  let adminChanged = () => {}
  let wasLocked = false
  const clerk: AiClerk = new AiClerk(sealedClerkStore(dataDir, seal), (pub) => {
    send(IPC.ai, pub)
    keysChanged()
    adminChanged()
    if (!!pub.locked !== wasLocked) lockChanged((wasLocked = !!pub.locked))
  })
  wasLocked = clerk.locked
  // Its keys ride the account's sign-in to the other computers, sealed with the sync passphrase (ai/keysync.ts).
  const keySync = new KeySync(config.apiUrl, clerk)
  const say = (n: ClerkNotice) => send(IPC.clerk, n)
  engine.onSaved((saved, why) => say(saved ? { phase: 'done', text: 'Saved again' } : { phase: 'done', oops: true, must: true, stay: 15_000, text: `Could not save: ${why}. Trying again` }))
  /** The same, through the system while the HUD is hidden, as a block's end is. */
  const sayOut = (n: ClerkNotice) => {
    if (overlay.win.isVisible()) say(n)
    else if (Notification.isSupported()) new Notification({ title: 'Mayorly', body: n.text, silent: true }).show()
  }
  const short = (t: string) => (t.length > 36 ? `${t.slice(0, 35)}…` : t)
  const deskTitle = (id: string | null) => (id ? (engine.state.entries.find((e) => e.id === id)?.title ?? engine.state.leisure.find((l) => l.id === id)?.title ?? '') : '')
  // When an automatic rule last switched the desk (an AI prompt, a streamer's death), so the stream
  // rule's log does not take that switch for one made by hand.
  const auto = { at: 0 }
  // The switch log: every change of the task on the desk and what moved it, kept here and shown
  // under the tomato on Alt+Shift+H (shared/switchlog.ts).
  const switches = new SwitchLog(join(dataDir, 'switches.jsonl'), (r) => send(IPC.switchLog, r))
  engine.onSwitch((r) => {
    switches.add(r)
    // Never the words somebody said: those stay in the switch log, on this computer.
    log.info('[switch]', `${endLabel(r.from)} -> ${endLabel(r.to)}: ${r.cause === 'voice' ? 'by voice' : r.via}${r.detail ? ` (${r.detail})` : ''}`)
    // Asked of an AI agent ("switch to Baldur's Gate 3"), which did it through the connector.
    if (r.asked && r.to) say({ phase: 'done', text: `${r.asked}: ${r.status === 'running' ? 'on' : 'paused on'} ${short(r.to.title)}` })
  })
  // What a guest with a ledger's link added, as a sync brings it: one line a minute at most (shared/share.ts).
  const tellGuests = tellAdded((text) => sayOut({ phase: 'done', text, stay: 6000 }), (id) => engine.state.entries.some((e) => e.id === id && e.doneAt === null))
  let known = engine.state
  engine.onAction((action, changed) => {
    if (changed && action.type.startsWith('sync/')) tellGuests(addedIn(known, engine.state, Date.now()))
    known = engine.state
  })
  ipcMain.handle(IPC.switchLogGet, () => switches.list())
  /** A switch that was let go, kept in the log so you can see why nothing moved. */
  const kept = (why: SwitchWhy) => {
    const here = deskEnd(engine.state)
    switches.add({ id: randomUUID(), at: Date.now(), from: here, to: here, status: engine.state.desk.status, ...why, kept: true })
  }
  // A League match of yours starting here puts the League task on the desk, and while it runs the
  // rules that switch on their own leave it there (leaguewatch.ts, shared/leagueplay.ts).
  const league = leagueRule({ engine, say, title: (id) => short(deskTitle(id)), auto, file: join(dataDir, 'league.json'), changed: () => showChore(engine.state) })
  const leagueHeld = () => leagueHolds(engine.state, league.playing())
  // A League streamer's death is Alt+Q, seen in the stream's own video (streamwatch.ts).
  const stream = streamRule({ engine, say, send, statusChannel: IPC.streamStatus, title: (id) => short(deskTitle(id)), auto, traceFile: join(dataDir, 'logs', 'stream-trace.jsonl'), leagueHeld, gaveBack })
  // A Baldur's Gate 3 loading screen while the desk is on its task is Alt+Q (Windows; gamewatch.ts).
  const bg3 = bg3Rule({ engine, say, title: (id) => short(deskTitle(id)), auto })
  ipcMain.handle(IPC.streamGet, () => stream.status())
  // The 20-20-20 eye break: every 20 minutes this computer's screens go black for 20 seconds (eyes.ts).
  let dark = false
  const covers = new EyeScreens(() => overlay.display(), (on) => {
    dark = on
    overlay.setDark(on)
    answers.level()
  }, () => eyes.skip(), () => eyes.lost())
  /** What happened while a break in force mode had the sound off. */
  const unheard: HudEvent[] = []
  /** The pages of a browser hear of the break through the extension, and a YouTube video on screen waits; any other does by the system's own word (media.ts). */
  const rests = restLine()
  const eyes = eyeRule({
    engine,
    device: device.id,
    say: sayOut,
    unseen: (text) => void (overlay.win.isVisible() || sayOut({ phase: 'done', text })),
    hold: () => (engine.state.settings.gaming ? 'gaming mode' : league.playing() ? 'a League match' : onBg3(engine.state) ? "Baldur's Gate 3" : null),
    open: () => overlay.inUse() || dialogOpen,
    idle: () => powerMonitor.getSystemIdleTime() * 1000,
    busy: linux && !LINUX.calls ? null : busyWatch(undefined, undefined, () => voice.status().phase === 'on'),
    covers,
    mute: muter(join(dataDir, 'mute.txt')),
    ring: (r) => send(IPC.eyesRing, r),
    rest: rests.set,
    media: pauser(),
    // After the chime that says it is over.
    heard: () => {
      const events = unheard.splice(0)
      if (events.length) setTimeout(() => hear(events), 1500)
    },
    file: join(dataDir, 'eyes.json'),
  })
  ipcMain.handle(IPC.eyesGet, (e) => covers.shows(e.sender))
  ipcMain.handle(IPC.eyesRingGet, () => eyes.ring())
  ipcMain.on(IPC.eyesNow, () => eyes.now())
  ipcMain.on(IPC.eyesSkip, () => eyes.skip())
  ipcMain.handle(IPC.eyesSays, () => eyes.says())
  powerMonitor.on('lock-screen', () => eyes.locked(true))
  powerMonitor.on('unlock-screen', () => eyes.locked(false))
  // A Mac says when its screens sleep, which is not a lock on every one.
  if (process.platform === 'darwin') {
    systemPreferences.subscribeWorkspaceNotification('NSWorkspaceScreensDidSleepNotification', () => eyes.dark(true))
    systemPreferences.subscribeWorkspaceNotification('NSWorkspaceScreensDidWakeNotification', () => eyes.dark(false))
  }
  const { captureLine, fillNew, sweepTray, consolidate, arrived } = makeCapture(engine, clerk, say)
  // A line from the phone with nobody there to read it is read here. The computer with the desk is the quickest to it; of
  // any others each waits its own while, and finds it filed.
  const lag = [...deviceId].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9, 0)
  let hadLines = engine.state
  engine.onAction((a, changed) => {
    const before = hadLines
    hadLines = engine.state
    if (changed && (a.type === 'sync/replace' || a.type === 'sync/merge')) arrived(before, engine.state, engine.state.desk.device?.id === deviceId ? 1000 : 5000 + lag * 1500)
  })
  // Ask AI (shared/ask.ts): asked by voice or typed in its own window, and answered in that.
  // The plans the person pays for come first, through the makers' own programs (plans.ts), their AI keys where there is none.
  const plans = makePlans({
    dir: join(dataDir, 'ask'), changed: () => (answers.look(), clerk.plansChanged(), team.stand()), version: BUILD.version,
    open: (what) => void (/^https:/.test(what) ? shell.openExternal(what) : shell.openPath(what)),
  })
  // They read for the clerk as well, before any key, in the order the person's AIs stand in (MAYOR-131). Not Gemini's: Google's
  // terms let its program answer the person, and be called by an agent, but not work as the model behind another app.
  clerk.setPlans(() => engine.state.settings.voice.askers.flatMap((a) => {
    const p = a.on ? plans.status().find((x) => x.id === a.id) : undefined
    if (!p || p.id === 'gemini' || p.is !== 'ready' || !p.quick || plans.rests(p.id)) return []
    return [{ id: p.id, provider: p.id === 'claude' ? 'anthropic' as const : 'openai' as const, name: `your ${PLAN_NAME[p.id]} plan`, model: p.id === 'claude' ? `claude-${p.quick}` : p.quick, ask: (input, signal) => plans.read(p.id, input, signal) }]
  }))
  const pictures = screenShots({ dataDir, changed: () => answers.look() })
  // How much of those plans is left, for the deck's AI tab (usage.ts), and a word before a week resets unused.
  // When somebody last typed a prompt that a plan paid for: one of the team left to its pace is read more often then, since
  // that is what sends it on vacation.
  const typedTo = new Map<PlanId, number>()
  /** The team as it is here now: none where Premium is not. */
  const teamNow = () => (clerk.locked ? { ...engine.state.settings.team, on: false } : engine.state.settings.team)
  const wolfNow = () => wolfOf(teamNow(), usage.view(), Date.now())
  const usage = makeUsage({
    dataDir,
    ask: (id) => plans.usage(id),
    gemini: geminiInAside,
    // Looked at once more after the last of it, or the bars would say for half an hour what was so in the middle.
    busy: () => {
      const { on, lead } = engine.state.settings.team
      return [
        ...team.view().jobs.filter((j) => j.state === 'runs' || Date.now() - (j.endedAt ?? 0) < 6 * 60_000).map((j) => j.by),
        ...(on ? [...typedTo].filter(([id, at]) => (id === lead ? nearMark(wolfNow()) : workOf(engine.state.settings.team, id) === 'auto') && Date.now() - at < 10 * 60_000).map(([id]) => id) : []),
      ]
    },
    wolf: () => {
      const w = wolfNow()
      return w?.alone ? { id: w.lead, near: nearMark(w) } : null
    },
    changed: (v) => {
      team.stand()
      send(IPC.usage, v)
      wearBars()
      plansOnPhone.changed()
      answers.look()
      if (!v.reading.length) sessionsForPhone()
    },
    free: () => !quitting && !engine.away && !dark && !engine.state.settings.gaming && ownLeagueMatchNow() !== true && powerMonitor.getSystemIdleTime() < 300,
    wants: () => engine.state.settings.unusedNotice,
    say: (text) => sayOut({ phase: 'done', text, stay: 9000, immersive: true }),
    listen: skydiveHere() ? (seen) => micWatch(SKYDIVE_MS, seen) : undefined,
  })
  // The titles of the sessions and of the work go along only where that is turned on and there is a phone, or a browser,
  // to show them: else the server gets the figures alone. Looked at again every ten minutes.
  let phones = { of: '', at: 0, any: false }
  const onPhone = (): boolean => {
    const of = session?.user.email ?? ''
    if (of !== phones.of) phones = { of, at: 0, any: false }
    if (of && Date.now() - phones.at > 10 * 60_000) {
      phones.at = Date.now()
      const mine = phones
      void (asAccount('/auth/sessions') as Promise<SignedIn>).then(({ devices }) => {
        // A browser names no system.
        const any = devices.some((d) => !d.here && (d.system === 'ios' || d.system === null))
        if (mine !== phones || any === phones.any) return
        phones.any = any
        plansOnPhone.changed()
      }, () => {})
    }
    return phones.any
  }
  // The same, for the phone, which can run none of those programs.
  const plansOnPhone = aiReporter({ api: config.apiUrl, device: deviceId, name: device.name, token: () => session?.token ?? null, on: () => engine.state.settings.plansOnPhone, view: () => usage.view(), team: () => (engine.state.settings.titlesOnPhone && onPhone() ? team.view() : null), off: () => (clerk.locked ? [] : PLAN_IDS.flatMap((id) => {
    const v = vacationIn(engine.state.settings, id, usage.view(), Date.now())
    return v ? [{ id, until: v.until, ...(v.lead ? { lead: v.lead } : {}) }] : []
  })) })
  // One of the AIs leads the others (team.ts), and the sessions they all have on this computer.
  const team = makeTeam({
    dataDir,
    team: teamNow,
    askers: () => engine.state.settings.voice.askers,
    plans,
    usage: () => usage.view(),
    spent: () => void usage.look('plans'),
    fresh: (ids, after) => usage.fresh(ids, after),
    sessions: () => allSessions({ codex: () => plans.threads() }),
    changed: (v) => {
      send(IPC.team, v)
      plansOnPhone.changed()
      // An update may have waited for the last of them.
      if (!v.jobs.some((j) => j.state === 'runs')) onFieldMode?.()
    },
    say: (text) => sayOut({ phase: 'done', text, stay: 6000 }),
  })
  lockChanged = () => {
    if (app.isPackaged) void team.settle()
    team.stand()
  }
  // Nobody looks at them here while somebody may on a phone: they are read with the plans, now and then.
  let sessionsAt = 0
  const sessionsForPhone = () => {
    if (!engine.state.settings.plansOnPhone || !engine.state.settings.titlesOnPhone || Date.now() - sessionsAt < 5 * 60_000) return
    sessionsAt = Date.now()
    void team.look()
  }
  ipcMain.handle(IPC.teamGet, () => team.view())
  ipcMain.handle(IPC.teamLook, () => team.look())
  ipcMain.on(IPC.teamStop, (_e, id: string) => void team.stop(id))
  ipcMain.on(IPC.teamAgain, () => void team.again())
  ipcMain.on(IPC.teamOpen, (_e, by: PlanId, id: string) => {
    const link = sessionLink(by, String(id))
    if (link) void shell.openExternal(link).catch((err: Error) => {
      log.warn('[team]', `a session of ${by} did not open:`, err.message)
      say({ phase: 'done', text: `${by === 'claude' ? "Claude's app" : 'The ChatGPT app'} did not open` })
    })
  })
  // Its bars under the tomato, where there is a plan to show, and right of them, for an admin, what Mayorly's own AI key has cost.
  const wearBars = () => overlay.setWorn({ under: engine.state.settings.planBars ? linesUnder(planBars(usage.view(), Date.now()).length, !!house.view()) : 0 })
  const house = makeHouseCost({
    ask: () => adminCosts(config.apiUrl, session?.token ?? null),
    wants: () => {
      const { free } = clerk.public()
      return engine.state.settings.planBars && !!free?.signedIn && !!free.admin
    },
    pace,
    changed: (k) => {
      send(IPC.adminKey, k)
      wearBars()
    },
  })
  adminChanged = house.settle
  ipcMain.handle(IPC.usageGet, () => usage.view())
  ipcMain.handle(IPC.usageLook, (_e, anew: boolean) => usage.look(anew === true))
  ipcMain.on(IPC.usageOpen, (_e, id: UsageId) => {
    const page = Object.hasOwn(USAGE_PAGE, id) ? USAGE_PAGE[id] : null
    if (page) void shell.openExternal(page)
  })
  const asking = () => engine.state.settings.voice
  const letSee = () => void pictures.ask().catch((err: unknown) => log.warn('[ask]', 'the screen:', err instanceof Error ? err.message : String(err)))
  const answers = makeAnswers({
    dataDir,
    home: () => overlay.display().workArea,
    free: () => (engine.state.settings.hudSide === 'right' ? 'left' : 'right'),
    tz: () => engine.state.settings.calendar.tz || machineZone(),
    how: () => ({ web: asking().askWeb, screen: asking().askScreen !== 'off' }),
    look: () => pictures.take(asking().askScreen === 'main' ? 'main' : 'active'),
    answer: (q, tell, signal, to) => {
      const { askModel: pick, askWith: how } = asking()
      return askWhoever({ plans, pick, how, keys: (model, on) => clerk.answer(q, how, (b) => on(b.kind === 'by' ? { ...b, by: 'your API key' } : b), signal, model) }, q, tell, signal, to ?? (asking().askModel ? null : ais.here()))
    },
    about: () => ({
      canSay: voice.status().phase === 'on' && !!voice.status().speaks, hears: voice.status().phase === 'on' && !voice.light().deaf && asking().triggers.some((t) => t.does === 'ask' && !!t.words), text: engine.state.settings.text.deck, sound: engine.state.settings.sound,
      who: { pick: asking().askModel, with: asking().askWith, plans: plans.status(), keys: clerk.models().map((id) => ({ id, name: modelName(id) })), screen: asking().askScreen, sees: pictures.sees(), place: asking().askPlace, round: ais.rows(), by: asking().askBy, next: ais.next() },
    }),
    set: (patch) => {
      engine.dispatch({ type: 'settings/update', patch: { voice: { ...asking(), ...patch } } })
      // Turned on, it asks macOS there and then, while they know why.
      if (patch.askScreen && patch.askScreen !== 'off') letSee()
    },
    check: (anew) => {
      void plans.look(anew)
      void pictures.check()
    },
    letSee,
    listen: (on) => voice.asked(on),
    setUp: (id) => void plans.setUp(id).catch((err: unknown) => log.warn('[ask]', 'setting it up:', err instanceof Error ? err.message : String(err))),
    tell: (who) => send(IPC.askWho, who),
    read: (pieces) => voice.read(pieces),
    reads: () => (!linux || LINUX.narration) && engine.state.settings.voice.talk && engine.state.settings.voice.speak,
    keys: () => command('aiKeys'),
    changed: () => voice.look(),
    covered: () => overlay.mode !== 'field',
    dark: () => dark,
    immersive: () => overlay.immersed,
    under: () => overlay.stayOver(),
  })
  overlay.onImmersive = () => answers.level()
  // Words of the person's own that press a shortcut (press.ts).
  const pressing = presser({
    ...HERE,
    // "Ask AI" into an AI's own box is a prompt to it like any other, known here before its Stop button shows.
    sent: (to) => {
      const ai = aiOf(to)
      if (ai) hearPrompt({ at: Date.now(), app: ai, manual: true, forYou: true }, false)
    },
  })
  // Whose turn it is to be asked, and how the question gets there (ais.ts, shared/ai/round.ts).
  const theirs = windowsOf(answers, pressing, { say: (text) => say({ phase: 'done', text, immersive: true }) })
  const ais = makeAis({
    dataDir, plans,
    askers: () => asking().askers,
    by: () => asking().askBy,
    picked: () => !!asking().askModel,
    usage: () => usage.view(),
    apps: () => ({ skydive: skydiveHere(), gemini: geminiHere() }),
    listens: () => Date.now() - (usage.view().spells?.at(-1)?.[1] ?? 0) < 2.5 * SKYDIVE_MS,
    window: answers,
    reach: (a, words) => linux ? Promise.resolve('Mayorly cannot type in other apps on Linux') : theirs.reach(a, words),
    say: (text) => say({ phase: 'done', text, immersive: true }),
  })
  // Commands said out loud (voice/service.ts, shared/voice.ts). Off until it is turned on in Settings.
  let trayAgain = () => {}
  const voice = makeVoiceService({
    engine, dataDir, seal, send,
    asking: async (fn) => {
      dialogOpen = true
      try {
        return await underMacDialog(fn)
      } finally {
        dialogOpen = false
      }
    },
    say: (text) => say({ phase: 'done', text, immersive: true }),
    board: (b) => overlay.voice(b),
    moment: (m) => strike(voiceImpact(m, engine.state), engine.state.settings.sound),
    changed: () => {
      trayAgain()
      answers.look()
    },
    capture: (line, landed, start) => void captureLine(line, start, landed),
    pickTask: (words, options) => clerk.pickTask(words, options),
    readers: () => clerk.readers(),
    understand: (room) => clerk.understand(room),
    more: (q, read) => clerk.more(q, read),
    answers: { ...theirs.answers, ask: (words, or, to) => (clerk.locked ? say({ phase: 'done', oops: true, text: clerk.waitsFor('ask')! }) : ais.ask(words, or, to)) },
    words: (own) => withNames(linux && !LINUX.press ? own.filter((t) => t.does === 'ask') : own, asking().askers, (id) => ais.rows().some((r) => r.id === id && r.is !== 'missing' && r.is !== 'keys')),
    press: theirs.press,
    presses: () => pressing.may(),
    letPress: () => openAccess(),
    tellMakers: (text) => (session ? toMakers({ text, screenshot: null }).then(() => null, (err) => (err instanceof Error ? err.message : String(err))) : Promise.resolve('sign in first, in Settings')),
    // You saw the streamer die too and said switch a beat after the rule had: one switch.
    grace: (a) => {
      const g = stream.grace(a)
      if (!g.drop) return null
      const what = g.by === 'ad' ? 'an ad break' : 'a death'
      log.info('[stream]', g.why)
      kept({ cause: 'voice', via: `Your switch let go: ${what} had just switched you` })
      return g.by === 'ad' ? 'Switched already: an ad break' : 'Switched already: the streamer died'
    },
    online: () => sync.current().phase === 'idle' || sync.current().phase === 'syncing',
    flush: () => void sync.flush(),
    poke: () => sync.poke(),
  })
  // The same typed into Do anything: whoever types it means Mayorly, so all of it counts (shared/tell.ts).
  const tell = makeTell({
    state: () => engine.state,
    now: Date.now,
    act: (actions) => {
      for (const a of actions) {
        if (isDeviceOnly(a, engine.state)) engine.dispatch(a)
        else engine.act(a, { cause: 'you', via: 'Asked for in words' })
      }
    },
    capture: (line, landed) => captureLine(line, false, landed),
    pickTask: (words, options) => clerk.pickTask(words, options),
    get understand() {
      return clerk.readers().names.length ? async (room: Room) => (await clerk.understand(room))?.steps ?? null : undefined
    },
    get more() {
      return clerk.readers().names.length ? async <T>(q: { system: string; prompt: string }, read: (text: string) => T | null) => (await clerk.more(q, read))?.answer ?? null : undefined
    },
    tellMakers: (text) => (session ? toMakers({ text, screenshot: null }).then(() => null, (err) => (err instanceof Error ? err.message : String(err))) : Promise.resolve('sign in first, in Settings, Account')),
  })
  // What is done by hand can be taken back: a task cleared, forty moved. The deck shows a line of it, the pet says what came of it.
  const undo = makeUndo({
    state: () => engine.state, ctx: () => ({ now: Date.now(), newId: randomUUID, random: Math.random, device: engine.deviceId }),
    act: (a) => engine.act(a, { cause: 'you', via: 'Undone' }), note: (n) => send(IPC.undoNote, fromGoogle ? { ...n, says: `${n.says}, in Google Calendar`, loud: true } : n),
  })
  engine.onAct((action, before) => undo.acted(action, before))
  const takeBack = (redo: boolean) => {
    const text = redo ? undo.redo() : undo.undo()
    say({ phase: 'done', text })
    return text
  }
  ipcMain.handle(IPC.undo, (_e, redo: unknown) => takeBack(redo === true))
  ipcMain.handle(IPC.tell, (_e, text: unknown, picked: unknown) => tell(String(text ?? '').slice(0, 1000), typeof picked === 'string' ? picked : undefined))
  // The trial that sets the level for starting a ledger goes to the log, line by line.
  clerk.onTuned = (lines) => {
    for (const line of lines) log.info('[clerk]', line)
  }
  // Tuned once per model, early, when the clerk is allowed to touch the shelf; and the shelf is
  // tidied a while after launch and then every few hours.
  // A key that comes back from its rest may file with another model, so that one is tuned too.
  const tune = () => {
    const c = engine.state.settings.clerk
    if (c.createLedgers || c.consolidate) clerk.ensureTuned()
  }
  setTimeout(async () => {
    // A key turned away before this launch, for a rate limit or a day ago, is tried again first.
    await clerk.heal(true)
    tune()
  }, 20_000)
  setInterval(() => void clerk.heal().then((back) => back > 0 && tune()), 2 * 60_000)
  setTimeout(() => void consolidate(), 2 * 60_000)
  setInterval(() => void consolidate(), 6 * 3_600_000)
  ipcMain.handle(IPC.getState, (e) => {
    // The HUD's page runs and asks for what to show: half a minute of that is a good start.
    // Asked once more as the app goes down, the window is no longer there to ask about.
    if (!overlay.win.isDestroyed() && e.sender === overlay.win.webContents) started?.loaded()
    return states.whole()
  })
  // Everything the pages send is something a person did here.
  ipcMain.handle(IPC.dispatch, (_e, action: Action) => {
    if (action.type === 'entry/capture') {
      const more = { day: action.day, notes: action.notes, files: action.files, asIs: action.asIs }
      return captureLine(action.text, !!action.start, undefined, undefined, more)
    }
    // You saw the streamer die too and pressed Alt+Q a beat after the rule switched: one switch.
    const g = stream.grace(action)
    if (g.drop) {
      log.info('[stream]', g.why)
      kept({ cause: 'you', via: `Your switch let go: ${g.by === 'ad' ? 'an ad break' : 'a death'} had just switched you` })
      say({ phase: 'done', text: g.by === 'ad' ? 'Switched already: an ad break' : 'Switched already: the streamer died' })
      return
    }
    if (isDeviceOnly(action, engine.state)) return engine.dispatch(action)
    const had = engine.state
    const done = engine.act(action)
    // A task put into a ledger by hand: what its line leaves out is filled in as the clerk answers.
    if (action.type === 'entry/add') void fillNew(filedSince(had, engine.state))
    return done
  })
  const aiCall = async (fn: () => Promise<unknown> | unknown) => {
    try {
      return await fn()
    } catch (err) {
      if (err instanceof KeyCheckError) throw new Error(`${err.code}: ${err.message}`)
      throw err
    }
  }
  ipcMain.handle(IPC.aiGet, () => {
    // Settings asking is a good moment to look for keys from another computer.
    void keySync.sync()
    return clerk.public()
  })
  ipcMain.handle(IPC.aiSweep, () => sweepTray())
  ipcMain.handle(IPC.aiCalibrate, () => aiCall(() => clerk.calibrate()))
  // Premium: Stripe's own page in the person's own browser. What came of it is asked of the server until it is known.
  ipcMain.handle(IPC.aiPremium, async (_e, act: 'buy' | 'manage' | 'look'): Promise<string | null> => {
    if (act === 'look') return clerk.refreshPremium().then(() => null)
    const had = !!clerk.premium()?.on
    try {
      await shell.openExternal(await clerk.premiumPage(act === 'manage' ? 'portal' : 'checkout'))
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
    void clerk.watchPremium().then((p) => p?.on && !had && sayOut({ phase: 'done', text: 'Premium is on. Thank you.', stay: 8000 }))
    return null
  })
  setInterval(() => void clerk.refreshPremium(), 6 * 3_600_000)
  // The clerk arranging the calendar: a request becomes a held proposal, previewed through pure
  // reduce; applying dispatches the real schedule/apply, which checks everything again.
  const proposals = new Map<string, { drafts: Draft[]; log: string; model: string; at: number }>()
  ipcMain.handle(IPC.aiArrange, async (_e, request: string): Promise<Arrangement | null> => {
    const text = String(request ?? '').trim()
    if (!text) return null
    if (!clerk.enabled()) {
      say({ phase: 'done', oops: true, text: clerk.waitsFor('orders') ?? 'Nobody to read that yet: sign in to an AI on the AI tab' })
      return null
    }
    const st = engine.state
    say({ phase: 'working', text: `Clerk is reading '${short(text)}'` })
    const answer = await clerk.arrange(text, describeForClerk(st, Date.now()), st.houseRules.map((r) => r.text))
    const parsed = answer ? parseAnswer(answer.text) : null
    if (!answer || !parsed) {
      say({ phase: 'done', oops: true, text: 'The clerk could not read that request' })
      return null
    }
    const now = Date.now()
    const live = engine.state
    const drafts = draftCommands(parsed, live, now)
    const ready = drafts.map((d) => d.command).filter((c): c is ClerkCommand => !!c)
    const ctx = { now, newId: () => randomUUID(), random: Math.random, device: device.id }
    const outcome = ready.length ? previewApply(live, ready, parsed.log, ctx) : { moved: 0, newLate: 0 }
    const id = randomUUID()
    proposals.set(id, { drafts, log: parsed.log || `clerk: arranged '${short(text)}'`, model: answer.model, at: now })
    for (const [k, p] of proposals) if (now - p.at > PROPOSAL_TTL_MS) proposals.delete(k)
    say({ phase: 'done', text: drafts.length ? `Clerk proposes ${drafts.filter((d) => d.line.ok).length} ${drafts.length === 1 ? 'change' : 'changes'}` : parsed.ask ? 'The clerk has a question' : 'The clerk found nothing to do' })
    return toArrangement(id, parsed.log || 'clerk: proposal ready', parsed.ask, drafts, live, outcome)
  })
  ipcMain.handle(IPC.aiApplyArrangement, (_e, id: string, picks: Record<string, string>) => {
    const p = proposals.get(String(id))
    if (!p || Date.now() - p.at > PROPOSAL_TTL_MS) return false
    const now = Date.now()
    const commands: ClerkCommand[] = []
    for (const d of p.drafts) {
      if (!d.line.ok) continue
      const c = fillDraft(d, picks && typeof picks === 'object' ? picks : {}, engine.state, now)
      if (c) commands.push(c)
    }
    proposals.delete(String(id))
    if (commands.length === 0) return false
    engine.act({ type: 'schedule/apply', commands, log: p.log, model: p.model })
    return true
  })
  ipcMain.on(IPC.aiDiscardArrangement, (_e, id: string) => void proposals.delete(String(id)))
  ipcMain.handle(IPC.aiPickGlyph, (_e, name: string, criterion: string, options: string[], taken: string[]) =>
    clerk.pickGlyph(String(name), String(criterion), Array.isArray(options) ? options.map(String) : [], Array.isArray(taken) ? taken.map(String) : []))
  ipcMain.handle(IPC.aiAddKey, (_e, key: string) => aiCall(async () => {
    const pub = await clerk.addKey(String(key))
    void sweepTray({ quiet: true })
    return pub
  }))
  ipcMain.handle(IPC.aiRemoveKey, (_e, id: string) => clerk.removeKey(String(id)))
  ipcMain.handle(IPC.aiSyncSetup, (_e, passphrase: string) => aiCall(async () => {
    await keySync.setup(String(passphrase))
    return clerk.public()
  }))
  ipcMain.handle(IPC.aiSyncUnlock, (_e, passphrase: string) => aiCall(async () => {
    await keySync.unlock(String(passphrase))
    return clerk.public()
  }))
  ipcMain.handle(IPC.aiSyncReset, () => aiCall(async () => {
    await keySync.reset()
    return clerk.public()
  }))
  ipcMain.handle(IPC.aiRecheckKey, (_e, id: string) => clerk.recheckKey(String(id)))
  ipcMain.handle(IPC.aiPreferredModel, (_e, id: string, model: string | null) => clerk.setPreferredModel(String(id), model))
  ipcMain.handle(IPC.aiPreferredProvider, (_e, provider: AiProvider | null) => clerk.setPreferredProvider(provider))
  // Set once the update prompt exists: a panel closing is when a waiting prompt may show.
  let onFieldMode: (() => void) | null = null
  // A screenshot taken while the deck is open is offered to the deck as feedback.
  const shots = screenshotWatch((dataUrl) => send(IPC.feedbackShot, dataUrl))
  app.on('before-quit', () => shots.stop())
  ipcMain.on(IPC.setMode, (_e, mode: UiMode) => {
    overlay.setMode(mode)
    answers.level()
    shots.deck(mode === 'deck')
    if (mode === 'plus') armsOn()
    else armsOff()
    if (mode === 'field') {
      news.closed()
      onFieldMode?.()
    }
  })
  ipcMain.on(IPC.setHit, (_e, hit: boolean) => overlay.setHit(hit))

  // Account and sync. The session lives encrypted in userData; the sync loop pushes
  // this machine's state and takes the server's when another machine wrote first.
  const sessions = new SessionStore(dataDir, seal)
  // What stands between this computer and the account is said once by the pet too, since nobody opens Settings to look.
  const syncTold = join(dataDir, 'sync-told.json')
  const tellSync = (st: SyncStatus) => {
    const tell = petOfSync(st, Date.now())
    if (!tell) return
    const what = tell.key
    try {
      if (existsSync(syncTold) && JSON.parse(readFileSync(syncTold, 'utf8')).told === what) return
      writeFileSync(syncTold, JSON.stringify({ told: what }))
    } catch { /* said once more */ }
    log.warn('[sync]', what.split(':')[0], st.message)
    setTimeout(() => say({ phase: 'done', oops: true, stay: 9000, text: tell.text }), 3000)
  }
  // Asked before the sync takes the save (sentTitles, below).
  const asWritten = store.opened?.raw
  let session = accountsConfigured() ? sessions.load() : null
  const sender = () => session ? createHash('sha256').update(session.user.email).digest('hex') : undefined
  const feedbackPlatform = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : process.platform
  const feedback = desktopFeedback(dataDir, (row) => sendFeedback(config.apiUrl,
    row.sender && row.sender === sender() ? session?.token ?? null : null, feedbackPlatform, `${BUILD.version} (${BUILD.commit})`, row),
    (text, oops) => say({ phase: 'done', text, oops, stay: 9000 }))
  setTimeout(feedback.wake, 10_000)
  powerMonitor.on('resume', feedback.wake)
  let syncFailed = false
  const sync = new Sync(engine, config.apiUrl, dataDir, (st) => {
    send(IPC.sync, st)
    tellSync(st)
    if (st.phase === 'error') syncFailed = true
    if (st.phase === 'idle' && syncFailed) {
      syncFailed = false
      feedback.wake()
    }
  }, hostname().replace(/\.local$/, ''), () => net.isOnline())
  if (sentTitles(asWritten, !!session)) engine.dispatch({ type: 'settings/update', patch: { titlesOnPhone: true } })
  const setSession = (s: typeof session) => {
    session = s
    if (s) sessions.save(s)
    else sessions.clear()
    sync.setSession(s?.token ?? null)
    keySync.setSession(s?.token ?? null)
    taskFiles.session()
    void clerk.refreshFree()
    plansOnPhone.changed()
    send(IPC.account, s?.user ?? null)
  }
  sync.onExpired = () => setSession(null)
  sync.onRefreshed = (token) => {
    if (!session) return
    session = { ...session, token }
    sessions.save(session)
    keySync.setToken(token)
  }
  // Ten free filings on Mayorly's own key for a signed-in account with no key of its own.
  if (config.apiUrl) clerk.setFreeLink({ apiUrl: config.apiUrl, token: () => session?.token ?? null })
  if (session) {
    sync.setSession(session.token)
    keySync.setSession(session.token)
  }
  // What the other devices and the agents did while this one slept, without waiting for the poll.
  powerMonitor.on('resume', () => sync.poke())
  // The pictures and files on tasks: kept beside the save, sent and fetched by themselves (shared/filesync.ts).
  const fileStore = new TaskFiles(dataDir)
  const taskFiles: FileSync = new FileSync({
    store: fileStore, api: config.apiUrl, token: () => session?.token ?? null, state: () => engine.state, sha: shaOf,
    expired: () => sync.expired(), changed: () => send(IPC.filesMoved, null),
  })
  engine.on(() => taskFiles.look())
  taskFiles.look()
  powerMonitor.on('resume', () => taskFiles.look())
  const tidyFiles = () => void taskFiles.tidy().then((n) => n && log.info('[files]', `${n} no task has named for a month: gone`), (err) => log.warn('[files]', 'could not tidy up:', err instanceof Error ? err.message : String(err)))
  setTimeout(tidyFiles, 5 * 60_000)
  setInterval(tidyFiles, 24 * 3_600_000)
  ipcMain.handle(IPC.filesKeep, (_e, bytes: Uint8Array) => {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > KEEP_MAX.computer) throw new Error('This file cannot be kept.')
    return taskFiles.keep(bytes)
  })
  ipcMain.handle(IPC.filesRead, (_e, id: string) => taskFiles.read(String(id)))
  ipcMain.handle(IPC.filesStands, async (_e, ids: string[]): Promise<{ signedIn: boolean; of: Record<string, FileStands> }> => {
    await taskFiles.ready
    return { signedIn: !!session, of: taskFiles.stands(ids.filter(isFileId)) }
  })
  ipcMain.on(IPC.filesRetry, () => taskFiles.hurry())
  ipcMain.handle(IPC.filesPick, async () => {
    dialogOpen = true
    try {
      const r = await openDialog({ title: 'Add pictures or files', properties: ['openFile', 'multiSelections'] })
      if (r.canceled || !r.filePaths.length) return null
      return await Promise.all(r.filePaths.slice(0, FILES_MOST + 1).map(async (path) => {
        const { size } = statSync(path)
        return { name: basename(path), size, bytes: size > KEEP_MAX.computer ? null : await readFile(path) }
      }))
    } finally {
      dialogOpen = false
    }
  })
  ipcMain.handle(IPC.filesSave, async (_e, f: FileRef) => {
    const bytes = await taskFiles.read(f.id)
    dialogOpen = true
    try {
      const r = await saveDialog({ title: 'Save a copy', defaultPath: join(app.getPath('downloads'), safeName(f.name)) })
      if (r.canceled || !r.filePath) return false
      await writeFile(r.filePath, bytes)
      return true
    } finally {
      dialogOpen = false
    }
  })
  ipcMain.handle(IPC.filesShow, async (_e, f: FileRef) => {
    const at = await fileStore.copy(f, await taskFiles.read(f.id), false)
    if (at) shell.showItemInFolder(at)
  })
  // Never a program: opened as what its bytes are, whatever it is called (openAs in shared/files.ts).
  ipcMain.handle(IPC.filesOpen, async (_e, f: FileRef) => {
    const at = await fileStore.copy(f, await taskFiles.read(f.id), true)
    if (!at) throw new Error('Only pictures, PDFs and text are opened from here. Save it, and open it from there.')
    const why = await shell.openPath(at)
    if (why) throw new Error(why)
  })
  const filesFolder = () => (filesNamed(engine.state).size ? fileStore.dir : null)
  ipcMain.handle(IPC.filesFolder, filesFolder)
  overlay.win.webContents.on('did-finish-load', () => {
    send(IPC.account, session?.user ?? null)
    send(IPC.sync, sync.current())
  })
  ipcMain.handle(IPC.getLayout, () => overlay.layout())
  ipcMain.on(IPC.setCaption, (_e, text: string | null, style?: CaptionStyle) => overlay.setCaption(text, CAPTION_STYLES.find((x) => x === style)))
  ipcMain.handle(IPC.accountsAvailable, () => accountsConfigured())
  ipcMain.handle(IPC.getAccount, () => session?.user ?? null)
  ipcMain.handle(IPC.signIn, async () => {
    const s = await signInWithGoogle()
    setSession(s)
    return s.user
  })
  ipcMain.handle(IPC.signOut, () => setSession(null))
  ipcMain.handle(IPC.signOutEverywhere, async () => {
    if (!session) return
    const res = await fetch(`${config.apiUrl}/auth/signout-all`, { method: 'POST', headers: { Authorization: `Bearer ${session.token}` } })
    if (!res.ok && res.status !== 401) throw new Error(`The server answered ${res.status}`)
    setSession(null)
  })
  // The plan's feed address: the server keeps one secret token per account; the address is
  // the API's own, so a subscriber reads the plan straight from it.
  const addressToken = async (op: AddOp, { path, method }: { path: string; method: string }): Promise<string | null> => {
    if (!session) throw new Error('Sign in first')
    const res = await fetch(`${config.apiUrl}${path}`, { method, headers: { Authorization: `Bearer ${session.token}` } })
    if (res.status === 401) {
      sync.expired()
      throw new Error('The session has ended. Sign in again.')
    }
    if (!res.ok) throw new Error(`The server answered ${res.status}`)
    if (op === 'drop') return null
    return ((await res.json()) as { token?: string | null }).token ?? null
  }
  ipcMain.handle(IPC.calFeed, async (_e, op: AddOp) => {
    const token = await addressToken(op, { ...addRequest(op), path: op === 'rotate' ? '/cal/feed/rotate' : '/cal/feed' })
    return token ? `${config.apiUrl}/cal/${token}.ics` : null
  })
  // The other address of theirs: it adds a task and can do nothing else.
  ipcMain.handle(IPC.addAddress, async (_e, op: AddOp) => addAddress(config.apiUrl, await addressToken(op, addRequest(op))))
  ipcMain.on(IPC.log, (_e, level: string, message: string) => (level === 'error' ? log.error : log.warn)('[renderer]', String(message).slice(0, 2000)))
  ipcMain.handle(IPC.linkPhone, async () => {
    if (!session) throw new Error('Sign in first')
    const res = await fetch(`${config.apiUrl}/auth/link`, { method: 'POST', headers: { Authorization: `Bearer ${session.token}` } })
    if (res.status === 401) {
      sync.expired()
      throw new Error('The session has ended. Sign in again.')
    }
    if (!res.ok) throw new Error(`The server answered ${res.status}`)
    return (await res.json()) as { code: string; expiresAt: string }
  })
  // The admin page: the server checks the session is an admin's; a change is logged, never the email.
  ipcMain.handle(IPC.adminPeople, () => adminPeople(config.apiUrl, session?.token ?? null))
  ipcMain.handle(IPC.adminCosts, () => house.read())
  ipcMain.handle(IPC.adminKeyGet, () => house.view())
  ipcMain.handle(IPC.adminAdd, async (_e, email: string) => {
    await adminAdd(config.apiUrl, session?.token ?? null, String(email ?? ''))
    log.info('[admin] added a member')
  })
  ipcMain.handle(IPC.adminRemove, async (_e, email: string) => {
    await adminRemove(config.apiUrl, session?.token ?? null, String(email ?? ''))
    log.info('[admin] removed a member')
  })
  function toMakers(draft: FeedbackDraft, replace?: string, saved?: (id: string) => void) {
    return feedback.submit({ ...draft, sender: sender() }, replace, saved)
  }
  ipcMain.handle(IPC.sendFeedback, (e, d: FeedbackDraft, replace?: string, request?: string) =>
    toMakers({ text: String(d?.text ?? '').slice(0, 8000), screenshot: typeof d?.screenshot === 'string' ? d.screenshot : null }, replace,
      (id) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.feedbackSaved, { request, id }) }))
  ipcMain.on(IPC.feedbackLeft, (_e, id: string) => feedback.left(id))
  ipcMain.handle(IPC.pendingFeedback, () => feedback.pending())
  ipcMain.handle(IPC.discardFeedback, (_e, id: string) => feedback.discard(id))
  ipcMain.handle(IPC.feedbackHistory, async () => {
    const token = session?.token ?? null
    const r = await feedbackHistory(config.apiUrl, token)
    // The session this was asked with is over, as linkPhone finds out: unless another came meanwhile.
    if (!r.ok && r.ended && token && session?.token === token) sync.expired()
    return r
  })
  // Who is signed in to the account, and one of them signed out.
  const asAccount = async (path: string, method = 'GET') => {
    if (!session) throw new Error('Sign in first')
    const res = await fetch(`${config.apiUrl}${path}`, { method, headers: { Authorization: `Bearer ${session.token}` } })
    if (res.status === 401) {
      sync.expired()
      throw new Error('The session has ended. Sign in again.')
    }
    if (!res.ok) throw new Error(`The server answered ${res.status}`)
    return res.json()
  }
  // The ledgers shared by a link (shared/share.ts). The links are the server's and in no file here.
  ipcMain.handle(IPC.share, async (_e, ask: ShareAsk): Promise<ShareSaid> => {
    if (!session) return { error: 'Sign in first.' }
    const { path, ...how } = shareRequest(ask)
    try {
      const res = await fetch(`${config.apiUrl}${path}`, { ...how, headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15_000) })
      if (res.status === 401) {
        sync.expired()
        return { error: 'The session has ended. Sign in again.' }
      }
      const said = shareSaid(res.status, await res.json().catch(() => null))
      // The page shows what the server has: a ledger written a moment ago goes there now, not with the next push.
      if (ask.do === 'set' && 'shares' in said) void sync.flush()
      return said
    } catch {
      return { error: 'Mayorly could not be reached. Try again with a connection.' }
    }
  })
  // The tokens of the API (shared/api.ts): one made here is on the screen once and in no file or log.
  ipcMain.handle(IPC.api, async (_e, ask: ApiAsk): Promise<ApiSaid> => {
    if (!session) return { error: 'Sign in first.' }
    const { path, ...how } = apiRequest(ask)
    try {
      const res = await fetch(`${config.apiUrl}${path}`, { ...how, headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) })
      if (res.status === 401) {
        sync.expired()
        return { error: 'The session has ended. Sign in again.' }
      }
      return apiSaid(res.status, await res.json().catch(() => null))
    } catch {
      return { error: 'Mayorly could not be reached. Try again with a connection.' }
    }
  })
  ipcMain.handle(IPC.signedIn, () => asAccount('/auth/sessions') as Promise<SignedIn>)
  ipcMain.handle(IPC.endSession, async (_e, id: string) => void (await asAccount(`/auth/sessions/${encodeURIComponent(id)}`, 'DELETE')))
  ipcMain.handle(IPC.deleteAccount, async () => {
    if (!session) return
    const res = await fetch(`${config.apiUrl}/account`, { method: 'DELETE', headers: { Authorization: `Bearer ${session.token}` } })
    if (!res.ok && res.status !== 401) throw new Error(`The server answered ${res.status}`)
    setSession(null)
  })
  ipcMain.handle(IPC.getInfo, () => ({ version: BUILD.version, platform: process.platform, arch: process.arch, dataDir, packaged: app.isPackaged, commit: BUILD.commit, builtAt: BUILD.builtAt, device: device.id, region: regionHere(), wayland: linux && wayland(process.env) }))
  feeds.start()
  planOut.start()
  ipcMain.handle(IPC.getBuild, () => BUILD)
  ipcMain.handle(IPC.whatsNew, whatsNew)
  ipcMain.handle(IPC.newsTime, () => news.time())
  ipcMain.on(IPC.seenBuild, () => {
    log.info('[notes]', 'what changed was closed')
    notes.close()
  })
  const exportState = async () => {
    dialogOpen = true
    try {
      const r = await saveDialog({ title: 'Export Mayorly data', defaultPath: `Mayorly-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] })
      if (r.canceled || !r.filePath) return null
      writeFileSync(r.filePath, JSON.stringify({ app: 'mayorly', exportedAt: new Date().toISOString(), ...(filesFolder() ? { files: FILES_ELSEWHERE } : {}), state: accountCopy(engine.state) }, null, 2))
      return r.filePath
    } finally {
      dialogOpen = false
    }
  }
  ipcMain.handle(IPC.exportState, exportState)
  // A list on paper: a page of its own that is never shown and runs nothing, so neither the deck nor the pet is printed. Off a Mac it is the overlay's, or its dialog would open beneath that.
  ipcMain.handle(IPC.print, async (_e, html: string) => {
    if (dialogOpen) return
    const page = new BrowserWindow({ show: false, ...(process.platform === 'darwin' ? {} : { parent: overlay.win }), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } })
    const print = () => new Promise<void>((done, no) => page.webContents.print({}, (ok, why) => (ok || /cancel/i.test(why) ? done() : no(new Error(why)))))
    dialogOpen = true
    try {
      await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
      await (process.platform === 'darwin' ? underMacDialog(print) : print())
    } catch (err) {
      say({ phase: 'done', oops: true, must: true, text: `Could not print: ${err instanceof Error ? err.message : err}` })
    } finally {
      dialogOpen = false
      page.destroy()
    }
  })
  // Files of another app: read here, looked over in the card (deck/ImportCard.tsx), carried out below.
  const importDevice = { platform: process.platform, home: app.getPath('home'), temp: app.getPath('temp'), local: process.env.LOCALAPPDATA, roaming: process.env.APPDATA, programs: process.env.ProgramFiles }
  let listening: AbortController | undefined
  const moveIn = claims(config.apiUrl)
  ipcMain.on(IPC.holdImport, (_, on) => { importing = on === true })
  ipcMain.handle(IPC.found, () => ({ platform: importDevice.platform, ids: found(importDevice) }))
  ipcMain.handle(IPC.local, (_, id, here) => {
    const read = () => inWorker(id, importDevice, here)
    return process.platform === 'darwin' ? asks(read) : read()
  })
  ipcMain.handle(IPC.enabled, () => moveIn.enabled())
  ipcMain.on(IPC.cancelImport, () => listening?.abort())
  ipcMain.handle(IPC.signImport, (_, id, challenge) => {
    if (!config.apiUrl || !signIns.includes(id) || !/^[\w-]{43}$/.test(challenge)) throw new Error('Could not start sign-in')
    importing = false
    // Even a quick Enter should let the browser take the focus during the deck's opening animation.
    opened = 0
    listening?.abort()
    listening = new AbortController()
    return loopback({
      path: '/movein', done: 'Done.', wait: 600000, signal: listening.signal,
      open: (port) => shell.openExternal(signInUrl(config.apiUrl, id, challenge, port)),
    })
  })
  ipcMain.handle(IPC.claimImport, (_, verifier, code) => moveIn.claim(verifier, code))
  ipcMain.handle(IPC.pickImport, async (): Promise<ImportFile[] | null> => {
    dialogOpen = true
    try {
      const r = await openDialog({ title: 'Import tasks', filters: [{ name: 'Tasks from another app', extensions: IMPORT_TYPES }, { name: 'All files', extensions: ['*'] }], properties: ['openFile', 'multiSelections'] })
      if (r.canceled || !r.filePaths.length) return null
      return await openFiles(r.filePaths.map((path) => ({
        name: basename(path), size: statSync(path).size, arrayBuffer: async () => Uint8Array.from(readFileSync(path)).buffer,
      })))
    } finally {
      dialogOpen = false
    }
  })
  ipcMain.handle(IPC.runImport, (_e, actions: PlanAction[]) => {
    engine.snapshot('before-import')
    for (const a of actions) engine.act(a as Action, { cause: 'import', via: 'Imported tasks' })
  })
  ipcMain.handle(IPC.importOwn, (_e, raw: unknown, how: 'merge' | 'replace') => {
    const file = migrate(raw)
    if (!file) return { ok: false, message: 'That file is not a Mayorly export.' }
    engine.snapshot('before-import')
    // The file goes in as the copy that has not heard of anything since: `sync/merge` would have it the other way round, and an old title would win.
    const state = how === 'replace' ? asBack(file, engine.state, Date.now()) : mergeStates(file, engine.state, null, engine.deviceId)
    const had = engine.state.entries.length
    engine.dispatch({ type: 'sync/replace', state }, { cause: 'import', via: 'Imported a save' })
    return { ok: true, message: how === 'replace' ? `Imported ${state.entries.length} tasks and ${state.ledgers.length} ledgers. The copy from before is in backups.` : `Merged. ${engine.state.entries.length - had} tasks were not here. The copy from before is in backups.` }
  })
  // The copies there are, by hand: which, what is in one, and one put back (restore.ts).
  const copies = copyKeeper({
    backups: store.backups, names: () => store.list(), state: () => engine.state, account: () => !!session, ask: asAccount,
    keep: () => engine.snapshot('before-restore'),
    take: (state) => void engine.dispatch({ type: 'sync/replace', state }, { cause: 'import', via: 'Put a copy back' }),
  })
  ipcMain.handle(IPC.copyList, () => copies.list())
  ipcMain.handle(IPC.copyLook, (_e, id: string) => copies.look(String(id)))
  ipcMain.handle(IPC.copyPutBack, (_e, id: string) => copies.putBack(String(id)))
  const exportAs = async (kind: ExportKind): Promise<string | null> => {
    dialogOpen = true
    try {
      const { name, text } = exported(engine.state, kind, Date.now())
      const ext = kind === 'markdown' ? 'md' : 'csv'
      const r = await saveDialog({ title: 'Export', defaultPath: name, filters: [{ name: ext === 'md' ? 'Markdown' : 'CSV', extensions: [ext] }] })
      if (r.canceled || !r.filePath) return null
      writeFileSync(r.filePath, text)
      return r.filePath
    } finally {
      dialogOpen = false
    }
  }
  ipcMain.handle(IPC.exportAs, (_e, kind: ExportKind) => exportAs(kind))
  const saidExport = (file: string | null) => void (file && say({ phase: 'done', text: `Exported to ${basename(file)}` }))

  const hear = (events: HudEvent[]) => {
    send(IPC.events, events)
    // macOS: the coins fly across the screen in the effects window; Windows draws them in the overlay. A couch block's
    // coin, taken: the same counter, counting down.
    if (!petWindow || overlay.mode !== 'field') return
    const { tokens, settings } = engine.state
    for (const ev of events) if ((ev.type === 'harvest' || ev.type === 'spend' || ev.type === 'refund') && ev.tokens > 0) overlay.cashIn(ev.tokens, tokens.reduce((n, t) => n + t.amount, 0), settings.sound, ev.type === 'spend')
  }
  let quitting = false
  // What the desk looked like before each step, for the moments only a change shows (a pause, a rest ending).
  let seen = deskSeen(engine.state)
  engine.on((state, all, late) => {
    states.tell()
    // A block that ended hours ago, while the computer slept, rings nothing now: it is said in a line instead.
    const events = all.filter((ev) => Date.now() - ev.at < LATE_MS)
    if (events.length < all.length) sayMissed()
    // Under the black of a forced eye break nobody hears or sees it: a moment later, then.
    if (eyes.forced()) unheard.push(...events)
    else if (events.length) hear(events)
    for (const ev of events) {
      if (ev.type === 'clerk-wonders') void ask(ev)
      // The HUD is hidden: the desk still speaks, through the system.
      if ((ev.type === 'block' || ev.type === 'sitting-end') && !overlay.win.isVisible()) notify(ev)
    }
    // Something happened on the desk (a switch, a task done, a rest ending...): it hits the screen in
    // the style chosen for that moment, from the tomato, on every screen when asked (shared/impact.ts).
    const hit = engine.away || late || events.length < all.length ? null : impactFor(events, seen, state, device.id)
    seen = deskSeen(state)
    strike(hit, state.settings.sound)
    warmFor(state)
    showChore(state)
  })
  // A block's end is known ahead, and a window made only then would lose the beginning of what it plays.
  let warming: NodeJS.Timeout | null = null
  let warmAt: number | null = null
  function warmFor(s: MayorlyState) {
    const end = s.desk.status === 'running' && s.desk.device?.id === device.id && !s.settings.gaming ? blockEndsAt(s) : null
    if (end === warmAt) return
    warmAt = end
    if (warming) clearTimeout(warming)
    warming = end === null ? null : setTimeout(() => overlay.warmEffects(), Math.max(0, end - Date.now() - 6000))
  }
  // Nothing rolls over a game: not in gaming mode, not while a League match of yours runs. Nor over the black of an eye break.
  function strike(hit: Impact | null, sounds = false): boolean {
    const { gaming, impact } = engine.state.settings
    if (!hit || quitting || gaming || ownLeagueMatchNow() === true || eyes.up()) return false
    // What was on the screen, for when somebody asks why it had that colour: the moment, never what the task is called.
    console.info('[impact]', hit.moment, hit.style, hit.color, ...(hit.parts ?? []).map((p) => `${p.code} ${Math.round(p.ms / 60_000)}`))
    overlay.impact(hit, impact.words, sounds)
    return impact.words
  }
  // The chore a rest asks for, beside the pet of the computer that runs the desk, and never over a game.
  let choreGoes: NodeJS.Timeout | null = null
  // What rings (shared/ringer.ts): a card beside the pet until it is answered, in the chore's place and before it. Over
  // a game, in Immersive and with the HUD hidden it is a line and a sound, and the card waits.
  const RING_FILE = join(dataDir, 'reminders.json')
  const RING_KEYS = { main: 'Alt+Shift+Enter', later: 'Alt+Shift+Backspace' }
  const inGame = () => engine.state.settings.gaming || !!league.playing()
  let ringsNow: RingsShow = { up: [], fresh: null, keys: null }
  let ringKeys = false
  /** The two keys are Mayorly's only while something rings, and never in a game. */
  const holdRingKeys = (on: boolean) => {
    if (on === ringKeys) return
    ringKeys = on
    if (!on) return Object.values(RING_KEYS).forEach((k) => globalShortcut.unregister(k))
    const first = (how: (r: RingsShow['up'][number]) => RingAnswer) => () => ringsNow.up[0] && answerRing(ringsNow.up[0].id, how(ringsNow.up[0]))
    globalShortcut.register(RING_KEYS.main, first(mainAnswer))
    globalShortcut.register(RING_KEYS.later, first(() => 'later'))
  }
  const ringer = new Ringer({
    state: () => engine.state, now: () => Date.now(), free: () => !engine.away && !eyes.up() && !quitting,
    load: () => {
      try {
        return JSON.parse(readFileSync(RING_FILE, 'utf8'))
      } catch {
        return null
      }
    },
    keep: (k) => {
      try {
        writeFileSync(`${RING_FILE}.tmp`, JSON.stringify(k))
        renameSync(`${RING_FILE}.tmp`, RING_FILE)
      } catch (err) {
        log.warn('[remind]', 'could not keep what has rung:', err instanceof Error ? err.message : String(err))
      }
    },
    log: (line) => log.info('[remind]', line),
    clock: clockHere,
    show: (up, fresh) => {
      holdRingKeys(up.length > 0 && !inGame())
      ringsNow = { up, fresh: fresh?.id ?? null, keys: ringKeys ? RING_KEYS : null }
      send(IPC.rings, ringsNow)
      ringsNow = { ...ringsNow, fresh: null }
      showChore(engine.state)
      if (fresh && (inGame() || overlay.immersed || !overlay.win.isVisible())) sayOut({ phase: 'done', text: `${fresh.alarm ? 'Alarm: ' : ''}${fresh.title}: ${fresh.says}`, stay: fresh.alarm ? 30_000 : 12_000, immersive: true, must: true })
    },
  })
  // A switch rule with a time in it is said as its time comes (shared/cuetime.ts), in a game too: that is where one forgets.
  let cueSeen: CueWatch | null = null
  setInterval(() => {
    ringer.tick()
    const r = cueStep(cueSeen, engine.state, Date.now())
    cueSeen = r.watch
    if (!r.says.length || engine.away || quitting || engine.state.desk.device?.id !== device.id) return
    log.info('[cue]', `${r.says.length === 1 ? 'a switch rule' : `${r.says.length} switch rules`} said at the time in it`)
    sayOut({ phase: 'done', text: r.says.map((x) => `Your rule: ${x}`).join('\n'), stay: 15_000, immersive: true, must: true, ring: true })
  }, 1000)
  const answerRing = (id: string, how: RingAnswer) => {
    const r = ringsNow.up.find((x) => x.id === id)
    if (!r) return
    const st = engine.state
    const entry = r.kind === 'event' ? undefined : st.entries.find((e) => e.id === r.of && e.doneAt === null)
    if (how === 'later') {
      if (!entry) return ringer.later(id, laterMin(r))
      engine.act({ type: 'entry/update', id: entry.id, patch: { remindAt: Date.now() + laterMin(r) * 60_000 } })
    }
    ringer.answer(id)
    // Answered here, it rings again nowhere. No act of a person's: it moves no desk and is nothing to undo.
    if (entry && how !== 'later' && ringsAgain(st, r)) engine.dispatch({ type: 'entry/update', id: entry.id, patch: { heard: Date.now() } })
    if (how === 'start' && entry) {
      const to = switchToAction(st, { kind: 'entry', entry }) ?? (onDeskId(st) === entry.id && st.desk.status !== 'running' ? { type: 'desk/resume' as const } : null)
      if (to) engine.act(to, { cause: 'you', via: 'Started from its reminder' })
    } else if (how === 'done' && entry) engine.act({ type: 'entry/complete', id: entry.id }, { cause: 'you', via: 'Done from its reminder' })
    else if (how === 'see') runCommand('go:Flow')
  }
  ipcMain.handle(IPC.ringsGet, () => ringsNow)
  ipcMain.on(IPC.ringAnswer, (_e, id: unknown, how: unknown) => typeof id === 'string' && ['ok', 'start', 'done', 'see', 'later'].includes(how as string) && answerRing(id, how as RingAnswer))
  app.on('before-quit', () => ringer.save())
  const showChore = (state: MayorlyState) => {
    if (choreGoes) clearTimeout(choreGoes)
    choreGoes = null
    if (ringsNow.up.length && !inGame()) return overlay.setChore(0, ringsNow.up.some((r) => r.alarm))
    const now = Date.now()
    const here = state.desk.device?.id === device.id && state.desk.heldAt === null
    const asked = here && !state.settings.gaming && !league.playing() ? shownChore(state, now) : null
    overlay.setChore(asked ? (asked.chore ? 0 : asked.others.length) : null)
    // One you did says so for a moment, then goes by itself, or the next one comes: nothing in the state changes then.
    if (asked?.done) choreGoes = setTimeout(() => showChore(engine.state), CHORE_DONE_MS + 20 - Math.max(0, now - asked.chore!.doneAt!))
  }
  showChore(engine.state)
  ipcMain.on(IPC.effectDone, (e, heard: unknown) => overlay.effectDone(e.sender, typeof heard === 'number' ? heard : undefined))
  ipcMain.on(IPC.impactPreview, (_e, moment: ImpactMoment, style: ImpactStyle) => {
    if (!IMPACT_STYLES.some((x) => x.id === style) || !IMPACT_MOMENTS.some((x) => x.id === moment) || style === 'off') return
    // The page that asks plays the moment's own sound, voice's too; what the style brings comes with it.
    overlay.impact(previewImpact(moment, style, engine.state), engine.state.settings.impact.words, moment !== 'asleep' && moment !== 'awake')
  })
  ipcMain.on(IPC.drawerClose, () => overlay.closeDrawer())
  ipcMain.on(IPC.immersiveToggle, () => overlay.toggleImmersive())
  ipcMain.on(IPC.switchLogClose, () => overlay.closeSwitchLog())
  ipcMain.on(IPC.moving, (_e, on: boolean) => overlay.setMoving(!!on))
  ipcMain.on(IPC.nudge, (_e, dx: number, dy: number) => overlay.nudge(Number(dx) || 0, Number(dy) || 0))
  ipcMain.on(IPC.placePet, (_e, x: number, y: number, sx?: number, sy?: number) => overlay.placeAt(Number(x), Number(y), Number(sx), Number(sy)))
  ipcMain.on(IPC.carryPet, (_e, dx: number, dy: number, done: boolean) => overlay.carryBy(Number(dx) || 0, Number(dy) || 0, !!done))
  ipcMain.on(IPC.petHeld, (_e, held: boolean) => overlay.setHeld(!!held))
  ipcMain.on(IPC.snap, (_e, corner: number) => {
    if (corner === 1 || corner === 2 || corner === 3 || corner === 4) overlay.snap(corner)
  })
  // MAYORLY_DEBUG: `kill -USR2 <pid>` previews the cash-in without clearing anything.
  if (process.env.MAYORLY_DEBUG) {
    process.on('SIGUSR2', () => overlay.cashIn(3, engine.state.tokens.reduce((n, t) => n + t.amount, 0), engine.state.settings.sound))
    // `kill -USR1 <pid>` nudges the tomato 40 points right and shows a caption for a moment.
    process.on('SIGUSR1', () => {
      overlay.nudge(40, 0)
      overlay.setCaption('Caption check: the quick brown fox jumps')
      setTimeout(() => overlay.setCaption(null), 4000)
    })
  }
  // After a correction or a confirmation the clerk asks one question; the answer is optional.
  const ask = async (ev: Extract<HudEvent, { type: 'clerk-wonders' }>) => {
    const name = (id: string | null) => engine.state.ledgers.find((l) => l.id === id)?.name ?? null
    const to = name(ev.ledgerId) ?? 'the tray'
    const asked = await clerk.askAbout(ev.title, to, name(ev.fromLedgerId), ev.reason)
    const question = asked ?? (ev.reason === 'moved' ? `What makes "${ev.title}" ${to}?` : `Noted. What is "${ev.title}" about?`)
    send(IPC.clerkAsk, { entryId: ev.entryId, ruleId: ev.ruleId, title: ev.title, question })
  }

  const clearDesk = () => {
    // The chore a rest asks for is done; a couch item goes off the list, and the desk back to the task before it.
    const c = clearing(engine.state, Date.now())
    if (c) engine.act(c.action, { cause: 'you', via: c.what === 'couch' ? 'Cleared with the clear key; back to the task before it' : 'Cleared with the clear key; the desk took the next' })
    else {
      const asked = shownChore(engine.state, Date.now())
      // The one just done still shows: a key held down or pressed twice says nothing.
      if (!asked?.done) say({ phase: 'done', oops: true, text: asked && !asked.chore ? 'Pick a chore first' : 'Nothing on the desk to clear' })
    }
  }
  /** Alt+A: another chore than the one the rest asks for, round the whole list. */
  const otherChore = () => {
    const c = nextChore(engine.state, Date.now())
    if (typeof c === 'string') say({ phase: 'done', oops: true, text: c })
    else if (c) engine.act(c)
  }
  /**
   * Alt+I: onto what the calendar says now, the way the switcher would go there, so a parked or
   * swapped-back session keeps its clock. Nothing on the calendar: a task at random, and another
   * on the next press, so there is always something to do without reading the whole list.
   */
  const goScheduled = () => {
    const st = engine.state
    const at = scheduledNow(st, Date.now())
    const entry = at ? st.entries.find((x) => x.id === at.entryId) : randomTask(st, Math.random())
    if (!entry) {
      say({ phase: 'done', text: 'Nothing open to do' })
      return
    }
    if (!at) say({ phase: 'done', text: `Nothing scheduled. At random: ${short(entry.title)}` })
    if (onDeskId(st) === entry.id && st.desk.status !== 'idle') {
      say({ phase: 'done', text: `On schedule: ${short(entry.title)}` })
      return
    }
    const act = switchToAction(st, { kind: 'entry', entry }) ?? { type: 'desk/select' as const, entryId: entry.id, ledgerId: entry.ledgerId }
    engine.act(act, { cause: 'you', via: at ? 'The scheduled key: on the calendar now' : 'The scheduled key: nothing scheduled, one at random' })
  }
  const notify = (ev: HudEvent) => {
    if (!Notification.isSupported()) return
    const hk = engine.state.settings.hotkeys
    const chore = ev.type === 'block' && ev.block.kind === 'rest' ? askedChore(engine.state)?.chore?.title ?? null : null
    const body =
      ev.type === 'block'
        ? `${ev.started ? `${ev.block.label} is on` : `${ev.block.label} is ready. ${keyName(hk.pause)} starts it.`}${chore ? `${ev.started ? '.' : ''} Chore: ${chore}.` : ''}`
        : ev.type === 'sitting-end' ? `Sitting over: ${ev.tomatoes} ${ev.tomatoes === 1 ? 'tomato' : 'tomatoes'}` : ''
    if (!body) return
    new Notification({ title: 'Mayorly', body, silent: true }).show()
  }

  // A recipe on a key: today's entry, made once, and onto the desk when the recipe says so.
  const recipeKeys = (st: MayorlyState) => st.recipes.flatMap((r) => (r.enabled && r.when.kind === 'key' ? [{ id: r.id, key: r.when.key }] : []))
  const runKeyRecipe = (id: string) => {
    const st = engine.state
    const r = st.recipes.find((x) => x.id === id)
    if (!r) return
    const day = dayKey(Date.now(), st.settings.calendar.tz)
    const made = st.entries.find((e) => e.id === `recipe:${r.id}:${day}`)
    if (made?.doneAt) {
      say({ phase: 'done', text: `${short(made.title)} is cleared today` })
      return
    }
    engine.act({ type: 'recipe/run', id: r.id, day, start: r.start })
  }
  // Gaming mode: one key turns every other shortcut off, so a game gets Alt+G and the rest, and on again.
  const toggleGaming = () => {
    const on = !engine.state.settings.gaming
    engine.dispatch({ type: 'settings/update', patch: { gaming: on } })
    say({ phase: 'done', text: on ? `Gaming mode: shortcuts off. ${keyName(engine.state.settings.hotkeys.gaming || DEFAULT_HOTKEYS.gaming)} turns them on.` : 'Gaming mode off: shortcuts on' })
  }
  // Tips and force mode, each on its own key, so a tip on screen can be turned off without the mouse.
  const toggleTips = (what: 'on' | 'force') => {
    const t = engine.state.settings.tips
    const next = what === 'on' ? { ...t, on: !t.on } : { ...t, force: !t.force }
    engine.dispatch({ type: 'settings/update', patch: { tips: next } })
    const hk = engine.state.settings.hotkeys
    say({
      phase: 'done',
      text: what === 'on' ? (next.on ? `Tips on. ${keyName(hk.tips)} turns them off.` : `Tips off. ${keyName(hk.tips)} turns them on.`) : next.force ? `Force mode on: a click a key does waits for the key. ${keyName(hk.tipsForce)} turns it off.` : `Force mode off: clicks work again. ${keyName(hk.tipsForce)} turns it on.`,
    })
  }
  // An auto switch rule on its own key: on or off from anywhere, and the pet says which, with the key to undo it.
  const toggleRule = (rule: keyof AutoSwitchRules) => {
    const rules = engine.state.settings.autoSwitch
    const on = !rules[rule]
    engine.dispatch({ type: 'settings/update', patch: { autoSwitch: { ...rules, [rule]: on } } })
    const accel = engine.state.settings.hotkeys[RULE_HOTKEY[rule]]
    log.info('[rules]', `${rule} ${on ? 'on' : 'off'} by its key ${accel}`)
    say({ phase: 'done', text: `${RULE_NAME[rule]}: ${on ? 'on' : 'off'}. ${keyName(accel)} turns it ${on ? 'off' : 'on'}.` })
  }
  // The eye break, on and off. While it is black the key is a way out like Esc, so No skipping holds for it too.
  const toggleEyes = () => {
    const was = engine.state.settings.eyes
    if (eyes.up() && was.skipped === 'never') return
    const on = !was.on
    engine.dispatch({ type: 'settings/update', patch: { eyes: { ...was, on } } })
    const accel = engine.state.settings.hotkeys.eyes
    log.info('[eyes]', `${on ? 'on' : 'off'} by its key ${accel}`)
    say({ phase: 'done', text: `${eyeTold(engine.state.settings.eyes)} ${keyName(accel)} turns it ${on ? 'off' : 'on'}.` })
  }
  // The triggers of the browser (shared/weboff.ts), off for a while or until they are turned on again: by the shortcut
  // here, in the extension's popup, in Settings or by voice. The rules themselves stay as they are set.
  const webOffKey = () => keyName(engine.state.settings.hotkeys.webOff)
  const toggleWeb = () => {
    const { webOff, off } = webToggled(engine.state.settings)
    engine.dispatch({ type: 'settings/update', patch: { webOff } })
    say({ phase: 'done', text: off ? `Browser triggers off. ${webOffKey()} turns them on.` : `Browser triggers on. ${webOffKey()} turns them off.` })
  }
  let webTimer: NodeJS.Timeout | null = null
  let webWas = engine.state.settings.webOff
  const webDue = () => {
    if (webTimer) clearTimeout(webTimer)
    webTimer = null
    const { settings } = engine.state
    const now = Date.now()
    const on = webOver(settings.webOff, now)
    if (on) {
      const all = webAllOff(settings)
      engine.dispatch({ type: 'settings/update', patch: { webOff: on } })
      if (all && !webAllOff(engine.state.settings)) say({ phase: 'done', text: 'Browser triggers are on again' })
      return
    }
    // A minute at most, since a Mac that slept meanwhile has its timers late.
    const next = webNext(settings.webOff)
    if (next !== null) webTimer = setTimeout(webDue, Math.min(next - now + 50, 60_000))
  }
  engine.onAction(() => {
    const { webOff } = engine.state.settings
    if (webOff === webWas) return
    if (JSON.stringify(webOff) !== JSON.stringify(webWas)) {
      const off = Object.entries(webOff).filter(([, until]) => until)
      log.info('[rules]', `the browser's triggers: ${off.length ? off.map(([id, until]) => `${id} off ${until >= WEB_FOREVER ? 'until turned on' : untilText(until, Date.now())}`).join(', ') : 'all as set'}`)
      webDue()
    }
    webWas = webOff
  })
  webDue()
  const ruleHandlers = Object.fromEntries((Object.keys(RULE_HOTKEY) as (keyof AutoSwitchRules)[]).map((r) => [RULE_HOTKEY[r], () => toggleRule(r)])) as Record<(typeof RULE_HOTKEY)[keyof AutoSwitchRules], () => void>
  let applied: Settings | null = null
  let appliedRecipes = ''
  let appliedFollow = ''
  // Settings is listening for a new hotkey: every global shortcut is let go until it is done, or the
  // combo being pressed would run its command instead of reaching the page. Back after 30 s whatever
  // happens, so a page that went away mid-press never leaves the keys dead.
  let hotkeysHeld: ReturnType<typeof setTimeout> | null = null
  // On a Mac the same shortcuts with Control added, while macOS guards the keyboard and holds the plain ones back, and for
  // a while after: the rest of the time those are other programs' keys. Always, or never, as Settings has it.
  let [guardFell, controlUsed]: (number | null)[] = [null, null]
  let twinsOff: ReturnType<typeof setTimeout> | null = null
  let saidTwins = ''
  const guardFile = join(dataDir, 'keyguard.json')
  /** What the pet has said of it here, and whether Control has been used since. */
  let toldOfGuard = toldOf(null)
  try {
    if (existsSync(guardFile)) toldOfGuard = toldOf(JSON.parse(readFileSync(guardFile, 'utf8')))
  } catch {
    // A torn file: as if nothing had been said.
  }
  const keepTold = (t: typeof toldOfGuard) => {
    toldOfGuard = t
    void writeFile(guardFile, JSON.stringify(t)).catch((err) => log.warn('[keys]', `not kept: ${err instanceof Error ? err.message : String(err)}`))
  }
  const withControl = () => {
    if (twinsOff) clearTimeout(twinsOff)
    twinsOff = null
    if (process.platform !== 'darwin' || hotkeysHeld) return
    const { controlToo } = engine.state.settings
    const left = controlToo === 'guarded' && !guard?.on() ? twinsUntil(guardFell, controlUsed) - Date.now() : 0
    const all = controlToo === 'always' || (controlToo === 'guarded' && (guard?.on() === true || left > 0))
    twinned = holdTwins(controlToo === 'never' ? null : {
      all,
      running: guard?.running() ?? null,
      used: () => {
        controlUsed = Date.now()
        if (!toldOfGuard.knows) keepTold({ ...toldOfGuard, knows: true })
        if (twinsOff) withControl()
      },
    })
    if (left > 0) twinsOff = setTimeout(withControl, left)
    const others = guardStatus().running.flatMap((id) => CONTROL_OPTION_APPS[id]?.name ?? [])
    const said = `${twinned.length} shortcuts answer with Control added ${controlToo === 'always' ? 'at any time' : 'while macOS guards the keyboard'}${others.length ? `, none of them a key of ${others.join(' or ')}` : ''}`
    if (all && said !== saidTwins) log.info('[keys]', (saidTwins = said))
  }
  // Nothing opens under the black of a forced eye break, where it would have the keyboard unseen.
  const opens = (run: () => void) => () => void (eyes.forced() || run())
  /** What each shortcut does. */
  const grabbing = grabber()
  /** What is selected in the app in use, into Capture. Read before anything of Mayorly shows, or Mayorly would be that app. */
  const grab = () => void grabbing.grab().then((g) => {
    if (g.line) send(IPC.grabbed, { line: g.line, notes: g.notes })
    command('capture')
    if (g.why) say({ phase: 'done', text: g.why })
  })
  const handlers: Record<HotkeyAction, () => void> = {
    plus: opens(() => {
      command('plus')
      if (overlay.mode !== 'plus') armsOn()
    }),
    capture: opens(() => command('capture')),
    grab: opens(() => (overlay.mode === 'capture' ? command('capture') : grab())),
    find: opens(() => command('find')),
    palette: opens(() => command('palette')),
    ask: opens(() => {
      if (!clerk.locked) return answers.open()
      say({ phase: 'done', oops: true, stay: 9000, text: clerk.waitsFor('ask')! })
      runCommand('spot:premium')
    }),
    deck: opens(() => command('deck')),
    pause: togglePause,
    skipRest: () => engine.act({ type: 'desk/skipRest' }),
    hide: () => overlay.toggleVisible(),
    switch: opens(() => command('switcher')),
    move: opens(() => command('move')),
    // A compact pet has a window beside it for the drawer.
    drawer: opens(() => (petWindow ? overlay.toggleDrawer() : command('drawer'))),
    // The switch log has one under the pet.
    switchLog: opens(() => (petWindow ? overlay.toggleSwitchLog() : command('switchLog'))),
    immersive: opens(() => overlay.toggleImmersive()),
    clear: clearDesk,
    chore: otherChore,
    undo: () => takeBack(false),
    schedule: opens(() => command('schedule')),
    scheduled: goScheduled,
    gaming: toggleGaming,
    tipsForce: () => toggleTips('force'),
    tips: () => toggleTips('on'),
    voice: () => voice.toggle(),
    voiceTalk: () => voice.talks(),
    webOff: toggleWeb,
    eyes: toggleEyes,
    ...ruleHandlers,
  }
  const ON: On = { mac: process.platform === 'darwin', app: true, linux }
  const shellDoes: Record<Shell, () => void> = {
    sync: () => {
      sync.poke()
      say({ phase: 'done', text: session ? 'Syncing' : 'Sign in first: Settings, Account', oops: !session })
    },
    update: () => {
      say({ phase: 'working', text: 'Looking for an update' })
      void updates.check().then(() => say({ phase: 'done', text: updateWords(updates.view()).replace(/\.$/, ''), oops: updates.view().went === 'failed', stay: 8000 }))
    },
    export: () => void exportState().then((file) => (file && filesFolder() ? say({ phase: 'done', stay: 12_000, text: `Exported to ${basename(file)}. Pictures and files are not in it: they are in the folder ${basename(fileStore.dir)}, beside the save` }) : saidExport(file))),
    'export-tasks': () => void exportAs('tasks').then(saidExport),
    'export-markdown': () => void exportAs('markdown').then(saidExport),
    'export-time': () => void exportAs('time').then(saidExport),
    folder: () => void shell.openPath(dataDir),
    quit: () => quit('Do anything'),
    eyes: () => eyes.now(),
    sort: () => void sweepTray(),
    redo: () => takeBack(true),
    'corner-1': () => overlay.snap(1), 'corner-2': () => overlay.snap(2), 'corner-3': () => overlay.snap(3), 'corner-4': () => overlay.snap(4),
  }
  /** Anything out of the list of everything (shared/commands.ts): from the box, or from a shortcut of its own. */
  const runCommand = (id: string, value?: unknown) => {
    const st = engine.state
    const step = stepOf(st, id, ON, Date.now(), value)
    if (!step) return log.warn('[do]', `nothing is called ${id}`)
    const knob = id.startsWith('set:') ? KNOBS[id.slice(4)] : undefined
    if (step.do === 'no') return say({ phase: 'done', oops: true, text: step.why })
    if (step.do === 'key') return handlers[step.action]()
    if (step.do === 'shell') return shellDoes[step.shell]()
    if (step.do === 'page' || step.do === 'ledger' || step.do === 'view' || step.do === 'ask') return command(`run:${id}`)
    if (step.do === 'task') {
      const entry = st.entries.find((e) => e.id === step.id)
      const item = st.leisure.find((l) => l.id === step.id)
      const to = step.kind === 'e' ? entry && switchToAction(st, { kind: 'entry', entry }) : item && switchToAction(st, { kind: 'leisure', item })
      if (to) return void engine.act(to, { cause: 'you', via: 'A shortcut of its own' })
      return say({ phase: 'done', text: 'It is on the desk already' })
    }
    // One with a shortcut by nature goes as that does, words and all, when it is to turn round.
    if (knob?.hotkey && knob.is.kind === 'on' && (value === undefined || value !== valueOf(st.settings, id.slice(4), ON))) return handlers[knob.hotkey]()
    if (isDeviceOnly(step.action, st)) engine.dispatch(step.action)
    else engine.act(step.action, { cause: 'you', via: 'Do anything' })
    if (step.action.type === 'settings/update' && step.action.patch.voice?.askScreen && step.action.patch.voice.askScreen !== 'off') letSee()
    const key = engine.state.settings.ownKeys[id]
    if (step.says) say({ phase: 'done', text: `${step.says}.${key && knob?.is.kind === 'on' ? ` ${keyName(key)} turns it back.` : ''}` })
  }
  ipcMain.on(IPC.run, (_e, id: unknown, value: unknown) => {
    if (typeof id === 'string' && id.length < 300 && (value === undefined || ['string', 'number', 'boolean'].includes(typeof value))) runCommand(id, value)
  })

  /** What of the AI plans and sessions goes to the server for the phone, as it was looked at last. */
  let handsOver = ''
  const applySettings = (s: Settings) => {
    // Pressed by hand, a shortcut that types when it is said puts the cursor where it leads (MAYOR-105), voice on or off. On a Mac alone.
    // The AIs that open with one are among them (MAYOR-125).
    const asks = s.voice.triggers.some((t) => t.does === 'ask') ? s.voice.askers.filter((a) => a.keys && (a.id !== 'skydive' || skydiveHere())).map((a) => ({ keys: a.keys!, at: a.at })) : []
    const typing = s.voice.triggers.filter((t) => t.does === 'type' && !!t.keys)
    const byHand = s.gaming || process.platform !== 'darwin' ? [] : [...typing.filter((t) => t.cursor !== false), ...asks.filter((a) => !typing.some((t) => t.keys === a.keys))]
    pressing.ready((!linux || LINUX.press) && s.voice.on && (asks.length > 0 || s.voice.triggers.some((t) => t.does !== 'ask' && !!t.keys)), byHand.length > 0)
    answers.look()
    overlay.setScale(s.hudScale)
    overlay.setTextSize(s.text.pet)
    overlay.setWorn({ over: s.eyes.on })
    house.settle()
    wearBars()
    // Turned off, what the server has goes within the minute, and not only with the next reading of a plan.
    const hands = `${s.plansOnPhone} ${s.titlesOnPhone}`
    if (hands !== handsOver) {
      handsOver = hands
      sessionsForPhone()
      plansOnPhone.changed()
    }
    overlay.setEveryScreen(s.impact.everyScreen && Object.values(s.impact.styles).some((v) => v !== 'off'))
    if (hotkeysHeld) return
    // Whatever a key of one's own was for may be gone since, and with it the key.
    const recipes = JSON.stringify([recipeKeys(engine.state), ownKeysOf(engine.state, ON).map((x) => x.id)])
    const sameKeys = applied && JSON.stringify(applied.hotkeys) === JSON.stringify(s.hotkeys) && JSON.stringify(applied.ownKeys) === JSON.stringify(s.ownKeys) && applied.controlToo === s.controlToo && applied.gaming === s.gaming && recipes === appliedRecipes
    const follow = JSON.stringify(byHand.map((t) => [t.keys, t.at]))
    const hearThem = () => {
      appliedFollow = follow
      hearAlso(byHand.map((t) => ({ key: acceleratorHere(t.keys, true), run: () => void (eyes.forced() || pressing.follow(t.keys, t.at)) })))
    }
    if (sameKeys && follow !== appliedFollow) hearThem()
    if (sameKeys && applied!.openAtLogin === s.openAtLogin) return
    if (!sameKeys) {
      appliedRecipes = recipes
      // In gaming mode only the gaming key is held; every other combo goes to the game.
      const keys = s.gaming ? { ...Object.fromEntries(Object.keys(s.hotkeys).map((k) => [k, ''])), gaming: s.hotkeys.gaming || DEFAULT_HOTKEYS.gaming } as Settings['hotkeys'] : s.hotkeys
      const available = linux ? Object.fromEntries(Object.entries(keys).filter(([a]) => linuxKey(a as HotkeyAction))) as Settings['hotkeys'] : keys
      const failed = registerHotkeys(available, handlers, s.gaming ? [] : [...recipeKeys(engine.state).map((r) => ({ key: r.key, run: () => runKeyRecipe(r.id) })), ...ownKeysOf(engine.state, ON).map((x) => ({ key: x.key, run: opens(() => runCommand(x.id)) }))])
      withControl()
      hearThem()
      // Every shortcut was let go of: those of a reminder that is up are held again, but not in a game.
      ringKeys = false
      holdRingKeys(ringsNow.up.length > 0 && !inGame())
      if (failed.length) {
        const failures = { keys: failed, reason: refusedAsOptionOnly(failed) ? ('option-only' as const) : undefined }
        overlay.win.webContents.once('did-finish-load', () => send(IPC.hotkeyFailures, failures))
        send(IPC.hotkeyFailures, failures)
      }
    }
    if (app.isPackaged && linux) {
      if (applied?.openAtLogin !== s.openAtLogin) linuxLogin(s.openAtLogin)
    } else if (app.isPackaged) {
      // Only touch the system when the setting differs from it. On macOS each call is a
      // launch-services registration that logs an error when there is nothing to change,
      // and an unsigned build may be refused; the system's answer is what counts.
      const cur = app.getLoginItemSettings()
      if (cur.openAtLogin !== s.openAtLogin) app.setLoginItemSettings({ openAtLogin: s.openAtLogin })
    }
    applied = { ...s, hotkeys: { ...s.hotkeys } }
  }
  applySettings(engine.state.settings)
  engine.on((state) => applySettings(state.settings))
  // Another order of the AIs may be another reader.
  let askersWere = engine.state.settings.voice.askers
  engine.on(({ settings: { voice: { askers } } }) => {
    if (askers !== askersWere) clerk.plansChanged()
    askersWere = askers
  })
  keysChanged = () => answers.look()
  const holdHotkeys = (on: boolean) => {
    if (hotkeysHeld) clearTimeout(hotkeysHeld)
    hotkeysHeld = null
    if (on) {
      dropHotkeys()
      armAccels.length = 0
      hotkeysHeld = setTimeout(() => holdHotkeys(false), 30_000)
      return
    }
    applied = null
    applySettings(engine.state.settings)
  }
  ipcMain.on(IPC.hotkeysHold, (_e, on: boolean) => holdHotkeys(!!on))

  // Beside a password box macOS holds back every shortcut made of Option and a letter (MAYOR-87). The same with Control
  // added still comes (withControl); Settings says how it stands, and the pet does when a press seems to have done nothing.
  ipcMain.handle(IPC.keyGuardGet, guardStatus)
  if (process.platform === 'darwin') {
    let up = false
    guard = keyGuard({
      changed: () => {
        const now = guard?.on() === true
        if (up && !now) guardFell = Date.now()
        up = now
        send(IPC.keyGuard, guardStatus())
        withControl()
      },
      running: () => {
        send(IPC.keyGuard, guardStatus())
        withControl()
      },
      held: () => {
        const { hotkeys, controlToo, gaming } = engine.state.settings
        // In a window of Mayorly's own it did what it does, or was writing; and nobody presses one at a black screen.
        if (BrowserWindow.getFocusedWindow() || covers.up) return
        // One to name: Alt+Q first, else any that answers with Control.
        const all = [hotkeys.switch, hotkeys.plus, ...Object.values(hotkeys)].filter((a) => twinOf(a))
        const accel = all.find((a) => twinned.includes(a)) ?? all[0]
        // In gaming mode those keys are the game's.
        if (!accel || gaming || !tellNow(toldOfGuard, Date.now())) return
        keepTold({ ...toldOfGuard, at: Date.now(), times: toldOfGuard.times + 1 })
        log.info('[keys]', 'something was pressed with Option while macOS guards the keyboard: the pet says why nothing came of it')
        const instead = twinned.includes(accel) ? ` ${keyName(twinOf(accel)!)} works meanwhile.` : controlToo === 'never' ? ' Settings, Hotkeys, can add Control.' : ''
        say({ phase: 'done', oops: true, stay: 9000, immersive: true, text: `macOS holds ${keyName(accel)} back while some app guards typing, as for a password.${instead}` })
      },
    })
    // The same helper says where the windows are, for lightning to hit one.
    const helper = guard
    overlay.windowsNow = () => helper.windows()
  }

  // Recipes: each enabled one makes its entry once for each of its days, from its time on (recipesDue).
  // Any computer may; the entry's id is the recipe and the day, so a merge keeps one.
  const runRecipes = () => {
    if (!engine.state.settings.calendar.tz) return
    for (const { id, day } of recipesDue(engine.state, Date.now())) engine.dispatch({ type: 'recipe/run', id, day })
  }
  setTimeout(runRecipes, 15_000)
  setInterval(runRecipes, 60_000)

  // Auto switch: a prompt you type an AI is Alt+Q, onto your recent task while it thinks. Nothing
  // is remembered; the next prompt or Alt+Q switches again (aiswitch.ts).
  let promptSwitchAt = 0
  // The last question Mayorly typed into an AI's box for you.
  let asked: AgentPrompt | null = null
  // The hooks' prompts of the last half minute, for the Claude app's Stop button to pair with.
  const heard: AgentPrompt[] = []
  const onPrompt = (e: AgentPrompt) => {
    if (e.forYou) asked = e
    else if (askedForYou(asked, e)) {
      asked = null
      return log.info('[agents]', `${e.app} prompt: the one Mayorly typed for you, which has counted`)
    }
    const step = promptStep(engine.state, e, Date.now() - promptSwitchAt, leagueHeld())
    // A prompt a beat after a streamer's death switched the desk would take it back to the stream.
    const g = step.act ? stream.grace(step.act) : null
    const what = g?.by === 'ad' ? 'an ad break' : 'a death'
    // ...and one while the Baldur's Gate 3 loading screen that switched you away still shows, back to the game.
    const loading = !!step.act && !g?.drop && loadHolds(engine.state, bg3.holding())
    log.info('[agents]', `${e.app} prompt${e.manual ? '' : ' (not typed)'}: ${g?.drop ? `${what} switched a moment ago` : loading ? "Baldur's Gate 3 is still loading" : step.why}`)
    if (g?.drop) kept({ cause: 'ai', via: `${AGENT_NAME[e.app]} prompt let go: ${what} had just switched you` })
    if (loading) kept({ cause: 'ai', via: `${AGENT_NAME[e.app]} prompt let go: Baldur's Gate 3 is still loading` })
    if (step.why === 'your League match is running') kept({ cause: 'ai', via: `${AGENT_NAME[e.app]} prompt let go: your League match is running` })
    if (!step.act || g?.drop || loading) return
    promptSwitchAt = auto.at = Date.now()
    const where = e.forYou ? 'that you said out loud' : e.app === 'aside' ? 'in its popup, its panel or a new chat' : e.app === 'browser' ? 'in a browser side panel' : e.app.endsWith('-web') ? 'in the browser' : e.app.endsWith('-app') || e.app === 'claude-duet' ? 'in its desktop app' : 'through its hook'
    engine.act(step.act, { cause: 'ai', via: `${AGENT_NAME[e.app]} prompt`, detail: where })
    say({ phase: 'done', text: `${AGENT_NAME[e.app]} prompt: on ${short(deskTitle(onDeskId(engine.state)))}` })
  }
  // The copies of the Chrome extension heard from here, when each last spoke and its version
  // (shared/chromecopy.ts): the store's, which Chrome keeps up to date, or one loaded by hand. The AI
  // prompt rule's row in Settings says which. Kept in extension.json beside the save: Chrome starts the
  // extension's script only now and then, so a restart of Mayorly alone would hear nothing for a
  // while. Written when a copy or a version is new and at most once a minute otherwise, since the
  // stream eye speaks every few seconds.
  const chromeFile = join(dataDir, 'extension.json')
  let chromeCopies: ChromeCopy[] = []
  let chromeRefused: Refused = {}
  let chromeWritten = 0
  try {
    const kept = JSON.parse(readFileSync(chromeFile, 'utf8')) as unknown
    chromeCopies = copiesOf(kept)
    chromeRefused = refusedOf(kept)
  } catch {
    // Never heard from on this computer.
  }
  const keepChrome = () => {
    try {
      writeFileSync(chromeFile, JSON.stringify({ copies: chromeCopies, refused: chromeRefused }))
    } catch {
      // Only a status line; the next word from it writes it again.
    }
  }
  /** An extension asks for the key. One nobody here knows is asked about, one at a time, and hears no until there is a moment for it. */
  const pairWith = async (id: string): Promise<boolean> => {
    const may = pairing(id, chromeCopies, chromeRefused, Date.now())
    if (may !== 'ask') return may === 'yes'
    const { status, block } = engine.state.desk
    if (dialogOpen || quitting || engine.away || eyes.up() || overlay.mode !== 'field' || engine.state.settings.gaming || ownLeagueMatchNow() === true || (status === 'running' && block?.kind === 'focus')) return false
    dialogOpen = true
    try {
      if (process.platform === 'darwin') app.focus({ steal: true })
      const { response } = await (process.platform === 'darwin' ? underMacDialog(() => dialog.showMessageBox(pairQuestion(id))) : dialog.showMessageBox(overlay.win, pairQuestion(id)))
      if (response === 0) delete chromeRefused[id]
      else chromeRefused[id] = Date.now()
      keepChrome()
      log.info('[agents]', `an extension asked for the key: ${response === 0 ? 'let in' : 'turned away'}, ${id}`)
      return response === 0
    } finally {
      dialogOpen = false
    }
  }
  // The desktop apps that tell no hook of a prompt, on a Mac (Claude's chat, Claude Duet, Gemini's app), and an
  // AI's page in a browser without the extension:
  // a small helper reads the one in front for its Stop button while the rule is on (macwatch.ts). It needs
  // Accessibility, which macOS asks the person for, once a computer, by itself: the first time one of
  // those apps is in front and Mayorly may not read it yet. Not at launch, where macOS's prompt would
  // take the focus from the deck (What changed) and so close it. Nor for a browser: whether an AI's page is in
  // front is what it cannot tell before; Settings says so.
  let macWatch: MacWatch | null = null
  const macNames = (apps: AgentApp[]) => [...new Set(apps.map((a) => AGENT_NAME[a]))].join(' and ')
  const accessFile = join(dataDir, 'accessibility.json')
  let askedAccess = (() => {
    try {
      return typeof (JSON.parse(readFileSync(accessFile, 'utf8')) as { askedAt?: unknown }).askedAt === 'number'
    } catch {
      return false
    }
  })()
  /** macOS's own prompt for Accessibility, which also puts Mayorly in the list there. */
  const askForAccess = (app: AgentApp | null | 'keys') => {
    askedAccess = true
    try {
      writeFileSync(accessFile, JSON.stringify({ askedAt: Date.now() }))
    } catch {
      // Asked again at the next launch.
    }
    log.info('[agents]', `asked macOS for Accessibility, to ${app === 'keys' ? "press shortcuts for words of the person's own" : `see a prompt in ${app ? `the ${AGENT_NAME[app]} desktop app` : "the AI apps' desktop apps"}`}`)
    systemPreferences.isTrustedAccessibilityClient(true)
  }
  const screenStatus = (): ClaudeHookStatus['screen'] =>
    macWatch && process.platform === 'darwin' ? { trusted: macWatch.trusted() ?? systemPreferences.isTrustedAccessibilityClient(false), installed: macWatch.installed() ?? [], browsers: macWatch.browsers() } : null
  // Why the last try by itself could not add a hook, when the files do not say (no Node.js, a file it
  // could not write): Settings shows it with Try again, and nothing tries by itself again until the
  // next launch or the rule is turned on, so opening Settings never waits on a try that failed.
  const failed: { claude: string | null; codex: string | null } = { claude: null, codex: null }
  const withFailed = (st: ClaudeHookStatus): ClaudeHookStatus => (!st.connected && !st.error && !st.absent && failed.claude ? { ...st, error: failed.claude } : st)
  const codexWithFailed = (c: CodexHookStatus | null): CodexHookStatus | null => (c && !c.connected && !c.error && failed.codex ? { ...c, error: failed.codex } : c)
  const agentsStatus = (st: ClaudeHookStatus, codex = codexHookStatus()): ClaudeHookStatus => ({ ...withFailed(st), chrome: chromeStatus(chromeCopies, Date.now()), codex: codexWithFailed(codex), screen: screenStatus() })
  // What a hook that hears nothing waits for, in the log's words.
  const codexWaits = (c: NonNullable<ReturnType<typeof codexHookStatus>>) =>
    c.error ?? (!c.connected ? 'not connected' : c.trusted ? null : c.off ? 'turned off in ChatGPT (Settings, Hooks) or Codex (/hooks)' : 'added, waiting to be trusted in ChatGPT (Review hooks, or Settings, Hooks) or in Codex (/hooks)')
  // The hooks connect themselves while the rule is on: at launch, when it is turned on (a fresh try,
  // whatever failed before), and when Settings asks how they stand. A tool that has never run here
  // (no ~/.claude, no ~/.codex) is left alone, and so is a file Mayorly cannot read or add to:
  // Settings says why, with Try again. Turning the rule off is how to stop hearing them. Says what
  // it tried, and gives back each tool's status after a try (null for a tool it did not try).
  type Tried = { claude: ClaudeHookStatus | null; codex: CodexHookStatus | null }
  let connecting: Promise<Tried> | null = null
  const autoConnect = (why: string, fresh = false): Promise<Tried> => {
    const { autoSwitch, team: t } = engine.state.settings
    // Claude leading the others hears through the same hook who of them went on vacation or came back (team.ts).
    if (!autoSwitch.aiPrompt && !(t.on && t.lead === 'claude')) return Promise.resolve({ claude: null, codex: null })
    if (fresh) failed.claude = failed.codex = null
    connecting ??= (async () => {
      const tried: Tried = { claude: null, codex: null }
      const claude = claudeHookStatus()
      if (!claude.absent && !claude.connected && !claude.error && !failed.claude) {
        const st = (tried.claude = await connectClaudeHook())
        failed.claude = st.connected || st.absent ? null : st.error
        log.info('[agents]', `Claude Code's hook: ${st.connected ? `added ${why}` : (st.error ?? 'not added')}`)
      }
      const codex = autoSwitch.aiPrompt ? codexHookStatus() : null
      if (codex && !codex.connected && !codex.error && !failed.codex) {
        const c = (tried.codex = await connectCodexHook())
        failed.codex = c && !c.connected ? c.error : null
        if (c) log.info('[agents]', `Codex's hook (ChatGPT's desktop app): ${c.error ?? `added ${why}${c.trusted ? '' : ', waiting to be trusted in ChatGPT (Review hooks, or Settings, Hooks) or in Codex (/hooks)'}`}`)
      }
      return tried
    })()
      .catch((err: unknown): Tried => {
        log.warn('[agents] the hooks did not connect:', err instanceof Error ? err.message : String(err))
        return { claude: null, codex: null }
      })
      .finally(() => {
        connecting = null
      })
    return connecting
  }
  ipcMain.handle(IPC.claudeHookGet, async () => {
    await autoConnect('as Settings opened')
    return agentsStatus(claudeHookStatus())
  })
  // The extension's page in the Chrome Web Store, opened in Chrome itself, where Add to Chrome puts it.
  ipcMain.handle(IPC.extensionStore, async () => {
    const where = await openInChrome(STORE_URL)
    log.info('[agents]', `the extension's page in the Chrome Web Store, opened in ${where === 'chrome' ? 'Chrome' : 'the default browser (no Chrome here)'}`)
  })
  // Try again, from Settings, when connecting by itself did not work.
  ipcMain.handle(IPC.claudeHookConnect, async () => {
    const st = await connectClaudeHook()
    failed.claude = st.connected || st.absent ? null : st.error
    log.info('[agents]', `Claude Code's hook: ${st.connected ? 'connected' : st.absent ? 'Claude Code has not run on this computer' : st.error}`)
    return agentsStatus(st)
  })
  ipcMain.handle(IPC.codexHookConnect, async () => {
    const codex = await connectCodexHook()
    failed.codex = codex && !codex.connected ? codex.error : null
    if (codex) log.info('[agents]', `Codex's hook (ChatGPT's desktop app): ${codexWaits(codex) ?? 'connected'}`)
    return agentsStatus(claudeHookStatus(), codex)
  })
  // Settings' button: macOS's own prompt the first time, its Accessibility pane after that.
  const openAccess = (app: null | 'keys' = 'keys') => {
    if (process.platform !== 'darwin') return
    if (!askedAccess && !systemPreferences.isTrustedAccessibilityClient(false)) return askForAccess(app)
    void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility')
  }
  ipcMain.handle(IPC.accessibilityOpen, () => openAccess(null))
  // Said once a launch, so a rule that hears nothing is found in the log and not by its silence; a
  // hook the launch's own try just spoke of is not said twice.
  void autoConnect('at launch').then((tried) => {
    if (!engine.state.settings.autoSwitch.aiPrompt) return
    const hook = claudeHookStatus()
    if (!tried.claude && !hook.absent && !hook.connected) log.info('[agents]', `Claude Code's hook: ${hook.error ?? 'not connected'}`)
    const codexHook = codexHookStatus()
    const codexWait = !tried.codex && codexHook && codexWaits(codexHook)
    if (codexWait) log.info('[agents]', `Codex's hook (ChatGPT's desktop app): ${codexWait}`)
  })
  /**
   * Every prompt heard: the hooks' lines, the Chrome extension's posts, the app watchers' Stop
   * buttons. `pair` false for a Mac's app watcher, which reads only Claude's chat and never the Code
   * tab, so its claude-app prompt has no hook to wait for. A Claude Code session in Claude Duet may
   * reach both its hook and Duet's Stop item: one you typed is one switch (PROMPT_ECHO_MS), and one its
   * hook says nobody typed is none (hookSaidUntyped).
   */
  const hearPrompt = (e: AgentPrompt, pair = true) => {
    heard.push(e)
    const plan = planOfApp(e.app)
    if (plan) typedTo.set(plan, Date.now())
    while (heard.length && Date.now() - heard[0].at > 30_000) heard.shift()
    if (hookSaidUntyped(e, heard)) return log.info('[agents]', `${e.app} prompt: left to its hook (not typed)`)
    if (!pair || !HOOK_OF[e.app]) return onPrompt(e)
    // The Claude app's Stop button: wait for Claude Code's hook, which knows whether you typed it.
    setTimeout(() => {
      const h = pairedHook(e, heard)
      if (h) log.info('[agents]', `${e.app} prompt: left to its hook (${h.manual ? 'typed' : 'not typed'})`)
      else onPrompt(e)
    }, PAIR_WAIT_MS)
  }
  /** The last lines handed over from a browser: one whose answer was lost comes again under the same id. */
  let handed: string[] = []
  const stopAgents = watchAgents(hearPrompt, (post) => ({ ...stream.onStream(post), off: webAllOff(engine.state.settings) }), {
    // The popup's switches: what it asked is done first, and it shows what is then so.
    rules: (asked) => {
      const patch = webAsked(engine.state.settings, asked, Date.now())
      if (patch) engine.dispatch({ type: 'settings/update', patch })
      return webView(engine.state.settings, Date.now(), webOffKey())
    },
    rest: rests.ask,
    bell: stream.bell,
    // A page as it is called there, or a link, stands as it is: read as a line, "How to file taxes by April 15" would lose its day.
    // What was typed or selected is read as one typed here.
    capture: (x) => {
      if (handed.includes(x.id)) return 'Added to Mayorly.'
      handed = [...handed.slice(-99), x.id]
      log.info('[capture] from the Chrome extension', `${x.line.length} letters${x.exact ? ', as it is called' : ''}`)
      if (x.exact) {
        engine.act({ type: 'entry/import', items: [asItem(x, randomUUID())] }, { cause: 'you', via: 'Chrome' })
        void sweepTray({ quiet: true })
      } else void captureLine(x.line, false, undefined, undefined, { notes: x.notes })
      return 'Added to Mayorly.'
    },
    team: team.door,
    heard: (said, id) => {
      const now = Date.now()
      const before = chromeCopies.find((c) => c.id === id)
      chromeCopies = heardFrom(chromeCopies, id, said, now)
      const { version } = chromeCopies[0]
      const changed = !before || before.version !== version
      // Chrome was read for want of a word from it (a launch before Chrome's, an extension just added): it is there after all.
      if (readsChrome) {
        macWatchOn(false)
        macWatchOn(true)
      }
      if (changed) log.info('[agents]', `Chrome extension ${version || 'of no named version (older than 1.10.0, or its hello was missed)'} is running, ${copyName(id)}`)
      if (!changed && now - chromeWritten < 60_000) return
      chromeWritten = now
      keepChrome()
    },
    pair: pairWith,
    // Feedback from the extension's popup goes the way the deck's does, naming the site it came from.
    feedback: async (d) => {
      const platform = `${process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : process.platform} chrome`
      // The server keeps 8000 characters; the line saying where it came from fits inside them.
      const foot = `\n\n(From the Chrome extension ${d.version}${d.site ? ` on ${d.site}` : ''})`
      const text = d.text.slice(0, 8000 - foot.length) + foot
      const sent = await sendFeedback(config.apiUrl, session?.token ?? null, platform, `${BUILD.version} (${BUILD.commit}), extension ${d.version}`, { id: randomUUID(), text, screenshot: d.screenshot })
      log.info('[feedback] sent from the Chrome extension', sent.key)
      return sent
    },
  })
  // Turned on from another device (the rule is universal, core/scope.ts), macOS asks nobody for Accessibility there
  // and then: Settings says it is missing, with Open Accessibility, and the next launch asks as ever.
  let aiRuleHeard = false
  let readsChrome = false
  const macWatchOn = (on: boolean) => {
    if (process.platform !== 'darwin' || process.mas) return
    if (!on) {
      readsChrome = false
      macWatch?.stop()
      macWatch = null
      return
    }
    if (macWatch) return
    // Chrome is left to the extension where it speaks.
    const browsers = browsersToRead(chromeCopies[0]?.at ?? null, Date.now())
    const w: MacWatch | null = startMacWatch((e) => hearPrompt(e, false), {
      hello: (installed, trusted, browsers) => {
        if (macWatch !== w) return
        const apps = installed.length ? `${macNames(installed)}'s desktop app${installed.length > 1 ? 's' : ''}` : ''
        log.info('[agents]', `the app watcher: ${[apps, browsers.length ? `an AI's page in ${browsers.join(', ')}` : ''].filter(Boolean).join('; ')}, Accessibility ${trusted ? 'allowed' : 'not allowed yet'}`)
      },
      // One of the apps in front, and Mayorly may not read it: macOS asks, once a computer.
      untrusted: (a) => {
        if (macWatch === w && !askedAccess && !aiRuleHeard) askForAccess(a)
      },
      trust: (trusted) => log.info('[agents]', trusted ? 'Accessibility allowed: a prompt in the desktop apps and the browsers switches now' : 'Accessibility turned off for Mayorly: a prompt in the desktop apps and the browsers is not seen'),
    }, undefined, browsers)
    macWatch = w
    readsChrome = !!w && Object.values(browsers).includes('Chrome')
  }
  // The rule turned on reads the apps and connects the hooks; turned off, the watcher stops.
  let aiRule = engine.state.settings.autoSwitch.aiPrompt
  let leads = engine.state.settings.team.on
  macWatchOn(aiRule)
  engine.onAction((action) => {
    if (engine.state.settings.team.on !== leads) {
      leads = !leads
      if (leads) void autoConnect('as Orchestrator mode was turned on', true)
    }
    if (engine.state.settings.autoSwitch.aiPrompt === aiRule) return
    aiRule = !aiRule
    aiRuleHeard = aiRule && action.type.startsWith('sync/')
    macWatchOn(aiRule)
    if (aiRule) void autoConnect('as the rule was turned on', true)
  })

  // An instruction from Alt+N: the clerk reads it into steps; what the permissions allow is done
  // now (the box offers Undo), the rest waits for Apply in the box.
  ipcMain.handle(IPC.instruct, async (_e, text: string): Promise<InstructionPlan> => {
    const none = (say: string): InstructionPlan => ({ kind: 'none', say, steps: [], calendarAsk: null, refused: [] })
    const st = engine.state
    const now = Date.now()
    const line = stripInstruction(String(text ?? '')).slice(0, 500)
    if (!line) return none('Nothing to do')
    let answer: { text: string; model: string } | null
    try {
      answer = await clerk.instruct(INSTRUCT_SYSTEM, `${instructContext(st, now)}\n\nInstruction: ${line}`)
    } catch (err) {
      log.warn('[clerk] instruction:', err instanceof Error ? err.message : String(err))
      return none('The clerk could not be reached. Try again in a moment.')
    }
    if (!answer) return none(clerk.waitsFor('orders') ?? 'The clerk needs an AI for that: sign in to one on the AI tab.')
    const raw = parseInstruction(answer.text)
    if (!raw) return none('The clerk could not read that. Say it another way?')
    const plan = permit(resolveInstruction(raw, engine.state, now, () => randomUUID()), engine.state.settings.clerk.allow)
    for (const step of plan.steps) if (step.status === 'done') for (const a of step.actions) engine.act(a)
    log.info('[clerk]', `instruction (${answer.model}): ${plan.kind}, ${plan.steps.map((x) => `${x.status} ${x.says}`).join('; ') || 'no steps'}${plan.calendarAsk ? `; calendar: ${plan.calendarAsk}` : ''}`)
    return { ...plan, model: answer.model }
  })

  // Set once the last push is done, so the quit that follows does not wait for it again.
  let flushed = false
  const updates = installUpdates(dataDir)
  updates.beforeInstall = async () => {
    stopWork()
    engine.stop()
    await sync.flush()
    flushed = true
  }
  // It did not go in. All of Mayorly is stopped by then, and a Mac has closed its windows, so what brings it back whole
  // is a start of its own, which says what happened (failedBefore).
  updates.onFailed = () => {
    team.end()
    plans.end()
    app.relaunch()
    app.exit(0)
  }
  // An update put off with Later on a Mac goes in now, before anything is on screen. Nothing has
  // run yet, so there is nothing to save: stopping the engine here would stamp a heartbeat now
  // and count the hours the app was closed as desk time.
  if (updates.atLaunch) {
    started?.clear()
    updates.beforeInstall = null
    void updates.install()
    return
  }
  // "There's a new update, want it?" Asked once per version, never over a running focus block
  // and never over an open panel: it waits for the block to stop and the deck (or the What
  // changed card, or the Plus menu) to close. On a Mac the prompt is app-modal and the overlay
  // floats above everything, so a prompt shown under an open deck froze both; while it is up the
  // overlay also yields, so a panel opened meanwhile (a hotkey) still sits under it. Later leaves
  // it for the next launch. Never while quitting, whose own pause stops the block, nor with the
  // screen locked or the computer going to sleep, when nobody is there to answer. Nor while an AI
  // works for another one (team.ts): that stops for good as Mayorly goes down, and on 2026-12-26 a
  // yes to this question cut off two pieces of twenty minutes each. Said yes to meanwhile, it is
  // installed once they are through.
  const releases = updateNews((url, init) => net.fetch(url, init))
  let offered: string | null = null
  let agreed = false
  const atWork = () => team.view().jobs.some((j) => j.state === 'runs')
  const updateNow = async () => {
    agreed = atWork()
    if (!agreed) return updates.install()
    log.info('[updates] waits for the AIs that are at work')
    sayOut({ phase: 'done', text: 'Mayorly updates once your AIs are through', stay: 6000 })
  }
  const offerUpdate = async () => {
    const version = updates.ready()
    if (!version || (version === offered && !agreed) || dialogOpen || quitting || engine.away || eyes.up() || atWork()) return
    const { status, block } = engine.state.desk
    if (status === 'running' && block?.kind === 'focus') return
    if (overlay.mode !== 'field') return
    if (agreed) return updateNow()
    const sections = releases.get(version)
    if (sections === undefined) return
    offered = version
    const detail = updateDetail(sections, computer, here, notes.seen())
    if (!detail) return log.info('[updates] nothing new on this computer, so nothing is asked:', version)
    dialogOpen = true
    try {
      const options: MessageBoxOptions = {
        type: 'info',
        title: 'Mayorly update',
        message: `Mayorly ${version} is ready`,
        detail,
        buttons: ['Update now', 'Later'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      }
      // A menu bar app is not frontmost by itself, and off macOS only a dialog the overlay owns stays above it.
      if (process.platform === 'darwin') app.focus({ steal: true })
      const { response } = await (process.platform === 'darwin' ? underMacDialog(() => dialog.showMessageBox(options)) : dialog.showMessageBox(overlay.win, options))
      if (response === 0) await updateNow()
    } finally {
      dialogOpen = false
    }
  }
  // What falls over is written down as places in the code, and sent once somebody has said yes (crashes.ts). Asked like an
  // update is, where it is in nobody's way.
  const askCrash = async (r: Parameters<typeof crashQuestion>[0]): Promise<CrashAnswer | null> => CRASH_ANSWERS[(await askQuietly(crashQuestion(r))) ?? -1] ?? null
  const askQuietly = async (options: MessageBoxOptions): Promise<number | null> => {
    const { status, block } = engine.state.desk
    if (dialogOpen || quitting || engine.away || eyes.up() || overlay.mode !== 'field' || engine.state.settings.gaming || ownLeagueMatchNow() === true || (status === 'running' && block?.kind === 'focus')) return null
    dialogOpen = true
    try {
      if (process.platform === 'darwin') app.focus({ steal: true })
      const { response } = await (process.platform === 'darwin' ? underMacDialog(() => dialog.showMessageBox(options)) : dialog.showMessageBox(overlay.win, options))
      return response
    } finally {
      dialogOpen = false
    }
  }
  const crashes = makeCrashes({
    file: join(dataDir, 'crashes.json'), build: BUILD, platform: process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux',
    api: app.isPackaged ? config.apiUrl : '',
    consent: () => engine.state.settings.crashReports,
    setConsent: (crashReports) => engine.dispatch({ type: 'settings/update', patch: { crashReports } }),
    ask: askCrash,
  })
  // What breaks while the app goes down breaks nothing for anybody, and is in the log: nobody is asked about it at the next launch.
  onFault((f) => { if (!quitting) crashes.heard(f) })
  ipcMain.handle(IPC.crashed, (_e, report: unknown, send: unknown) => crashes.crashed(report, send === true))
  let crashWord = engine.state.settings.crashReports
  engine.on(() => {
    if (engine.state.settings.crashReports === crashWord) return
    crashWord = engine.state.settings.crashReports
    void crashes.look()
  })
  about({ updates, install: updateNow, send })
  firstAsks({
    file: join(dataDir, 'asks.json'), fresh: engine.fresh, lastBeat: engine.before, opens: () => engine.state.settings.openAtLogin, ask: askQuietly,
    under: async (fn) => {
      dialogOpen = true
      return underMacDialog(fn).finally(() => (dialogOpen = false))
    },
    setOpens: () => void engine.dispatch({ type: 'settings/update', patch: { openAtLogin: true } }),
    say: (text, oops) => say({ phase: 'done', text, oops, stay: 9000 }),
  })
  onFieldMode = () => void offerUpdate()
  updates.onReady((version) => void releases.load(version).then(offerUpdate))
  engine.on(() => void offerUpdate())
  const tray = createTray(engine, overlay, { quit: () => quit('its menu'), command, togglePause, dataDir, updates: { ...updates, install: updateNow }, voice })
  trayAgain = tray.again
  // A right click on the tomato: the tray's menu, Quit included, where the pointer is.
  ipcMain.on(IPC.petMenu, () => tray.popup(overlay.win))
  overlay.win.webContents.on('render-process-gone', () => {
    started?.died()
    // It comes back as the pet. Until then a window as large as an open panel would take every click on the screen.
    overlay.setMode('field')
  })
  // Nothing stands in for a save that is lost: said before anything opens, or an empty Mayorly looks like a first run.
  const { trouble } = store
  while (trouble && !trouble.from) {
    if (process.platform === 'darwin') app.focus({ steal: true })
    const answer = dialog.showMessageBoxSync(lostQuestion(trouble, !!session))
    if (answer === 1) {
      if (trouble.parked) shell.showItemInFolder(join(dataDir, trouble.parked))
      else void shell.openPath(dataDir)
      continue
    }
    if (answer === 0) break
    // No failed start, and nothing is written: the next one asks again.
    started?.clear()
    app.exit(0)
    return
  }
  overlay.load()
  // The first launch opens the deck, which starts on the shelf and says what the keys are.
  let shortcutRequested = !!request
  if (engine.fresh) overlay.win.webContents.once('did-finish-load', () => setTimeout(() => {
    if (!shortcutRequested) command('deck')
  }, 1200))
  // A save that could not be read: say which backup stood in, where the user will see it.
  if (trouble?.from) overlay.win.webContents.once('did-finish-load', () => setTimeout(() => say({ phase: 'done', oops: true, stay: 12_000, text: restoredWords(trouble, !!session) }), 2500))
  if (updates.failedBefore) overlay.win.webContents.once('did-finish-load', () => setTimeout(() => say({ phase: 'done', oops: true, stay: 9000, text: DID_NOT_INSTALL }), 2500))
  engine.start()
  // What ran out while the computer was off, for whoever opens it.
  overlay.win.webContents.once('did-finish-load', () => {
    pageUp = true
    sayMissed(3500)
  })
  // Behind a locked screen itself, this launch has nobody at it: what an agent starts here runs its block, and no more.
  if (linux) {
    const stop = watchLock((locked) => {
      linuxLocked = locked
      // Tell the timer, the eye break and the background clocks together.
      if (locked) powerMonitor.emit('lock-screen')
      else powerMonitor.emit('unlock-screen')
    })
    app.once('before-quit', stop)
  } else void lockedNow().then((locked) => {
    if (locked) {
      goneAt = Date.now()
      engine.leave('locked')
      eyes.locked(true)
    } else if (locked === false && engine.away) back()
  })
  stream.start()
  bg3.start()
  eyes.start()
  // After the page is up and the launch is over with: its models take a second and a third of a gigabyte.
  setTimeout(() => voice.start(), 5000)
  // Which plans answer here: the clerk files on them, and the first question of the day does not wait for that. Looked at
  // again now and then, since somebody may have signed in or out elsewhere.
  setTimeout(() => {
    void plans.look()
    if (asking().on) void pictures.check()
  }, 8000)
  setInterval(() => void plans.look(), 60 * 60_000)
  // It starts three programs, so it waits until the launch is over.
  setTimeout(() => usage.start(), 60_000)
  crashes.start()
  // Orchestrator mode as it is set: what the lead is told is written anew at every launch and change (app-only: it is this copy that answers).
  if (app.isPackaged) {
    setTimeout(() => void team.settle(), 8_000)
    engine.on(() => void team.settle())
  }
  // Its first answer can act at once (Mayorly opened mid-match), so it waits for the page, whose
  // notice would otherwise go before anything listens; the later timer is in case the load came first.
  overlay.win.webContents.once('did-finish-load', () => setTimeout(() => league.start(), 2500))
  setTimeout(() => league.start(), 20_000)
  // The tray is sorted once at every launch, after the window is up, saying only what it moved.
  setTimeout(() => void sweepTray({ quiet: true }), 4000)

  // What a mayorly:// link may do, and what it comes to now, is in shared/deeplink.ts: it adds, opens and starts, and clears nothing.
  const handleUrl = (raw: string) => {
    const link = parseLink(raw)
    if (!link) return
    const step = stepOfLink(engine.state, link, Date.now(), randomUUID)
    // Never its words: a title may be private.
    log.info('url', link.is, step.do)
    if (step.do === 'no') return say({ phase: 'done', oops: true, text: step.why })
    if (step.do === 'capture') return void captureLine(step.text)
    if (step.do === 'pause') return togglePause()
    if (step.do === 'add') {
      engine.act(step.action, { cause: 'you', via: 'A link' })
      say({ phase: 'done', text: step.says })
      if (step.tray) void sweepTray({ quiet: true })
      return
    }
    if (step.do === 'start') {
      if (step.action) engine.act(step.action, { cause: 'you', via: 'A link' })
      return say({ phase: 'done', text: step.says })
    }
    // Nothing opens under the black of a forced eye break.
    if (eyes.forced()) return
    // The deck is asked for only while it is not up: the same word again puts it away.
    if (step.do === 'show') return void (step.what === 'deck' && overlay.mode === 'deck' ? undefined : command(step.what))
    command(step.do === 'openTask' ? `run:open:${step.kind}:${step.id}` : step.do === 'openLedger' ? `run:open:l:${step.id}` : `run:${DECK_PLACE[step.place] ?? 'go:Flow'}`)
  }
  // An address pressed in a task: one of ours is followed here, any other opens in the browser or in the mail.
  ipcMain.on(IPC.openLink, (_e, raw: unknown) => {
    const href = typeof raw === 'string' ? openable(raw) : null
    if (!href) return
    if (href.startsWith('mayorly:')) handleUrl(href)
    else void shell.openExternal(href).catch((err: Error) => log.warn('[link] could not be opened:', err.message))
  })
  // The portable Windows exe unpacks to a fresh temp folder each run, so registering it would
  // point every mayorly:// link at a path that is gone by the next launch.
  if (app.isPackaged && linux) installImageEntry()
  if (app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR) app.setAsDefaultProtocolClient('mayorly')
  onUrl = handleUrl
  for (const u of queuedUrls.splice(0)) handleUrl(u)
  for (const a of process.argv) if (a.startsWith('mayorly://')) handleUrl(a)
  // Another copy was started and refused itself; a mayorly:// link it carried is still followed.
  const act = (action: HotkeyAction, source: string) => {
    shortcutRequested = true
    const run = () => {
      handlers[action]()
      log.info('[shortcut]', source, action)
    }
    if (pageUp) run()
    else overlay.win.webContents.once('did-finish-load', run)
  }
  if (request && 'action' in request) act(request.action, 'launch')
  receive = (argv) => {
    const next = linux ? readAction(argv) : null
    if (next) return 'action' in next ? act(next.action, 'second-instance') : console.error(next.error)
    const u = argv.find((a) => a.startsWith('mayorly://'))
    if (u) handleUrl(u)
    else if (linux && !overlay.win.isVisible()) overlay.toggleVisible()
    else say({ phase: 'done', text: 'Mayorly is already running: this one' })
  }
  for (const argv of waiting.splice(0)) receive(argv)
  // macOS: opening the app again from Finder or Launchpad arrives here, not as a second instance.
  app.on('activate', () => command('deck'))
  // The next launch pauses a desk left running anyway. Paused as the app goes, the server is told: an AI
  // agent asked for something overnight would otherwise find the clock still running, and count the night.
  const stopWork = () => {
    if (quitting) return
    quitting = true
    log.info('[quit]', 'closing')
    started?.left()
    // First, so League's own note of a running task, which a restart mid-match reads, stays as it was.
    league.stop()
    stream.stop()
    bg3.stop()
    eyes.stop()
    voice.stop()
    guard?.stop()
    // Closed with the timer left going, it says so itself: its block runs to its end, and no further.
    if (engine.state.desk.status === 'running' && awaySince(engine.state.desk) === null) engine.dispatch({ type: 'desk/pause', at: Date.now() })
  }
  app.on('before-quit', (e) => {
    stopWork()
    engine.stop()
    stopAgents()
    grabbing.stop()
    macWatchOn(false)
    if (flushed || sync.current().phase === 'off') return
    // One bounded push so the last seconds of desk time reach the server.
    e.preventDefault()
    flushed = true
    void sync.flush().finally(() => app.quit())
  })
  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    usage.stop()
    team.end()
    plans.end()
  })
  // Windows: the person logs out or shuts down. A window is told, not the app, and nothing quits. Asked first,
  // which can still be called off: what there is goes to disk and to the server. Then told: as at a quit.
  if (process.platform === 'win32') {
    overlay.win.on('query-session-end', () => {
      engine.save()
      void sync.flush()
    })
    overlay.win.on('session-end', () => {
      stopWork()
      engine.stop()
      void sync.flush()
    })
  }
  // The HUD lives in the tray; closing its window is not quitting.
  app.on('window-all-closed', () => {})
}
