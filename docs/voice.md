# Voice: just say it

The discovery spike for MAYOR-63 (2026-12-21), revised with the founder the same day. The goal: switch tasks by voice while your hands are busy, cooking, across the room. With a hand on the keyboard, Alt+F and Alt+Q are already quicker, so nothing here is press a key and talk. And nothing waits for a wake word either: you say "switch", and it switches; you say "switch to Baldur's Gate", it shows the choices and reads them, and you say "the second one".

The bar is ChatGPT's Skydive, launched on 14 December 2026. Skydive can drive any app; Mayorly does one job, and must do that job better.

## Skydive, and where Mayorly beats it

| | Skydive | Mayorly |
|---|---|---|
| Starting | Control+Space or a click, then the microphone button; it listens until you stop it | Always listening, nothing to press; "go to sleep" and "wake up" |
| Where it runs | In the cloud: your desktop's video and your voice stream to OpenAI | On the computer: audio never leaves it and is never saved |
| Cost | Pro plans only, 5 to 25 hours a week; listening counts even while you are silent; OpenAI calls it compute-intensive, for bursts | Free, all day, no cap |
| Speed | 17 to 26 times faster clicks than ChatGPT's old computer use; about 2 minutes a benchmark task | Aim: acts within half a second of the end of the command, since it reads no screen and clicks nothing |
| Your tasks | Reads them off the screen | Knows every task by name, and the recognizer listens for those names |
| Choices | Talks it through; answers on screen | Numbered on screen and read out loud; "the second one", "two", a name, "never mind" |
| Answers | Text and drawings on screen | The pet and the screen answer at once, big enough to see from the stove; spoken too if you turn it on |
| Speech not meant for it | Nothing described; mute or stop it | Whole commands only, your voice only, "go to sleep" |
| Platforms | macOS 26 or later, Windows 10 or later | macOS and Windows, every Mayorly; Siri on the iPhone |

## 1. The commands

Said on their own, as the whole of what you say:

- **"Switch"**: back to the last task, as Alt+Q.
- **"Switch to *X*"** (or *start*, *play*, *go to*): one clear match switches at once; several open the choices below.
- **"Pause"**, **"resume"** (or *go on*), **"skip the rest"**.
- **"Done"** (or *clear it*): clears at once. A setting makes it ask "Clear Baldur's Gate 3?" and wait for "yes"; a switch never asks.
- **"Undo"**: takes back the last thing voice did.
- **"What's on?"**: shows the task on the desk and the time left, big, and says it when spoken answers are on.
- **"Add *line*"** (or *remind me to*): the capture box, so the clerk files it, on the calendar when it names a time (MAYOR-60).
- **"Go to sleep"**, **"wake up"**: stop and start acting on what it hears, as Apple's Voice Control does.

Anything else is ignored, and never sent to the clerk: with no wake word, everything said in the room is heard, so only something shaped like a command goes on. The clerk is asked only to pick among the matches for a task name it could not settle ("BG three").

### Choosing out loud

"Switch to Baldur's Gate" with three matches: the switcher opens in the middle of the screen, big enough to read from the kitchen, its rows numbered, and, when spoken answers are on, Mayorly reads them: "One, Baldur's Gate 3. Two, Baldur's Gate stream. Three, Baldur's Gate notes." For eight seconds it takes an answer with no command word: "the second one", "two", "number two", "the stream one" (a word only one choice has), "never mind". Then it closes quietly. Past five matches it asks for more of the name. The same window takes the "yes" for a clear, when that setting asks for one.

### Hearing only what is meant for it

- **A whole command.** It acts only when the command is all that was said between two pauses, and short. "I'll switch to the dishes later" does not start with a command; "okay, pause the video for a sec" holds more than one. Neither acts.
- **Your voice only.** Setting it up, you say a few commands once; a speaker check (a voice print, about 30 MB, on the computer) then compares every command with your voice, so a stream, a video, the TV or a friend on Discord saying "pause" does nothing. More voices can be added.
- **Sure enough.** The recognizer's confidence and the speaker score both clear thresholds tuned from `[voice]` log lines (scores and times, never audio, never words that were not a command).
- **Sleep.** "Go to sleep" before a call or a meeting; the pet shows a sleeping microphone until "wake up".
- **One word to put it right.** Every act shows what it did, and "undo" or Alt+Q takes it back.
- **For a loud room, a wake phrase of your own.** Off by default: with it on, a command counts only after your phrase ("hey tomato, switch"), typed in Settings, since "Mayorly" is hard to say and recognizers hear it as "merely".

### From words to an act

A new `src/shared/voice.ts`, pure, takes what was heard and the state and gives back what to do, so every platform shares it:

