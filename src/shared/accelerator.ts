/**
 * A global hotkey as the system it is on takes it. They are kept as Electron spells them, and once Hotkeys are
 * Universal one set on a Mac reaches a PC (MAYOR-79), which has no Cmd: it is Ctrl there, as in every app. A PC's
 * Ctrl, Alt and Windows key are a Mac's Control, Option and Cmd by Electron itself.
 */
export function acceleratorHere(accelerator: string, mac: boolean): string {
  return mac ? accelerator : [...new Set(accelerator.split('+').map((t) => (/^(cmd|command)$/i.test(t) ? 'Ctrl' : t)))].join('+')
}
