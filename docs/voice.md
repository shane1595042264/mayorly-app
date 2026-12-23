# Voice: just say it

How Mayorly is told what to do out loud. It began as the discovery spike for MAYOR-63 (2026-12-21), revised with the founder the same day; the commands are MAYOR-80, the computers MAYOR-82, the iPhone MAYOR-83. The goal: switch tasks by voice while your hands are busy, cooking, across the room. With a hand on the keyboard, Alt+F and Alt+Q are already quicker, so nothing here is press a key and talk. And nothing waits for a wake word either: you say "switch", and it switches; you say "switch to Baldur's Gate", it shows the choices, and you say "the second one".

The bar is ChatGPT's Skydive, launched on 14 December 2026. Skydive can drive any app; Mayorly does one job, and must do that job better.

## Skydive, and where Mayorly beats it

| | Skydive | Mayorly |
|---|---|---|
| Starting | Control+Space or a click, then the microphone button; it listens until you stop it | Always listening, nothing to press; "go to sleep" and "wake up" |
| Where it runs | In the cloud: your desktop's video and your voice stream to OpenAI | On the computer: audio never leaves it and is never saved |
| Cost | Pro plans only, 5 to 25 hours a week; listening counts even while you are silent; OpenAI calls it compute-intensive, for bursts | Free, all day, no cap |
| Speed | 17 to 26 times faster clicks than ChatGPT's old computer use; about 2 minutes a benchmark task | Acts 0.3 to 0.5 seconds after the last word, since it reads no screen and clicks nothing |
| Your tasks | Reads them off the screen | Knows every task by name, and the recognizer listens for those names |
| Choices | Talks it through; answers on screen | Numbered on screen, and read out loud if you turn that on; "the second one", "two", a name, "never mind" |
| Answers | Text and drawings on screen | The pet and the screen answer at once, big enough to see from the stove; spoken too if you turn it on |
| Speech not meant for it | Nothing described; mute or stop it | Whole commands only, your voice only, "go to sleep" |
| Platforms | macOS 26 or later, Windows 10 or later | macOS and Windows, every Mayorly; Siri on the iPhone |

## 1. The commands

Said on their own, as the whole of what you say:

- **"Switch"** (or *switch back*, *go back to the last task*): back to the last task, as Alt+Q.
- **"Switch to *X*"** (or *swap to*): one clear match switches at once; several open the choices below. A breath in the middle does no harm: "switch", "to the dishes" goes there from where you were, and "switch to the" waits five seconds for the name. *Go to*, *open*, *start* and *play* are said to people too, so they need all the words that tell a title from others, or two of them: "open the door" is not Fix the front door.
- **"Pause"**, **"resume"**, **"skip the rest"**. *Go on*, *continue*, *back to work* and *start again* are said to people too: they resume a clock that is paused, and are nothing while it runs.
- **"Done"** (or *clear it*): clears at once. A setting makes it ask "Clear Baldur's Gate 3?" and wait for "yes"; a switch never asks.
- **"Undo"**: takes back the last thing voice did, for ten minutes: a switch, a rest skipped (it goes on with what was left of it), a task cleared (back on the desk), a clock stopped or started, a line added. What was done by hand since stays: a desk that has gone somewhere else, a line that has been worked on.
- **"What's on?"** (or *how much time is left*): shows the task on the desk and the time left, big, and says it when spoken answers are on.
- **"Add *line*"** (or *remind me to*): the capture box, so the clerk files it, on the calendar when it names a time (MAYOR-60). "Add milk to the shopping list" is Buy milk. What is said over a pan or of a page is no line: "add some salt", "add garlic", "add a button".
- **"Go to sleep"**, **"wake up"**: stop and start acting on what it hears, as Apple's Voice Control does. Asleep, it is still asleep after an update or a restart.

"Can you pause it?" is said to somebody in the room and does nothing; "can you pause the timer" names what is Mayorly's, and pauses.

Anything else is ignored, and never sent to the clerk: with no wake word, everything said in the room is heard, so only something shaped like a command goes on. The clerk is asked only for a name after "switch to" that no task answers to ("the gate game"), and gets those words and the tasks' titles, as text.

