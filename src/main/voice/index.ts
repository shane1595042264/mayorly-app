import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, ipcMain, net, powerMonitor, powerSaveBlocker, shell, systemPreferences } from 'electron'
import { IPC } from '../../shared/bridge'
import { soundWatch } from '../busywatch'
import { log } from '../log'
import type { Seal } from '../seal'
import { speaker } from '../speak'
import { engineRoot, realEars } from './ears'
import { checkModels, fetchModels, haveModels } from './models'
import { rooms } from './rooms'
import { voiceService, type VoiceDeps, type VoiceService } from './service'
import type { Voiceprint } from './speaker'

// Voice on this computer, put together: the service (service.ts) with the system's microphone question, its battery
// and its lock, the models beside the save and the voice it knows, sealed like the sign-in.

const mac = process.platform === 'darwin'

/** What the shell does for it. */
export interface VoiceParts extends Pick<VoiceDeps, 'engine' | 'capture' | 'pickTask' | 'readers' | 'understand' | 'more' | 'tellMakers' | 'answers' | 'words' | 'press' | 'presses' | 'grace' | 'online' | 'flush' | 'poke' | 'say' | 'board' | 'moment'> {
  dataDir: string
  seal: Seal
  /** Around a question of the system's, which must neither close the deck nor hide behind it. */
  asking<T>(fn: () => Promise<T>): Promise<T>
  /** To every page of ours. */
  send(channel: string, payload: unknown): void
  /** The system's own page where it lets Mayorly press keys. */
  letPress(): void
  /** It listens, sleeps or rests now, for the tray. */
  changed(): void
}

export function makeVoiceService(o: VoiceParts): VoiceService {
  const dir = join(o.dataDir, 'voice')
  const file = join(o.dataDir, 'voice.bin')
  const sleeping = join(o.dataDir, 'voice-asleep')
  let blocker: number | null = null
  let stood = ''

  const service = voiceService({
    ...o,
    linux: process.platform === 'linux',
    ears: realEars(dir),
    speaker: speaker(),
    unable: () =>
      process.mas ? 'the App Store does not let it' :
      // macOS would ask in the name of the terminal that started it, and keep the answer for that.
      !app.isPackaged ? 'only the installed app listens' :
      !existsSync(join(engineRoot(), 'node_modules/sherpa-onnx-node/package.json')) ? 'this build came without its voice engine' : null,
    access: {
      now() {
        if (process.platform === 'linux') return 'granted'
        const said = systemPreferences.getMediaAccessStatus('microphone')
        if (said === 'denied' || said === 'restricted') return 'refused'
        // Windows asks nobody: opening it tells.
        return mac && said !== 'granted' ? 'unasked' : 'granted'
      },
      ask: () => o.asking(() => systemPreferences.askForMediaAccess('microphone')),
      open: () => {
        if (process.platform !== 'linux') void shell.openExternal(mac ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone' : 'ms-settings:privacy-microphone')
      },
    },
    models: {
      have: () => haveModels(dir),
      some: () => existsSync(dir) && readdirSync(dir).length > 0,
      fetch: (progress, signal) => fetchModels({ dir, progress, signal, get: ((url: string, init?: RequestInit) => net.fetch(url, init)) as typeof fetch }),
      check: () => checkModels(dir),
      drop: () => rmSync(dir, { recursive: true, force: true }),
    },
    print: {
      load() {
        try {
          const p = JSON.parse(o.seal.open(readFileSync(file))?.text ?? 'null') as Voiceprint | null
          return p && Array.isArray(p.mean) && p.mean.every(Number.isFinite) && p.n > 0 ? p : null
        } catch {
          return null
        }
      },
      save(p) {
        try {
          if (p) writeFileSync(file, o.seal.seal(JSON.stringify(p)), { mode: 0o600 })
          else rmSync(file, { force: true })
        } catch (err) {
          log.warn('[voice]', 'the voice it knows could not be kept:', err instanceof Error ? err.message : String(err))
        }
      },
    },
    rooms: rooms(join(o.dataDir, 'voice-room.json'), (err) => log.warn('[voice]', 'what it knows of the room could not be kept:', err instanceof Error ? err.message : String(err))),
    asleep: {
      load: () => existsSync(sleeping),
      save(on) {
        try {
          if (on) writeFileSync(sleeping, '')
          else rmSync(sleeping, { force: true })
        } catch (err) {
          log.warn('[voice]', 'that it sleeps could not be kept:', err instanceof Error ? err.message : String(err))
        }
      },
    },
    idle: () => powerMonitor.getSystemIdleTime() * 1000,
    battery: () => powerMonitor.isOnBatteryPower(),
    calls: soundWatch((plays) => service.room(plays)),
    awake(on) {
      if (on === (blocker !== null)) return
      if (on) blocker = powerSaveBlocker.start('prevent-display-sleep')
      else {
        powerSaveBlocker.stop(blocker!)
        blocker = null
      }
    },
    // On a Mac hearing what the computer plays is a question of its own ("record system audio").
    ownSoundFree: !mac,
    light: (l) => {
      o.send(IPC.voiceLight, l)
      o.changed()
    },
    status(s) {
      o.send(IPC.voiceStatus, s)
      // The tray offers to put it to sleep only while it listens.
      const stands = `${s.phase} ${s.asleep}`
      if (stands !== stood) o.changed()
      stood = stands
    },
    log,
  })

  powerMonitor.on('on-battery', service.look)
  powerMonitor.on('on-ac', service.look)
  ipcMain.handle(IPC.voiceGet, () => service.status())
  ipcMain.handle(IPC.voiceLightGet, () => service.light())
  ipcMain.on(IPC.voiceWatch, (_e, on: boolean) => service.watch(!!on))
  ipcMain.on(IPC.voiceRetry, () => service.retry())
  ipcMain.on(IPC.voiceTeach, (_e, on: boolean) => service.teach(!!on))
  ipcMain.on(IPC.voiceSkip, () => service.skip())
  ipcMain.on(IPC.voiceForget, (_e, what: string) => {
    if (what === 'voice' || what === 'models') service.forget(what)
  })
  ipcMain.on(IPC.voiceLetPress, () => o.letPress())
  return service
}
