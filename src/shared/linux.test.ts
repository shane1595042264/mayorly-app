import { describe, expect, it } from 'vitest'
import { sampleState } from '../core/seed'
import { commandsOf, HOTKEY_LABELS, stepOf } from './commands'
import { desktopEntry, LINUX, linuxKey, linuxPackage, readAction, restartX11, wayland, X11 } from './linux'

describe('the Linux desktop', () => {
  it('takes one exact shortcut, including rule keys, and never a property of the prototype', () => {
    expect(readAction(['mayorly', 'mayorly://deck'])).toBeNull()
    expect(readAction([X11, '--do=capture', '--do=deck'])).toEqual({ action: 'capture' })
    expect(readAction(['--do=ruleAiPrompt'])).toEqual({ action: 'ruleAiPrompt' })
    for (const a of ['', 'Capture', 'toString', '__proto__', 'constructor', 'quit', 'deck=1']) {
      expect(readAction(['--do=' + a])).toHaveProperty('error')
    }
  })

  it('offers only actions the shell can perform', () => {
    expect(LINUX).toEqual({
      petWindow: true, login: true, mute: true, media: true, lock: true, listen: true,
      grab: false, press: false, watchApps: false, calls: false, fullscreen: false,
      narration: false, playing: false, bg3: false,
    })
    const on = { app: true, mac: false, linux: true }
    const s = sampleState(0, () => 'id')
    const commands = commandsOf(s, on)
    for (const [a] of HOTKEY_LABELS) {
      const available = !['grab', 'voiceTalk', 'ruleBg3Loading'].includes(a)
      expect(linuxKey(a)).toBe(available)
      expect(readAction(['--do=' + a])).toHaveProperty(available ? 'action' : 'error')
      expect(!!stepOf(s, 'key:' + a, on, 0)).toBe(available)
    }
    for (const id of ['key:grab', 'set:voice.talk', 'set:voice.speak', 'set:voice.playing', 'set:voice.offInCalls', 'set:autoSwitch.bg3Loading']) {
      expect(commands.some((c) => c.id === id)).toBe(false)
      expect(stepOf(s, id, on, 0)).toBeNull()
    }
  })

  it('restarts once on Wayland and carries the request through', () => {
    expect(restartX11({ XDG_SESSION_TYPE: 'x11' }, [])).toBeNull()
    for (const env of [{ WAYLAND_DISPLAY: 'wayland-0' }, { XDG_SESSION_TYPE: 'wayland' }, { WAYLAND_SOCKET: '7' }]) {
      expect(wayland(env)).toBe(true)
      const next = restartX11(env, ['--ozone-platform=wayland', '--do=pause', 'mayorly://deck'])
      expect(next).toEqual([X11, '--do=pause', 'mayorly://deck'])
      expect(restartX11(env, next!)).toBeNull()
      expect(restartX11(env, [])).toEqual([X11])
    }
  })

  it('uses a lasting executable, quoted, without a link at login', () => {
    expect(desktopEntry('/home/me/My App/Mayorly')).toBe('[Desktop Entry]\nType=Application\nName=Mayorly\nTerminal=false\nExec="/home/me/My App/Mayorly" --ozone-platform=x11\n')
    expect(desktopEntry('/a%U/"$')).toContain(String.raw`Exec="/a%%U/\\"\\$"`)
    expect(() => desktopEntry('/x\nExec=bad')).toThrow()
    expect(desktopEntry('/opt/app', false)).toContain(' --ozone-platform=x11 %U')
  })

  it('does not mistake the unpacked folder for the deb it made', () => {
    expect(linuxPackage(undefined, '/opt/Mayorly/mayorly', 'deb\n')).toBe('deb')
    expect(linuxPackage(undefined, '/build/linux-unpacked/mayorly', 'deb')).toBe('unpacked')
    expect(linuxPackage('/home/me/Mayorly', '/tmp/mount/mayorly', 'deb')).toBe('AppImage')
  })
})
