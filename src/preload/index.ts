import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type Bridge } from '../shared/bridge'
import type { StateLine } from '../shared/patch'
import { KEEP_MAX } from '../shared/files'

// A page comes in pieces (main.tsx), and the shell speaks to it as soon as its first one is there: a caption's words, an
// effect, where the tomato is, a command. What is said before anybody in the page listens is kept for whoever is first
// to, for as long as a page may take to come.
const EARLY = [IPC.caption, IPC.effect, IPC.layout, IPC.command, IPC.events, IPC.clerk, IPC.hotkeyFailures, IPC.eyes, IPC.ask] as const
const COMING_MS = 15_000
const early = new Map<string, { said: unknown[]; over: () => void }>()
for (const channel of EARLY) {
  const said: unknown[] = []
  const h = (_: IpcRendererEvent, v: unknown) => void said.push(v)
  ipcRenderer.on(channel, h)
  early.set(channel, { said, over: () => { ipcRenderer.off(channel, h); early.delete(channel) } })
}
setTimeout(() => { for (const x of [...early.values()]) x.over() }, COMING_MS)

function sub<T>(channel: string, fn: (v: T) => void): () => void {
  const h = (_: IpcRendererEvent, v: T) => fn(v)
  const before = early.get(channel)
  before?.over()
  ipcRenderer.on(channel, h)
  for (const v of before?.said ?? []) fn(v as T)
  return () => ipcRenderer.off(channel, h)
}

