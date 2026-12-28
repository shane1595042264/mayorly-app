# A ledger shared by a link

Mayorly is for one person. One ledger of theirs, the groceries say, can be seen and helped with by others, in any browser, with no account and nothing to install. Share is on the ledger: open it on the Shelf (or on the phone's Ledgers tab) and press Share.

**The link** is `https://<server>/list#<32 random characters>`. What stands behind the `#` is never sent by a browser as part of an address, so it is in no log and no referrer, and a messenger that fetches the address for its preview gets a page that says nothing of the list. The page's script sends it in a header. There is one link a ledger, sixty an account.

**Two choices**, which can be changed while the link stays the same: whether a guest can add, tick off, take a task and write under it (on) or only look, and whether notes show (off). A new link ends the old one at once, and Stop ends it. So do deleting the ledger, folding it into another, Sign out everywhere and deleting the account. All of these, and a link that never was one, get the same answer: this list is no longer shared.

## What a guest sees

The ledger's name and colour; its open tasks (300 at most, and how many more) with due days, checklists and how much each matters where it was given a priority (p1, p2 or p3); the sections of the ledger as headings, in their order, those with something open under them, and what stands in none above them; what was ticked off today; notes where that was chosen; whose each task is, and what was written under it on this list. Nothing else leaves the server: no other ledger, no desk, coins, estimates, tags, calendar or criterion, and nothing about the owner. `listOf` in `src/shared/share.ts` names each field that goes out, so a field added to an entry one day stays in.

## What a guest can do

Add a task (a day in its words is read as Capture reads it: milk by Friday), tick one off, put back one that was ticked off today, tick the lines of a checklist, take a task (I will do it) and give it back, write a line under one, and take back what that same page just added or wrote, for ten minutes. A guest cannot rename, move, delete, write notes or start anything, and chooses neither a section nor a priority: what they add stands above the headings, and a p1 they write is a word like any other. `stepsOf` in `src/shared/share.ts` turns each into reducer actions.

Each is an ordinary edit of the account, as the connector makes one (`docs/connector.md`): through `reduce()`, saved as the next revision, claiming no desk, written by `connector:<name>`. Every device hears of it at once and the owner can undo it by hand like anything else. Ticking off the very task the timer is on clears it as an agent would, and the desk goes on to the next.

What was added carries the guest's name (`by` on the entry): "by Sam" on its row, and once "Sam added Milk to Groceries", one such line a minute at most. A tick says nothing.

## Who does it, and what is said about it

A task somebody took says "Sam does it" on the list, and for the owner it waits for Sam: out of the flow, off the plan, and back in both once it is given back. The owner gives one to somebody the same way, by writing a name that was on the list under Waits for. Anything else a task waits for is the owner's own: the list does not say it, and a guest who tries to take such a task, or the one the timer is on, hears that it cannot be taken just now and not why.

What is written under a task stands beside its notes, never in them: `talk` on the entry (`src/core/talk.ts`), a line of 500 letters at most and 100 of them, each with who wrote it, when, and on which ledger's list, since a task moved to another ledger must not take the words of one group to another. The owner reads and answers in the task's sheet, on a computer and on the phone, and any line can be taken off there. Nothing is sent as a box is left, only by Enter or Send. An assistant that is connected does not answer for the owner: other people read it.

The owner hears "Sam takes Milk" or "Sam on Milk: only the small ones left", within the same line a minute.

## Limits

In ten minutes, from one address 600 looks and 120 changes, by one link 1,500 and 300; 200 tasks and lines written a day by one link; 4 kB a request; a name of 300 characters. Changes are taken only from the page itself (`Origin`, `Sec-Fetch-Site`, JSON). The page is one file under 40 kB (12 on the line) with a policy that runs its own script and nothing else, and puts every word in as text.

## Where it is

| | |
|---|---|
| `src/shared/share.ts` | what a link shows and what a guest may do (pure), and the line the owner is told |
| `src/core/talk.ts`, `src/renderer/src/lib/Talk.tsx` | what is written under a task (pure), and its lines and box in both apps |
| `server/src/share.ts`, table `shares` | the links, the page, its requests, the limits |
| `server/src/sharepage/` | the page: HTML, style and script, as strings, since the server is one bundle |
| `src/renderer/src/deck/ShareLedger.tsx`, `src/phone/ui/ShareLedger.tsx` | the owner's side |
| `server/src/share.test.ts` | the whole way: a guest, the server, the owner's Mac on its real sync loop |
