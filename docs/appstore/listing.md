# Mayorly on the App Store

What App Store Connect holds for the iPhone app (app id 6842202113), kept here so the listing can be
filled again or changed in one place. The screenshots beside this file are the 6.9-inch set
(1320x2868, `iphone-6.9-*`) and the set App Store Connect asks for under "iPhone with Dynamic Island
(medium display)" (1206x2622, `iphone-6.3-*`, the same command with `SHOT_W=1206 SHOT_H=2622`), rendered from the phone's demo with `scripts/shot.cjs` at `SHOT_ZOOM=3`:

```
SHOT_ZOOM=3 SHOT_W=1320 SHOT_H=2868 SHOT_URL="http://localhost:5200/?demo" SHOT_OUT=shot.png npx electron scripts/shot.cjs
```

(`&tab=ledgers`, `&tab=calendar`, `&tab=couch`, `&tab=settings`, `&pick`, `&capture` for the other screens; `SHOT_JS` sets `--safe-t`
to 48px and `--safe-b` to 24px so the header and tab bar sit where they do on a phone.)

## Name and subtitle

- Name: Mayorly
- Subtitle: Focus timer and task ledgers

## Promotional text

One timer, one task at a time. File what you do into ledgers, run a focus block, and earn a coin for every tomato of focused time.

## Description

Mayorly is a desk timer for people with too many things to do. Put what you need to do into ledgers, pick one task, and run one timer. Every 25 minutes of focus grows a tomato, and every tomato pays a coin.

THE DESK
- One clock, one task. The clock is the biggest thing on the screen, because the only question is what you are on and how much is left.
- Pomodoro, your whole list one task after another, or a superset that rotates between tasks.
- Rests come on their own. A chime rings when a block ends, even with the phone locked, and the running block shows on the lock screen and in the Dynamic Island.

LEDGERS
- Every task lives in a ledger: work, study, a side project, the house.
- Capture a task by typing or saying it. Start the line with a ledger's name, or let the clerk file it for you with an AI of your own.

THE COUCH
- Rest time is free. Time on the couch, a game or a show, costs one coin for each tomato of time, so fun is paid for by focus, without guilt and without streaks.

YOUR DATA
- Everything works without an account.
- Sign in with Apple or Google to sync with the Mac and Windows apps. The calendar, here and on your computers, can also show the birthdays in your iPhone's Contacts. Mayorly keeps only each name and day, never the year.
- No ads, no tracking.

Feedback goes straight to the developer from the button at the top of the desk.

## Keywords

pomodoro,focus,timer,tasks,to do,productivity,study,deep work,planner,habit,adhd,time tracker

## URLs

- Support URL: https://mayorly-api-production.up.railway.app/
- Marketing URL: https://mayorly-api-production.up.railway.app/
- Privacy policy URL: https://mayorly-api-production.up.railway.app/privacy

## Other fields

- Category: Productivity
- Copyright: 2026 Juntao Li
- Price: free, in every region but China mainland (it needs a security assessment and an AI services filing first)
- In-app purchases: none. Premium, an AI of Mayorly's own for $5 a month, is bought on a computer or in a browser; the app names no price and no way to buy it. What has to be there before a submission is in [premium.md](../premium.md), On a phone
- Not offered on the Mac App Store or Apple Vision Pro: the Mac has its own app
- Content rights: no third-party content
- Age rating: 4+ (nothing in the questionnaire applies)
- Sign-in required for review: no. Everything can be tried without an account; Settings (the gear at the top of the Desk), Account, has Sign in with Apple.

## App Privacy (nutrition labels)

No tracking. Data collected, all linked to the person, all for App Functionality, none used for
tracking, and only when they sign in or send feedback:

- Contact Info: Email Address, Name (the account)
- Contacts: Contacts (the name and the birthday's month and day on each card in the iPhone's Contacts, never the year, once the person allows Contacts; shown on the iPhone's calendar and kept in the account so the Mac and Windows calendars show them)
- Identifiers: User ID (the account), Device ID (the random id each install makes, `desk.device`, synced)
- Location: Precise Location (the coordinates of a place a person gives a task, among them where the phone is if they press Where I am now; kept in the account with the task)
- User Content: Other User Content (ledgers, entries and the desk, and the titles and times of events in the calendars the person lets the app read, synced), Customer Support (feedback and its screenshot)
- Other Data: the AI keys a person syncs, sealed
