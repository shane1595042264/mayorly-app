// The microphone, opened in a hidden page of its own (main/voice/index.ts). It opens it, passes the sound to the voice
// process on the port it was given, and opens it again when it goes away. What Mayorly says out loud is played here
// too (talk.ts). It keeps nothing.
import type { FromMic, MicWant, Sound, ToMic, ToPage } from '../../../main/voice/wire'
import { AGAIN, BEHIND, Behind, STILL } from './behind'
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
/** What the sound is taken from the microphone by: without speakers, since an output held open all day would keep them, and the computer, awake. */
interface Tapped { ctx: AudioContext; tap: AudioNode; source: AudioNode; behind: Behind; since: number }
let open: (OpenMic & Tapped & { stream: MediaStream; port: MessagePort; label: string; choice: string; out: string }) | null = null
/** Each opening gives way to a later one. */
let turn = 0
const talk = talker({ says, mic: () => open })

const devices = () => navigator.mediaDevices.enumerateDevices()
const inputs = (all: MediaDeviceInfo[]) => all.filter((d) => d.kind === 'audioinput')
/** What Mayorly's own voice comes out of: how it comes back goes by that as well. */
const speakers = (all: MediaDeviceInfo[]) => all.find((d) => d.kind === 'audiooutput' && d.deviceId === 'default')?.label ?? ''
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

async function tapped(stream: MediaStream, port: MessagePort): Promise<Tapped> {
  // One window of the detector's at a time, or it would be at work 125 times a second for the same.
  const ctx = new AudioContext({ sampleRate: 16_000, latencyHint: 0.032, sinkId: { type: 'none' } } as AudioContextOptions)
  try {
    await ctx.audioWorklet.addModule('./mic-tap.js')
    const tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 2, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
    tap.port.onmessage = (e: MessageEvent<Sound>) => {
      // Another one is at the microphone, or still is.
      if (open?.ctx !== ctx) return
      // Copied on its way, never handed over: a buffer handed over arrives empty on the other side (electron#37565).
      port.postMessage(e.data.own ? { ...e.data, ...talk.about() } : e.data)
      look(e.data.still ?? 0)
    }
    const source = ctx.createMediaStreamSource(stream)
    source.connect(tap, 0, 0)
    await ctx.resume()
    return { ctx, tap, source, behind: new Behind(), since: performance.now() }
  } catch (err) {
    void ctx.close().catch(() => {})
    throw err
  }
}

/** It falls behind the microphone each time the computer hiccups (behind.ts): once nobody speaks, another one begins at the same microphone, and what waits before this one goes with it. */
let renewing = false
function look(still: number) {
  const o = open
  if (!o) return
  // Newer than TypeScript's list as well.
  const { stats } = o.stream.getAudioTracks()[0] as MediaStreamTrack & { stats?: { deliveredFramesDuration?: number } }
  const ms = o.behind.take(stats?.deliveredFramesDuration ?? performance.now(), o.ctx.currentTime * 1000)
  if (ms >= BEHIND && still >= STILL && !renewing && !talk.busy() && performance.now() - o.since > AGAIN) void renew(o, ms)
}
async function renew(o: NonNullable<typeof open>, ms: number) {
  renewing = true
  try {
    const next = await tapped(o.stream, o.port)
    // The microphone is another one by now, or Mayorly has begun to speak: it stays as it was.
    if (open !== o || talk.busy()) return void next.ctx.close().catch(() => {})
    open = { ...o, ...next }
    void o.ctx.close().catch(() => {})
    says({ type: 'behind', ms: Math.round(ms) })
  } catch {
    // It goes on with the one it has.
  } finally {
    renewing = false
  }
}

async function start() {
  const mine = ++turn
  const port = out
  if (!port) return
  shut()
  /** What is open by now. Another one has taken its place meanwhile, or it came to nothing: no microphone stays open that nobody listens to. */
  let stream: MediaStream | null = null
  let end: Tapped | null = null
  const undo = () => {
    stream?.getTracks().forEach((t) => t.stop())
    void end?.ctx.close().catch(() => {})
  }
  try {
    const choice = pickMic(inputs(await devices()), want.mic)
    /** `own`: whether all this computer plays is to be taken out of it. */
    const ask = (own: boolean) =>
      navigator.mediaDevices.getUserMedia({
        audio: {
          ...(choice.id ? { deviceId: { exact: choice.id } } : {}),
          channelCount: 1,
          // "all" takes out what the whole computer plays. Not in TypeScript's list yet. Only when it is wanted: the
          // canceller is at work a hundred times a second, all day.
          echoCancellation: (own && { exact: 'all' }) as unknown as boolean,
          noiseSuppression: false,
          // Never: Chromium's moves the microphone's own volume, as every other app has it. The detector's sound is made louder instead (mic-tap.js).
          autoGainControl: false,
          // As it comes from the microphone it may come in bigger pieces.
          latency: { ideal: 0.032 },
        } as MediaTrackConstraints,
      })
    stream = await ask(want.ownSound).catch((err: unknown) => {
      // Refused, or a system too old for it: the microphone all the same.
      if (!want.ownSound) throw err
      return ask(false)
    })
    if (mine !== turn) return undo()
    end = await tapped(stream, port)
    if (mine !== turn) return undo()
    const [track] = stream.getAudioTracks()
    const all = await devices()
    if (mine !== turn) return undo()
    open = { ...end, stream, port, clean: cancels(stream), label: track.label, choice: choice.name, out: speakers(all) }
    track.onended = () => {
      says({ type: 'lost' })
      void start()
    }
    says({ type: 'open', mic: track.label, out: open.out })
    says({ type: 'mics', mics: names(inputs(all)) })
  } catch (err) {
    undo()
    if (mine !== turn) return
    shut()
    const e = err as { name?: string; message?: string }
    says({ type: 'failed', name: e.name ?? 'Error', why: e.message ?? String(err) })
  }
}

// One plugged in or taken out: the one picked may be back, or the system's own choice another. Or it plays through others by now.
let settle = 0
navigator.mediaDevices.ondevicechange = () => {
  window.clearTimeout(settle)
  settle = window.setTimeout(async () => {
    const all = await devices()
    says({ type: 'mics', mics: names(inputs(all)) })
    if (out && (!open || open.choice !== pickMic(inputs(all), want.mic).name)) return void start()
    if (open && open.out !== speakers(all)) says({ type: 'out', out: (open.out = speakers(all)) })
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
  if (out) out.onmessage = (x: MessageEvent<ToPage>) => ('hush' in x.data ? talk.hush() : talk.softer(x.data.softer))
  void start()
})