### Choosing out loud

"Switch to Baldur's Gate" with three matches: they open in the middle of the screen, big enough to read from the kitchen, numbered, and read out when spoken answers are on: "One, Baldur's Gate three. Two, Baldur's Gate stream." For eight seconds it takes an answer with no command word: "the second one", "two", "yeah, number two", "switch to the last one", "the stream one" (a word only one choice has), "three" for Baldur's Gate 3 where only two are listed, "the eighth" for IEM 12/8, "the legal one" for where it lives, "never mind". Then it closes quietly. Past five matches it shows the first five and asks for more of the name, and takes the name of any that matched; a name that fits a few of them leaves those few. The same window takes the "yes" for a clear, when that setting asks for one.

A name can fit a task and still not be it: "switch to 1:1 with Dana", with only 1:1 with Mike on the list. Where the name has a word that the title has not, and the title one that the name has not, it asks "Did you mean 1:1 with Mike?" and goes there on a "yes". A word more ("book the haircut tomorrow"), or one misheard, asks nothing.

### Hearing only what is meant for it

- **A whole command.** It acts only when the command is all that was said between two pauses, and short. "I'll switch to the dishes later" does not start with a command; "okay, pause the video for a sec" holds more than one. Neither acts.
- **Your voice only.** Settings has you say eight short lines, two of them from across the room; a speaker check then compares every command with your voice, so a stream, a video, the TV or a friend on Discord saying "pause" nearly always does nothing. A voice much like yours may get through: of ten voices compared, one pair passed for each other about half the time, and "careful" tells them apart better. Until it knows you, anybody in the room can give it commands.
- **Sure enough.** Three levels (`sure`): eager, steady, careful. What they weigh is how far the recognizer had to lean toward the command (the strain, below), never a word of what was said to somebody else.
- **Not said to another.** After "Hey Siri", "Alexa", "Hey Google" or "Hey Claude" what is said for the next twelve seconds is that one's, its answer too, unless it begins with Mayorly's name or your wake phrase. So "Hey Siri", a breath, "pause" does not pause the timer here as well.
- **Sleep.** "Go to sleep" before a call or a meeting; the pet shows a microphone with a slash until "wake up".
- **One word to put it right.** Every act shows what it did, and "undo" or Alt+Q takes it back.
- **For a loud room, a wake phrase of your own.** Off by default: with it on, a command counts only after your phrase ("hey tomato, switch"), typed in Settings, since "Mayorly" is hard to say and recognizers hear it as "merely". It is told by its sounds, vowels too, so "hey to mato" is it and "time to" is not, and it has to be written in English letters, since that is what the recognizer writes.

### From words to an act

`src/shared/voice.ts`, pure, takes what was heard and the state and gives back what to do, so every platform shares it (`hear`; `makeVoice` is what a platform hands each utterance):

