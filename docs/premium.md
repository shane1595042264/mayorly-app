# Premium

What has an AI in it costs about five dollars a month. All the rest is free. This page is for whoever runs Mayorly: what is part of it, how it is decided who has it, what is left of the five dollars, and how to turn it on. Until that is done nothing is sold and nothing waits: everybody has everything.

## What is part of it, and what is not

The list is `PREMIUM` in `src/shared/premium.ts`, and every screen reads it from there. A test fails for a setting that speaks of an AI and is neither in it nor in `FREE_WITH_AI` with a reason.

| Part of Premium | Without it |
|---|---|
| The clerk files what is captured, sorts the tray, keeps the shelf in order | the prefix or tag of a line files it, or it waits in the tray |
| It fills in a new task: priority, section, tags, estimate, steps | they are written in the line or on the task |
| Settings, recipes, the plan and whole changes, asked for in a sentence | each is on its page and in Do anything |
| Voice and Siri in any words | the commands work |
| Ask AI | words of one's own that press another app's shortcut work |
| One AI leads the others | what is left of the AI plans shows |

Free, and staying so: the list and the timer, the calendar, sync, chores, the couch, reminders, sharing, files, import and export, the API, voice and Siri by their commands, how much of the AI plans is left, the switch at an AI prompt, and **the connector**: Claude, ChatGPT and any other assistant may be connected to Mayorly at no cost.

There is no price for a lifetime, and none is to be added.

## Who answers

In this order, on every device: the person's own plans (Claude, ChatGPT; only on a computer, through their makers' programs), then an AI key of theirs (Settings, Clerk, Use a key of my own; nobody needs one), then **Mayorly's own AI**, which only Premium has. So somebody with a Claude plan costs almost nothing, and somebody with no AI at all has nothing to set up. A phone, a browser and Siri behind a locked screen have it as well.

The one place it is held to is `AiClerk` (`locked` in `src/shared/ai/service.ts`): without Premium there is nobody to ask, so all that asks it hears what somebody without an AI always heard. The screens only show it. On the server `POST /ai/generate` and `POST /ai/ask` ask `premiumFor` each time, and `reader.ts` before it opens a key for Siri.

A device goes by what the server said last, for thirty days without a connection. A server that sells nothing, or one that was never reached, locks nothing.

## What is left of five dollars

Look at https://stripe.com/pricing before you turn it on; this was so in December 2026.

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

   `"sells":true` means that it can be bought, `"ready":true` that Mayorly has an AI of its own to answer with. The server finds out by itself: as it starts, once a day, and every ten minutes while Stripe refuses, it opens a page to pay on for nobody and ends it at once. `false` with the key in place means that Stripe refuses it. Then nothing is locked and no button to pay shows, and Settings, Admin says why and opens the page in Stripe where it is mended; Refresh there looks again at once. The server's log also says whose sale it is: `[premium] it can be bought, and Stripe sells it in its own name, with the sales tax`.

The product and its price are made in Stripe by the server the first time it looks. You need to make neither.

**Try it first without money.** Stripe has a sandbox with keys of its own (they have `_test_` in them). With such a key everything is as above and the card 4242 4242 4242 4242, any later date and any three digits pays. While it is in, anybody can have Premium with that card, so put the real key in soon after. Your own account is an admin's and has Premium anyway: buy with another one.

**Mayorly's own AI** needs a key of a project that is paid for (for Gemini: billing turned on). On its free tier Google may use what is sent to it, and the privacy page says that it does not.

Whether the key answers is no guess: the server has it say one word as it starts and once a day, for less than a thousandth of a cent, and writes what came of it to its log (`[house] Google Gemini: the key answers, lines go to … and questions to …`). A key its maker refuses counts as none, so nobody waits for an answer that cannot come, and an admin reads the maker's words on the AI tab and in Settings, Admin, with a button to where keys are made. One at a limit, or with nothing left to pay with, shuts nothing and is told the same way. The server looks again every ten minutes, and as an admin opens either place.

## The server's variables

| Variable | What it is | Without it |
|---|---|---|
| `STRIPE_SECRET_KEY` | the key of step 3; Premium is on sale while it is there and Stripe opens a page to pay on | nothing is sold, and everybody has everything |
| `PREMIUM_CENTS` | the price of a month | 500 |
| `PREMIUM_AI_CENTS` | what Mayorly's own AI may cost for one account in a month | 200 |
| `PREMIUM_TRIAL_DAYS` | days for free at the start, once an account; a card is asked for all the same | none |
| `STRIPE_MANAGED` | `0` sells in your own name, with the sales tax of every country yours to see to | Stripe sells |
| `HOUSE_AI_KEY` | the key of Mayorly's own AI, of Google, OpenAI, Anthropic or xAI | `GEMINI_API_KEY` counts, else there is none |
| `HOUSE_AI_MODEL`, `HOUSE_AI_ANSWERS` | the model for lines and sentences, and the one for Ask AI | the newest small one the key has, and a better one, of those whose price is in `src/shared/ai/catalog.ts`; looked up once a day |

## Day to day

- **See what it costs**: for an admin, the AI tab shows Mayorly's own key on the right with this month, today, so far and the last 14 days; Settings, Admin shows the last 30 days, the split by model and use, who used the most this month, and how many pay for Premium. The phone's AI plans sheet shows a short card for the key too.
- **Give it to somebody**: Settings, Admin, add the address they sign in with. They have it without a limit, for as long as they are on that list.
- **Another price**: change `PREMIUM_CENTS`. Whoever pays already goes on at theirs. Should they pay more too, write to them thirty days before, as `server/site/terms.md` promises, and move them in Stripe.
- **Somebody wants their money back**: in Stripe, the payment, Refund. End the subscription there too if they want that.
- **A card that no longer pays**: Stripe tries again for some days, and Settings says so to the person. When Stripe gives up, Premium ends by itself.
- **Somebody deletes their account**: that ends the subscription at once. Can Stripe not be reached just then, the account stays and the person is told to try again, so nobody pays for an account that is gone.
- **Stop selling**: end the subscriptions in Stripe first, since it goes on charging them, then take `STRIPE_SECRET_KEY` out. Everybody has everything again.

What the server keeps is in three tables: `premium` (which subscription an account has, how it stands and until when), `ai_months` (how often Mayorly's own AI answered for an account in a month, and what that cost) and `house_days` (daily totals by UTC day, model and kind, with no person in it). No card, no question and no answer.

## On a phone

An iPhone or Android app may sell something like this only through its store. So the apps show how Premium stands and what is part of it, and nowhere a price, a button or a way to one. It is bought on a computer or in a browser and then works on the phone by itself. Before Mayorly goes into the App Store it needs Apple's in-app purchase beside it (App Store Review Guidelines, 3.1.1 and 3.1.3); that is not built.

The terms are `server/site/terms.md`, shown at `/terms`, and Stripe's pages link to them. They are written in plain words and in your name: read them before you sell, and have somebody who knows the law of your state look at them if you can.
