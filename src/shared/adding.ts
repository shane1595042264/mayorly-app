// The account's own address that adds a task (server/src/door.ts), as somebody uses it: what to paste where. Pure, one
// copy for the computer, the phone and the guide (docs/adding.md, held to this by its test).

export type AddOp = 'get' | 'create' | 'rotate' | 'drop'
/** The request each of them is, for whichever client asks. */
export const addRequest = (op: AddOp): { path: string; method: 'GET' | 'POST' | 'DELETE' } => ({ path: op === 'rotate' ? '/add/address/rotate' : '/add/address', method: op === 'get' ? 'GET' : op === 'drop' ? 'DELETE' : 'POST' })
export const addAddress = (apiUrl: string, token: string | null | undefined): string | null => (token ? `${apiUrl.replace(/\/+$/, '')}/add/${token}` : null)

/** One line for a terminal or a script. */
export const curlLine = (address: string): string => `curl "${address}" --json '{"text": "Water the ferns tomorrow", "from": "Terminal"}'`

/**
 * A script for Google's own Apps Script: whatever has the label Mayorly in Gmail becomes a task with its link, and
 * loses the label once it is in. It runs in the person's own Google account, with no other company between.
 */
export const gmailScript = (address: string): string => `// Mail with the label Mayorly becomes a task. Choose "start" above and press Run, once.
const ADDRESS = '${address}'

function start() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger('add').timeBased().everyMinutes(5).create()
  add()
}

function add() {
  const label = GmailApp.getUserLabelByName('Mayorly') || GmailApp.createLabel('Mayorly')
  label.getThreads(0, 50).forEach((thread) => {
    const mail = thread.getMessages().pop()
    const answer = UrlFetchApp.fetch(ADDRESS, {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      payload: JSON.stringify({ id: mail.getId(), text: thread.getFirstMessageSubject() || 'Mail with no subject', notes: 'From ' + mail.getFrom(), url: thread.getPermalink(), from: 'Gmail' }),
    })
    if (answer.getResponseCode() === 200) thread.removeLabel(label)
  })
}
`

export interface Way { id: 'shortcuts' | 'gmail' | 'other' | 'terminal'; title: string; steps: string[]; copy?: { label: string; text: (address: string) => string } }
export const WAYS: Way[] = [
  {
    id: 'gmail', title: 'Mail with a label, from Gmail',
    steps: ['Copy the script and open script.google.com, then New project.', 'Paste it over what is there and save.', 'Choose start beside Run, press Run, and allow it: Google asks since it reads the mail you label.', 'Put the label Mayorly on a mail. Within five minutes it is a task with its link, and the label is gone.'],
    copy: { label: 'Copy the script', text: gmailScript },
  },
  {
    id: 'shortcuts', title: 'Shortcuts, on an iPhone or a Mac',
    steps: ['Copy the address and make a new shortcut.', 'Add the action Get Contents of URL and paste the address.', 'Open its details: Method POST, Request Body JSON, one Text field named text with what to add.', 'Add notes, url or from the same way, if you want them.'],
  },
  {
    id: 'other', title: 'Zapier, IFTTT, a form, anything that can call an address',
    steps: ['Choose its action for a web request, often called Webhooks.', 'Paste the address, with POST and JSON.', 'Send text for the task; notes, url and from may go with it. With an id, the same thing sent twice is one task.'],
  },
  { id: 'terminal', title: 'A terminal or a script', steps: ['Copy the line and put your own words in it.'], copy: { label: 'Copy the line', text: curlLine } },
]
