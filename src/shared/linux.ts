import type { HotkeyAction } from '../core/model'
import { DEFAULT_HOTKEYS } from '../core/seed'

export const LINUX = {
  petWindow: true, login: true, mute: true, media: true, lock: true, listen: true,
  grab: false, press: false, watchApps: false, calls: false, fullscreen: false,
  narration: false, playing: false, bg3: false,
} as const

export function linuxKey(action: HotkeyAction): boolean {
  switch (action) {
    case 'grab': return LINUX.grab
    case 'voice': return LINUX.listen
    case 'voiceTalk': return LINUX.narration
    case 'ruleBg3Loading': return LINUX.bg3
    default: return true
  }
}

export function readAction(argv: string[]): { action: HotkeyAction } | { error: string } | null {
  const arg = argv.find((a) => a.startsWith('--do=') || a === '--do')
  if (!arg) return null
  const action = arg.slice(5) as HotkeyAction
  if (!Object.hasOwn(DEFAULT_HOTKEYS, action)) return { error: `Unknown Mayorly action: ${action || '(empty)'}` }
  return linuxKey(action) ? { action } : { error: `Mayorly cannot do this on Linux: ${action}` }
}

type Session = Record<string, string | undefined>
export const wayland = (env: Session) => env.XDG_SESSION_TYPE === 'wayland' || !!env.WAYLAND_DISPLAY || !!env.WAYLAND_SOCKET
export const X11 = '--ozone-platform=x11'

export function restartX11(env: Session, args: string[]): string[] | null {
  const backend = args.findLast((a) => a.startsWith('--ozone-platform='))
  if (backend === X11 || (!wayland(env) && !backend)) return null
  return [X11, ...args.filter((a) => !a.startsWith('--ozone-platform='))]
}

export function linuxPackage(image: string | undefined, executable: string, marker: string) {
  if (image) return 'AppImage'
  return marker.trim() === 'deb' && executable === '/opt/Mayorly/mayorly' ? 'deb' : 'unpacked'
}

/** Exec is parsed twice, first as a desktop string and then as quoted arguments. */
export function desktopEntry(executable: string, login = true): string {
  if (/[\r\n\0]/.test(executable)) throw new Error('Invalid application path')
  const path = executable.replace(/["$\x60\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%')
  return [
    '[Desktop Entry]', 'Type=Application', 'Name=Mayorly', 'Terminal=false',
    `Exec="${path}" ${X11}${login ? '' : ' %U'}`,
    ...(login ? [] : ['Icon=mayorly', 'StartupWMClass=app.mayorly', 'Categories=Office;', 'MimeType=x-scheme-handler/mayorly;']),
    '',
  ].join('\n')
}
