import { android } from './android'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { BUILD } from '../shared/build'
import { FEEDBACK_SHOT_PX, feedbackHistory, sampleHistory, sendFeedback, type FeedbackAnswer, type FeedbackSent } from '../shared/feedback'
import { sessionToken, signOut } from './account'
import { API_URL } from './platform'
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

let open: { shot: string | null; n: number } | null = null
/** Each opening is a new sheet, for its key; a screenshot taken while it is up joins the one there. */
let opened = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function openFeedback(shot: string | null = null) {
  open = { shot, n: open ? open.n : ++opened }
  emit()
}

export function closeFeedback() {
  open = null
  emit()
}

export function useFeedback(): { shot: string | null; n: number } | null {
  return useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => open)
}

export function submitFeedback(text: string, screenshot: string | null): Promise<FeedbackSent> {
  return sendFeedback(API_URL, sessionToken(), android ? 'android' : 'iphone', `${BUILD.version} (${BUILD.commit})`, { text, screenshot })
}

/** What this account sent, where it stands, and the rest of the board (MAYOR-74). ?demo has a sample. */
export async function readFeedback(): Promise<FeedbackAnswer> {
  const params = new URLSearchParams(location.search)
  if (!Capacitor.isNativePlatform() && params.has('demo')) return { ok: true, history: sampleHistory(Date.now(), params.has('admin')) }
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
