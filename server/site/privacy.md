# Mayorly privacy policy

Mayorly is a desk timer and journal that lives on your computer and your phone. This page says what it keeps, where, and who can see it. It is written to be read, not to be scrolled past.

## On your computer

Everything you put into Mayorly stays in one file on your computer: your ledgers, entries, desk time, coins, settings and the clerk's log. Beside it are daily backups and a log file for problems. You can export all of it as JSON from Settings, import it back, and delete it by removing the app's data folder (Open data folder in the tray, or the menu bar on a Mac).

Mayorly has no analytics, no advertising, no tracking and no crash reporting. The log stays on your computer unless you send it to us.

The Mayorly extension for Chrome (from the Chrome Web Store, from shanejli.com/mayorly, or the copy the app writes on your computer) talks only to Mayorly on this computer, at 127.0.0.1; it sends nothing to us or to anyone else, and keeps nothing (but the two notes on stream pages below), except feedback you send yourself from its toolbar button (below). Each time Chrome starts it, a copy from the store or the site asks the app on this computer for the key that lets it in (the app's own copy has it already), and the app gives that key only to an extension, never to a web page. On ChatGPT, Claude (claude.ai) and Gemini it watches only whether the page's Stop button is showing, and when an answer starts after the page sat idle it tells the app that you sent a prompt and on which site: never the prompt, the answer or anything else on the page. Mayorly's log on your computer notes each prompt it hears of, with the time and the site, even while that rule is off, and each switch one makes, with the names of the tasks.

Watching a stream: on Twitch, YouTube, Kick, Bilibili, Huya and Douyu, and in Twitch and YouTube players embedded on other sites, the Mayorly extension in Chrome tells Mayorly on this computer (127.0.0.1) the page's title and the game it names, whether it is live, whether it is in front and how big its video shows: when the page opens, when you bring it to the front, when an ad comes or goes, and every few seconds while a video plays. While a couch item or task with a rule such as "streamer dies" runs, it also reads the playing video twice a second: Chrome shrinks the frame to 320 by 180 in memory, and only 1,728 numbers of colour and light leave it, to Mayorly on this computer. For a GTA stream it also sends the middle of the frame as two masks of one bit a pixel (which pixels are near white, which bright red), so Mayorly can read the word WASTED there: each mask is 192 by 72 dots, each dot only on or off, never the frame in colour or grey, and kept nowhere. None of it is synced or sent to an AI or to our server. Mayorly's log on your computer (up to 1 MB, and the file before it) notes, with the time and never a picture or a page's title: ad breaks and their ends, and live stream pages you bring to the front, even while those rules are off; mutes and unmutes; the site and game a stream rule reads; the numbers it reads when it learns a stream, at each death, when the streamer is back up, when you leave a watched stream yourself and, at most once a minute, at a near miss (colour and light, or for GTA how closely the word WASTED matched and where it sat); and every switch of your desk and what made it. These lines name the tasks they concern, and a stream rule's words. Each time a death switches you or you leave a watched stream yourself, it adds the last minute of colour grids and numbers to a trace file beside it (up to 20 MB, and the file before it), so the rules can be tuned; and its switch log keeps your desk's recent switches (at least the last hundred, in a file of up to 256 KB) with the tasks' names and what made each. The extension also says whether an ad is playing, from the page's own ad banner (on Twitch, the banner's words inside the player, should its markup change), as a yes or no and what showed it, never the text. When you leave a task that watches a stream, through a death, an ad break, an AI prompt or a switch of your own, the extension can mute the streams open in Chrome, and it unmutes what it muted once you are back; a stream you bring to the front during an ad is muted until you are on its task. It marks the page so that only one copy of it runs there, and notes a mute it made in the tab's session storage (gone when the tab closes), so a reload does not lose it; it touches nothing else on the page.

