// The microphone, opened in a hidden page of its own (main/voice/index.ts). It opens it, passes the sound to the voice
// process on the port it was given, and opens it again when it goes away. It keeps nothing.
import type { FromMic, MicWant } from '../../../main/voice/wire'
import { pickMic, realMics } from './pick'

declare global {
  interface Window {
    mic: { says: (m: FromMic) => void }
  }
}

const says = (m: FromMic) => window.mic.says(m)
let want: MicWant = { mic: '', ownSound: false }
let out: MessagePort | null = null
let open: { ctx: AudioContext; stream: MediaStream; label: string; choice: string } | null = null
/** Each opening gives way to a later one. */
let turn = 0

const inputs = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput')
const names = (all: MediaDeviceInfo[]) => realMics(all).map((d) => d.label).filter(Boolean)

function shut() {
  if (!open) return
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
    const ask = (own: boolean) =>
      navigator.mediaDevices.getUserMedia({
        audio: {
          ...(choice.id ? { deviceId: { exact: choice.id } } : {}),
          channelCount: 1,
          // "all" takes out what the whole computer plays. Not in TypeScript's list yet. Only when it is wanted: the
          // canceller is at work a hundred times a second, all day.
          echoCancellation: (own ? { exact: 'all' } : false) as unknown as boolean,
          noiseSuppression: false,
          // Never: Chromium's moves the microphone's own volume, as every other app has it. The detector's sound is made louder instead (mic-tap.js).
          autoGainControl: false,
          // As it comes from the microphone it may come in bigger pieces.
          latency: { ideal: 0.032 },
        } as MediaTrackConstraints,
      })
    const stream = await ask(want.ownSound).catch((err: unknown) => {
      // Refused, or a system too old for it: the microphone all the same.
      if (!want.ownSound) throw err
      return ask(false)
    })
    if (mine !== turn) return stream.getTracks().forEach((t) => t.stop())
    // No speakers: an output held open all day would keep them, and the computer, awake.
    // One window of the detector's at a time, or it would be at work 125 times a second for the same.
    const ctx = new AudioContext({ sampleRate: 16_000, latencyHint: 0.032, sinkId: { type: 'none' } } as AudioContextOptions)
    await ctx.audioWorklet.addModule('./mic-tap.js')
    const tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
    // Copied on its way, never handed over: a buffer handed over arrives empty on the other side (electron#37565).
    tap.port.onmessage = (e) => port.postMessage(e.data)
    ctx.createMediaStreamSource(stream).connect(tap)
    await ctx.resume()
    if (mine !== turn) {
      stream.getTracks().forEach((t) => t.stop())
      return void ctx.close()
    }
    const [track] = stream.getAudioTracks()
    open = { ctx, stream, label: track.label, choice: choice.name }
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
  if (e.source !== window || (e.data as { type?: string } | null)?.type !== 'mic-port') return
  want = (e.data as { want: MicWant }).want
  out?.close()
  out = e.ports[0] ?? null
  void start()
})
