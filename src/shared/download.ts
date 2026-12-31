export type DesktopOs = 'mac' | 'windows' | 'linux'

export type DownloadFile =
  | 'mac'
  | 'mac-intel'
  | 'windows'
  | 'windows-portable'
  | 'linux'
  | 'linux-deb'
  | 'linux-arm'
  | 'linux-arm-deb'
  | 'extension'

export interface DownloadChoice {
  os: DesktopOs
  name: 'Mac' | 'Windows' | 'Linux'
  file: 'mac' | 'mac-intel' | 'windows' | 'linux' | 'linux-arm'
  /** Mac browsers without an architecture hint cannot tell Apple silicon from Intel. */
  intelAlso: boolean
}

export interface DownloadItem {
  file: DownloadFile
  label: string
}

export interface DownloadGroup {
  os: DesktopOs
  name: 'Mac' | 'Windows' | 'Linux'
  primary: DownloadItem
  others: readonly DownloadItem[]
}

export const DOWNLOAD_GROUPS: readonly DownloadGroup[] = [
  {
    os: 'mac',
    name: 'Mac',
    primary: { file: 'mac', label: 'Apple silicon' },
    others: [{ file: 'mac-intel', label: 'Intel' }],
  },
  {
    os: 'windows',
    name: 'Windows',
    primary: { file: 'windows', label: 'Installer' },
    others: [{ file: 'windows-portable', label: 'Portable' }],
  },
  {
    os: 'linux',
    name: 'Linux',
    primary: { file: 'linux', label: 'AppImage (x64)' },
    others: [
      { file: 'linux-deb', label: 'deb (x64)' },
      { file: 'linux-arm', label: 'AppImage (ARM)' },
      { file: 'linux-arm-deb', label: 'deb (ARM)' },
    ],
  },
]

export const EXTENSION_DOWNLOAD: DownloadItem = { file: 'extension', label: 'Chrome extension' }

// Mac browsers often say Intel on Apple silicon too. Use the architecture hint when it is available.
// An iPad in desktop mode reports Macintosh with more than one touch point.
export function download(agent: string, architecture = '', maxTouchPoints = 0): DownloadChoice | null {
  if (/Android|CrOS|iPhone|iPad|iPod|Mobile/i.test(agent)) return null
  if (/Windows/i.test(agent)) return { os: 'windows', name: 'Windows', file: 'windows', intelAlso: false }
  if (/Mac/i.test(agent)) {
    if (maxTouchPoints > 1) return null
    const intel = architecture === 'x86'
    return { os: 'mac', name: 'Mac', file: intel ? 'mac-intel' : 'mac', intelAlso: !architecture }
  }
  if (/Linux/i.test(agent)) {
    return { os: 'linux', name: 'Linux', file: /arm|aarch64/i.test(architecture || agent) ? 'linux-arm' : 'linux', intelAlso: false }
  }
  return null
}