The Mayorly extension's use of the information it handles adheres to the Chrome Web Store User Data Policy, including its Limited Use requirements. It uses that information only to switch your task in the Mayorly app on this computer, to mute and unmute the streams it watches, to keep the log and trace above on your computer so the rules can be tuned, and to file feedback you choose to send. It never sells it, never uses it for advertising or for credit, never transfers it to anyone except as needed to file your feedback, and no person reads any of it except the feedback you send.

**Finding alarm sounds.** The sound search in Settings first looks in a list of sounds that comes with the app. When that finds few matches, after a pause or when you press Enter, it sends the words you typed to Openverse (api.openverse.org); the sound you play or choose is downloaded from Freesound (cdn.freesound.org). Nothing else about you goes with them. A sound you choose is kept beside your other alarms on this computer.

Playing League of Legends: every few seconds Mayorly asks this computer (127.0.0.1, port 2999) whether the game answers there, which League does only while a match of yours is loaded. It opens the connection and closes it, reads nothing from the game, and keeps no record of it beyond a log line on your computer when a match starts or ends.

AI prompts in desktop apps: while the AI prompt rule is on (it is on unless you turn it off), Mayorly adds one hook to the settings of Claude Code (~/.claude/settings.json) and of Codex, which ChatGPT's desktop app runs on (~/.codex/hooks.json; ChatGPT runs it only once you trust it there), on a computer where either has run, and keeps a copy of each file as it was before in ~/.mayorly. Each prompt you send there runs it, and it writes one line to a file on your computer (~/.mayorly/ai.jsonl): the time, the app and whether a person typed the prompt, never the prompt. Turning the rule off stops prompts from switching your task, but leaves the hooks in place, still writing those lines; to remove them, delete Mayorly's entry (the one that runs ai-hook.cjs) from those two files. Claude's and Gemini's desktop apps run no such hook, so while one of them is in front Mayorly looks for its Stop button: on a Mac through Accessibility, once you allow it in System Settings, and in Claude's app it tells one chat from another by a number made from the page's address (never the address itself), so going back to a chat that is still answering is not taken for a new prompt, and reads how long ago a key was pressed (never which key, as macOS tells every app), so the chat a first message makes is not taken for one you picked; on Windows through UI Automation, near the box you type in, which also covers ChatGPT's app and AI sites in a browser, named from the window's title. It never reads what you type, stores nothing it sees, and sends nothing anywhere. Mayorly's log on your computer notes each prompt it hears of, with the time and the app.

## On your iPhone

The iPhone app keeps the same things in the same way, in one file in the app's own storage on the phone. Dictation in Capture uses Apple's speech recognizer: on the phone where the iPhone supports it, otherwise through Apple's servers under Apple's terms. Mayorly keeps the words, never the sound. Notifications for the end of a block are scheduled on the phone itself. The app downloads its own updates from Mayorly's releases on GitHub. Deleting the app deletes its data.

## If you sign in

Signing in is optional. It exists so the same ledgers follow you between computers. When you sign in with Google, Mayorly's server (mayorly-api, hosted on Railway) stores:

- your Google account id, email address, name and picture, to know which document is yours;
- your Mayorly document: the same ledgers, entries, desk time and settings that are in the file on your computer, except settings that belong to one machine (hotkeys, HUD placement, open at login).

The server keeps the latest copy and a revision number, nothing else. It does not read the document, index it, or share it. Traffic is over HTTPS.

**Deleting your account** is in Settings. It removes your account and your document from the server at once. The copy on your computer stays yours.

## If you connect an AI assistant

The Mayorly connector lets an assistant such as Claude or ChatGPT read and change your Mayorly document, after you sign in with the same Google account on a Mayorly page and agree. For that the server stores the assistant's registration (its name and where to send you back), and for each connection a record of when it was made and hashes of its access and refresh tokens, never the tokens themselves.