1. **Tidy.** Drop filler ("um", "please", "can you") and the app's name as recognizers write it ("Mayorly", "merely", "mayor lee"). Numbers both ways: "Baldur's Gate three" finds "Baldur's Gate 3".
2. **The grammar** above, which must cover the whole utterance.
3. **The task.** `findTasks` ranks by tiers (starts the title, every word starts a word, holds them, one typo away) and recent use. The first is taken when it is alone or a tier ahead of the second; else the clerk picks among the top five; else the choices.
4. **The act.** `switchToAction`, so a swap-back keeps its clock, acted with `voice` and the words as the switch log's why.

Tests: a table of spoken lines and the act each makes, the ones that must do nothing included, grown from what the recognizer really writes.

## 2. The computers

- **The microphone in the page.** `getUserMedia` and an AudioWorklet at 16 kHz in the pet's page, frames to main over IPC; macOS asks through `systemPreferences.askForMediaAccess`. Settings picks the input: a laptop's or webcam's microphone hears the kitchen, AirPods or a headset you wear work anywhere in range.
- **[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) in a utility process** (Apache-2.0, offline, one Node addon for macOS and Windows, x64 and arm64), so a slow frame never stalls the desk's heartbeat:
  1. voice activity (Silero, about 2 MB) runs all the time and marks where each utterance starts and ends;
  2. only while someone speaks, a streaming recognizer turns it into words, its *hotwords* the commands, your open tasks' titles and, while choosing, the choices;
  3. at the pause, the words go to `voice.ts`; a command's audio goes to the speaker check; then main acts.
- **It answers with motion, at once.** The moment a command is heard the pet reacts (a hop and a ring under the tomato in the task's colour, whole pixels, the founder's sprite untouched), so you know it heard before anything happens; then the moment itself plays as any switch, pause or clear does (`shared/impact.ts`: the wave, the words in the middle of the screen, the switch sound). Gaming mode plays no impacts, so there the pet's hop and its caption say it. "Go to sleep" shows a microphone with a slash on the pet (Phosphor) until "wake up".
- **Spoken answers, if you turn them on,** through the system's own voice (`speechSynthesis` in the page, on the computer on both; Electron lacks only recognition, not speech): "Baldur's Gate 3." "Paused, 12 minutes left."
- **Settings, Voice**, every choice a setting (device settings, like the rest of the rules), the defaults as eager as it gets:

  | Setting | Default |
  |---|---|
  | Listen | Off until turned on |
  | Ask "yes?" before clearing | Off: "done" clears at once |
  | Say answers out loud | Off: the pet and the screen answer |
  | Listen in gaming mode | On |
  | How sure before it acts | The most eager level that passed testing |
  | Only my voice | On once set up: it is what lets the eagerest level be safe with a stream playing |
  | Wake phrase | Off; a phrase of your own when on |
  | Microphone | The system's default input |
  | Stop on battery | Off |
- **Models downloaded on first use**, about 100 MB in all, from our own release assets, checked by sha256, into `voice/` beside the save.
- **Permissions.** macOS needs `NSMicrophoneUsageDescription` and the hardened runtime's `com.apple.security.device.audio-input` (`build/entitlements.mac.plist` has neither today), asked when voice is turned on, never at launch, as Contacts is. Windows: Settings, Privacy, Microphone, Let desktop apps access your microphone; Mayorly's Settings says when it is off.

### What it costs

- **The microphone light** (macOS's orange dot, Windows' microphone icon) is on all day while voice is on. The setting says so.
- **Privacy.** Everything said near the computer is turned into words on the computer and dropped at once unless it is a command. Nothing is written down and nothing is sent; Skydive streams it all to OpenAI.
- **Power.** Voice activity is tiny; the recognizer runs only while someone talks. Measure on the founder's PC and Mac before it ships: under 2% of one core in a quiet room.
- **Distance.** Test from the kitchen with the microphone the founder will use, and tune there.

### Engines considered

| Option | Verdict |
|---|---|
| sherpa-onnx: voice activity, a recognizer with hotwords, a speaker check, a keyword spotter for the wake phrase, all one library | **Use this** |
| Apple's SpeechAnalyzer (macOS 26) or SFSpeechRecognizer | Mac only; the fallback on a Mac if sherpa-onnx mishears too often |
| Windows speech (WinRT, System.Speech) | Windows only; free speech is weaker |
| Chromium's Web Speech API in the page | Does not work in Electron (no key for Google's service, a `network` error) |
| Cloud transcription | Audio would leave the computer, and all day; Skydive's way |
| openWakeWord, Picovoice Porcupine | Wake words only; needs training per phrase (non-commercial models), or keys reported dead since June 2026 |

## 3. The iPhone

iOS lets no app listen in the background, so away from the screen the phone goes through Siri, Apple's own wake word: "Siri, switch to Baldur's Gate 3 in Mayorly".

