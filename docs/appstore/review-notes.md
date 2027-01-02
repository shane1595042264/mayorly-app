# Notes for App Review

What App Store Connect's App Review Information, Notes, holds, answering Guideline 2.1 Information
Needed (Dec 4, 2026). The screen recording itself is attached in the same section.

```
1. Screen recording: attached (recorded on an iPhone 14 Pro Max running the latest iOS). It starts at launch and shows the typical flow: picking and starting a task, the timer, pausing, clearing a task, capturing a new task, the ledgers, the couch, and in Settings, Sign in with Apple, signing out and deleting the account.

2. Purpose and audience: Mayorly is a focus timer for people with more to do than they can hold in their head (students, freelancers, people with ADHD). Tasks are filed into ledgers (work, study, a side project). You pick one task and run one timer on it; every 25 minutes of focus earns a tomato and a coin, and time on the couch (games, shows) costs coins, so rest is earned without streaks or penalties. It solves the problem of switching between too many things: one task, one clock.

3. Setup: no account and no login are needed. On first launch the app is ready: tap the white + to capture a task, tap Start on the Desk to run the timer. Every feature works without an account. Signing in (Settings, opened by the gear at the top of the Desk: Account, Sign in with Apple or Google) only syncs the same data with the Mac and Windows apps, and Settings, Account, Delete account removes the account and its data from our server.

4. External services: our own API server (Railway, mayorly-api-production.up.railway.app) stores the synced data for signed-in people and receives feedback sent from the app. Sign in with Apple and Google Sign-In authenticate. AI is optional, and the app is whole without it: tasks are filed by the ledger name typed before them. A person may add an AI key of their own (Google Gemini, OpenAI, Anthropic or xAI) in Settings, and then what they write goes from the phone to that company. Where there is no such key, an account that has Premium, which is bought on a computer or in a browser and never in this app, is answered by Mayorly's own AI: our server passes what was written or asked, with what it takes to answer it (the names of the ledgers, for a captured line), to Google's Gemini API on Mayorly's own key and hands the answer back; the server stores how often it answered and what that cost, and none of the words. GitHub (github.com) hosts the release files the app checks for updates to its web content. No analytics, no ads, no payment processors, no in-app purchases.

5. Regions: the app works the same in every region where it is offered. It is not offered in China mainland.

6. Regulated industry or third-party material: not applicable. The app is a personal productivity tool and contains no protected third-party content; all art is drawn by the developer.

7. Contacts: the app asks for Contacts once, a few seconds after sign-in, and reads only each contact's name and birthday, keeping its month and day (never the year), so the app's calendar shows their birthdays every year, on the iPhone and in Mayorly's Mac and Windows app; they are kept with the person's account and used for nothing else. Settings, Birthdays shows how many were read and turns the reading off, which also removes this iPhone's birthdays from the account.
8. Location is asked for only while the app is in use, as a person puts a place on a task or presses Where I am now; iOS itself watches for the place, and Mayorly is not told where the phone is. Alarms (AlarmKit) are asked for as a person turns an alarm on for a task.
9. Calendars: the app asks for full access once, the first time the Calendar tab is opened, to show the person's own calendars as busy time that the plan goes around. It reads titles and times, never notes, places or guests, and never writes. Settings, Calendars on this iPhone picks which are read and turns it off. Reminders are asked for only as the person presses Bring in Apple Reminders (Settings, Bring tasks in), are read once, shown before anything is made, and never changed.
```
