export type Platform = 'darwin' | 'win32' | 'linux'
export type Online = 'todoist' | 'ticktick' | 'google' | 'microsoft'
export interface Source {
  id: string
  name: string
  /** Names of installations that can be seen without opening their data. */
  known: Record<Platform, string[]>
  /** Computers where Mayorly understands this app's local files. */
  here: Platform[]
  signIn?: Online
  file?: { page: string; steps: string[] }
  note?: string
}

const known = (mac = '', windows = '', linux = '') => {
  const names = (s: string) => s.split('|').filter(Boolean)
  return { darwin: names(mac).map((s) => s + '.app'), win32: names(windows), linux: names(linux) }
}
const file = (page: string, ...steps: string[]) => ({ page, steps })
const all: Platform[] = ['darwin', 'win32', 'linux']

/** The first eight are the initial choices, in the order shown on every device. */
export const APPS: Source[] = [
  { id: 'todoist', name: 'Todoist', known: known('Todoist', 'Todoist|Doist.Todoist', 'todoist|com.todoist.Todoist'), here: [], signIn: 'todoist',
    file: file('https://app.todoist.com/app/settings/backups', 'Download a backup, or export a project as CSV.', 'Choose the ZIP or CSV here.') },
  { id: 'ticktick', name: 'TickTick', known: known('TickTick', 'Tick_Tick|TickTick', 'Tick_Tick|ticktick|com.ticktick.TickTick'), here: ['win32', 'linux'], signIn: 'ticktick',
    file: file('https://ticktick.com/webapp/#settings/backup', 'In Settings, open Backup.', 'Generate a backup and choose its CSV here.') },
  { id: 'microsoft', name: 'Microsoft To Do', known: known('Microsoft To Do', 'Microsoft.Todos_8wekyb3d8bbwe', 'microsoft-todo'), here: ['win32'], signIn: 'microsoft',
    note: 'Microsoft announced in November 2026 that To Do retires on 30 June 2027. Your tasks do not move to Planner automatically.',
    file: file('https://support.microsoft.com/outlook', 'In classic Outlook, export the Tasks folder as CSV.', 'Choose that file here.') },
  { id: 'google', name: 'Google Tasks', known: known('Google Tasks', 'Google Tasks', 'google-tasks'), here: [], signIn: 'google',
    file: file('https://takeout.google.com/', 'Deselect all and select Tasks.', 'Create the export and choose its ZIP here.') },
  { id: 'things', name: 'Things', known: known('Things3|Things 3|Things'), here: ['darwin'],
    file: file('https://culturedcode.com/things/support/', 'Select your tasks in Things and copy them.', 'Paste below, or choose a Things JSON file you already have.') },
  { id: 'reminders', name: 'Apple Reminders', known: known('Reminders'), here: ['darwin'],
    file: file('https://support.apple.com/guide/reminders/welcome/mac', 'Copy your reminders or use an existing ICS export.', 'Paste below or choose the file.') },
  { id: 'anydo', name: 'Any.do', known: known('Any.do', 'Any.do', 'anydo'), here: [], note: 'No Any.do plan exports open personal tasks as CSV. Copy your list and paste it below.' },
  { id: 'notion', name: 'Notion', known: known('Notion', 'Notion', 'notion|notion-app'), here: [],
    file: file('https://www.notion.com/help/export-your-content', 'Open the page menu and select Export.', 'Choose Markdown & CSV and bring the ZIP here.') },
  { id: 'trello', name: 'Trello', known: known('Trello', 'Trello|Trello.TrelloDesktop', 'trello'), here: [],
    file: file('https://trello.com/', 'In the board menu, open Print, export and share.', 'Export as JSON and choose the file here.') },
  { id: 'asana', name: 'Asana', known: known('Asana', 'Asana', 'asana'), here: [],
    file: file('https://app.asana.com/', 'Open the project menu and choose Export.', 'Save CSV or JSON and choose it here.') },
  { id: 'omnifocus', name: 'OmniFocus', known: known('OmniFocus|OmniFocus 3|OmniFocus 4'), here: [],
    file: file('https://support.omnigroup.com/omnifocus/', 'Show your tasks and choose File, Export.', 'Save as CSV and choose it here.') },
  { id: 'clickup', name: 'ClickUp', known: known('ClickUp', 'ClickUp', 'clickup|clickup-desktop'), here: [],
    file: file('https://app.clickup.com/', 'Open the menu of a List view and export it.', 'Choose the CSV or Excel file here.') },
  { id: 'superlist', name: 'Superlist', known: known('Superlist', 'Superlist', 'superlist'), here: [],
    file: file('https://app.superlist.com/', 'Copy the tasks in a list.', 'Paste below or save as text and choose the file.') },
  { id: 'obsidian', name: 'Obsidian', known: known('Obsidian', 'Obsidian', 'obsidian|md.obsidian.Obsidian'), here: all,
    file: file('https://help.obsidian.md/', 'Find your vault in the file manager.', 'Choose the Markdown notes with your tasks.') },
  { id: 'rtm', name: 'Remember The Milk', known: known('Remember The Milk', 'Remember The Milk', 'rememberthemilk'), here: [],
    file: file('https://www.rememberthemilk.com/', 'In account settings, export your tasks.', 'Choose the JSON or iCalendar file here.') },
  { id: 'evernote', name: 'Evernote', known: known('Evernote', 'Evernote', 'evernote'), here: [],
    file: file('https://help.evernote.com/', 'On a computer, export the notebook as ENEX.', 'Choose the ENEX file here.') },
  { id: 'akiflow', name: 'Akiflow', known: known('Akiflow', 'Akiflow', 'akiflow'), here: [],
    file: file('https://web.akiflow.com/', 'Copy your tasks or save a CSV.', 'Paste below or choose the file.') },
  { id: 'sunsama', name: 'Sunsama', known: known('Sunsama', 'Sunsama', 'sunsama'), here: [],
    file: file('https://app.sunsama.com/', 'Copy your tasks or save a CSV.', 'Paste below or choose the file.') },
  { id: 'structured', name: 'Structured', known: known('Structured'), here: [],
    file: file('https://help.structured.app/', 'Copy the tasks you want to keep.', 'Paste below or choose a text file.') },
  { id: 'habitica', name: 'Habitica', known: known('Habitica', 'Habitica', 'habitica'), here: [],
    file: file('https://habitica.com/user/settings/data-export', 'Export your user data as JSON.', 'Choose the file here.') },
  { id: 'linear', name: 'Linear', known: known('Linear', 'Linear', 'linear'), here: [],
    file: file('https://linear.app/', 'Select the issues and export as CSV.', 'Choose the file here.') },
]

/** Keep the first suggestions short. A search also finds installed apps and files from a different device. */
export function suggestions(device: { platform: string; ids: string[] }, query: string, all: boolean) {
  const word = query.trim().toLowerCase()
  if (word) return APPS.filter((a) => a.name.toLowerCase().includes(word))
  const apple = device.platform === 'darwin' || device.platform === 'ios'
  return APPS.filter((a, i) => !device.ids.includes(a.id) &&
    (all || (i < 8 && (apple || (a.id !== 'things' && a.id !== 'reminders')))))
}

/** Match only names in installation folders, without inspecting an app. */
export function installed(platform: Platform, entries: string[]): Source[] {
  const names = entries.map((s) => s.toLowerCase().replace(/\.(desktop|exe|lnk)$/, ''))
  return APPS.filter((a) => (platform === 'darwin' && a.id === 'reminders') || a.known[platform].some((n) =>
    names.some((s) => s === n.toLowerCase() || (platform === 'win32' && s.startsWith(n.toLowerCase() + '_')))))
}

export const signIns = APPS.flatMap((a) => a.signIn ?? [])
/** The app names as they appear on the shared Import button. */
export const together = (names: string[]) => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