- **App Intents in the app target** (Swift, beside the plugins): switch, pause, resume, skip rest. A `TaskEntity` query reads the open entries and couch items from the save in the app's Library folder (`mayorly/`), so Siri knows them without the web layer running.
- **App Shortcuts phrases:** "Switch to *task* in Mayorly", "Start *task* in Mayorly", "Pause Mayorly", "Ask Mayorly". Apple wants the app's name in each phrase and allows only entities it knows inside one, never free text, and developers report those matching unreliably; so "Ask Mayorly" has no parameter: Siri asks what to do and the answer goes to `voice.ts`.
- **"Merely".** Info.plist's `INAlternativeAppNames` gives Siri up to three other names for the app, with "sounds like" hints, picked by trying them on the founder's iPhone. And any shortcut named anything in the Shortcuts app ("Siri, kitchen time") can run Ask Mayorly with no app name at all; the phone's Settings says how.
- **The intent opens the app** and hands the command over through a plugin event; the desk switches and the phone runs it, as a pick there does. Native files, so `ship:ios`.
- **Later, if wanted: listening while Mayorly is open**, propped on the counter: the same commands with no wake word, through Apple's on-device recognizer (as the Capture sheet's dictation), the screen kept on.

## 4. Android

There is no Android app (`src/mobile` is an old web preview). Android's way is App Actions (`shortcuts.xml`), still documented, but Gemini replaced Google Assistant on Android phones in September 2026 and how it serves App Actions is unclear. Look again when there is an Android app.

## 5. The build, in tickets

1. **MAYOR-80, the commands** (`src/shared/voice.ts`, pure; built 2026-12-22, held by `voice.test.ts`): the grammar with "switch" alone, choices and their answers, a yes for a clear when the setting asks, undo, what's on, sleep and wake; the whole-utterance rule; no clerk for anything that is not a command; the task search with the clerk's pick; the switch log's `voice`; the table of tests. Everything else waits on this.
2. **MAYOR-82, the computers: just say it**: the microphone and its input in Settings, sherpa-onnx in a utility process (voice activity, the recognizer with hotwords, the speaker check and its setup), the pet's heard animation and the choices big on screen, Settings' Voice area with its defaults, spoken answers as an option, the optional wake phrase, models on first use, permissions, thresholds from `[voice]` lines, power and distance measured. Done when, from the kitchen, "switch to Baldur's Gate 3" switches, "switch" goes back, "the second one" picks, and a stream saying "pause" does nothing, on both computers, through a day with no wrong acts.
3. **MAYOR-83, the iPhone: Siri**: the App Intents and phrases, the entity query from the save, the hand-off to the web layer, other names for the app, the note on shortcuts of your own.

MAYOR-81 (talk on a hotkey) was dropped.

## Decided

The founder, 2026-12-21: every choice is a setting, and the defaults are the most eager: "done" clears without a yes, answers are motion and not speech, and voice listens in gaming mode too.

## Sources

- Skydive: [Meet Skydive](https://openai.com/index/meet-skydive/), [using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-your-mac), [docs](https://learn.chatgpt.com/docs/features/skydive), [TechCrunch](https://techcrunch.com/2026/12/14/openais-skydive-offers-high-speed-voice-controlled-computer-use/), [CNBC](https://www.cnbc.com/2026/12/14/openai-rolls-out-skydive-lets-users-control-computer-by-talking-to-it.html), [Fortune](https://fortune.com/2026/12/16/openai-skydive-voice-computing-earbuds-headphone/)
- Listening with no wake word: [Apple's Voice Control](https://support.apple.com/guide/mac-help/mchl9899c8a5), [Talon](https://talonvoice.com/dl/latest/changelog.html)
- sherpa-onnx: [repository](https://github.com/k2-fsa/sherpa-onnx), [keyword spotting](https://k2-fsa.github.io/sherpa/onnx/kws/index.html), [Node package](https://www.npmjs.com/package/sherpa-onnx-node), [speaker models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models)
- openWakeWord: [models and licence](https://huggingface.co/davidscripka/openwakeword); Picovoice: [free tier keys after June 2026](https://community.home-assistant.io/t/fyi-picovoice-confirmed-free-tier-accesskeys-will-stop-working-after-june-30-2026/1012744)
- Apple: [app name synonyms](https://developer.apple.com/documentation/sirikit/specifying-synonyms-for-your-app-name), [SpeechAnalyzer, WWDC25](https://developer.apple.com/videos/play/wwdc2025/277/), [App Shortcut phrases with parameters](https://developer.apple.com/forums/thread/759909), [parameter recognition](https://developer.apple.com/forums/thread/782605)
- Electron and Web Speech: [the `network` error](https://groups.google.com/a/chromium.org/g/chromium-dev/c/RBZXqc0Zvmc)
- Android: [App Actions](https://developer.android.com/guide/app-actions/action-schema), [Assistant replaced by Gemini](https://www.androidauthority.com/google-assistant-shutdown-3694622)