/** The state comes as all of it once and then as what is new (shared/patch.ts), and is put together in the page: what crosses from here into it is copied, so nothing would stay the object it was. */
const bridge: Omit<Bridge, 'getState' | 'onState'> & { states: StateLine } = {
  kind: 'electron',
  linux: process.platform === 'linux',
  alarms: {
    pick: () => ipcRenderer.invoke(IPC.alarmPick),
    save: (kind, name, dataUrl) => ipcRenderer.invoke(IPC.alarmSave, kind, name, dataUrl),
    read: (id) => ipcRenderer.invoke(IPC.alarmRead, id),
  },
  files: {
    most: KEEP_MAX.computer,
    keep: (bytes) => ipcRenderer.invoke(IPC.filesKeep, bytes),
    read: (id) => ipcRenderer.invoke(IPC.filesRead, id),
    stands: (ids) => ipcRenderer.invoke(IPC.filesStands, ids),
    onStands: (fn) => sub(IPC.filesMoved, fn),
    pick: () => ipcRenderer.invoke(IPC.filesPick),
    retry: () => ipcRenderer.send(IPC.filesRetry),
    save: (f) => ipcRenderer.invoke(IPC.filesSave, f),
    show: (f) => ipcRenderer.invoke(IPC.filesShow, f),
    open: (f) => ipcRenderer.invoke(IPC.filesOpen, f),
    folder: () => ipcRenderer.invoke(IPC.filesFolder),
  },
  states: { whole: () => ipcRenderer.invoke(IPC.getState), onPatch: (fn) => sub(IPC.state, fn) },
  system: { says: () => ipcRenderer.invoke(IPC.systemSays), onSays: (fn) => sub(IPC.systemSays, fn) },
  dispatch: (action) => ipcRenderer.invoke(IPC.dispatch, action),
  onEvents: (fn) => sub(IPC.events, fn),
  onCommand: (fn) => sub(IPC.command, fn),
  onGrabbed: (fn) => sub(IPC.grabbed, fn),
  openLink: (href) => ipcRenderer.send(IPC.openLink, href),
  setMode: (mode) => ipcRenderer.send(IPC.setMode, mode),
  setHit: (hit) => ipcRenderer.send(IPC.setHit, hit),
  onHit: (fn) => sub(IPC.hit, fn),
  petMenu: () => ipcRenderer.send(IPC.petMenu),
  getLayout: () => ipcRenderer.invoke(IPC.getLayout),
  setCaption: (text, style) => ipcRenderer.send(IPC.setCaption, text, style),
  onCaption: (fn) => sub(IPC.caption, fn),
  onLayout: (fn) => sub(IPC.layout, fn),
  onPetWay: (fn) => sub(IPC.petWay, fn),
  accountsAvailable: () => ipcRenderer.invoke(IPC.accountsAvailable),
  getAccount: () => ipcRenderer.invoke(IPC.getAccount),
  signIn: () => ipcRenderer.invoke(IPC.signIn),
  signOut: () => ipcRenderer.invoke(IPC.signOut),
  deleteAccount: () => ipcRenderer.invoke(IPC.deleteAccount),
  signOutEverywhere: () => ipcRenderer.invoke(IPC.signOutEverywhere),
  signedIn: () => ipcRenderer.invoke(IPC.signedIn),
  share: (ask) => ipcRenderer.invoke(IPC.share, ask),
  api: (ask) => ipcRenderer.invoke(IPC.api, ask),
  endSession: (id) => ipcRenderer.invoke(IPC.endSession, id),
  linkPhone: () => ipcRenderer.invoke(IPC.linkPhone),
  admin: {
    people: () => ipcRenderer.invoke(IPC.adminPeople),
    costs: () => ipcRenderer.invoke(IPC.adminCosts),
    key: { get: () => ipcRenderer.invoke(IPC.adminKeyGet), onView: (fn) => sub(IPC.adminKey, fn) },
    add: (email) => ipcRenderer.invoke(IPC.adminAdd, email),
    remove: (email) => ipcRenderer.invoke(IPC.adminRemove, email),
  },
  sendFeedback: async (d, replace, saved) => {
    const request = crypto.randomUUID()
    const stop = sub<{ request: string; id: string }>(IPC.feedbackSaved, (r) => {
      if (r.request === request) saved?.(r.id)
    })
    try {
      return await ipcRenderer.invoke(IPC.sendFeedback, d, replace, request)
    } finally {
      stop()
    }
  },
  feedbackLeft: (id) => ipcRenderer.send(IPC.feedbackLeft, id),
  pendingFeedback: () => ipcRenderer.invoke(IPC.pendingFeedback),
  discardFeedback: (id) => ipcRenderer.invoke(IPC.discardFeedback, id),
  feedbackHistory: () => ipcRenderer.invoke(IPC.feedbackHistory),
  onFeedbackShot: (fn) => sub(IPC.feedbackShot, fn),
  log: (level, message) => ipcRenderer.send(IPC.log, level, message),
  crashed: (report, send) => ipcRenderer.invoke(IPC.crashed, report, send),
  getInfo: () => ipcRenderer.invoke(IPC.getInfo),
  updates: { get: () => ipcRenderer.invoke(IPC.updateGet), onView: (fn) => sub(IPC.updateView, fn), check: () => ipcRenderer.invoke(IPC.updateCheck), install: () => ipcRenderer.send(IPC.updateInstall) },
  helpers: { get: () => ipcRenderer.invoke(IPC.helpersGet), onView: (fn) => sub(IPC.helpersView, fn), again: (id) => ipcRenderer.send(IPC.helperAgain, id) },
  getBuild: () => ipcRenderer.invoke(IPC.getBuild),
  whatsNew: () => ipcRenderer.invoke(IPC.whatsNew),
  newsTime: () => ipcRenderer.invoke(IPC.newsTime),
  seenBuild: () => ipcRenderer.send(IPC.seenBuild),
  exportState: () => ipcRenderer.invoke(IPC.exportState),
  print: (html) => ipcRenderer.invoke(IPC.print, html),
  moveIn: {
    found: () => ipcRenderer.invoke(IPC.found),
    local: (id, here) => ipcRenderer.invoke(IPC.local, id, here),
    hold: (on) => ipcRenderer.send(IPC.holdImport, on),
    enabled: () => ipcRenderer.invoke(IPC.enabled),
    start: (app, challenge) => ipcRenderer.invoke(IPC.signImport, app, challenge),
    cancel: () => ipcRenderer.send(IPC.cancelImport),
    claim: (verifier, code) => ipcRenderer.invoke(IPC.claimImport, verifier, code),
  },
  pickImport: () => ipcRenderer.invoke(IPC.pickImport),
  runImport: (actions) => ipcRenderer.invoke(IPC.runImport, actions),
  importOwn: (state, how) => ipcRenderer.invoke(IPC.importOwn, state, how),
  copies: { list: () => ipcRenderer.invoke(IPC.copyList), look: (id) => ipcRenderer.invoke(IPC.copyLook, id), putBack: (id) => ipcRenderer.invoke(IPC.copyPutBack, id) },
  exportAs: (kind) => ipcRenderer.invoke(IPC.exportAs, kind),
  onAccount: (fn) => sub(IPC.account, fn),
  onSync: (fn) => sub(IPC.sync, fn),
  ai: {
    get: () => ipcRenderer.invoke(IPC.aiGet),
    addKey: (key) => ipcRenderer.invoke(IPC.aiAddKey, key),
    removeKey: (id) => ipcRenderer.invoke(IPC.aiRemoveKey, id),
    recheckKey: (id) => ipcRenderer.invoke(IPC.aiRecheckKey, id),
    setPreferredModel: (id, model) => ipcRenderer.invoke(IPC.aiPreferredModel, id, model),
    setPreferredProvider: (provider) => ipcRenderer.invoke(IPC.aiPreferredProvider, provider),
    syncSetup: (passphrase) => ipcRenderer.invoke(IPC.aiSyncSetup, passphrase),
    syncUnlock: (passphrase) => ipcRenderer.invoke(IPC.aiSyncUnlock, passphrase),
    syncReset: () => ipcRenderer.invoke(IPC.aiSyncReset),
    sweepTray: () => ipcRenderer.invoke(IPC.aiSweep),
    calibrate: () => ipcRenderer.invoke(IPC.aiCalibrate),
    premium: (act) => ipcRenderer.invoke(IPC.aiPremium, act),
    instruct: (text) => ipcRenderer.invoke(IPC.instruct, text),
    pickGlyph: (name, criterion, options, taken) => ipcRenderer.invoke(IPC.aiPickGlyph, name, criterion, options, taken),
    arrange: (request) => ipcRenderer.invoke(IPC.aiArrange, request),
    applyArrangement: (id, picks) => ipcRenderer.invoke(IPC.aiApplyArrangement, id, picks),
    discardArrangement: (id) => ipcRenderer.send(IPC.aiDiscardArrangement, id),
  },
  onAi: (fn) => sub(IPC.ai, fn),
  calendar: {
    addSource: (url, label, titles) => ipcRenderer.invoke(IPC.calAddSource, url, label, titles),
    removeSource: (id) => ipcRenderer.invoke(IPC.calRemoveSource, id),
    refreshSources: () => ipcRenderer.invoke(IPC.calRefresh),
    google: () => ipcRenderer.invoke(IPC.calGoogle),
    onGoogle: (fn) => sub(IPC.calGoogleView, fn),
    connectGoogle: () => ipcRenderer.invoke(IPC.calGoogleConnect),
    pickGoogle: (account, cal, on) => ipcRenderer.invoke(IPC.calGooglePick, account, cal, on),
    dropGoogle: (account) => ipcRenderer.invoke(IPC.calGoogleDrop, account),
    planGoogle: (account, how) => ipcRenderer.invoke(IPC.calGooglePlan, account, how),
    feed: (op) => ipcRenderer.invoke(IPC.calFeed, op),
  },
  addAddress: (op) => ipcRenderer.invoke(IPC.addAddress, op),
  run: (id, value) => ipcRenderer.send(IPC.run, id, value),
  tell: (text, picked) => ipcRenderer.invoke(IPC.tell, text, picked),
  undo: (redo) => ipcRenderer.invoke(IPC.undo, redo === true),
  onUndo: (fn) => sub(IPC.undoNote, fn),
  rings: {
    get: () => ipcRenderer.invoke(IPC.ringsGet),
    onShow: (fn) => sub(IPC.rings, fn),
    answer: (id, how) => ipcRenderer.send(IPC.ringAnswer, id, how),
  },
  onClerk: (fn) => sub(IPC.clerk, fn),
  onClerkAsk: (fn) => sub(IPC.clerkAsk, fn),
  setMoving: (on) => ipcRenderer.send(IPC.moving, on),
  nudge: (dx, dy) => ipcRenderer.send(IPC.nudge, dx, dy),
  snap: (corner) => ipcRenderer.send(IPC.snap, corner),
  placePet: (x, y, screenX, screenY) => ipcRenderer.send(IPC.placePet, x, y, screenX, screenY),
  ...(process.platform !== 'win32' ? { carryPet: (dx: number, dy: number, done: boolean) => ipcRenderer.send(IPC.carryPet, dx, dy, done) } : {}),
  setPetHeld: (held) => ipcRenderer.send(IPC.petHeld, held),
  onEffect: (fn) => sub(IPC.effect, fn),
  effectDone: (heard) => ipcRenderer.send(IPC.effectDone, heard),
  previewImpact: (moment, style) => ipcRenderer.send(IPC.impactPreview, moment, style),
  closeDrawer: () => ipcRenderer.send(IPC.drawerClose),
  toggleImmersive: () => ipcRenderer.send(IPC.immersiveToggle),
  onHotkeyFailures: (fn) => sub(IPC.hotkeyFailures, fn),
  holdHotkeys: (on) => ipcRenderer.send(IPC.hotkeysHold, on),
  stream: {
    get: () => ipcRenderer.invoke(IPC.streamGet),
    onStatus: (fn) => sub(IPC.streamStatus, fn),
  },
  keyGuard: process.platform === 'darwin' ? { get: () => ipcRenderer.invoke(IPC.keyGuardGet), onStatus: (fn) => sub(IPC.keyGuard, fn) } : undefined,
  claudeHook: {
    get: () => ipcRenderer.invoke(IPC.claudeHookGet),
    connect: () => ipcRenderer.invoke(IPC.claudeHookConnect),
    connectCodex: () => ipcRenderer.invoke(IPC.codexHookConnect),
    openStore: () => ipcRenderer.invoke(IPC.extensionStore),
    openAccessibility: () => ipcRenderer.invoke(IPC.accessibilityOpen),
  },
  switchLog: {
    get: () => ipcRenderer.invoke(IPC.switchLogGet),
    onAdd: (fn) => sub(IPC.switchLog, fn),
    close: () => ipcRenderer.send(IPC.switchLogClose),
  },
  birthdays: {
    get: () => ipcRenderer.invoke(IPC.birthdaysGet),
    ask: () => ipcRenderer.invoke(IPC.birthdaysAsk),
    openSettings: () => ipcRenderer.invoke(IPC.birthdaysOpen),
    shown: () => ipcRenderer.send(IPC.birthdaysShown),
  },
  dates: {
    get: () => ipcRenderer.invoke(IPC.datesGet),
    onView: (fn) => sub(IPC.dates, fn),
    ask: () => ipcRenderer.invoke(IPC.datesAsk),
    tick: (key, on) => ipcRenderer.invoke(IPC.datesTick, key, on),
    turn: (on) => ipcRenderer.invoke(IPC.datesTurn, on),
    openSettings: (of) => ipcRenderer.invoke(IPC.datesOpen, of),
    reminders: () => ipcRenderer.invoke(IPC.datesReminders),
  },
  usage: {
    get: () => ipcRenderer.invoke(IPC.usageGet),
    look: (anew) => ipcRenderer.invoke(IPC.usageLook, anew === true),
    onView: (fn) => sub(IPC.usage, fn),
    open: (id) => ipcRenderer.send(IPC.usageOpen, id),
  },
  team: {
    get: () => ipcRenderer.invoke(IPC.teamGet),
    look: () => ipcRenderer.invoke(IPC.teamLook),
    onView: (fn) => sub(IPC.team, fn),
    stop: (id) => ipcRenderer.send(IPC.teamStop, id),
    open: (by, id) => ipcRenderer.send(IPC.teamOpen, by, id),
    again: () => ipcRenderer.send(IPC.teamAgain),
  },
  eyes: {
    get: () => ipcRenderer.invoke(IPC.eyesGet),
    onShow: (fn) => sub(IPC.eyes, fn),
    now: () => ipcRenderer.send(IPC.eyesNow),
    skip: () => ipcRenderer.send(IPC.eyesSkip),
    says: () => ipcRenderer.invoke(IPC.eyesSays),
    ring: () => ipcRenderer.invoke(IPC.eyesRingGet),
    onRing: (fn) => sub(IPC.eyesRing, fn),
  },
  voice: {
    get: () => ipcRenderer.invoke(IPC.voiceGet),
    onStatus: (fn) => sub(IPC.voiceStatus, fn),
    watch: (on) => ipcRenderer.send(IPC.voiceWatch, on),
    retry: () => ipcRenderer.send(IPC.voiceRetry),
    teach: (on) => ipcRenderer.send(IPC.voiceTeach, on),
    skip: () => ipcRenderer.send(IPC.voiceSkip),
    forget: (what) => ipcRenderer.send(IPC.voiceForget, what),
    letPress: () => ipcRenderer.send(IPC.voiceLetPress),
    getLight: () => ipcRenderer.invoke(IPC.voiceLightGet),
    onLight: (fn) => sub(IPC.voiceLight, fn),
  },
  answers: {
    get: () => ipcRenderer.invoke(IPC.askGet),
    onView: (fn) => sub(IPC.ask, fn),
    ask: (text) => ipcRenderer.send(IPC.askText, text),
    again: () => ipcRenderer.send(IPC.askDo, 'again'),
    leave: () => ipcRenderer.send(IPC.askDo, 'leave'),
    writes: (some) => ipcRenderer.send(IPC.askDo, some ? 'writes' : 'empty'),
    stop: () => ipcRenderer.send(IPC.askDo, 'stop'),
    say: (on) => ipcRenderer.send(IPC.askSay, on),
    copy: () => ipcRenderer.send(IPC.askDo, 'copy'),
    open: (url) => ipcRenderer.send(IPC.askOpen, url),
    fit: (height) => ipcRenderer.send(IPC.askFit, height),
    keys: () => ipcRenderer.send(IPC.askDo, 'keys'),
    who: () => ipcRenderer.invoke(IPC.askWho),
    onWho: (fn) => sub(IPC.askWho, fn),
    set: (patch) => ipcRenderer.send(IPC.askSet, patch),
    check: (anew) => ipcRenderer.send(IPC.askCheck, anew),
    letSee: () => ipcRenderer.send(IPC.askSee),
    setUp: (id) => ipcRenderer.send(IPC.askSetUp, id),
    close: () => ipcRenderer.send(IPC.askDo, 'close'),
  },
}

contextBridge.exposeInMainWorld('mayorly', bridge)
