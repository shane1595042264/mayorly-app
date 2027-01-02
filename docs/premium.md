# Premium

Premium is one thing: an AI of Mayorly's own, for whoever has none or wants nothing to set up. It costs $5 a month, belongs to the account and works on every device of it. All the rest of Mayorly is free, what has an AI in it too: on an AI the person has already, a plan or a key, the same things work the same way and cost nothing here.

It is sold because it is the one thing that costs whoever runs the server by use. This page is for that person: what is free and why, who answers, how the key is kept from being spent past a limit, what is left of the five dollars, how it is turned on, and what the log says of it.

There is no price for a lifetime, and none is to be added.

## What is free

Everything but Mayorly's own AI: the list and the timer, the calendar, sync, chores, the couch, reminders, sharing, files, import and export, the API, voice and Siri by their commands, how much of the AI plans is left, the switch at an AI prompt, **the connector** (Claude, ChatGPT and any other assistant may be connected to Mayorly), and **one AI that leads the others**.

What needs an AI to do it is the list `PREMIUM` in `src/shared/premium.ts`, and every screen reads it from there. A test fails for a setting that speaks of an AI and is neither in it nor in `FREE_WITH_AI` with a reason.

| What an AI does | Without any |
|---|---|
| The clerk files what is captured, sorts the tray, keeps the shelf in order | the prefix or tag of a line files it, or it waits in the tray |
| It fills in a new task: priority, section, tags, estimate, steps | they are written in the line or on the task |
| Settings, recipes, the plan and whole changes, asked for in a sentence | each is on its page and in Do anything |
| Voice and Siri in any words | the commands work |
| Ask AI | words of one's own that press another app's shortcut work |

These say Premium in Settings, and are grey, only for somebody with no AI of their own and no Premium. Beside the word stand both ways on: Use my own, and See Premium.

**Why an AI of one's own is free here.** It costs the server nothing. And for what runs on somebody's plan it has to be: the makers were asked on 2 January 2027, by their own pages.

