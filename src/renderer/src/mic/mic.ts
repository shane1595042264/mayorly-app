// The microphone, opened in a hidden page of its own (main/voice/index.ts). It opens it, passes the sound to the voice
// process on the port it was given, and opens it again when it goes away. What Mayorly says out loud is played here
// too (talk.ts). It keeps nothing.
import type { FromMic, MicWant, Sound, ToMic, ToPage } from '../../../main/voice/wire'
import { AGAIN, BEHIND, Behind, GIVES_UP, joins, PATIENT, rest, RETRY, STILL, UNSURE } from './behind'
import { WINDOW } from '../../../main/voice/listener'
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
interface Tapped {
  ctx: AudioContext
  tap: AudioNode
  source: AudioNode
  behind: Behind
  since: number
  /** What it has given before it was the one in use. */
  kept: Float32Array[]
}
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
  drop()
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

/** `lift`: how quiet the room is, as the tap before this one had it. */
async function tapped(stream: MediaStream, port: MessagePort, lift = 0): Promise<Tapped> {
  // One window of the detector's at a time, or it would be at work 125 times a second for the same.
  const ctx = new AudioContext({ sampleRate: 16_000, latencyHint: 0.032, sinkId: { type: 'none' } } as AudioContextOptions)
  try {
    await ctx.audioWorklet.addModule('./mic-tap.js')
    const tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 2, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit', processorOptions: { lift } })
    const kept: Float32Array[] = []
    tap.port.onmessage = (e: MessageEvent<Sound>) => {
      // Another one is at the microphone, or still is.
      if (open?.ctx !== ctx) return void (ctx.state === 'running' && kept.push(e.data.sound))
      // Copied on its way, never handed over: a buffer handed over arrives empty on the other side (electron#37565).
      port.postMessage(e.data.own ? { ...e.data, ...talk.about() } : e.data)
      look(e.data)
    }
    const source = ctx.createMediaStreamSource(stream)
    source.connect(tap, 0, 0)
    await ctx.resume()
    return { ctx, tap, source, behind: new Behind(), since: performance.now(), kept }
  } catch (err) {
    void ctx.close().catch(() => {})
    throw err
  }
}

/** It falls behind the microphone each time the computer hiccups (behind.ts): the next one, which is to take its place, and since when one is wanted. */
let next: Tapped | null = null
let wanted: number | null = null
let renewing = false
let tried = -Infinity
function drop() {
  void next?.ctx.close().catch(() => {})
  next = null
}
function look(d: Sound) {
  const o = open
  if (!o) return
  const now = performance.now()
  // Newer than TypeScript's list as well.
  const { stats } = o.stream.getAudioTracks()[0] as MediaStreamTrack & { stats?: { deliveredFramesDuration?: number } }
  const ms = o.behind.take(stats?.deliveredFramesDuration ?? now, o.ctx.currentTime * 1000)
  // What Mayorly says is held against what this one hears: it stays for as long as that lasts.
  if (ms < BEHIND || talk.busy()) {
    wanted = null
    return drop()
  }
  wanted ??= now
  if (next) return joined(o, next, d, ms)
  if (!renewing && now - o.since > AGAIN && now - tried > RETRY && ((d.still ?? 0) >= STILL || now - wanted > PATIENT)) void renew(o, d.lift)
}
async function renew(o: NonNullable<typeof open>, lift: number) {
  renewing = true
  tried = performance.now()
  try {
    const one = await tapped(o.stream, o.port, lift)
    // The microphone is another one by now, or Mayorly has begun to speak.
    if (open !== o || talk.busy()) void one.ctx.close().catch(() => {})
    else next = one
  } catch {
    // It goes on with the one it has.
  } finally {
    renewing = false
  }
}
/** The last of what the late one has given is found in what the next one has: that goes on from there. */
function joined(o: NonNullable<typeof open>, by: Tapped, d: Sound, ms: number) {
  const all = new Float32Array(by.kept.reduce((n, w) => n + w.length, 0))
  let n = 0
  for (const w of by.kept) {
    all.set(w, n)
    n += w.length
  }
  const tries = performance.now() - by.since
  const at = joins(d.sound.subarray(-WINDOW), all, tries > UNSURE)
  if (at === null) return void (tries > GIVES_UP && drop())
  open = { ...o, ...by }
  next = wanted = null
  by.kept.length = 0
  void o.ctx.close().catch(() => {})
  const more = rest(all, at)
  if (more.length) o.port.postMessage({ sound: more, quiet: false, lift: d.lift } satisfies Sound)
  const late = (all.length - at) / 16
  says({ type: 'behind', late: Math.round(late), lost: Math.max(0, Math.round(ms - late)) })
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