When the assistant calls a tool, the server reads your document and sends the assistant what the tool answers: your desk, your entries with their notes, your ledgers, couch list, coins, calendar, record and settings, as asked. What the assistant does with it is under that assistant's terms. It can change whatever you can change in the app: entries, ledgers, the calendar, the couch list, the market, rules, settings and the desk. When it does, the server makes the change the way the app would and saves it as the next revision of your document, which your computers and phone pick up at their next sync. The server keeps no log of the calls beyond errors.

An assistant can also list, add and remove your AI API keys. For that the server opens your key vault for the moment of the call. The assistant is told a key's provider and last four characters, never a whole key. A key you type into a chat is in that chat, under the assistant's terms, so adding it in Mayorly's Settings is the more private way.

Disconnecting the connector in the assistant ends it. Sign out everywhere in Mayorly's Settings ends every connection, and deleting your account removes them with everything else.

## The AI clerk, and if you add an AI key

The calendar can read an outside calendar of yours, such as a Google calendar, through its secret iCal address. That address is kept sealed on the machine that added it and is used only to fetch the calendar from Google. The events read from it go into your account's document so the plan on another machine sees them; with "Keep titles" off, only the word Busy and the times are kept.

Your plan can be read by Google Calendar, or any calendar app, through a feed address the server makes for your account on request. The address carries a secret token in place of a sign-in, so anyone who has it can read the plan's blocks and the events made in Mayorly, with their titles and notes, until you make a new address or stop sharing in Settings. The server keeps the token beside your account and nothing else about who reads the feed; a read is not logged. Outside events read in from Google are never sent back out.

**Free AI filings.** A signed-in account without a key of its own gets ten free filings on Mayorly's own key. For each line you capture, the same text a key of yours would send (the line, the names and criteria of your ledgers, your house rules) goes to our server, which passes it to Google's Gemini API and hands the answer back. The server keeps none of it: it counts how many free filings your account has used, and nothing else. Google handles it under the Gemini API's terms for paid services. Nothing is sent in the background, only lines you capture yourself, and nothing at all once the ten are used.

The clerk can also use a key of your own: you paste a key from Anthropic, OpenAI, Google or another provider. The key is sealed on your computer (with the operating system's store on Windows and Linux, with a key kept beside Mayorly's data on a Mac) and leaves it only to call that provider, unless you sync keys. When the clerk files an entry, the entry's text, the names and criteria of your ledgers, and your house rules are sent to the provider you chose, under that provider's terms. With a key of your own, nothing of that is sent to us.

**Syncing keys** between your devices happens on its own once you sign in. Each device encrypts every AI key (AES-256-GCM) under a vault key before sending it to the server, and files it under a code made from the key, so the same key on two devices is kept once. The vault key itself is held by the server, encrypted under a secret of the server's, so that a device you sign in on can join without a passphrase. That convenience has a cost you should know: whoever runs the server could open your AI keys. The server does see how many keys you sync and when they were added or removed. Signing out forgets the vault key on that device; the keys on each device stay where they are. A vault made with an older sync passphrase still opens with it.

## If you send feedback

Feedback is something you send on purpose: the Feedback button in the deck or on the phone, the offer that appears after you take a screenshot of Mayorly, or the Mayorly button in Chrome's toolbar. From Chrome, the extension hands your words, the name of the site you were on and, only if you tick it, a picture of that tab to Mayorly on your computer, which sends them on as below. What you write, the screenshot if you leave it in, the platform and the app's version go to the server, which files them as a ticket on the developer's issue tracker (Jira, run by Atlassian, under Atlassian's terms). If you are signed in, the ticket also carries your account's name and email so the developer can answer you. A screenshot is never sent unless you press Send. On a computer, Mayorly looks for a new screenshot only while its deck is open, in the folder your system saves screenshots to and on the clipboard; on a Mac this is why it may ask to read your Desktop folder.

## Children

Mayorly is not directed to children under 13 and does not knowingly collect information from them.

## Changes

If this policy changes, the change is recorded in the Mayorly repository with the date, and the app's release notes say so.

## Contact

Open an issue in the Mayorly repository on GitHub.

*Last updated 2026-12-19.*
