# Voice: a wake phrase of your own on the computers, Siri on the iPhone

The discovery spike for MAYOR-63 (2026-12-21): what is possible, what it costs, and how to build it. The goal from the ticket: say "Hey Mayorly", then "switch to Baldur's Gate 3", and the desk switches, as Alt+Q and a pick would.

Voice is for when your hands are busy: cooking, across the room. With a hand on the keyboard, Alt+F and Alt+Q are already quicker, so nothing here is press a key and talk; it is hands-free or nothing (the founder's call, 2026-12-21).

## In short

- **One command layer for every platform.** The words become an act in `src/shared` (pure, tested), whoever heard them: the computer or Siri. "Switch to X" is `findTasks` and `switchToAction`, the same as Find and the switcher, so a swap-back keeps its clock and Alt+Q undoes it.
- **Computers: a wake phrase of your own, hands-free.** "Mayorly" is hard to say and recognizers hear it as "merely", so the phrase is a setting: "Hey Mayorly", "hey tomato", whatever you say easily. It runs on [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0, offline, one Node addon for macOS and Windows): a keyword spotter that takes any phrase as written, with no training, and a small recognizer for the command, biased toward the titles of your open tasks. Audio never leaves the computer and is never saved. The cost: the microphone is open all day while it is on.
- **iPhone: Siri through App Intents.** "Hey Siri, switch to Baldur's Gate 3 in Mayorly", plus "Ask Mayorly" for anything else. The same intents work from Shortcuts and Spotlight at no extra cost.
- **Android: nothing to build.** Mayorly has no Android app.

## 1. From words to an act (every platform)

A new `src/shared/voice.ts`, pure, takes the words and the state and gives back what to do:

1. **Tidy the words.** Drop the wake phrase the person set, the app's name as recognizers write it ("Mayorly", "merely", "mayor lee") and filler ("please", "can you", "um"). Numbers both ways, since a recognizer writes "three" or "3" ("Baldur's Gate three" finds "Baldur's Gate 3").
2. **A small grammar first**, no model needed:
   - *switch to, start, go to, play, open* + a task: switch to it.
   - *switch back, go back*: Alt+Q.
   - *pause, hold*; *resume, go on*; *skip the rest*; *done, clear it*: the desk's own actions.
   - *add, remind me to, capture* + a line: the capture box, so the clerk files it (and puts it on the calendar when it names a time, MAYOR-60).
   - A line `looksLikeInstruction` takes (set my work hours...): `ai.instruct`, as typed in Capture.
3. **Find the task.** `findTasks` already ranks by tiers (starts the title, every word starts a word, holds them, one typo away) and recent use. The first result is taken when it is alone or a tier ahead of the second. Otherwise the clerk picks from the top five in one call, with any provider (it hears "BG three" as Baldur's Gate 3). Otherwise Find opens with the words typed, and you pick with a key.
4. **Act.** `switchToAction` acted, since you are at that computer, with `voice` and the words as the switch log's why. The pet says `Voice: on Baldur's Gate 3`; Alt+Q goes back.
5. **Anything else** goes to the clerk with the list of open tasks, to choose one task or say it found none. That is the "acts on it with its AI" part of the ticket, at the cost of one call only when the grammar could not place the words.

Tests: a table of spoken lines and the act each makes, grown from what the recognizers really write once people use it.

## 2. The computers

### Listening

- **One way in: your wake phrase.** A setting in Settings (the person turns it on; after that it stays on). The microphone stays open and the keyword model listens all the time; the command recognizer only runs after the wake word, and a second of silence ends the command.
- **A microphone that hears the room.** A headset left on the desk will not hear you at the stove; a laptop's or a webcam's microphone will. Settings picks which input it listens on.
- **Answers you can hear.** You are away from the screen, so a chime says it heard the wake phrase and the switch sound (`sfx.switch`, already played on every switch) says it switched. The pet shows the words as heard and what it did, for when you look. A wake that hears no command closes with a lower chime.

### Your own wake phrase

- **The phrase is yours.** Typed as words in Settings: "Hey Mayorly", "hey tomato", "okay mayor". Several at once is fine, one per line; suggestions sit under the box. The words after it are the command, whatever the phrase.
- **No training, no restart.** sherpa-onnx's spotter takes a phrase as the model's word pieces. Mayorly turns the typed phrase into them in JS (sentencepiece BPE from the model's own vocabulary, held by tests to what sherpa-onnx's `text2token` gives) and hands the new list to a new listening stream (`createStream(keywords)`), at once.
- **A good phrase** is two to four words and four syllables or more, and not words said all day near the desk ("okay" or "switch" alone). Settings says when a phrase is too short.
- **Test it where you will say it.** A Test button listens while you say the phrase a few times, from the stove if that is where, shows how sure the spotter was each time, and sets that phrase's own threshold from it (the keyword list holds a boost and a threshold per phrase). A phrase it cannot hear well says so in Settings, not by failing you in the kitchen.

### Wake word options

| Option | A phrase of your own | How it runs | Licence, cost | Verdict |
|---|---|---|---|---|
| sherpa-onnx keyword spotter | Written as text, no training (open vocabulary), changed any time | Offline; Node addon for macOS and Windows, x64 and arm64; a 3.3M-parameter model, about 16 MB; a Chinese and English model too | Apache-2.0; 16.8k stars, active | **Use this** |
| openWakeWord | A model trained for each phrase (synthetic speech, Python) | ONNX, Python first; Node would need a port | Code Apache-2.0; its own trained models are non-commercial | No |
| Picovoice Porcupine | Trained in their console, per phrase | Offline, but the key is checked online | Free tier keys were reported to stop working after 30 June 2026; paid otherwise | No |
| The operating system | Neither macOS nor Windows lets an app add a wake word | | | No |
| A full recognizer always on, matching the words | Yes | Transcribes everything all day | Free | No: costs power for nothing |

### Speech to text for the command

| Option | Mac | Windows | Offline | Notes |
|---|---|---|---|---|
| sherpa-onnx: voice activity, then a small recognizer | Yes | Yes | Yes | Same engine as the wake word, one code path. A transducer model takes *hotwords*, so the open tasks' titles can bias it. Models 30 to 200 MB |
| Apple's SpeechAnalyzer (macOS 26) or SFSpeechRecognizer | Yes | No | On device | Likely the best on a Mac, and what the iPhone's Capture sheet uses (`Dictation.swift`). A Swift helper like `contacts` and `ai-watch`. The fallback if sherpa-onnx mishears too often |
| Windows speech (WinRT, System.Speech) | No | Yes | Grammars yes | Free dictation is weaker; a PowerShell helper like `game-watch.ps1` |
| Chromium's Web Speech API in the page | No | No | | Electron has no key for Google's service and fails with `network` |
| Cloud, with the clerk's key | Yes | Yes | No | OpenAI and Gemini take audio, Anthropic's API does not; audio would leave the computer |

### How it fits together

- **The microphone in the page.** `getUserMedia` and an AudioWorklet at 16 kHz in the pet's page, frames to main over IPC. No second native audio module, and macOS asks through `systemPreferences.askForMediaAccess`.
- **The models in a utility process** (Electron's `utilityProcess`), so a slow frame or a crash never stalls the desk's heartbeat. It hears frames, says `wake`, `heard <words>` and `silence`.
- **Models downloaded on first use**, not in the installer: from our own release assets, checked by sha256, into `voice/` beside the save, as alarms are.
- **macOS permission.** The app needs `NSMicrophoneUsageDescription` and the hardened runtime's `com.apple.security.device.audio-input` (`build/entitlements.mac.plist` has neither today). Asked once, when voice is first turned on, never at launch, under `dialogOpen` and the overlay's yield, as Contacts is.
- **Windows permission.** Settings, Privacy, Microphone, Let desktop apps access your microphone. Settings in Mayorly says when it is off.

### What it costs

- **The microphone light.** macOS shows its orange dot, and Windows its microphone icon, for as long as an app holds the microphone: with the wake phrase on, all day. That is the price of hands-free, and the setting says so.
- **Distance.** Every recognizer hears worse across a room. Test it from the kitchen with the microphone the founder will use, and tune for that.
- **Power.** The keyword model is made to run all the time, but it must be measured on the founder's PC and Mac before it ships (aim: under 2% of one core). A setting can stop listening on battery.
- **Wrong wakes.** A threshold, tuned from `[voice]` log lines (score and time, never audio), as the stream rules are tuned from `[stream]` lines. A wake that hears no command within 5 seconds closes quietly. A friend saying your phrase on voice chat only reaches the microphone without a headset.
- **Privacy.** Audio stays in memory and is dropped once read. Only the words reach the clerk, and only when the grammar could not place them.

## 3. The iPhone: Siri

An app cannot listen in the background on iOS, so the phone goes through Siri, as the ticket says.

- **App Intents in the app target** (Swift, beside the plugins): `SwitchTaskIntent` with a `TaskEntity` parameter, and intents for pause, resume and skip rest. `TaskQuery` (an `EntityStringQuery`) reads the open entries and couch items from the save the app keeps in its Library folder (`mayorly/`), so Siri can match a title without the web layer running.
- **App Shortcuts** give the spoken phrases: "Switch to *task* in Mayorly", "Start *task* in Mayorly", "Pause Mayorly", "Ask Mayorly".
- **What Apple allows** (an Apple engineer on its developer forums): a phrase names the app; a parameter inside a phrase must be an entity Siri already knows, never free text; developers report those phrases matching unreliably. So "Ask Mayorly" is a phrase with no parameter: Siri asks "What should Mayorly do?" and the answer, free text, goes to the command layer above.
- **Siri may hear "Mayorly" as "merely" too**, and its phrases must name the app. Info.plist's `INAlternativeAppNames` gives Siri up to three other names, each with a "sounds like" hint; Apple says it still works for App Shortcuts, and developers report it unreliable. Pick them by trying them on the founder's iPhone ("Mayor", "Merely").
- **A phrase of your own, here too.** Any shortcut you make in the Shortcuts app can run one of Mayorly's intents, and Siri runs it by the name you gave it, with no app name: "Hey Siri, kitchen time" asks what to do and hands the answer to Ask Mayorly; "Hey Siri, back to work" switches to a task you set. The phone's Settings says how and opens Shortcuts.
- **The intent opens the app** and hands the command to the web layer through a plugin event; the desk switches there and lands on the timer, as every start does on the phone (`feel.ts`). Acting without opening the app would need the Swift side to act on the state, or to call the server as the connector does. Later, if wanted.
- **The phone then runs the desk**, as when you pick a task there; the computer holds it where it stands and takes it back at your next key there.
- **Free with it:** the same intents appear in Shortcuts and Spotlight.
- It changes native files, so it goes out with `ship:ios`, not over the air. The microphone and speech descriptions are in Info.plist already.

## 4. Android

There is no Android app (`src/mobile` is an old web preview). Android's way is App Actions (`shortcuts.xml` with built-in intents, "Hey Google, start X on Mayorly"), still in Google's documentation, but since September 2026 Gemini has replaced Google Assistant on Android phones and how Gemini serves App Actions is unclear. Look again when there is an Android app.

## 5. The build, in tickets

1. **MAYOR-80, voice commands: words to an act** (`src/shared/voice.ts`, pure): the tidy, the grammar, the task search with the clerk's pick, the switch log's `voice` cause, the table of tests. Everything else waits on this.
2. **MAYOR-82, computers: a wake phrase of your own, hands-free**: the phrases in Settings (several, turned into word pieces in JS, a Test that sets each one's threshold), the microphone in the page and its input picked in Settings, sherpa-onnx in a utility process (the keyword spotter, voice activity, a recognizer with the tasks' titles as hotwords), models on first use, macOS and Windows permissions, the chimes and the pet's line, the threshold tuned from `[voice]` lines, power and distance measured. Done when the founder says his own phrase and "switch to Baldur's Gate 3" from the kitchen and the desk switches, on both computers.
3. **MAYOR-83, iPhone: "Hey Siri, switch to X in Mayorly"**: the App Intents and App Shortcuts above, the entity query from the save, the hand-off to the web layer, other names for the app (`INAlternativeAppNames`), and Settings' note on naming a shortcut of your own.

MAYOR-81 (talk on a hotkey) was dropped: a hand on the keyboard already has Alt+F and Alt+Q.

## Decisions to confirm

- Voice keeps listening in gaming mode, unlike the other shortcuts.
- Mayorly answers with a chime and the switch sound; should it also say the task's name out loud?

## Sources

- sherpa-onnx: [repository](https://github.com/k2-fsa/sherpa-onnx), [keyword spotting](https://k2-fsa.github.io/sherpa/onnx/kws/index.html), [Node package](https://www.npmjs.com/package/sherpa-onnx-node)
- openWakeWord: [models and licence](https://huggingface.co/davidscripka/openwakeword)
- Picovoice: [pricing](https://picovoice.ai/pricing), [free tier keys after June 2026](https://community.home-assistant.io/t/fyi-picovoice-confirmed-free-tier-accesskeys-will-stop-working-after-june-30-2026/1012744)
- Apple: [app name synonyms](https://developer.apple.com/documentation/sirikit/specifying-synonyms-for-your-app-name), [SpeechAnalyzer, WWDC25](https://developer.apple.com/videos/play/wwdc2025/277/), [App Shortcut phrases with parameters](https://developer.apple.com/forums/thread/759909), [parameter recognition](https://developer.apple.com/forums/thread/782605)
- Electron and Web Speech: [the `network` error](https://groups.google.com/a/chromium.org/g/chromium-dev/c/RBZXqc0Zvmc)
- Android: [App Actions](https://developer.android.com/guide/app-actions/action-schema), [Assistant replaced by Gemini](https://www.androidauthority.com/google-assistant-shutdown-3694622)