1. **Tidy.** Drop filler ("um", "please", "can you") and the app's name as recognizers write it ("Mayorly", "merely", "mayor lee"). What clears a task or puts voice to sleep keeps nearly all of its words, since "can you clear this" and "go to sleep now" are said to people. Numbers go every way a title may write them (`spellings`): "Baldur's Gate three" finds Baldur's Gate 3, "IEM twelve eight" and "December eighth" find IEM 12/8, "twenty one" is 21, "one on one" is 1:1.
2. **The grammar** above, which must cover the whole utterance.
3. **The task.** `findTasks` ranks by tiers (starts the title, every word starts a word, holds them, one typo away) and recent use; whole words beat a part of one, and a slip of a letter has to sound alike too ("cooking" is not Booking the hotel). Nothing found, the name is looked for by its initials ("BG three" for Baldur's Gate 3, "grand theft auto six" for GTA VI), then by its sound (`shared/sounds.ts`: "boulders gate three"), then, after "switch to" alone, by the clerk. One match, or one that is the name, is taken; else the choices.
4. **The act.** `switchToAction`, so a swap-back keeps its clock, acted with `voice` and the words as the switch log's why. What the desk would refuse (the couch without a coin) is said instead of done.

`src/shared/voiceboard.ts`, pure, is what each answer looks like: choices and a question as a board in the middle of the screen, words alone as one line there, and an act as a word beside the pet, since the act itself hits the screen. In a game everything but choices and a question is said beside the pet.

## 2. The computers

Three parts, none of which can stall the desk's heartbeat (`src/main/voice/`):

- **The microphone's page** (`src/renderer/src/mic/`, a hidden window of its own; `ears.ts` opens it): `getUserMedia` and an AudioWorklet, 16 kHz, one channel, no speakers opened. Its session may use the microphone and nothing else. The sound goes to the voice process over a port and never through main. It is taken as the microphone gives it: the echo canceller only where what the computer plays is to be taken out, and never Chromium's gain control, which moves the microphone's own volume, the one every other app has too (on the founder's MacBook from 0.35 to 0.39 of full in the first morning). What is lower than any voice is taken out by the tap (`mic-tap.js`), which also knows how loud the room itself is: while nothing is louder it sends a second of sound at once, and the detector does not run on it, or the voice process would be woken 31 times a second all day for nothing.
- **The voice process** (`ear.ts`, a utility process): [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0, offline, `sherpa-onnx-node`) with three models. It decides nothing; it hands over words and measures.
- **The service** in main (`service.ts`; `index.ts` gives it the system): when it listens and why not, whose voice counts, what is shown. It runs in a test as it is, on stand-ins.

### Hearing

0. **Loud enough** (`lift.ts`). What comes in is as loud as whoever spoke was near, and both models mind. The detector finds only half of the voices 30 dB quieter than it is best at, and one 10 dB quieter holds it on for half a second after its last word. So it is given the sound louder, by as much as brings the voice's loudest to -25 dB: down at once when somebody is loud, up again by 15 dB a second, and never by more than leaves the room itself quiet. The recognizer and the voice print get each thing said at one loudness as a whole. What is cut by loudness goes by the sound as it came.
1. **Voice activity** (Silero, 0.6 MB) runs on every 32 ms in which the room is not quiet (`listener.ts`). It misses the "s" of "switch", so a quarter of a second before its start is taken along. A stream that talks on leaves no pause around a command, however quiet it is, so sound is cut by loudness as well: what is 8 dB over the loudest talk of the last six seconds is a piece by itself. That one counts only when it has the shape of a command and is in another voice than that talk, or a word somebody stresses would.
2. **At a pause of 160 ms** the recognizer (NVIDIA's Parakeet TDT, 110 million parameters, int8, offline, 136 MB) turns the whole utterance into words, leaning toward what is likely to be said (`hotwords.ts`: the commands, the open tasks by how lately they were used and, while choosing, the choices; 240 phrases at most, spelled in the model's own pieces). Going on after the pause starts it over.
3. **Shaped like a command,** it is decoded a second time with no leaning. The **strain** is how much better the leaning made it score, by piece: talk bent into a command has a high one. "Switch" by itself is a word it writes without leaning even from across the kitchen, so for that one the most is 0.6 at every level, and whatever was bent further than that counts only when the recognizer is at least 0.2 sure of what came of it. What is no command is never decoded twice. A line to add takes the plain words, since hints bend free text.
4. **How long the quiet must last** goes by what was said (`pauseAfter`): 320 ms for a whole command, 480 after "switch", which may go on "to the dishes", 650 for talk, 900 for a line to add, 1,200 for half a command. So a command acts 0.3 to 0.5 seconds after its last word.
5. Anything longer than nine seconds is talk or a film, and is not turned into words at all.

### Whose voice

