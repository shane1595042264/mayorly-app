# A ledger shared by a link

Mayorly is for one person. One ledger of theirs, the groceries say, can be seen and helped with by others, in any browser, with no account and nothing to install. Share is on the ledger: open it on the Shelf (or on the phone's Ledgers tab) and press Share.

**The link** is `https://<server>/list#<32 random characters>`. What stands behind the `#` is never sent by a browser as part of an address, so it is in no log and no referrer, and a messenger that fetches the address for its preview gets a page that says nothing of the list. The page's script sends it in a header. There is one link a ledger, sixty an account.

**Two choices**, which can be changed while the link stays the same: whether a guest can add and tick off (on) or only look, and whether notes show (off). A new link ends the old one at once, and Stop ends it. So do deleting the ledger, folding it into another, Sign out everywhere and deleting the account. All of these, and a link that never was one, get the same answer: this list is no longer shared.

## What a guest sees

The ledger's name and colour; its open tasks (300 at most, and how many more) with due days and checklists; what was ticked off today; notes where that was chosen. Nothing else leaves the server: no other ledger, no desk, coins, estimates, tags, calendar or criterion, and nothing about the owner. `listOf` in `src/shared/share.ts` names each field that goes out, so a field added to an entry one day stays in.

## What a guest can do

Add a task (a day in its words is read as Capture reads it: milk by Friday), tick one off, put back one that was ticked off today, tick the lines of a checklist, and take back what that same page just added, for ten minutes. A guest cannot rename, move, delete, write notes or start anything. `stepsOf` in `src/shared/share.ts` turns each into reducer actions.

Each is an ordinary edit of the account, as the connector makes one (`docs/connector.md`): through `reduce()`, saved as the next revision, claiming no desk, written by `connector:<name>`. Every device hears of it at once and the owner can undo it by hand like anything else. Ticking off the very task the timer is on clears it as an agent would, and the desk goes on to the next.

What was added carries the guest's name (`by` on the entry): "by Sam" on its row, and once "Sam added Milk to Groceries", one such line a minute at most. A tick says nothing.

## Limits

In ten minutes, from one address 600 looks and 120 changes, by one link 1,500 and 300; 200 tasks added a day by one link; 4 kB a request; a name of 300 characters. Changes are taken only from the page itself (`Origin`, `Sec-Fetch-Site`, JSON). The page is one file under 40 kB (12 on the line) with a policy that runs its own script and nothing else, and puts every word in as text.

## Where it is

| | |
|---|---|
| `src/shared/share.ts` | what a link shows and what a guest may do (pure), and the line the owner is told |
| `server/src/share.ts`, table `shares` | the links, the page, its requests, the limits |
| `server/src/sharepage/` | the page: HTML, style and script, as strings, since the server is one bundle |
| `src/renderer/src/deck/ShareLedger.tsx`, `src/phone/ui/ShareLedger.tsx` | the owner's side |
| `server/src/share.test.ts` | the whole way: a guest, the server, the owner's Mac on its real sync loop |
