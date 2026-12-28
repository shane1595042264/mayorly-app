# Adding a task from anywhere

Every account can have one web address that adds a task: Settings, Account and data, Add from anywhere, Make an address. Whatever can call an address can then put something in Mayorly, with nobody at a device.

It can do that one thing. It reads nothing, clears nothing and tells nothing about what else is there. Whoever has it can add to your list, so treat it like a password: New address ends the old one at once, and so does Sign out everywhere.

## Mail with a label, from Gmail

1. Copy the script and open script.google.com, then New project.
2. Paste it over what is there and save.
3. Choose start beside Run, press Run, and allow it: Google asks since it reads the mail you label.
4. Put the label Mayorly on a mail. Within five minutes it is a task with its link, and the label is gone.

```js
// Mail with the label Mayorly becomes a task. Choose "start" above and press Run, once.
const ADDRESS = 'YOUR ADDRESS'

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
```

## Shortcuts, on an iPhone or a Mac

1. Copy the address and make a new shortcut.
2. Add the action Get Contents of URL and paste the address.
3. Open its details: Method POST, Request Body JSON, one Text field named text with what to add.
4. Add notes, url or from the same way, if you want them.

## Zapier, IFTTT, a form, anything that can call an address

1. Choose its action for a web request, often called Webhooks.
2. Paste the address, with POST and JSON.
3. Send text for the task; notes, url and from may go with it. With an id, the same thing sent twice is one task.

## A terminal or a script

1. Copy the line and put your own words in it.

```bash
curl "YOUR ADDRESS" --json '{"text": "Water the ferns tomorrow", "from": "Terminal"}'
```

## What it takes

`POST` with JSON, as a form, or as plain text whose first line is the task and the rest its notes.

| Field | What it is |
|---|---|
| `text` | The task, as you would type it in Capture: `Water the ferns by friday #garden`. A day, how often, a tag and a ledger's code in front are all read. Also taken as `title`, `subject`, `task`, `content` or `name`. 500 characters at most. |
| `notes` | What goes under it, 2,000 characters at most. Also taken as `body`, `note` or `description`. |
| `url` | A web address, kept at the end of the notes. |
| `from` | What sent it, a word or two. |
| `id` | Anything that names this one thing. Sent again with the same id it is not added twice, also when it is done by then. |

The answer is `{"ok": true, "title": "Water the ferns", "to": "Garden", "new": true}`, or `{"ok": false, "error": "..."}` with 400 for nothing to add, 404 for an address that is not there (any more), 413 for more than 128 kB and 429 for more than 120 lines in ten minutes.

A line that names no ledger waits in the tray, and the clerk on a computer files it as that computer hears of it.

An assistant such as Claude or ChatGPT needs none of this: it has the connector (`connector.md`), which can do everything the app can. On a device itself there are the `mayorly://` links (the README has what each does).
