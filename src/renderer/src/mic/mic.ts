// The microphone, opened in a hidden page of its own (main/voice/index.ts). It opens it, passes the sound to the voice
// process on the port it was given, and opens it again when it goes away. What Mayorly says out loud is played here
// too (talk.ts). It keeps nothing.
import type { FromMic, MicWant, ToMic, ToPage } from '../../../main/voice/wire'
import { pickMic, realMics } from './pick'
import { cancels, talker, type OpenMic } from './talk'

declare global {
  interface Window {
    mic: { says: (m: FromMic) => void }
  }
}

const says = (m: FromMic) => window.mic.says(m)
let want: MicWant = { mic: '', ownSound: false }
let out: MessagePort | null = null
let open: (OpenMic & { stream: MediaStream; label: string; choice: string }) | null = null
/** Each opening gives way to a later one. */
let turn = 0
const talk = talker({ says, mic: () => open })

const inputs = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput')
const names = (all: MediaDeviceInfo[]) => realMics(all).map((d) => d.label).filter(Boolean)

function shut() {
  if (!open) return
  talk.lost()
  const { ctx, stream } = open
  open = null
  for (const t of stream.getTracks()) {
    t.onended = null
    t.stop()
  }
  void ctx.close().catch(() => {})
}

async function start() {
  const mine = ++turn
  const port = out
  if (!port) return
  shut()
  try {
    const choice = pickMic(await inputs(), want.mic)
    /** `own`: what is to be taken out of it: nothing, all this computer plays, or what Mayorly does. */
    const ask = (own: false | 'all' | 'ours') =>
      navigator.mediaDevices.getUserMedia({
        audio: {
          ...(choice.id ? { deviceId: { exact: choice.id } } : {}),
          channelCount: 1,
          // "all" takes out what the whole computer plays. Not in TypeScript's list yet. Only when it is wanted: the
          // canceller is at work a hundred times a second, all day.
          echoCancellation: (own === 'all' ? { exact: 'all' } : own === 'ours') as unknown as boolean,
          noiseSuppression: false,
          // Never: Chromium's moves the microphone's own volume, as every other app has it. The detector's sound is made louder instead (mic-tap.js).
          autoGainControl: false,
          // As it comes from the microphone it may come in bigger pieces.
          latency: { ideal: 0.032 },
        } as MediaTrackConstraints,
      })
    const stream = await ask(want.ownSound && 'all').catch((err: unknown) => {
      // Refused, or a system too old for it: the microphone all the same.
      if (!want.ownSound) throw err
      return ask(false)
    })
    if (mine !== turn) return stream.getTracks().forEach((t) => t.stop())
    // No speakers: an output held open all day would keep them, and the computer, awake.
    // One window of the detector's at a time, or it would be at work 125 times a second for the same.
    const ctx = new AudioContext({ sampleRate: 16_000, latencyHint: 0.032, sinkId: { type: 'none' } } as AudioContextOptions)
    await ctx.audioWorklet.addModule('./mic-tap.js')
    const tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 3, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
    // Copied on its way, never handed over: a buffer handed over arrives empty on the other side (electron#37565).
    tap.port.onmessage = (e: MessageEvent<{ own?: Float32Array }>) => port.postMessage(e.data.own ? { ...e.data, ...talk.about() } : e.data)
    const raw = ctx.createMediaStreamSource(stream)
    raw.connect(tap, 0, 0)
    // Always, and never read there: a source joined to nothing stands still, and would go on later with sound that is old.
    raw.connect(tap, 0, 2)
    await ctx.resume()
    if (mine !== turn) {
      stream.getTracks().forEach((t) => t.stop())
      return void ctx.close()
    }
    const [track] = stream.getAudioTracks()
    open = { ctx, tap, raw, stream, clean: cancels(stream), again: () => ask('ours'), label: track.label, choice: choice.name }
    track.onended = () => {
      says({ type: 'lost' })
      void start()
    }
    says({ type: 'open', mic: track.label })
    says({ type: 'mics', mics: names(await inputs()) })
  } catch (err) {
    if (mine !== turn) return
    shut()
    const e = err as { name?: string; message?: string }
    says({ type: 'failed', name: e.name ?? 'Error', why: e.message ?? String(err) })
  }
}

// One plugged in or taken out: the one picked may be back, or the system's own choice another.
let settle = 0
navigator.mediaDevices.ondevicechange = () => {
  window.clearTimeout(settle)
  settle = window.setTimeout(async () => {
    const all = await inputs()
    says({ type: 'mics', mics: names(all) })
    if (out && (!open || open.choice !== pickMic(all, want.mic).name)) void start()
  }, 700)
}

window.addEventListener('message', (e) => {
  if (e.source !== window) return
  const m = e.data as { type: 'mic-port'; want: MicWant } | { type: 'mic-talk'; talk: ToMic } | null
  if (m?.type === 'mic-talk') return talk.take(m.talk)
  if (m?.type !== 'mic-port') return
  want = m.want
  out?.close()
  out = e.ports[0] ?? null
  // The voice process hears somebody speak into what is being said.
  if (out) out.onmessage = (x: MessageEvent<ToPage>) => x.data.hush && talk.hush()
  void start()
})
