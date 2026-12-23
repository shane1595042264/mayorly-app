// The three models voice runs on, fetched when it is first turned on: 163 MB from our own release, each checked by its
// sha256, into voice/ beside the save. .github/workflows/voice-models.yml put them there, from their makers' own
// files, with their licences. Nothing about this computer or its person is sent with the request.
import { createHash } from 'node:crypto'
import { closeSync, createReadStream, createWriteStream, existsSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { FILES } from './engine'

export const MODELS_URL = 'https://github.com/shane1595042264/mayorly-app/releases/download/voice-models-1'

/** Each file: what it weighs and what it is. */
export const MODELS: { file: string; bytes: number; sha256: string }[] = [
  { file: FILES.encoder, bytes: 131_113_202, sha256: '0f35509ddeb9b39002fb077d979a9fe74f06eb0bc4dd5c34f512f82e5111d657' },
  { file: FILES.decoder, bytes: 3_955_863, sha256: 'f7c331c5504c2e593c76ed22b728e3f554af6c4a383dde862e719ced08b1da19' },
  { file: FILES.joiner, bytes: 1_411_403, sha256: 'bf7dff69e9f2cdbe9943d70da358f38b361c115ba0105bae7e908e0d6ec782f6' },
  { file: FILES.tokens, bytes: 9_953, sha256: '450e56bd2f036fe5b6aa821865838cc5aa9d8b0106134ce9a9ba0664abe6cd10' },
  { file: FILES.vad, bytes: 643_854, sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6' },
  { file: FILES.speaker, bytes: 26_530_589, sha256: 'ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b' },
]
export const MODELS_BYTES = MODELS.reduce((n, m) => n + m.bytes, 0)

/** Every file is here at its full size. Its sha256 was checked before it got its name. */
export const haveModels = (dir: string, models = MODELS) => models.every((m) => existsSync(join(dir, m.file)) && statSync(join(dir, m.file)).size === m.bytes)

async function sha256(file: string): Promise<string> {
  const h = createHash('sha256')
  for await (const part of createReadStream(file)) h.update(part as Buffer)
  return h.digest('hex')
}

/** Files that are not what they were when they came, taken away so that they are fetched again: how many there were. */
export async function checkModels(dir: string, models = MODELS): Promise<number> {
  let wrong = 0
  for (const m of models) {
    const file = join(dir, m.file)
    if (!existsSync(file) || (await sha256(file)) === m.sha256) continue
    rmSync(file)
    wrong++
  }
  return wrong
}

/** Left free on the disk, or Mayorly's own save would be what does not fit any more. */
const SPARE = 100_000_000
const mb = (bytes: number) => Math.ceil(bytes / 1e6)
const free = (dir: string) => ((s) => s.bavail * s.bsize)(statfsSync(dir))

export interface Fetching {
  dir: string
  /** How much of all of it is here, 0 to 1. */
  progress: (part: number) => void
  signal?: AbortSignal
  /** Another place and other files, for the tests. */
  url?: string
  models?: typeof MODELS
  get?: typeof fetch
  room?: (dir: string) => number
  /** Nothing for this long ends a download that has stalled. */
  stallMs?: number
}

/** Fetches what is missing. What came of a file before the line went down is kept, and the rest asked for next time. */
export async function fetchModels({ dir, progress, signal, url = MODELS_URL, models = MODELS, get = fetch, room = free, stallMs = 30_000 }: Fetching): Promise<void> {
  mkdirSync(dir, { recursive: true })
  const all = models.reduce((n, m) => n + m.bytes, 0)
  const size = (file: string) => (existsSync(file) ? statSync(file).size : 0)
  const missing = models.reduce((n, m) => n + (size(join(dir, m.file)) === m.bytes ? 0 : Math.max(0, m.bytes - size(join(dir, `${m.file}.part`)))), 0)
  if (missing && room(dir) < missing + SPARE) throw new Error(`they need ${mb(missing + SPARE)} MB free on this disk, which has ${mb(room(dir))}`)
  let done = 0
  for (const m of models) {
    const file = join(dir, m.file)
    const part = `${file}.part`
    if (existsSync(file) && statSync(file).size === m.bytes) {
      done += m.bytes
      progress(done / all)
      continue
    }
    let from = existsSync(part) ? statSync(part).size : 0
    if (from > m.bytes) {
      rmSync(part)
      from = 0
    }
    if (from < m.bytes) {
      const stop = new AbortController()
      let stalled = setTimeout(() => stop.abort(new Error('the download stalled')), stallMs)
      const alive = () => {
        clearTimeout(stalled)
        stalled = setTimeout(() => stop.abort(new Error('the download stalled')), stallMs)
      }
      try {
        const res = await get(`${url}/${m.file}`, { signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal, headers: from ? { Range: `bytes=${from}-` } : {} })
        if (!res.ok || !res.body) throw new Error(`${m.file}: the server answered ${res.status}`)
        // The whole file came, though only the rest was asked for.
        if (from && res.status !== 206) from = 0
        let n = done + from
        await pipeline(
          Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
          new Transform({
            transform(x: Buffer, _e, next) {
              alive()
              n += x.length
              progress(Math.min(1, n / all))
              next(null, x)
            },
          }),
          createWriteStream(part, { flags: from ? 'a' : 'w' }),
        )
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOSPC') throw err
        rmSync(part, { force: true })
        throw new Error('this disk is full')
      } finally {
        clearTimeout(stalled)
      }
    }
    if (statSync(part).size !== m.bytes || (await sha256(part)) !== m.sha256) {
      rmSync(part)
      throw new Error(`${m.file} came through damaged`)
    }
    // On the disk before it has its name, or a power cut could leave a file of the right size with nothing in it.
    const fd = openSync(part, 'r+')
    fsyncSync(fd)
    closeSync(fd)
    renameSync(part, file)
    done += m.bytes
    progress(done / all)
  }
}
