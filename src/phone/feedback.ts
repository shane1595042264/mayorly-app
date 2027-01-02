import { android } from './android'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { BUILD } from '../shared/build'
import { FEEDBACK_SHOT_PX, feedbackHistory, sampleHistory, sendFeedback, type FeedbackAnswer } from '../shared/feedback'
import { makeOutbox, type PendingFeedback } from '../shared/outbox'
import type { PhoneEngine } from './engine'
import { sessionSender, sessionToken, signOut } from './account'
import { API_URL, native, readText, web, writeJson } from './platform'
import { anySheet, onNoSheets } from './sheets'
import { showToast } from './toast'

// Feedback from the phone (MAYOR-45): the sheet (ui/Feedback.tsx) opens from the desk's header,
// from Settings, or from the toast a screenshot brings up. A screenshot of the app is heard
// natively (Screenshot.swift, iOS's screenshot notification), which sends a picture of the app's
// own view; the toast offers it as feedback and does nothing unless tapped.

interface ScreenshotPlugin {
  addListener(event: 'taken', fn: (e: { image: string }) => void): Promise<PluginListenerHandle>
}
const Screenshot = registerPlugin<ScreenshotPlugin>('Screenshot')

export interface FeedbackSheet {
  n: number
  shot: string | null
  edit?: PendingFeedback
  receipt?: { id: string; waiting?: boolean; key?: string }
}

let open: FeedbackSheet | null = null
export const feedbackSheet = () => open
/** Each opening is a new sheet, for its key; a screenshot taken while it is up joins the one there. */
let opened = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function openFeedback(shot: string | null = null) {
  open = open && !open.receipt ? { ...open, shot } : { shot, n: ++opened }
  emit()
}

export function closeFeedback() {
  open = null
  emit()
}

const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))

export function useFeedback() {
  return useSyncExternalStore(subscribe, feedbackSheet)
}

const off = !native && typeof location !== 'undefined' && /[?&](demo|fresh)\b/.test(location.search)
const file = 'feedback.json'
/** What is waiting there. One that is there and could not be opened throws, since writing would lose it; one that makes no sense is lost already. */
async function kept(): Promise<PendingFeedback[] | null> {
  const text = await readText(file)
  try {
    return JSON.parse(text ?? 'null') as PendingFeedback[] | null
  } catch {
    return null
  }
}
const outbox = makeOutbox({
  read: kept,
  write: (rows) => writeJson(file, rows),
  send: (row) => sendFeedback(API_URL, row.sender && row.sender === sessionSender() ? sessionToken() : null,
    web ? 'web' : android ? 'android' : 'iphone', `${BUILD.version} (${BUILD.commit})`, row),
  now: Date.now, newId: () => crypto.randomUUID(), later: (ms, fn) => setTimeout(fn, ms),
  said: (event) => {
    if (event.kind === 'trouble') showToast(event.why)
    if (event.kind === 'refused') {
      const still = () => outbox.current().some((x) => x.id === event.id && x.refused)
      showToast('Your feedback could not be filed', { action: 'Open', undo: () => editFeedback(event.id), still, ms: 8000 })
      if (open?.receipt?.id === event.id) editFeedback(event.id)
    } else if (event.kind === 'filed') {
      if (open?.receipt?.id === event.id) open = { ...open, receipt: { id: event.id, key: event.key } }
      else showToast(`Feedback filed as ${event.key}`)
    } else if (event.kind === 'waiting' && open?.receipt?.id === event.id) {
      open = { ...open, receipt: { id: event.id, waiting: true } }
    }
    emit()
  },
})

/** Installed after the account, which also listens for a return to the app. */
export function startFeedback(engine: Pick<PhoneEngine, 'onForeground'>) {
  if (off) return
  const previous = engine.onForeground
  engine.onForeground = (front) => {
    previous?.(front)
    if (front) outbox.wake()
  }
  window.addEventListener('online', outbox.wake)
  outbox.wake()
}

export function usePendingFeedback() {
  const rows = useSyncExternalStore(subscribe, outbox.current)
  const sending = useSyncExternalStore(subscribe, outbox.sending)
  return { rows, sending, retry: outbox.wake }
}

export function editFeedback(id: string) {
  const edit = outbox.current().find((x) => x.id === id && x.refused)
  if (!edit) return
  open = { edit, n: ++opened, shot: edit.screenshot ?? null }
  emit()
}

export async function discardFeedback(id: string) {
  await outbox.discard(id)
  if (open?.edit?.id === id) closeFeedback()
}

export async function submitFeedback(text: string, screenshot: string | null, sheet?: number, replace?: string): Promise<string> {
  if (off) throw new Error('Feedback is off in this preview.')
  try {
    const id = await outbox.put({ text, screenshot, sender: sessionSender() }, replace)
    if (open && open.n === sheet) {
      open = { n: open.n, shot: null, receipt: { id } }
      emit()
    }
    return id
  } catch (err) {
    if (sheet && open?.n !== sheet) showToast(err instanceof Error ? err.message : 'Could not save feedback.')
    throw err
  }
}

/** What this account sent, where it stands, and the rest of the board (MAYOR-74). ?demo has a sample. */
export async function readFeedback(): Promise<FeedbackAnswer> {
  const params = new URLSearchParams(location.search)
  if (!Capacitor.isNativePlatform() && params.has('demo')) return { ok: true, history: sampleHistory(Date.now(), params.has('admin')) }
  if (off) return { ok: false, error: 'Feedback is off in this preview.' }
  const token = sessionToken()
  const r = await feedbackHistory(API_URL, token)
  // The session it was asked with is over: as a sync finds out, unless another came meanwhile.
  if (!r.ok && r.ended && token && sessionToken() === token) void signOut()
  return r
}

/**
 * A picture picked from the phone (MAYOR-56), made into what a screenshot is: a JPEG data URL no
 * longer than FEEDBACK_SHOT_PX on its long edge, so a 12 megapixel photo uploads like a screenshot.
 */
export async function pictureOf(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, FEEDBACK_SHOT_PX / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const g = canvas.getContext('2d')
    if (!g) throw new Error('This phone could not read the picture')
    g.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.85)
  } catch (err) {
    throw err instanceof Error && err.message.startsWith('This phone') ? err : new Error('That picture could not be read. Try another one.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A screenshot taken over a sheet is offered once the sheets have gone, if that is this soon. */
const OFFER_WAIT_MS = 60_000

/** Once at launch: a screenshot of the app offers itself as feedback. */
export function listenForScreenshots() {
  if (!Capacitor.isPluginAvailable('Screenshot')) return
  const offer = (image: string) => showToast('Screenshot taken', () => openFeedback(image), 7000, 'Send feedback')
  let waiting: { image: string; at: number } | null = null
  void Screenshot.addListener('taken', (e) => {
    if (open) return openFeedback(e.image)
    // The toast sits under sheets, so over one it would go unseen: it waits for them to close.
    if (anySheet()) {
      waiting = { image: e.image, at: Date.now() }
      return
    }
    offer(e.image)
  })
  onNoSheets(() => {
    const w = waiting
    waiting = null
    if (w && Date.now() - w.at < OFFER_WAIT_MS) offer(w.image)
  })
}
