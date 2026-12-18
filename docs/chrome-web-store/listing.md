# The Chrome Web Store listing

What the developer dashboard asks for, ready to paste. The package is `mayorly-chrome-extension-store.zip`
from the latest release (manifest.json at its top); the screenshots are beside this file, 1280x800; the
icon is `build/extension/icon128.png`, the founder's tomato at 8x.

After the first version is published by hand, CI publishes every new version (`scripts/cws-publish.mjs`,
the last step of `dist.yml`): bump `MANIFEST.version` in `src/main/extension.ts`, push, and Chrome
updates everyone after review. It needs three repository secrets: `CWS_SERVICE_ACCOUNT` (the service
account's JSON key), `CWS_PUBLISHER_ID` and `CWS_EXTENSION_ID`.

## Store listing

**Name:** Mayorly

**Summary** (from the manifest): Tells the Mayorly app on this computer when you prompt ChatGPT, Claude or Gemini, and what a stream you watch shows.

**Category:** Productivity. **Language:** English.

**Description:**

Mayorly is a desk timer for Mac and Windows: a pixel tomato in the corner of your screen that grows while you work and pays a coin for every tomato. This extension connects it to Chrome. It does nothing on its own; it needs the Mayorly app running on the same computer (shanejli.com/mayorly).

Switch while an AI thinks. When you send a prompt to ChatGPT, Claude or Gemini, Mayorly can switch your desk to your other task while the answer is written, the way Alt+Q does. The extension only notices that the page's Stop button appeared after the page sat idle; it never reads your prompt or the answer.

Leave a stream when the streamer dies or an ad starts. If a task in Mayorly watches a stream (Twitch, YouTube, Kick, Bilibili, Huya, Douyu), the extension reads a tiny grid of the video's colours so Mayorly can tell a League of Legends death or a GTA 6 WASTED from play, and it notices the site's own ad banner. Mayorly then switches you back to work and can mute the stream until you return.

Send feedback from the toolbar. Click the tomato in Chrome's toolbar, write what happened, and Mayorly files it for the developer, with a picture of the tab if you tick it.

Private by design. Everything goes to the Mayorly app on your own computer at 127.0.0.1, and only feedback you send yourself goes further. No account, no analytics, no pictures or text from the page. The first time it runs it pairs with the app, which hands its key only to an extension, never to a web page.

**Homepage:** https://shanejli.com/mayorly
**Support:** https://github.com/shane1595042264/mayorly-app/issues

## Privacy practices

**Single purpose:** Connect Chrome to the Mayorly desktop app on this computer: tell it when you send an AI a prompt or what a stream you watch shows, so it can switch your task, and send it your feedback.

**Permission justifications:**

- `activeTab`: the toolbar button's feedback box can attach a picture of the tab it was opened on, only when you tick it.
- `scripting`: when the extension is installed or updated, it puts its scripts into AI and stream tabs that are already open, so they work without reloading those tabs.
- Host permission `http://127.0.0.1:47731/*`: the only place the extension sends anything, the Mayorly app on the same computer.
- Host permissions for chatgpt.com, claude.ai and gemini.google.com: to see whether the page's Stop button is showing, which means an answer is being written after you sent a prompt.
- Host permissions for twitch.tv, youtube.com, kick.com, bilibili.com, huya.com and douyu.com: to read a 32x18 grid of the playing video's colours (and for GTA 6 a one-bit mask of the frame's middle), the page's title and game, and whether the site shows its ad banner, and to mute and unmute the stream with the player's own button when Mayorly switches you away and back.

**Remote code:** No, I am not using remote code. Every script is in the package.

**Data usage:** tick **Website content** only, for feedback: when you press Send in the toolbar button's feedback box, your words, the site's name and (if ticked) a picture of the tab go through the Mayorly app to the developer's issue tracker. Nothing else is collected; everything else goes only to the user's own computer (127.0.0.1) and is not kept by the extension. Certify all three statements (not sold, not used for unrelated purposes, not used for creditworthiness).

**Privacy policy:** https://mayorly-api-production.up.railway.app/privacy

## Distribution

Public, all regions, free.
