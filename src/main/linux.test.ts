import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { imageMoved, linuxLogin, onLinuxPath } from './linux'
import { Seal } from './seal'
import mute from './mute-linux.sh?raw'
import media from './media-linux.sh?raw'

const storage = vi.hoisted(() => ({
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: vi.fn(() => 'basic_text'),
  encryptString: vi.fn(() => Buffer.from('sealed')),
}))
vi.mock('electron', () => ({ safeStorage: storage }))
vi.mock('./log', () => ({ log: { warn: vi.fn() } }))

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mayorly-linux-')) })
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

it('sets and removes the XDG login entry using the outer image', () => {
  vi.stubEnv('XDG_CONFIG_HOME', dir)
  vi.stubEnv('XDG_DATA_HOME', dir)
  vi.stubEnv('APPIMAGE', '/home/test/Apps/Mayorly')
  const file = join(dir, 'autostart', 'app.mayorly.desktop')
  linuxLogin(true)
  expect(readFileSync(file, 'utf8')).toContain('Exec="/home/test/Apps/Mayorly" --ozone-platform=x11')
  imageMoved('/home/test/Apps/new')
  expect(readFileSync(file, 'utf8')).toContain('Exec="/home/test/Apps/new"')
  writeFileSync(file, 'Hidden=true')
  imageMoved('/home/test/Apps/new')
  expect(readFileSync(file, 'utf8')).toBe('Hidden=true')
  linuxLogin(false)
  expect(existsSync(file)).toBe(false)
})

it('uses a key file for basic_text and moves it back to a real keyring', () => {
  const platform = process.platform
  try {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    const seal = new Seal(dir)
    const bytes = seal.seal('example')
    expect(storage.encryptString).not.toHaveBeenCalled()
    expect(seal.open(bytes)).toEqual({ text: 'example', reseal: false })
    if (platform !== 'win32') expect(statSync(join(dir, 'seal.key')).mode & 0o777).toBe(0o600)
    storage.getSelectedStorageBackend.mockReturnValueOnce('gnome_libsecret')
    const next = new Seal(dir)
    expect(next.open(bytes)?.reseal).toBe(true)
    expect(next.seal('example').toString()).toBe('sealed')
  } finally {
    Object.defineProperty(process, 'platform', { value: platform })
  }
})

describe.skipIf(process.platform === 'win32')('Linux commands with stand-ins', () => {
  it('starts with X11 or explains the sandbox restriction before starting', () => {
    const launcher = readFileSync('scripts/AppRun', 'utf8')
    writeFileSync(join(dir, 'mayorly'), '#!/bin/sh\necho "$@"\n', { mode: 0o755 })
    const runImage = (allowed: boolean) => spawnSync('/bin/sh', [
      '-c', 'unshare() { ' + allowed + '; }\n' + launcher, 'test', '--do=capture',
    ], { encoding: 'utf8', env: { APPDIR: dir, PATH: dir } })
    expect(runImage(true).stdout).toBe('--ozone-platform=x11 --do=capture\n')
    expect(runImage(false)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining('sudo apt install') })
  })

  it('takes executables from absolute PATH entries only', () => {
    writeFileSync(join(dir, 'claude'), '', { mode: 0o755 })
    writeFileSync(join(dir, 'codex'), '', { mode: 0o600 })
    expect(onLinuxPath('claude', '.::' + dir)).toBe(join(dir, 'claude'))
    expect(onLinuxPath('codex', dir)).toBeNull()
    expect(onLinuxPath('agy', '.:')).toBeNull()
  })

  // The scripts run unchanged. Shell functions replace every call to the desktop.
  function run(fake: string, script: string, input: string) {
    const r = spawnSync('/bin/sh', ['-c', fake + '\n' + script, 'test', 'note'], { cwd: dir, input, encoding: 'utf8', timeout: 3000 })
    expect(r.status, r.stderr).toBe(0)
    return r.stdout
  }
  const sound = `
timeout() {
  shift
  case "$*" in
    "pactl get-default-sink") echo speakers ;;
    "pactl get-sink-mute speakers") echo "Mute: $muted" ;;
    "pactl set-sink-mute speakers 1") echo off; muted=yes ;;
    "pactl set-sink-mute speakers 0") echo back; muted=no ;;
    *) return 1 ;;
  esac
}`
  it('gives the sound back on off or a broken pipe, and leaves a muted output alone', () => {
    for (const input of ['on\noff\n', 'on\n']) {
      expect(run(sound + '\nmuted=no', mute, input)).toContain('off\n{"on":"muted"}\nback')
      expect(existsSync(join(dir, 'note'))).toBe(false)
      const before = run(sound + '\nmuted=yes', mute, input)
      expect(before).toBe('{"on":"before"}\n' + (input.includes('off') ? '{"off":"back"}\n' : ''))
    }
    writeFileSync(join(dir, 'note'), 'pactl speakers\n')
    expect(run(sound + '\nmuted=yes', mute, '')).toContain('back\n')
  })
  it('finds the PipeWire node by name again when its number changes', () => {
    const wire = `
id=33
timeout() {
  shift
  case "$*" in
    "wpctl inspect "*) echo '  * node.name = "alsa_output.a"' ;;
    "wpctl status -n") echo "  * $id. alsa_output.a [vol: 0.42]" ;;
    "wpctl get-volume 33") echo "Volume: 0.42" ;;
    "wpctl get-volume 41") echo "Volume: 0.42 [MUTED]" ;;
    "wpctl set-mute 33 1") echo off; id=41 ;;
    "wpctl set-mute 41 0") echo back ;;
    *) return 1 ;;
  esac
}`
    expect(run(wire, mute, 'on\n')).toContain('off\n{"on":"muted"}\nback')
  })
  it('resumes only the player it paused, still paused on the same track', () => {
    const bus = `
gdbus() {
  case "$*" in
    *ListNames) echo "(['org.mpris.MediaPlayer2.one', 'org.mpris.MediaPlayer2.two'],)" ;;
    *GetNameOwner*one) echo "(':1.1',)" ;;
    *GetNameOwner*two) echo "(':1.2',)" ;;
    *PlaybackStatus)
      if [ "$owner" = :1.1 ] && [ ! -e paused ]; then echo "(<'Playing'>,)"
      else echo "(<'Paused'>,)"
      fi ;;
    *Metadata) echo "({'mpris:trackid': <objectpath '/$current'>},)" ;;
    *Player.Pause) echo "$owner" >> paused; current=$after ;;
    *Player.Play) echo "$owner" >> played ;;
  esac
}
current=a`
    run(bus + '\nafter=b', media, 'pause\n')
    expect(readFileSync(join(dir, 'paused'), 'utf8')).toBe(':1.1\n')
    expect(existsSync(join(dir, 'played'))).toBe(false)
    rmSync(join(dir, 'paused'))
    run(bus + '\nafter=a', media, 'pause\n')
    expect(readFileSync(join(dir, 'played'), 'utf8')).toBe(':1.1\n')
  })
})
