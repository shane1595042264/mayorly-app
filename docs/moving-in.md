# Bring your tasks with you

Choose Import in Settings or Do anything, or follow the welcome. Check the suggested ledgers, include completed tasks if you want them, then confirm. Undo takes back tasks you have not worked on. A copy stays in the trash. Export saves all your data as JSON and your tasks as CSV or Markdown.

The computer checks installation names. Only after you choose Import does it read tasks. Local databases are read from temporary copies. Signing in sends tasks through Mayorly’s server once. Google and Microsoft sign-in appear only when enabled. You can always paste one task per line.

| App | How to bring tasks in | What stays behind |
| --- | --- | --- |
| Todoist | Sign in, backup ZIP or project CSV | Attachments, assignments and history outside the export |
| TickTick | Local database on Windows and Linux, sign in or backup CSV | Notes without tasks, closed lists and extra alarms |
| Microsoft To Do | Windows accounts, sign in or Outlook Tasks CSV | Attachments, My Day and custom views |
| Google Tasks | Sign in or Takeout ZIP or JSON | Times on date-only tasks and reminders |
| Apple Reminders | Allow access on Mac or iPhone, or choose ICS | EventKit supplies open reminders only. Subtasks stand alone and pictures stay behind. |
| Things | Mac database, Things JSON or paste | Project notes, cancelled tasks and unsupported repeat details |
| Any.do | Copy a personal list and paste it | Details outside the copied lines |
| Notion | Markdown and CSV ZIP | Page layout, relations and attachments |
| Trello | Board JSON | Archived cards, comments and members |
| Asana | Project CSV or JSON | Assignees, dependencies and custom fields |
| OmniFocus | CSV | Perspectives and review settings |
| ClickUp | List CSV or Excel | Custom fields, assignees and comments |
| Superlist | Paste or text file | Collaboration details |
| Obsidian | Local vaults or Markdown files | Vault scan skips prose, hidden configuration, trash and linked files |
| Remember The Milk | JSON table or ICS with to-dos | Smart Lists and advanced rules |
| Evernote | ENEX with task elements | Note bodies and attachments |
| Akiflow | Paste or CSV | Calendar blocks |
| Sunsama | Paste or CSV | Planned time blocks |
| Structured | Paste or plain text | Timeline and icons |
| Habitica | User data JSON | Scores, difficulty and game progress |
| Linear | Issue CSV | Relations, cycles and comments |

Subtasks become checklist lines. Some repeat rules can only be kept in notes. A full shelf uses areas as ledgers where possible. Check guessed columns in the preview. Limits are 5,000 tasks per import, 32 MB per file or online read, 64 MB expanded across ZIPs, one inner ZIP, and 20,000 notes or 200 MB per vault scan. Excel uses the first sheet with rows.

## Turning on Google and Microsoft

Todoist and TickTick let Mayorly register itself. Google and Microsoft want its owner to do that, once each. Until then the list offers only the files of these two, and a computer reads Microsoft To Do off its disk on Windows.

**Microsoft To Do.** It ends on 30 June 2027 and moves nobody's tasks by itself, so this is worth doing now.

1. Open https://entra.microsoft.com and sign in. If it says that you have no directory, make a free Azure account first (https://azure.microsoft.com/free).
2. **Entra ID**, **App registrations**, **New registration**.
   - Name: `Mayorly`
   - Supported account types: **Any Entra ID Tenant + Personal Microsoft accounts**
   - Redirect URI: **Web**, and paste

     ```
     https://mayorly-api-production.up.railway.app/movein/callback
     ```

   - **Register**.
3. On its **Overview**, copy **Application (client) ID**. Railway, project **mayorly**, service **mayorly-api**, **Variables**: `MICROSOFT_CLIENT_ID`, paste.
4. Back at Microsoft: **Certificates & secrets**, **New client secret**, 365 days, **Add**. Copy its **Value** (shown once, and not the Secret ID beside it) into Railway as `MICROSOFT_CLIENT_SECRET`, then **Deploy**.
5. **API permissions**, **Add a permission**, **Microsoft Graph**, **Delegated permissions**, `Tasks.Read`, **Add permissions**.

**Google Tasks.** In the Google Cloud project Mayorly signs in with.

1. Open https://console.cloud.google.com/apis/library/tasks.googleapis.com and press **Enable**.
2. Open https://console.cloud.google.com/auth/scopes (Data Access), **Add or remove scopes**, paste this under Manually add scopes, **Add to table**, **Update**, **Save**:

   ```
   https://www.googleapis.com/auth/tasks.readonly
   ```

3. Open https://console.cloud.google.com/auth/clients and the client the connector uses (the Web application). Under **Authorized redirect URIs**, **Add URI**, paste, **Save**:

   ```
   https://mayorly-api-production.up.railway.app/movein/callback
   ```

4. Railway, **mayorly-api**, **Variables**: `GOOGLE_TASKS` = `1`, then **Deploy**.

Each app then says Sign in beside Google Tasks or Microsoft To Do from its next look, with no update. Google shows its own warning before the sign-in until it has looked at the new scope, which it asks for on the same page.
