// The engine behind the listener (MAYOR-82): sherpa-onnx (Apache-2.0) and three models, all on the computer. It
// opens no connection and writes nothing. Loaded only in the voice process (ear.ts), so a slow moment here
// never holds up the desk.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { PAUSE_MS, RATE, SPEECH_MS, WINDOW, type Engine, type Words } from './listener'
import { hotwords } from './hotwords'
import { evened } from './lift'

/** What is used of sherpa-onnx-node, which describes itself in comments only. */
interface Sherpa {
  Vad: new (config: object, seconds: number) => { acceptWaveform(samples: Float32Array): void; isDetected(): boolean; isEmpty(): boolean; pop(): void; reset(): void }
  OfflineRecognizer: { createAsync(config: object): Promise<Recognizer> }
  SpeakerEmbeddingExtractor: new (config: object) => { createStream(): SpeakerStream; isReady(s: SpeakerStream): boolean; compute(s: SpeakerStream, external: boolean): Float32Array }
}
interface Recognizer {
  createStream(hotwords?: string): { acceptWaveform(w: { sampleRate: number; samples: Float32Array }): void }
  decodeAsync(stream: object): Promise<{ text: string; tokens: string[]; ys_log_probs: number[] }>
}
interface SpeakerStream {
  acceptWaveform(w: { sampleRate: number; samples: Float32Array }): void
  inputFinished(): void
}

/** The model files, as they lie in the voice folder beside the save (models.ts). */
export const FILES = {
  encoder: 'encoder.int8.onnx',
  decoder: 'decoder.int8.onnx',
  joiner: 'joiner.int8.onnx',
  tokens: 'tokens.txt',
  vad: 'silero_vad.onnx',
  speaker: 'speaker.onnx',
} as const

export interface VoiceEngine extends Engine {
  /** What is likely to be said: the commands, the open tasks, the choices on screen, and the words that tell a task by themselves. The recognizer leans toward them. */
  expect(phrases: string[], alone?: string[]): void
  /** The words with nothing expected but these phrases, and those this hard: what the person's own words are looked for with. */
  among(samples: Float32Array, phrases: string[], score: number): Promise<Words>
  /** The voice in this sound, as numbers to compare (speaker.ts); null when there is too little of it. */
  voice(samples: Float32Array): Float32Array | null
  /** Whether there is a voice at all in these windows, some tenths of a second. */
  voiced(windows: Float32Array[]): boolean
}

/** @param root where `sherpa-onnx-node` is found from: a folder with a node_modules in it, ending in a slash */
export async function makeEngine(root: string, models: string): Promise<VoiceEngine> {
  const load = createRequire(root)
  let sherpa: Sherpa
  try {
    sherpa = load('sherpa-onnx-node') as Sherpa
  } catch (err) {
    // The package says only that it could not find itself: the library's own word is the one worth logging.
    load(`sherpa-onnx-${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`)
    throw err
  }
  const at = (f: keyof typeof FILES) => join(models, FILES[f])
  const detects = (speechMs: number, seconds: number) => new sherpa.Vad(
    { sileroVad: { model: at('vad'), threshold: 0.5, minSpeechDuration: speechMs / 1000, minSilenceDuration: PAUSE_MS / 1000, maxSpeechDuration: 20, windowSize: WINDOW }, sampleRate: RATE, numThreads: 1, provider: 'cpu', debug: 0 },
    seconds,
  )
  const detector = detects(SPEECH_MS, 30)
  /** For a few windows by themselves, whatever the other is in the middle of. */
  const looker = detects(30, 5)
  const recognizer = await sherpa.OfflineRecognizer.createAsync({
    modelConfig: { transducer: { encoder: at('encoder'), decoder: at('decoder'), joiner: at('joiner') }, tokens: at('tokens'), modelType: 'nemo_transducer', numThreads: 2, provider: 'cpu', debug: 0 },
    decodingMethod: 'modified_beam_search',
    maxActivePaths: 4,
    // Strong: what it bends too far is told apart after (voice.ts, STRAIN).
    hotwordsScore: 3,
  })
  const speaker = new sherpa.SpeakerEmbeddingExtractor({ model: at('speaker'), numThreads: 1, provider: 'cpu', debug: 0 })
  const spell = hotwords(readFileSync(at('tokens'), 'utf8'))
  let leaning: string | undefined
  const words = async (samples: Float32Array, hints: string | undefined): Promise<Words> => {
    const stream = recognizer.createStream(hints)
    stream.acceptWaveform({ sampleRate: RATE, samples: evened(samples) })
    const { text, ys_log_probs: probs } = await recognizer.decodeAsync(stream)
    const score = probs.reduce((a, b) => a + b, 0)
    return { text, sure: probs.length ? Math.exp(score / probs.length) : 0, pieces: probs.length, score }
  }

  return {
    speaking(window) {
      detector.acceptWaveform(window)
      // Its own segments are not used: they start too late, and would pile up.
      while (!detector.isEmpty()) detector.pop()
      return detector.isDetected()
    },
    voiced(windows) {
      looker.reset()
      return windows.some((w) => {
        looker.acceptWaveform(w)
        while (!looker.isEmpty()) looker.pop()
        return looker.isDetected()
      })
    },
    words: (samples, free = false) => words(samples, free ? undefined : leaning),
    among: (samples, phrases, score) => words(samples, spell(phrases, [], score) || undefined),
    expect(phrases, alone) {
      leaning = spell(phrases, alone) || undefined
    },
    voice(samples) {
      const stream = speaker.createStream()
      stream.acceptWaveform({ sampleRate: RATE, samples: evened(samples) })
      stream.inputFinished()
      // Copied by the engine: Electron allows no memory of its own to be handed over.
      return speaker.isReady(stream) ? speaker.compute(stream, false) : null
    },
  }
}