- OpenAI: people have to be able to use their ChatGPT plan through an app without paying that app or moving to a paid version of it ([its terms for Sign in with ChatGPT](https://openai.com/policies/sign-in-with-chatgpt-terms/), 3.1), and Codex signed in with a plan is not for commercial services ([app server](https://developers.openai.com/codex/app-server), Auth endpoints).
- Anthropic: its unmodified program may be run under a person's own sign-in; nobody may resell what it uses or take money for passing it on ([Claude Code, legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).
- Google: its unmodified program may be run headless and through the Agent Client Protocol, and may be called by another agent; it may not be the model behind somebody else's app, which is why a Gemini plan answers Ask AI and works for the one that leads, and files no tasks ([Antigravity's terms](https://antigravity.google/terms)).

So nothing that runs on a plan may ever be put behind a price here, one AI that leads the others least of all. Look at these pages again before anything about it changes.

## Who answers

In this order, on every device: the person's own plans (Claude, ChatGPT; only on a computer, through their makers' programs), then an AI key of theirs (Settings, Clerk, Use a key of my own; nobody needs one), then **Mayorly's own AI**, where the account has Premium. So somebody with a Claude plan costs nothing, and somebody with no AI at all has nothing to set up. A phone, a browser and Siri behind a locked screen have Mayorly's own as well. A line a phone cannot read is read by a computer of the same account.

On a device `hasHouse` in `src/shared/premium.ts` decides whether Mayorly's own may be asked, and `AiClerk` (`src/shared/ai/service.ts`) asks it last. On the server every answer on the house key goes through `house.ts`, and only for an account with Premium (`premiumFor` in `server/src/premium.ts`): `POST /ai/generate`, `POST /ai/ask`, and Siri in `reader.ts`. Without it they answer 402, whether or not Premium is on sale just then. There is nothing for free on that key, no first ten and no exception but those an admin gives it to.

A device goes by what the server said last, for thirty days without a connection.

## Nobody gets past a limit

Each account with Premium has a share of Mayorly's own AI for a month (`PREMIUM_AI_CENTS`, $2), counted by what the answers cost at the maker's prices. The share is not looked at first and counted afterwards, or many questions at once would all get through. Before each call the most it can cost is set aside, by the size of what is sent and the most the answer may have, in the same statement that checks the limit. What does not fit is not asked. Afterwards it is put right to what the call did cost; where nobody knows, as when a connection broke, all of it counts.

Two things are bounded beside that. No call takes more than 150,000 bytes of words, since makers charge more for each of them in a very long one; of a long conversation the oldest stays behind. And a trial is never answered by a model whose price is only guessed at. The one thing that is only an estimate is how often Google looks something up for one question of somebody who pays.

Whoever was given Premium (an admin, or an address an admin added) has no limit, so give it only to people you would pay for.

## Trying it

Built, and switched off: `TRIAL_ACCOUNTS` on the server says how many accounts may try it, and with none there nobody can, no button shows, and nothing promises it.

- 14 days, begun by a press, with no card, once an account. Not for an account that has Premium or ever paid for it.
- 25 cents of Mayorly's own AI for each, at the most, and 100 accounts at the most, ever: $25 in all. The database refuses a cent more and an account more, whatever the code does (`ai_trials` in `server/src/schema.ts`). An account that is deleted frees no place.
- It looks nothing up on the web, since how often Google searches for one question is not in our hands.
- Settings, Admin shows how many began, what all of them have cost and the most they can.
- Settings says so as one is over, by its days or by its share, and the same account cannot begin another.
- Taking `TRIAL_ACCOUNTS` away, or setting it to 0, ends every one of them at once.
- An app that has not updated since 2 January 2027 takes a trial for a subscription that goes on by itself, and names its price on a phone as well. So give people a few days to update first.

An iPhone or Android app offers no trial (On a phone, below). One begun elsewhere works there.

## What is left of five dollars

Look at https://stripe.com/pricing now and then; this was so in December 2026.

| | |
|---|---|
| Paid | $5.00 |
| Stripe: 2.9% and 30 cents, and 3.5% for its managed payments | about 62 cents |
| Mayorly's own AI, at the very most (`PREMIUM_AI_CENTS`) | $2.00 |
| Left | $2.38 at the least, $4.38 from somebody whose own plan answers |

By the prices in `src/shared/ai/catalog.ts`, two dollars are about 9,500 captured lines, or 260 questions to Ask AI, or 90 that look things up on the web. Settings shows each person how much of their share is used. It begins again on the first of the month, by UTC.

With managed payments Stripe is the seller. It works out, collects and pays the sales tax of the buyer's country, answers for disputes and may refund. That is worth its 3.5%: without it, whoever runs Mayorly has to register for tax wherever enough people buy.

## Turning it on

Only you can do the first three steps: they are about your name, your bank and Stripe's terms.

1. Make an account at https://dashboard.stripe.com/register and finish **Verify your account** in its setup guide (who you are, and the bank account that is paid).
2. Open https://dashboard.stripe.com/settings/managed-payments, read what it is and, where it asks, turn it on. The page may go on saying **Get started** although it works, as it did on 31 December 2026; step 6 tells for certain.
3. Open https://dashboard.stripe.com/apikeys, choose **Create secret key**, name it `mayorly-api`, and of its permissions give it these and nothing else (Stripe called one like that a restricted key until 2026):

   | | |
   |---|---|
   | Products, Prices | Write |
   | Checkout Sessions, Subscriptions, Customer portal | Write |
   | Events | Read |

4. Put it into Railway as `STRIPE_SECRET_KEY` (project `mayorly`, service `mayorly-api`, Variables), then press **Deploy** in the bar that comes up there. Never put it anywhere else, a chat or this repository above all.
5. In Stripe, open https://dashboard.stripe.com/webhooks, choose **Add destination** and give it this address and these three events. Without it all still works, only later: how a subscription stands is then asked once its month is over.

   ```
   https://mayorly-api-production.up.railway.app/premium/stripe
   customer.subscription.created
   customer.subscription.updated
   customer.subscription.deleted
   ```

6. Look:

   ```
   curl -s https://mayorly-api-production.up.railway.app/premium
   ```

   `"sells":true` means that it can be bought, `"ready":true` that Mayorly has an AI of its own to answer with. The server finds out by itself: as it starts, once a day, and every ten minutes while Stripe refuses, it opens a page to pay on for nobody and ends it at once. `false` with the key in place means that Stripe refuses it. Then no button to pay shows, nothing is grey, and Settings, Admin says why and opens the page in Stripe where it is mended; Refresh there looks again at once.

The product and its price are made in Stripe by the server the first time it looks, and what the product says of itself is kept as it is in `server/src/stripe.ts`. You need to make neither.

**Mayorly's own AI** needs a key of a project that is paid for (for Gemini: billing turned on). On its free tier Google may use what is sent to it, and the privacy page says that it does not.

Whether the key answers is no guess: the server has it say one word as it starts and once a day, for less than a thousandth of a cent, and writes what came of it to its log. A key its maker refuses counts as none, so nobody waits for an answer that cannot come, and an admin reads the maker's words on the AI tab and in Settings, Admin, with a button to where keys are made. One at a limit, or with nothing left to pay with, shuts nothing and is told the same way. The server looks again every ten minutes, and as an admin opens either place.

## A purchase, tried

Never with a real card on the live account: Stripe's rules forbid it. There is a command that goes through all of it with Stripe's test cards, on your own computer, against the server as it is in this folder: the page to pay on, Premium on a second device, the receipt, the end of it, the refund. Mayorly's own AI is a stand-in there, so nothing is spent.

1. Open https://dashboard.stripe.com/sandboxes and choose **Create sandbox**. Name it `mayorly` and leave **Copy live account** as it is, so that it may sell the way the live account does.
2. In the sandbox, open **Developers**, then **API keys**, and copy the **Secret key**. It begins with `sk_test_`.
3. Put it into `.env.local` at the top of this repository, which git ignores, as `STRIPE_TEST_SECRET_KEY=` and the key. The command refuses any other kind of key.
4. In a terminal:

   ```
   cd server && npm run try:purchase -- --open
   ```

5. On the page that opens: card `4242 4242 4242 4242`, any date to come, any three digits, any name. The command sees to the rest, says each thing it saw, and takes the buyer out of the sandbox again.

`npm run try:purchase -- --stub` is the same with a made-up Stripe and needs no key. After a change to `server/src/premium.ts`, `stripe.ts` or `house.ts`, run the real one again.

## What the log says of it

Railway, project `mayorly`, `mayorly-api`, View logs. Nothing there has a key, a card, a name or an account in it.

| Line | It says |
|---|---|
| `[premium] it can be bought, and Stripe sells it in its own name, with the sales tax, with a live key` | that it is on sale, who the seller is, and that real cards are charged; `with a test key` is a sandbox, on your own computer. On Railway a test key counts as none, since anybody has Stripe's test cards and Mayorly's own AI costs real money |
| `[premium] nobody can buy it: ...` | why not |
| `[premium] Stripe has our webhook, and it is turned on` | that Stripe knows where to say that something changed; `the key may not look at the webhook` is as good, where you added the address by hand in step 5 |
| `[premium] all that was sent to the webhook in the last 30 days arrived` | that it answers; else how many did not arrive, or that nothing was sent yet |
| `[premium] Stripe said customer.subscription.created` | that something has just arrived there |
| `[premium] a subscription is active` | how it stands, asked of Stripe itself |
| `[house] Google Gemini: the key answers, lines go to … and questions to …` | that Mayorly's own AI is there |

## The server's variables

| Variable | What it is | Without it |
|---|---|---|
| `STRIPE_SECRET_KEY` | the key of step 3; Premium is on sale while it is there and Stripe opens a page to pay on | nobody can buy it; who has it keeps it until its month is over, and everything else works as ever |
| `PREMIUM_CENTS` | the price of a month | 500 |
| `PREMIUM_AI_CENTS` | what Mayorly's own AI may cost for one account in a month; 0 is nothing at all | 200 |
| `TRIAL_ACCOUNTS` | how many accounts may try it for 14 days, 100 at the most | nobody can |
| `STRIPE_MANAGED` | `0` sells in your own name, with the sales tax of every country yours to see to | Stripe sells |
| `HOUSE_AI_KEY` | the key of Mayorly's own AI, of Google, OpenAI, Anthropic or xAI | `GEMINI_API_KEY` counts, else there is none |
| `HOUSE_AI_MODEL`, `HOUSE_AI_ANSWERS` | the model for lines and sentences, and the one for Ask AI | the newest small one the key has, and a better one, of those whose price is in `src/shared/ai/catalog.ts`; looked up once a day |

## Day to day

- **See what it costs**: for an admin, the AI tab shows Mayorly's own key on the right with this month, today, so far and the last 14 days; Settings, Admin shows the last 30 days, the split by model and use, who used the most this month, how many pay for Premium and how the trials stand. The phone's AI plans sheet shows a short card for the key too.
- **Give it to somebody**: Settings, Admin, add the address they sign in with. They have it without a limit, for as long as they are on that list.
- **Another price**: change `PREMIUM_CENTS`. Whoever pays already goes on at theirs. Should they pay more too, write to them thirty days before, as `server/site/terms.md` promises, and move them in Stripe. Then change it wherever it is written: `src/shared/price.test.ts` names every place that is behind.
- **Somebody wants their money back**: in Stripe, the payment, Refund, and end the subscription there too: a refund alone does not, and the next month would be charged.
- **A card that no longer pays**: Stripe tries again for some days, and Settings says so to the person. When Stripe gives up, Premium ends by itself.
- **Somebody deletes their account**: that ends the subscription at once. Can Stripe not be reached just then, the account stays and the person is told to try again, so nobody pays for an account that is gone.
- **Stop selling**: end the subscriptions in Stripe first, since it goes on charging them, then take `STRIPE_SECRET_KEY` out. Mayorly's own AI then answers only those it was given to.

What the server keeps is in four tables: `premium` (which subscription an account has, how it stands and until when), `ai_months` (how often Mayorly's own AI answered for an account in a month, and what that cost), `ai_trials` (when an account began to try it, how often and for how much) and `house_days` (daily totals by UTC day, model and kind, with no person in it). No card, no question and no answer.

## On a phone

An iPhone or Android app may sell something like this only through its store. So the apps show how Premium stands and what it does, and nowhere a price, a button or a way to one. It is bought on a computer or in a browser and then works on the phone by itself. Before Mayorly goes into the App Store it needs Apple's in-app purchase beside it (App Store Review Guidelines, 3.1.1 and 3.1.3); that is not built.

The terms are `server/site/terms.md`, shown at `/terms`, and Stripe's pages link to them. They are written in plain words and in your name: have somebody who knows the law of your state look at them if you can.
