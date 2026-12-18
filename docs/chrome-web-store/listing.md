# The Chrome Web Store listing

What the developer dashboard asks for, ready to paste. The package is `mayorly-chrome-extension-store.zip`
from the latest release (manifest.json at its top); the screenshots are beside this file, 1280x800; the
icon is `build/extension/icon128.png`, the founder's tomato at 8x.

After the first version is published by hand, CI publishes every new version (`scripts/cws-publish.mjs`,
the last step of `dist.yml`): bump `MANIFEST.version` in `src/main/extension.ts`, push, and Chrome
updates everyone after review. While an earlier version is still in review the script uploads nothing
(the store takes nothing new meanwhile), and the newest version goes in with the first release after
that review ends, or a run of `dist.yml` started by hand. It needs three repository secrets: `CWS_SERVICE_ACCOUNT` (the service
account's JSON key), `CWS_PUBLISHER_ID` and `CWS_EXTENSION_ID`.

## Store listing

**Name:** Mayorly

**Summary** (from the manifest): Tells the Mayorly app on this computer when you prompt ChatGPT, Claude or Gemini, and what a stream you watch shows.

**Category:** Productivity. **Language:** English.

**Description:**

Mayorly is a desk timer for Mac and Windows: a pixel tomato in the corner of your screen that grows while you work and pays a coin for every tomato. This extension connects it to Chrome. It does nothing on its own; it needs the Mayorly app running on the same computer (shanejli.com/mayorly).

Switch while an AI thinks. When you send a prompt to ChatGPT, Claude or Gemini, Mayorly can switch your desk to your other task while the answer is written, the way Alt+Q does. The extension only notices that the page's Stop button appeared after the page sat idle; it never reads your prompt or the answer.

Leave a stream when the streamer dies or an ad starts. If a task in Mayorly watches a stream (Twitch, YouTube, Kick, Bilibili, Huya, Douyu), the extension reads a tiny grid of the video's colours so Mayorly can tell a League of Legends death or a GTA 6 WASTED from play, and it notices the site's own ad banner. Mayorly then switches you back to work and can mute the stream until you return.

Send feedback from the toolbar. Click the tomato in Chrome's toolbar and write what happened: Mayorly files it for the developer with the name of the site you were on, a picture of the tab if you tick it, and your Mayorly account's name and email if you are signed in, so the developer can answer.

Private by design. Everything goes to the Mayorly app on your own computer at 127.0.0.1, and only feedback you send yourself goes further. No analytics. It never reads your prompts or the answers. On those stream sites it tells the app each page's title and the game it names, whether it is live, when you bring it to the front and whether an ad shows, and while a stream rule runs, a tiny grid of the video's colours (for GTA 6, two one-bit masks of the frame's middle). Each time Chrome starts it, it asks the app for the key that lets it in, and the app gives that key only to an extension, never to a web page.

**Homepage:** https://shanejli.com/mayorly
**Support:** https://github.com/shane1595042264/mayorly-app/issues

## Privacy practices

**Single purpose:** Connect Chrome to the Mayorly desktop app on this computer: tell it when you send an AI a prompt or what a stream you watch shows, so it can switch your task, and send it your feedback.

**Permission justifications:**

- `activeTab`: when you click the toolbar button, its feedback box reads the name of the site you are on, which goes with your feedback, and can attach a picture of that tab, only when you tick it.
- `scripting`: when the extension is installed or updated, it puts its scripts into AI and stream tabs that are already open, so they work without reloading those tabs.
- Host permission `http://127.0.0.1:47731/*`: the only place the extension sends anything, the Mayorly app on the same computer.
- Host permissions for chatgpt.com, claude.ai and gemini.google.com: to see whether the page's Stop button is showing, which means an answer is being written after you sent a prompt.
- Host permissions for twitch.tv, youtube.com, kick.com, bilibili.com, huya.com and douyu.com: to read a 32x18 grid of the playing video's colours (and for GTA 6 two one-bit masks of the frame's middle, its near-white and its bright red pixels), the page's title and game, and whether the site shows its ad banner, and to mute and unmute the stream with the player's own button when Mayorly switches you away and back.

**Remote code:** No, I am not using remote code. Every script is in the package.

**Data usage:** the store counts data an extension handles even when it never leaves the computer (its User Data FAQ, question 3), so tick these five:

- **Personally identifiable information:** feedback sent while you are signed in to Mayorly carries your account's name and email, which Mayorly's server adds from your sign-in, so the developer can answer. The extension never reads them from a page.
- **Personal communications:** the words of feedback you send.
- **Web history:** the name of the site you sent feedback from (to the developer, with the feedback), and the titles of pages on the six stream sites, YouTube videos embedded elsewhere included (only to the app on your computer).
- **User activity:** that you sent a prompt to ChatGPT, Claude or Gemini, and on which site, known from the page's Stop button, and when you bring a stream page to the front (only to the app on your computer).
- **Website content:** a picture of the tab, only when you tick it (to the developer, with the feedback), and a 32x18 grid of a stream video's colours, its word masks and whether its ad banner shows (only to the app on your computer).

Leave the rest unticked (health, financial, authentication, location). Certify all three statements (not sold, not used for unrelated purposes, not used for creditworthiness).

**Privacy policy:** https://mayorly-api-production.up.railway.app/privacy

## Distribution

Public, all regions, free.
