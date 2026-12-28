# Testing the Mayorly extension

The extension hands a page, a link or selected words to the Mayorly desk timer as a task, and reports
a few moments in Chrome to it. Mayorly is a free app for macOS and Windows that must run on the same
computer. The app makes every switch; the extension only notices and reports. No account or sign-in is
needed anywhere below.

On ChromeOS or Linux the app cannot run, so the extension can only do what step 7 shows: say in its
box that the app is not running, and keep the lines you add until it is.

## 1. Install the app

1. Open https://shanejli.com/mayorly and click **Download for Mac** (Apple silicon; on an Intel Mac,
   use the **Intel Mac: this one** link under the buttons) or **Download for Windows**.
2. On a Mac, open the disk image, drag Mayorly to Applications and open it. If macOS says it cannot
   verify Mayorly, click **Done**, open System Settings, then **Privacy & Security**, scroll down,
   click **Open Anyway** beside the line about Mayorly, and confirm.
3. On Windows, run the setup. If SmartScreen warns, choose **More info**, then **Run anyway**.

A tomato appears in a bottom corner of the screen, and a moment later its Deck (the app's window)
opens by itself, on the Shelf tab. A Mac may ask to read the Desktop folder: the app looks there for
a new screenshot to offer as feedback. Either answer is fine. If Claude's, Gemini's or the classic
ChatGPT desktop app is on the Mac, macOS may also ask once, when one of them comes to the front, to let
Mayorly use Accessibility: it looks for those apps' Stop button. Either answer is fine; nothing below needs it. A few seconds in, a line where the
tomato sits says there is no working AI key. That is for the clerk, an optional part of the app that
sorts tasks into ledgers; nothing below needs a key.

**On Windows only:** a new install starts with key tips on, and a click on a button that also has a
key only shows that key. Press **Ctrl+Alt+comma** once; the tomato says Tips off, and clicks work.

Option+M on a Mac, or Alt+M on Windows, opens and closes the Deck.

## 2. Add the extension

Add Mayorly from the Chrome Web Store. It connects to the app by itself. Its button sits in Chrome's
Extensions menu (the puzzle piece) until you pin it. If you added it before the app was running,
click it there once, which says hello to the app.

To see that the app hears it: in the Deck, click **Settings**, then **Auto switch**; under the AI
prompt rule it says when the Chrome extension was last heard from (as of when Settings opened).
Before the first hello a note shows there instead, with a button, **Add to Chrome**, that opens this
extension's page in the store, and says to open Mayorly once from the Extensions menu, as above.

## 3. A page becomes a task

1. Open any page, click Chrome's Extensions menu (the puzzle piece), then **Mayorly**. Under **Add to
   Mayorly** stands the page's title. Change it if you like and press Enter: the box says
   `Added to Mayorly.`
2. In the Deck, click **Flow** at the top. The task is in the list; the page's address is in its notes
   (the small arrow just after the row's number opens them).
3. Select a few words on a page, right-click them and choose **Add "..." to Mayorly**. The same box opens
   with those words; press Enter. A right click on a link has **Add this link to Mayorly**, and on the
   page itself **Add this page to Mayorly**. In a Chrome older than 127 the box cannot open by itself, so
   the line is added as it is and the button shows `+1` for a moment.
4. Alt+Shift+M (Option+Shift+M on a Mac) opens the box too, unless something else in Chrome has that key;
   chrome://extensions/shortcuts changes it.

Nothing of a page is read before you do one of these, and nothing is sent before you press Add.

## 4. A prompt to an AI chat switches the task

1. In the Deck, click **Flow** at the top.
2. Under **New entry**, type a task name, such as `Write the report`, and press Enter. Add a second
   one the same way, such as `Watch a stream`.
3. Press the play button (the triangle near the right end of a row) on the first task, then on the
   second. Close the Deck with Option+M (Alt+M on Windows): the line beside the tomato now shows
   the second task. The tomato hides while the Deck is open.
4. In Chrome, send any prompt on chatgpt.com (it needs no sign-in), claude.ai or gemini.google.com.
   As the page's Stop button appears, the app switches to the first task, and its name shows beside
   the tomato. The next prompt switches back.

The extension never reads the prompt or the answer; it only notices that the Stop button appeared.

## 5. A death or an ad break on a stream switches the task

1. In Flow, on the second task's row, click the small arrow just after the row's number (its tooltip
   says Context switch rules), then click **Watch the stream**.
2. Press that row's play button, so the stream task is the one running.
3. In Chrome, open a live League of Legends or GTA 6 stream on twitch.tv, and keep its tab in view.
4. When the streamer dies, or an ad break starts, the app switches to the first task and mutes the
   stream. Wait a few seconds, then press Option+Q (Alt+Q on Windows) to switch back; the stream
   unmutes.

Deaths and ads cannot be made to happen on demand, so this step can take a while. While the first
task runs, bringing a live stream's tab to the front switches to the stream task too.

No rule acts during a rest. A block lasts 25 minutes, then a rest of 5 (15 after every fourth
block) starts by itself, and the line beside the tomato says Rest (Long rest after the fourth); the
next block starts by itself when the rest ends, and the watching with it. Deaths and ads are watched
only while a block runs, not while it is paused (locking the screen pauses it); an AI prompt or a
stream brought to the front still switches a paused block, and starts its clock.

## 6. A video waits for an eye break

1. In Chrome, play any video on youtube.com and leave its tab in view.
2. In the Deck, open **Settings**, **Timer**, and under **Eye break** press **Try**. The screen goes
   black for 20 seconds and the video pauses; as the screen comes back, the video plays on from there.

## 7. The triggers off for a while, feedback, and the app not running

1. Open Chrome's Extensions menu (the puzzle piece) and click **Mayorly**. Under the line it lists what may
   switch the task. Pick **15 min** and press **Turn all off**: a prompt as in step 4 now changes nothing.
   Press **Turn them on** and it does again.
2. Click **Send feedback**, type a line and press **Send**. The box answers `Sent as MAYOR-` and a number: the ticket it filed
   for the developer.
3. Quit the app: click its tomato icon in the Mac menu bar, or right-click it in the Windows tray,
   then **Quit Mayorly**. Open the box again: it says at once that the Mayorly app is not running on
   this computer, with a link to get it. Press Add all the same: it says the line is kept, and the button
   shows how many wait. Open Mayorly again and turn to another tab in Chrome: the line is in Flow.

Every rule can also be turned off for good in the Deck's Settings, under Auto switch.