The third model (WeSpeaker's ResNet34, 27 MB) turns a command's sound into 256 numbers, much alike for one person whatever they say (`speaker.ts`). What is kept is their mean over the lines you were taught by, sealed beside the save (`voice.bin`), and it learns a little from commands that surely were yours. On recordings of ten voices, near and from across a kitchen, 97% of one's own commands pass and under 10% of another's.

### Two computers in one room

Both hear a command, and one does it (`main/voice/turns.ts`). Each says in the account whether it listens, and each time it hears a command that it did, whatever comes of it (`state.ears`, `core/ears.ts`; only while another computer listens too). The computer that runs the desk goes first and waits for nobody; any other, by id, gives those before it 2.5 seconds to say so, and does it only if none has. What counts is when that word came here against when the last of the words was said here, by one clock, so an answer that came while this computer was still busy with what was said before is one as well. A computer that did not answer is not waited for again until it says something. News of the other comes by itself, but not after ten times in a minute, nor where a network cuts long requests, so past 1.2 seconds the server is asked outright.

- One that knows your voice and heard another says that too (`stranger`): a computer that knows no voice then leaves the command alone, and one that knows yours and heard you well does it.
- While one is being taught a voice (`learning`), what is said is for that one.
- An answer to a question is for the computer that asked it, and each goes to sleep and wakes by itself.
- Cut off from the account, each does what it hears. So it is where word of the first cannot arrive in time: a document of a megabyte, a year of heavy use, over a line that sends less than about 4 Mbit/s.

### What it answers with

The pet hops with a ring under the tomato in the task's colour the moment a command is heard, then the moment itself plays as any switch, pause or clear does (`shared/impact.ts`). Gaming mode plays no impacts, so there the hop and the caption say it. Choices, a yes and what is on the desk stand in the middle of the tomato's screen (`hud/VoiceBoard.tsx`: the overlay on Windows, the effects window on a Mac, never taking a click). Spoken answers, if you turn them on, are the system's own voice in the page, and it hears nothing while it speaks.

### Settings, Voice

Every choice is a setting, each computer's own (`settings.voice`, in `DEVICE_SETTINGS` and `YOUNG_SETTINGS`: a microphone another computer turned on never comes on here), the defaults as eager as it gets:

| Setting | Default |
|---|---|
| Listen | Off until turned on |
| Take commands from my voice only | On once it knows your voice |
| Ask for a yes before it clears a task | Off: "done" clears at once |
| Say its answers out loud | Off: the pet and the screen answer |
| Listen in gaming mode too | On |
| How sure before it acts | Eager |
| Wake phrase | Off; a phrase of your own when on |
| Microphone | Chosen for you: the system's input, but not a Bluetooth headset while there is another |
| Do not hear what this computer plays | On on Windows; on a Mac off, since macOS asks for it |
| Keep the screen on while it listens, for an hour after you were last here | On |
| Stop while this computer runs on its battery | Off |
| Stop while you are in a call | Off |

A key (Hotkeys, Voice asleep and awake) and the tray put it to sleep and wake it. An open Bluetooth headset plays as a phone call does, which is why it is passed over (`mic/pick.ts`).

It rests while the screen is locked, and starts again by itself. Before macOS 14.2 a Mac does not say whose the microphone is, so there it cannot stop for a call, and the eye break, which must never land on one, only says it is time while voice listens. What it heard in the last minutes is shown on that page only, only while you look at it, to see what it makes of your words.

### Models and engine

The three models, 163 MB, come down the first time voice is turned on, from a release of our own (`voice-models-1`, made by `.github/workflows/voice-models.yml` from their makers' files, with their licences), each checked by its sha256, into `voice/` beside the save (`models.ts`), and only where the disk has room for them and 100 MB more, or Mayorly's own save would be what does not fit. When they do not load, they are checked again and what is damaged is fetched again. Turned off, Settings offers to remove them. The engine, 35 MB, is in the app (`electron-builder.yml`, `voice-engine/`), one for each system and processor; `scripts/voice-engine.mjs` fetches the other Mac's by the lock file's checksum for a build of both.

### Permissions

macOS asks for the microphone once, the moment voice is turned on, never at launch (`NSMicrophoneUsageDescription`, `com.apple.security.device.audio-input`). It is asked with `askForMediaAccess` before the page opens anything: while macOS's question is up, an app that is opening an input holds every sound on the Mac. Windows asks nobody; Settings says when desktop apps may not use the microphone. Voice listens in the installed app only: from `npm run dev` macOS would ask in the name of the terminal.

### What it costs

- **The microphone light** (macOS's orange dot, Windows' microphone icon) is on all day while voice is on. The setting says so.
- **Privacy.** Everything said near the computer is turned into words on the computer and dropped at once unless it is a command. No sound is ever kept or sent. The log has only times and scores, of commands and of what nearly was one or came in another voice, and an hourly count of the rest; the switch log, which is this computer's alone, has the words of the commands that moved the desk. The account has when each computer last heard one, where two listen. Two things can leave the computer, both as text: a line you add, as if you had typed it; a name after "switch to" that no task answers to, with your tasks' titles, to the clerk.
- **Power.** On an M3 MacBook Air in a room where nobody speaks: the voice process 0.9 to 1.0% of one core and 365 MB, the page 0.4% and 140 MB. Turning something said into words takes about 25 ms (53 at most, over 80 recordings), and the voice print of a command 70 (160 at most).

### How well it hears

On 2,744 recordings of synthetic voices, near and as from across a kitchen (made with `say`, room echo and noise added, and all of it 20 dB quieter, as a laptop's own microphone may give it; a real room is the founder's to try):

| How sure | Commands near: right, not heard, wrong | From across the kitchen | Talk that did something, of 1,904 |
|---|---|---|---|
| Eager | 390, 26, 4 | 351, 66, 3 | 26, mostly "go on" and the like while the clock was paused |
| Steady | 371, 45, 4 | 325, 92, 3 | 1 |
| Careful | 353, 65, 2 | 304, 112, 4 | 1 |

Run again on the same recordings with other noise, these move by ten either way. How loud the voice comes in hardly matters since it is made louder for each model (Eager, right of 420):

| The voice is quieter by | 0 dB | 20 dB | 40 dB |
|---|---|---|---|
| Near, across the kitchen | 389, 357 | 390, 351 | 385, 351 |
| The same without that | 395, 350 | 388, 347 | 317, 181 |
| Without it the detector lets go later by | | 0.3 s | 0.5 s and more |

Over somebody who talks on, a stream or a film, a command is heard when you are well louder. Of 84 commands said right in the middle of such talk, by how much quieter it is than you:

| The other voice is quieter by | 20 dB | 15 dB | 10 dB |
|---|---|---|---|
| You near the microphone | 67 heard | 64 | 45 |
| You across the kitchen | 54 | 49 | 34 |

It acts as fast as ever then: half of them within 0.34 seconds of the last word, nine in ten within 0.5.

With the clock running, over four task lists of ten to fifteen everyday titles (a home, a flat being cleaned, an office, a student), 4 of the 1,904 did something at Eager, and none of them moved the desk.

### Checking it

- `npx vitest run src/main/voice src/shared/voice` for the rules, the service and the listener, on stand-ins.
- `npm run web`, `/?demo`: `__mayorly.voice('switch to the dishes')` hears a line, with the board and the pet; `__mayorly.voiceStands({ phase: 'refused' })` shows how Settings looks.
- `scripts/e2e-voice.ps1` on CI's Windows runner (job `voice`): the packaged app with a recording for a microphone, its models from the release, and the desk.
- **Never open a microphone from a script or a test on a Mac.** Chromium's fake device flags still open the real one there, and macOS asks in the name of whatever ran the script. Replace `navigator.mediaDevices.getUserMedia` in the page instead.
- To tune it, read the `[voice]` lines of `mayorly.log`: each command with how long it took, how sure and strained it was and how like your voice, and what was let go with the command it nearly was. The first half hour on the founder's MacBook, on 2026-12-23, had something 0.3 seconds long taken for "switch" at a strain of 1.39 and 0.12 sure, which is where the two rules above come from.

### Engines considered

| Option | Verdict |
|---|---|
| sherpa-onnx with Parakeet TDT 110M, decoded at the pause | **Used.** Right more often than the streaming models of its size, and fast enough that nothing is gained by streaming |
| sherpa-onnx's streaming recognizers | Words while you speak, but more of them wrong; the pause is what decides anyway |
| Apple's SpeechAnalyzer (macOS 26) or SFSpeechRecognizer | Mac only |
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
2. **MAYOR-82, the computers: just say it** (section 2; built 2026-12-23). Done when, from the kitchen, "switch to Baldur's Gate 3" switches, "switch" goes back, "the second one" picks, and a stream saying "pause" does nothing, on both computers, through a day with no wrong acts.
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
