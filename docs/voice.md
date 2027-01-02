# Voice: just say it

How Mayorly is told what to do out loud. It began as the discovery spike for MAYOR-63 (2026-12-21), revised with the founder the same day; the commands are MAYOR-80, the computers MAYOR-82, the iPhone MAYOR-83. The goal: switch tasks by voice while your hands are busy, cooking, across the room. With a hand on the keyboard, Alt+F and Alt+Q are already quicker, so nothing here is press a key and talk. And nothing waits for a wake word either: you say "switch", and it switches; you say "switch to Baldur's Gate", it shows the choices, and you say "the second one".

Nobody has to learn that. The words above act at once, on the computer; say it any other way, "swap", "take me back to the other thing", "learning Shanbay", "oh go to that", and an AI works out what you mean, in about a second.

The bar is ChatGPT's Skydive, launched on 14 December 2026. Skydive can drive any app; Mayorly does one job, and must do that job better.

## Skydive, and where Mayorly beats it

| | Skydive | Mayorly |
|---|---|---|
| Starting | Control+Space or a click, then the microphone button; it listens until you stop it | Always listening, nothing to press; "go to sleep" and "wake up" |
| Any wording | Yes: its model sees the screen and hears you | Yes: an AI of yours is told your desk and your tasks, and works out which of the things Mayorly can do you mean |
| Where it runs | In the cloud: your desktop's video and your voice stream to OpenAI | On the computer: audio never leaves it and is never saved. Words that may be meant for it, and are none of the commands, go to your AI as text |
| Cost | Pro plans only, 5 to 25 hours a week; listening counts even while you are silent; OpenAI calls it compute-intensive, for bursts | The commands are free, all day, no cap. Any other words go to an AI of one's own: a key, where fifty things read cost about a cent, or a Claude or ChatGPT plan, where they cost nothing more. With Premium Mayorly's own reads them for whoever has neither |
| Speed | 17 to 26 times faster clicks than ChatGPT's old computer use; about 2 minutes a benchmark task | A command acts 0.3 to 0.5 seconds after the last word, other words in about a second, since it reads no screen and clicks nothing |
| Your tasks | Reads them off the screen | Knows every task by name, and the recognizer listens for those names |
| Choices | Talks it through; answers on screen | Numbered on screen, and read out loud unless you turn that off; "the second one", "two", a name, "never mind" |
| Answers | Text and drawings on screen | The pet and the screen answer at once, big enough to see from the stove; spoken too if you turn it on |
| Speech not meant for it | Nothing described; mute or stop it | Your voice only, a filter on the computer, an AI that is told most of what it reads is not for it, "go to sleep" |
| Platforms | macOS 26 or later, Windows 10 or later | macOS and Windows, every Mayorly; Siri on the iPhone |

## 1. What you can say

Anything that means one of the things below. The words in bold and those beside them act at once, on the computer and with no internet, when they are the whole of what you say; any others are for the AI (Any other words, below):

- **"Switch"** (or *switch back*, *go back to the last task*): back to the last task, as Alt+Q.
- **"Switch to *X*"** (or *swap to*): one clear match switches at once; several open the choices below. A breath in the middle does no harm: "switch", "to the dishes" goes there from where you were, and "switch to the" waits five seconds for the name. *Go to*, *open*, *start* and *play* are said to people too, so they need all the words that tell a title from others, or two of them: "open the door" is not Fix the front door.
- **"Pause"**, **"resume"**, **"skip the rest"**. *Go on*, *continue*, *back to work* and *start again* are said to people too: they resume a clock that is paused, and are nothing while it runs.
- **"Done"** (or *clear it*): clears at once. A setting makes it ask "Clear Baldur's Gate 3?" and wait for "yes"; a switch never asks.
- **"Undo"**: takes back the last thing voice did, for ten minutes: a switch, a rest skipped (it goes on with what was left of it), a task cleared (back on the desk), a clock stopped or started, a line added. What was done by hand since stays: a desk that has gone somewhere else, a line that has been worked on.
- **"What's on?"** (or *how much time is left*): shows the task on the desk and the time left, big, and says it out loud when answers are said too.
- **"Add *line*"** (or *remind me to*): the capture box, so the clerk files it, on the calendar when it names a time (MAYOR-60). "Add milk to the shopping list" is Buy milk. What is said over a pan or of a page is no line: "add some salt", "add garlic", "add a button".
- **"Increase my pet size"** (or *make my pet bigger*, *smaller*, *shrink my pet*; *the tomato* will do): 10% at a time, from 70 to 160%, on the computer that does it. For 15 seconds after, "bigger", "again" and "too big" go on from there (MAYOR-93).
- **"Go to sleep"**, **"wake up"**: stop and start acting on what it hears, as Apple's Voice Control does. Asleep, it is still asleep after an update or a restart. Both are seen and heard (below, Falling asleep and waking).

"Can you pause it?" is said to somebody in the room and is no command; "can you pause the timer" names what is Mayorly's, and pauses.

### Any other words

"I'm gonna do the dishes now", "swap the task", "okay enough, coffee", "how long have I got", "that one's finished, back to the report": nobody should have to learn a command. The founder, 2026-12-23: "I can say whatever ... it should be actual AI processing it ... there are a million variations, right? I needed to be able to handle those." Of 573 free ways of asking for the things above, the grammar knows 11.

What is no command goes three steps on (`hear` answers `ask` with a `Room`: the words, the desk, what voice did or answered just before, any question that is open, and the open tasks, numbered):

1. **A filter on the computer** (`shared/gate.ts`): could this be meant for Mayorly at all? It is a table of words and pairs of words with a weight for each of 15 kinds of request and for talk (`gate-model.json`, 521 KB, a fraction of a millisecond a line), learned from 18,525 lines written for it, and it knows where a task's name stands in a line, by its sound too, since a recognizer writes a name it never met as words it knows ("sham bay"). It is no judge: a line that is 1% likely to be meant goes through (one that is nothing but perhaps a longer request, 3%), and an AI finds what of it is talk. While people talk, or a film is on (four things said in half a minute that were talk), it takes 12%. While a question is open, that is while it is asked out loud and for eight seconds after (fifteen for one that is answered in words of your own, "What time on Friday?", longer where there is much to read, and up to twenty more while an AI reads what was said to it: about a minute at the very most, asked again included), an answer may be anything ("oh go to that", "the one I play myself"), so all that is said goes on without it; so does what is said in the 15 seconds after voice did something ("no no, I said chess") or answered a question of yours ("and tomorrow?"), but for the 12% while people talk.
2. **An AI reads it** (`shared/meaning.ts`; `AiClerk.understand`): by a key of your own, that of the provider picked under Prefer, else the one that has answered soonest lately, without one by your Claude or ChatGPT plan, and with neither by Mayorly's own AI, where the account has Premium; the next one as well after 1.5 seconds, or at once when one refuses or is busy, and with a single key another of its models. Five seconds in all, since an act later than that comes as a surprise. A key at its limit is left alone by voice for a minute, for longer each time it is met again, and the clerk goes on filing with it. It is told what Mayorly is, that a microphone hears the whole room and most of it is not for it, the desk, the tasks and the question, and gets both readings of the sound, the plain one and the one that leans toward your tasks' names. It answers in a line for each thing to do: `go 7`, `done`, `add buy milk`, `none`; a question mark where it is in doubt.
3. **The act** (`meant`), by the same functions, checks and undo as the commands. In doubt it asks ("Pause?"): the AI's own, or where the filter found the line hardly likely to be meant at all (under 5%, at steady under 15%), at careful always; what is not on the list is asked about before it is made ("Not on your list. Start "Bake bread"?"); and what it says about a question is an answer to it ("the one for work", "yeah that one").

It begins before you are sure to be done: 160 ms after a word, when the filter finds the words likely, the AI is asked, and its answer counts if you say no more. The tomato bobs, with a ring that breathes, while it thinks.

What goes to the AI is text: the words, the titles of your open tasks and couch items and the ledgers they are in (of more than 120 those used last, those the words may mean, the couch and the newest), the names of your chores and of your own events from today on for a week, each with its day, the date and time, what is on the desk and how long it has left, any question on the screen and its choices, and what voice did or answered just before, with your words for it. Never the sound. And never:

- what the filter finds to be talk, which is most of it;
- what another voice than yours says, once it knows yours, unless "Take commands from my voice only" is off;
- what is said while this computer is in a call (the commands still work), unless you turn on "Also while I am in a call". It looks just before it sends anything (`ask` in `busywatch.ts`, 30 ms), and where a computer cannot tell, as a Mac before macOS 14.2, nothing is sent and Settings says so;
- what is said to another assistant, or while voice sleeps;
- more than 150 lines an hour, or 400 a day, of what most likely is talk, as from a TV that is on all evening.

Each computer goes by what it knows itself. Of two in one room, the one that is not in the call, or was never taught your voice, may send or do what the other would not: teach it on each of them.

With no AI to ask (no plan, no key, no Premium), or with "Let my AI work out what I mean" off, only the commands work.

### Ask AI, and words of your own

(MAYOR-89; `shared/triggers.ts`; Settings, Voice, Words of your own.) What reaches outside Mayorly is said with words that are yours, twenty phrases at most (`settings.voice.triggers`, each computer's own). One is there from the start: "ask AI". Each does one of three things:

- **Asks an AI.** "Ask AI, how far is the sun from Earth?", "hey, ask AI what's a good name for a cat". Which one is asked: Whose turn it is, below. Claude, ChatGPT and Gemini answer in a window of Mayorly's, over everything, as it is written. Said alone, it asks "What do you want to ask?", and the next thing you say is the question.
- **Presses a shortcut**, in whatever app has it: "mute me" for Teams, "play it" for Spotify.
- **Presses a shortcut and types the rest where that led**, with Enter if you want it: "hey Claude, how far is the sun" with Option+Space puts the question into Claude's own box and sends it.

**What goes out** is the question alone, both ways it was heard where those differ, with what you asked and were answered before in that window (six turns), the day, the time and the time zone. Nothing of your tasks. And, where you have turned that on, a picture of your screen. It may look things up on the web unless you turn that off. Words that only might have been "ask AI" go nowhere. It works in a call and in gaming mode, as the commands do, since nobody says it by accident; not while voice sleeps or rests, and in your voice only once it knows yours.

**Whose turn it is** (MAYOR-125, 130; `shared/ai/round.ts`, pure; `main/ais.ts`). "Ask AI" goes to the first of your AIs that can, in your own order (`settings.voice.askers`): Gemini, ChatGPT, Claude, Skydive, and any other app you add with a name and its shortcut, unless you put them in another one on the AI tab. Or they take turns (`askBy: 'turns'`), since every plan is paid by the month and starts over unused. Nobody works out which would answer best. By turns, each question gives every AI what it has to use up, what is left of its plan for the time there is until the reset (1 is as much as the clock leaves, 4 at the most, a quarter at the least), and takes all of that from the one that is asked: whoever has the most waiting is next. So they are mixed, and one with a lot left the day before its reset is asked up to four times as often. ChatGPT and Skydive draw on one week and share its turns. Passed over: one that is off, signed out or not on this computer. One at its limit comes last. One that is asked and does not take it, since nothing came up, is followed by the next. Three exceptions: within ten minutes of an answer in that window, the next question goes on there; with Skydive on, which hears you anyway, it is Skydive's; and a model you picked by its name is always the one. "Ask Skydive", "ask Claude", "ask ChatGPT" and "ask Gemini" ask that one, taking turns or not.

**How it gets there.** Claude, ChatGPT and Gemini: the maker's own program, below. Skydive: its shortcut (Option+Space, unless you changed it there), and the question typed into its box; on already, it is typed in as it is, since the shortcut would end it. Gemini where Google's program is not there or not signed in: its app at a new chat, typed there. One that is up with no box to type in says so: "Say it to Skydive". What is typed into another app is the question alone, and Mayorly sees no answer there.

**Who answers in the window** (MAYOR-101; `shared/ai/plans.ts`, `main/plans.ts`). A plan you pay for already, with no key: Claude through Claude Code, ChatGPT through the Codex that its app brings along, and Gemini through Antigravity CLI, `agy`, which took the place of Gemini CLI for Google's plans in June 2026 (spoken to as `agy acp`, the Agent Client Protocol), each the maker's own program on this computer, signed in by you with its own sign-in. The AI tab has a button for each that is not there yet: Install runs the maker's own line in a terminal you see, or opens its page, and Sign in starts the program's own sign-in in your browser. Mayorly starts it, hands it the question and reads what comes back; it never sees the sign-in. Such a program could do more than answer, so for this it has no tool but the web search (Google's asks before it does anything, and is refused all but that), none of your own setup (no hooks, memory, servers or project), and an empty folder to stand in. The choice is beside the line you write in and in Settings: Automatic takes whoever's turn it is, the better model or the quickest, and one of your AI keys (`shared/ai/answer.ts`), or with Premium Mayorly's own AI, only where none of them can be asked, so nothing is paid by use without your knowing; a plan at its limit says so. Or one model by its name, of a plan or a key, and then nobody else is asked. A first answer took 2.4 to 4.3 seconds on ChatGPT's plan, one from the web about five with the small model. The clerk goes by your Claude or ChatGPT plan as well, before any key, and by Gemini's only with a key. What is said in your own words goes to a key first, as above.

**The screen** goes along only once you turn it on (the small screen beside the line you write in, or in Settings: the one in use, where the app in front has its window, or the main one). It is taken as you ask, without Mayorly's own windows on a Mac, no side longer than 1,920 pixels, and is written down nowhere here (`main/shot.ts`, `shot.swift`). macOS asks for it once, under Screen & System Audio Recording. Without it the question goes out alone, and the window says so.

**The window** (`main/answer.ts`, `hud/Answer.tsx`; MAYOR-146) is as big as what is in it. Option+O (Alt+O on a PC; `hotkeys.ask`) opens it by hand: one line to write in, with the cursor there and a picture of the screen as it was at that press, and the next thing you say is the question too. It grows line by line as you write, then with the answer, up to two thirds of the screen, after which you scroll. Left with nothing written and nothing asked, it goes by itself. Its letters are of a size to read at the desk; asked out loud, when it comes up with the question and never takes the keyboard, they are big enough for a few steps away. Drag it and it stays there; made taller by hand, that is how far it grows. With `askPlace: 'panel'` (its own button, or Settings) it stands down the side of the screen that the tomato is not on, as tall as that, as a browser's own does. "Ask AI" again within ten minutes, or a line typed into it, goes on from there. "Quit", "close it", "read it out loud" and "copy it" are said while it is up; by itself an answer is read out only with "Narrate its answers too" on, and only when you said the question. Nothing of it is kept once it is closed.

**Heard right.** A recognizer writes "ask AI" as "ask A I", "ask eye" or "asked a". So a line that may have begun with your words is listened to once more with only those expected (`ear.ts`), and it counts where that did not have to be bent far and what follows is what one asks an AI: "ask Kai what he wants for dinner" is not. On made-up recordings "ask AI" was heard 81 times of 107 near the microphone and 43 of 107 from across a kitchen, and one of 650 other sentences was taken for it. After your words it waits longer for you to be done, a second of quiet in place of half of one.

**Where the words are typed** (`shared/pressing.ts`, pure, the same for both systems; `press.swift`, `press.ps1` are the hands and the eyes). It knows what has the keyboard before the press, and types only into what the shortcut brought up: a text field that was not there before, or a new window that says nothing of what is in it. A shortcut that closed the box, since that was open from the last question, is pressed once more. A box that comes up and leaves the keyboard where it was, as Aside's popup does so as to interrupt nobody (MAYOR-103), is clicked into: a new window that has not taken the keyboard after 0.3 seconds is asked what is in it, its text box gets a click, and the pointer goes back to where it was. One that is still open from the last question needs no press, and the words go on there. "Quit" within ten minutes closes it with Esc. Never a password box, nothing after two seconds without a box, four where something came up, and it looks again every 16 letters: when something else comes up, it stops and presses no Enter. CI's Windows runner tries all of that with real windows. A Mac needs Accessibility for it, which Settings asks for there and never before.

**The same shortcut, pressed by hand** (MAYOR-105, a Mac only). Aside has no setting that puts the cursor into its popup as it opens, so Mayorly does: it hears the shortcut beside Aside (macOS gives a press to every program that asked for it), waits for what comes up, and clicks into its box where the cursor is not there already, as above, with nothing pressed or typed. One that has the keyboard by itself is left alone, and so is everything once you have gone on to something else. It works for the shortcut of any of your words that type, whether voice listens or not, but not in gaming mode, and "When I press it myself, put the cursor in the box" beside the words turns it off. Windows gives a shortcut to one program alone, so there it stays Aside's.

**It is a prompt** (MAYOR-104). A question sent into an AI's own box this way counts as one you typed there (`aiOf` in `shared/aiswitch.ts`): with that rule on, the desk goes to your recent task.

### The rest of Mayorly

"The report is more like 45 minutes", "move the dentist to Friday at three", "put the eggs on the shopping checklist", "a new list for the garden, and anything with plants goes there", "make my blocks 45 minutes", "what's left today", "tell the people who make you that the tomato is too small": all that the connector does for Claude and ChatGPT (`docs/connector.md`) is there for the asking, several things in one breath too (MAYOR-85).

1. **The first reading**, the one above, only says that it is such a request: `more`. When something quick was said along with it ("pause it, and the lease is due tomorrow"), that is done at once. A line to add with more to it than a line keeps, a day ("add the dishes tomorrow", "remind me on Sunday to call my mom"), a time limit, a note, or a place ("add sweep the porch to my chores"), needs no first reading: by the book it surely is a request. Where no AI answers, or there is a call, the line is added as you said it, and so it is when nobody answers what the AI asks about it.
2. **A second reading** (`shared/more.ts`) is given all there is in Mayorly, a short line for each thing with a number (`e3`, `v1`), and answers with changes out of a fixed list of 29 kinds, an answer in a sentence, or a question back. It takes two to four seconds. The tomato bobs meanwhile, after 0.7 seconds with "Working on it", or on the board of the question you are answering, whose time waits; commands are done all the same, and "never mind", "cancel that", "forget it", "undo" or "stop" ends it, or anything an AI takes for that, "scrap that", "no wait": it is of what is being worked on, and takes back nothing older. A plain "no" does not: that is said to anybody.
3. **The changes** are tried on a copy first and then made by the same functions as the connector's (`shared/edits.ts`), with the same checks. A number that stands for nothing, a time that does not exist or a value out of its range is refused. What can be done is done, and what cannot is named, with the reason. The board shows every change, a line each. Asked about one part ("What time on Friday?"), it has done the others by then and says so; said twice, an answer is carried out once, and of two different ones the later counts. Something else you ask for in your own words meanwhile is done beside the question, which waits: the AI says whether what you said answers it. A command by the book ("pause", "switch to the dishes") ends the question; a line to add that it was about is on the list then as you said it. So does another request with a question of its own, since one question is up at a time. Where no answer could be made out it asks once more, and then no more, so a room that talks on keeps no question up.

"Undo" takes back all of one request, for ten minutes, thing by thing: the title, the notes and the time of an event each go back to what they were, and what somebody has changed by hand since stays as it is and is named ("Back, but for the notes of Fix the sink (changed since)"). What came of an answer to its question goes back first, and with the next "undo" what it had done before that. Some things nothing brings back, and it says which: a ledger that was deleted or folded into another, an outside calendar that was taken off, what was dropped from the trash, a setting of a computer changed from the phone, a message that was sent. So most of it is simply done, and only this is asked about first:

- what cannot be taken back: emptying the trash, or dropping something from it;
- a whole list deleted or folded into another, or an outside calendar taken off;
- more than three things deleted, or tasks finished, at once;
- a task that is done, where Settings has it ask for a yes before it clears one;
- a changed shortcut, since one heard wrong takes another away, voice turned off by voice, and a new wake phrase, since nothing said without it counts from then on;
- a message to the people who make Mayorly: it is read back word for word and goes on a yes, as a ticket like one from the Feedback card;
- everything, when it may not have been meant for Mayorly at all, or at Careful.

An answer in words to what may not have been meant for it is kept to itself, unless Mayorly did or said something in the 15 seconds before: "is that enough for two?" goes on with that, and is answered.

What is missing it asks for ("What time on Friday?"), and any words answer; of several things that fit, it shows which. What it cannot do by voice it says: AI keys, a new outside calendar, birthdays from Contacts, which microphone it uses and teaching it a voice are in Settings. Where Settings, Instructions says never for settings or recipes, voice changes none either, but for how it behaves itself ("stop asking out loud") and the tomato's size.

One listens to such a request longer than to a command: up to 30 seconds, and nine tenths of a second of silence end it instead of half a second.

What goes to the AI for it, besides what goes for any reading: the lists and what they are for; the open tasks with their length, due day and how long they were worked on this week; the couch items and the time spent on them; the notes, checklists and switch rules of the one on the desk and of those that were named; the sessions the plan has for the next days, your hours and the days marked off or on; what was finished lately and what is in the trash; the events you have in Mayorly from yesterday on, with the note of one the words may be about, and those of outside calendars for two weeks, with the names of those calendars; the chores, the coins, the market and the last things bought; supersets, daily tasks and filing rules; the hours of focus and of couch of the last seven days; and the settings. Never an AI key, nor the address of an outside calendar.

### Choosing out loud

"Switch to Baldur's Gate" with three matches: they open in the middle of the screen, big enough to read from the kitchen, numbered, and are read out (Narration, below). For eight seconds, and all the while they are read out, it takes an answer with no command word: "the second one", "two", "yeah, number two", "switch to the last one", "the stream one" (a word only one choice has), "three" for Baldur's Gate 3 where only two are listed, "the eighth" for IEM 12/8, "the legal one" for where it lives, "never mind". Then it closes quietly. Past five matches it shows the first five and asks for more of the name, and takes the name of any that matched; a name that fits a few of them leaves those few. A name said as letters is matched as letters: the recognizer writes IEM as "IM", "I'm" or "I am", and all of them find it. The same window takes the "yes" for a clear, when that setting asks for one.

A name can fit a task and still not be it: "switch to 1:1 with Dana", with only 1:1 with Mike on the list. Where the name has a word that the title has not, and the title one that the name has not, it asks "Did you mean 1:1 with Mike?" and goes there on a "yes". A word more ("book the haircut tomorrow"), or one misheard, asks nothing.

### Narration: asked out loud

What voice asks it says as well as shows (MAYOR-88), in the computer's own voice: "Which one? One, Baldur's Gate 3. Two, Baldur's Gate stream.", "Did you mean, clear the dishes?". The choice being said stands out on the screen. On from the start.

- **You need not wait for it.** Begin to speak and it stops at once and listens. What you say is the answer, or anything else you want done: "the second one", "no, the dishes". Was it nothing for Mayorly, it goes on with the choice it was at, twice at most.
- **The eight seconds** for an answer begin when it is done, or when you spoke into it.
- **"Shut up"**, "be quiet", "enough", "stop", "I can read", or an AI's reading of anything like it, while it talks and for a moment after: this once. The question stays on the screen, for its eight seconds. At any other time "shut up" is said to somebody else, and is nothing.
- **"Shut up forever"**, "narration off", "stop asking out loud", "turn off your voice": it never talks again, after a restart neither. It still listens and still shows its questions. In other words an AI reads it, and asks where it has its doubts. "Never talk to me again" is said to people as well, so it counts only while it talks, or just after. "Talk again", "narration on", "undo", the key or the switch in Settings, Voice, brings it back.
- **Option+Shift+V** turns the talking off and on. "Go to sleep" is another thing: that stops the listening.
- **It keeps quiet** in a call on this computer, also in one that begins while it talks (it stops before the next choice), and where the computer cannot tell whether there is one; about what was typed; where an AI made something of words barely heard or hardly meant for it, since nobody may have been speaking to it; and where another computer in the room does the asking.
- Titles are said as they are read, six words of them, more where two begin alike, and with where they live where two sound the same. Of a question about one line, "Did you mean, add buy eggs tomorrow at 5?", all of it. Numbers, times and prices are left as they are written, since a voice knows a unit only behind digits; "12/8" is said as "twelve eight". A link, a path, a picture or a title in another script is left to its number.
- **A question is worded so that it is no command**: another computer that listens in the room would do what "Pause?" says. Hence "Did you mean, pause?".
- **Answers** are not said unless you turn on "Narrate its answers too": the pet and the screen show them.

### Hearing only what is meant for it

- **A whole command.** It acts at once only when the command is all that was said between two pauses, and short. "I'll switch to the dishes later" does not start with a command; "okay, pause the video for a sec" holds more than one. Neither acts by itself, and an AI that reads them finds no request in them.
- **Two judges for other words.** The filter, then the AI, which is told that most of what it hears is talk and has a word for doubt. A doubt about something that would change nothing is let go without a question.
- **Words barely heard.** The AI makes the best of whatever it is given: "foe work, foe work", from across the room, is a game to one, with Footwork drills on the list. So where the recognizer is less than 0.35 sure of the words (0.5 at steady), what the AI found in them is asked about, a task that sounds like most of what was said beside the AI's own ("Which one?"). Not a task the words name or sound like: "bowl ders gate", barely heard too, goes to Baldur's Gate. Of 392 requests, five near and fifteen from across a kitchen were heard so badly; three that were done right at once are a question now, and two of the twelve that were done wrong. And they are read at all only where the filter finds them 0.25 likely to be meant for Mayorly, 0.5 where they took longer than four seconds. That is from the evening of December 23: with nobody at the computer for half an hour, talk in another room had put five questions on the screen in ten minutes. How likely, by the plain hearing alone where the one that leans toward commands had to be bent by more than 1 for it, since any murmur looks like a request then. Of 420 recorded requests the rule lets five go, all past recognizing ("Lone in Shanghai" for "learning shanbay"), and of 155 recordings of faint talk it reads 69. It does not hold for an answer to an open question, nor for the fifteen seconds after voice did or answered something.
- **Your voice only.** Settings has you say eight short lines, two of them from across the room; a speaker check then compares every command with your voice, so a stream, a video, the TV or a friend on Discord saying "pause" nearly always does nothing. A voice much like yours may get through: of ten voices compared, one pair passed for each other about half the time, and "careful" tells them apart better. Until it knows you, anybody in the room can give it commands.
- **Sure enough.** Three levels (`sure`): eager, steady, careful. What they weigh is how far the recognizer had to lean toward the command (the strain, below), never a word of what was said to somebody else.
- **Not said to another.** After "Hey Siri", "Alexa", "Hey Google" or "Hey Claude" what is said for the next twelve seconds is that one's, its answer too, unless it begins with Mayorly's name or your wake phrase. So "Hey Siri", a breath, "pause" does not pause the timer here as well.
- **Sleep.** "Go to sleep" before a call or a meeting; the pet shows a microphone with a slash until "wake up".
- **One word to put it right.** Every act shows what it did, and "undo" or Alt+Q takes it back.
- **For a loud room, a wake phrase of your own.** Off by default: with it on, a command counts only after your phrase ("hey tomato, switch"), typed in Settings, since "Mayorly" is hard to say and recognizers hear it as "merely". It is told by its sounds, vowels too, so "hey to mato" is it and "time to" is not, and it has to be written in English letters, since that is what the recognizer writes.

### From words to an act

`src/shared/voice.ts`, pure, takes what was heard and the state and gives back what to do, so every platform shares it (`hear`; `makeVoice` is what a platform hands each utterance):

1. **Tidy.** Drop filler ("um", "please", "can you") and the app's name as recognizers write it ("Mayorly", "merely", "mayor lee"). What clears a task or puts voice to sleep keeps nearly all of its words, since "can you clear this" and "go to sleep now" are said to people. Numbers go every way a title may write them (`spellings`): "Baldur's Gate three" finds Baldur's Gate 3, "IEM twelve eight" and "December eighth" find IEM 12/8, "twenty one" is 21, "one on one" is 1:1.
2. **The grammar** above, which must cover the whole utterance. What it does not know goes the way of Any other words, above.
3. **The task.** `findTasks` ranks by tiers (starts the title, every word starts a word, holds them, one typo away) and recent use; whole words beat a part of one, and a slip of a letter has to sound alike too ("cooking" is not Booking the hotel). Nothing found, the name is looked for by its initials ("BG three" for Baldur's Gate 3, "grand theft auto six" for GTA VI), then by its sound (`shared/sounds.ts`: "boulders gate three"), then, after "switch to" alone, by the clerk, which is an AI too: not in a call, nor with "Let my AI work out what I mean" off. One match, or one that is the name, is taken; else the choices.
4. **The act.** `switchToAction`, so a swap-back keeps its clock, acted with `voice` and the words as the switch log's why. What the desk would refuse (the couch without a coin) is said instead of done.

`src/shared/voiceboard.ts`, pure, is what each answer looks like: choices and a question as a board in the middle of the screen, words alone as one line there, and an act as a word beside the pet, since the act itself hits the screen. In a game everything but choices and a question is said beside the pet.

## 2. The computers

Three parts, none of which can stall the desk's heartbeat (`src/main/voice/`):

- **The microphone's page** (`src/renderer/src/mic/`, a hidden window of its own; `ears.ts` opens it): `getUserMedia` and an AudioWorklet, 16 kHz, one channel. It opens the speakers only while Mayorly says something. Its session may use the microphone and nothing else. The sound goes to the voice process over a port and never through main. It is taken as the microphone gives it: the echo canceller only where what the computer plays is to be taken out, and never Chromium's gain control, which moves the microphone's own volume, the one every other app has too (on the founder's MacBook from 0.35 to 0.39 of full in the first morning). What is lower than any voice is taken out by the tap (`mic-tap.js`), which also knows how loud the room itself is: while nothing is louder it sends a second of sound at once, and the detector does not run on it, or the voice process would be woken 31 times a second all day for nothing.
- **The voice process** (`ear.ts`, a utility process): [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0, offline, `sherpa-onnx-node`) with three models. It decides nothing; it hands over words and measures.
- **The service** in main (`service.ts`; `index.ts` gives it the system): when it listens and why not, whose voice counts, what is shown. It runs in a test as it is, on stand-ins.

### Hearing

0. **Loud enough** (`lift.ts`). What comes in is as loud as whoever spoke was near, and both models mind. The detector finds only half of the voices 30 dB quieter than it is best at, and one 10 dB quieter holds it on for half a second after its last word. So it is given the sound louder, by as much as brings the voice's loudest to -25 dB: down at once when somebody is loud, up again by 15 dB a second, and never by more than leaves the room itself quiet. The recognizer and the voice print get each thing said at one loudness as a whole. What is cut by loudness goes by the sound as it came.
1. **Voice activity** (Silero, 0.6 MB) runs on every 32 ms in which the room is not quiet (`listener.ts`). It misses the "s" of "switch", so a quarter of a second before its start is taken along. A stream that talks on leaves no pause around a command, however quiet it is, so sound is cut by loudness as well: what is 8 dB over the loudest talk of the last six seconds is a piece by itself. That one counts only when it has the shape of a command, or the filter finds it more likely than not to be meant, and is in another voice than that talk, or a word somebody stresses would. Of one saying that both have cut, the detector's piece counts where no talk ran into it, since loudness leaves off a soft last sound; the louder one waits for it 1.2 seconds at most. And a louder piece under 300 ms that was bent far into a command is let go: it is a word with its end missing.
2. **At a pause of 160 ms** the recognizer (NVIDIA's Parakeet TDT, 110 million parameters, int8, offline, 136 MB) turns the whole utterance into words, leaning toward what is likely to be said (`hotwords.ts`: the commands, the open tasks by how lately they were used and, while choosing, the choices; 240 phrases at most, spelled in the model's own pieces). A word of a title that the model needs three pieces or more to write, one it hardly knows, is a hint by itself, since nobody says a title from its beginning: of 99 such words in freely worded requests 87 are heard right, 67 without that. Going on after the pause starts it over.
3. **Shaped like a command, or let through by the filter,** it is decoded a second time with no leaning. The **strain** is how much better the leaning made it score, by piece: talk bent into a command has a high one. "Switch" by itself is a word it writes without leaning even from across the kitchen, so for that one the most is 0.6 at every level, and whatever was bent further than that counts only when the recognizer is at least 0.2 sure of what came of it. Of a quiet room's ordinary talk that is a third of the pieces, most of them a word or three, and of a room that talks, where the filter takes 12%, 6 to 19 of a hundred. A line to add takes the plain words, since hints bend free text; the AI gets both.
4. **How long the quiet must last** goes by what was said (`pauseAfter`): 320 ms for a whole command, 480 after "switch", which may go on "to the dishes", 650 for talk, 900 for a line to add, 1,200 for half a command. So a command acts 0.3 to 0.5 seconds after its last word.
5. Anything longer than nine seconds is talk or a film, and is not turned into words at all, but where the words until then sound like a longer request, or answer one of its questions: then it is 30 seconds.

### While something plays

A stream talks to the microphone as a person does, and by the words alone nobody can tell which it was. So voice rests while another app plays something into the room (MAYOR-100, `room` in `service.ts`): it is asleep to all but "wake up", from the second look on, and a sound that was over sooner changes nothing.

- **Who plays** is asked of the system once a second (`busywatch.ts`, `soundWatch`), by the reader that also knows of a call: `busy.swift --sound` on a Mac (the processes with an output running, macOS 14.2 and later), `busy-watch.ps1 -Sound` on Windows (the meters of its volume mixer, read ten times a second). Neither hears what is played, and neither needs a permission. A browser, or an app made of one, keeps its output running for a page that is silent or was muted, so there it goes by Chromium's own word that something can be heard, which it gives the system to keep the computer awake, until two seconds after the last sound.
- **Only what the room hears** (`heardInRoom` in `shared/busy.ts`): not what goes into headphones, an output that is muted or turned all the way down, or a sound card that is only software. What is on Bluetooth says nothing of what it is, so its name tells a speaker, and anything else is headphones. Mayorly's own voice and sounds are left out, and so are the system's dings.
- **The first words of it** come before anybody has looked, so at each thing said it is asked anew, and what was said while something played, or ended with it, is let go.
- **It listens again** three seconds after that has stopped, or at "wake up", and then on while it plays until it has been quiet for a minute. "Go to sleep" is what it always was. A question of its own that is up is answered first.
- **"Wake up" over it.** The louder cut asks for 3 dB over the talk around while only that counts, not 8, and for no other voice than the talk's. In 100 minutes of made-up streams, two people talking all the time, none of it woke voice. Said 6 to 10 dB over the stream it is heard 8 times of 10, at 4 dB 2 of 3, at 3 dB about half, and no louder than the stream hardly ever. A laptop's own speakers are nearer to its microphone than anybody is, so there it is said in a pause, or the stream is stopped, or its key is pressed.
- **Other computers in the room** hear the same speakers: the one that plays says so in the account (`playing`), and they rest as well.
- Settings, Voice, When it rests: rest (as it comes), rest until "wake up" also once it has stopped, or listen on.

### Whose voice

The third model (WeSpeaker's ResNet34, 27 MB) turns a command's sound into 256 numbers, much alike for one person whatever they say (`speaker.ts`). What is kept is their mean over the lines you were taught by, sealed beside the save (`voice.bin`), and it learns a little from commands that surely were yours. On recordings of ten voices, near and from across a kitchen, 97% of one's own commands pass and under 10% of another's.

### Two computers in one room

Both hear a command, and one does it (`main/voice/turns.ts`). Each says in the account whether it listens, and each time it hears a command that it did, whatever comes of it (`state.ears`, `core/ears.ts`; only while another computer listens too). The computer that runs the desk goes first and waits for nobody; any other, by id, gives those before it 2.5 seconds to say so, and does it only if none has. What counts is when that word came here against when the last of the words was said here, by one clock, so an answer that came while this computer was still busy with what was said before is one as well. A computer that did not answer a command by the book is not waited for again until it says something; of what an AI had to read, to say nothing is to say that it was talk. Where an AI reads first, the computer whose turn it is says that it is at it: at once when the words surely are a request, else a second before the others stop waiting. News of the other comes by itself, but not after ten times in a minute, nor where a network cuts long requests, so past 1.2 seconds the server is asked outright.

- One that knows your voice and heard another says that too (`stranger`): a computer that knows no voice then leaves the command alone, and one that knows yours and heard you well does it.
- While one is being taught a voice (`learning`), what is said is for that one.
- An answer to a question is for the computer that asked it, and so is all that is said into one, "go to sleep" and "shut up forever" too. Else each goes to sleep and wakes by itself, and each has its own talking to turn off.
- Other words take an AI a second. What surely is a request the first computer says it is at right away, and the other leaves it alone; of a line that most likely is talk it says so only when the AI finds something to do in it, so talk is told to nobody. One with no AI leaves it to the other. What the first let go without a word, since its AI found nothing in it or it took the voice for another's, the next asks about before it does it.
- Cut off from the account, each does what it hears. So it is where word of the first cannot arrive in time: a document of a megabyte, a year of heavy use, over a line that sends less than about 4 Mbit/s.

### What it answers with

The pet hops with a ring under the tomato in the task's colour the moment a command is heard, then the moment itself plays as any switch, pause or clear does (`shared/impact.ts`). While an AI works out what most likely was meant for it, the tomato bobs and the ring breathes. Gaming mode plays no impacts, so there the hop and the caption say it. Choices, a yes and what is on the desk stand in the middle of the tomato's screen (`hud/VoiceBoard.tsx`: the overlay on Windows, the effects window on a Mac, never taking a click). A question is asked out loud as well (Its own voice, next).

### Its own voice

The microphone stays open while Mayorly talks, or nobody could answer before it is done. So it has to know its own voice from yours, and yours under its own (MAYOR-88, MAYOR-94; `aloud.ts` decides, in main).

- **The voice** is the computer's own, made on it (`src/main/speak.ts`; nothing is sent, no permission is asked). A helper that runs while voice listens turns words into sound and plays nothing: on a Mac `speak.swift` (AVSpeechSynthesizer's `write`, the best English voice that is installed, one you downloaded before the one macOS came with), on Windows `speak.ps1` (Windows' own voices; the natural ones Narrator has are open to no other app). The first words of a voice take a second or two, so one question is made ahead; after that 50 to 120 ms. It takes about 40 MB.
- **The microphone's page plays it** (`renderer/src/mic/talk.ts`), since whoever is to take a sound out of the microphone has to know every sample of it. The same samples go beside the microphone's to the voice process, at the same moment.
- **It is taken out again there** (`echo.ts`). Not by Chromium's echo canceller, which is made for calls: pitch by pitch it holds the other side down for as long as its own is the louder one, and beside a laptop's speakers it always is. With the founder's speakers at 56% and the microphone at 40%, Mayorly's voice reaches the microphone 10 to 25 dB over theirs, and of "first one" next to nothing came through. This one takes away only what it can work out: it finds by itself how late its voice comes back, up to half a second (a Bluetooth speaker), learns how the speakers and the room give it back, and subtracts that; all else stays as it was. It is looked for only while something is louder than the room, since a place in a room's hiss fits nothing and looks as if it fitted all. It knows a room within a few seconds, and keeps what it knows by microphone and speakers over a restart (`rooms.ts`, `voice-room.json` beside the save: how a click would ring there for 128 ms, numbers and no sound). That counts where it fits what comes back (0.975 and more; its own room does by 0.985 when its voice is well over the room and nobody talks just then), else it learns anew, or it would take the difference for somebody. Another room fits by 0.90 to 0.97, but so does its own while somebody talks as it begins, so where its voice is loud enough to tell, both go on side by side, the room it knew and one learned anew: its own leaves next to nothing as soon as whoever talks breathes, another room's never does (`two`). Speakers turned up or down since are fitted in a moment. On a busy computer a buffer on the way runs dry now and then, and from one sample to the next its voice comes back at another place: what fits what is heard far better elsewhere, or louder, is that and no person. Where more would be left than was heard, its voice is not in there any more (the sound was muted, or headphones were plugged in, in the middle of a word), and what was heard is given as it was; that is said only of a voice that has been in there, or speakers turned low would never be learned at all.
- **Who has the floor** (`floor.ts`, `near.ts`). Until somebody else is heard the listener gets silence in place of the sound, so what Mayorly says is never even cut into words. Something of it is always left, what the speakers bend and what the room rings on with. How much is learned as it speaks, pitch by pitch, and what is more than that is weighed by a small table (`near-model.json`, which `scripts/voice-near/train.ts` learns in made-up rooms). Then it goes in two steps, as between people. What may be somebody makes it speak 15 dB softer at once: its own voice falls with that, and a person's does not. So a third of a second later, in the middle of all cases, and a second at the most it is known which it was. It stops, and the listener is given the sound from where they began, with what may be left of its own voice held down in it; or it speaks up again. The detector has to find a voice in it before it goes softer, or it would at every key somebody types. Into headphones nothing comes back: that is known after three quarters of a second of its talk, a little later where the room is not quiet, and from then on the same table listens to the sound as it is. It goes on looking, though: speakers that wake late, or a sound that is unmuted in the middle of it, bring its voice back after all. Until it is known where its voice comes back, if anywhere, and where Chromium takes out all that the computer plays (what a PC does by itself), somebody is what is louder than anything that came back so far and than the loud end of the last twenty seconds (`own.ts`). What was said to Mayorly itself in that time does not count, nor what the same voice said before it, or nobody could speak into the question their own sentence brought.
- **Short answers.** "Two" is over before any of that is known. So what was held back is read when the doubt ends, and a plain short answer in it counts (`perhaps`; `plainly` in `shared/voice.ts`). A yes or a no to a question that takes one, or "first" alone, is asked about once more and counts when it is said again. So is a bare "no" to several choices, which is what is left of "yes, the first one" or "two" as often as not, and one that only one of the two hearings has; said again, it counts. Half of what is said into its voice may be lost under it, so a clear form is enough, however badly it was heard ("first one", "the second one", "number three", with "yes", "hey" or "dude" about it), and a scrap never is ("to one" was "yes, first one", "and one" was "second one"), nor does an AI get to guess at it (but "switch to" and a name nothing matches is no scrap: that is read, and asked about when it was heard badly). "One" alone is a scrap: "the second one" ends with it. So is a number that another choice's name ends with ("five" may be all that is left of "IEM twelve five"), and "first" or "the last" that was not heard well, as "first of all" begins like it. A question, a refusal or something about somebody that ends in one ("who ate the last one?") is talk; "how about the first one" is an answer.
- **What had nothing over it** is as good as anything said in the quiet: "one", as the last choice is over, or in the room it leaves for an answer. That goes by the times, what it was really saying as the words were said (`during` in `aloud.ts`, `into`), and what it fell silent for counts as said into it, though its words may be found only from there on.
- **When nobody knows what was said** it asks once more: a second of quiet, "Which one?", three seconds of room for the answer, and then the choices it had not come to, twice at the most, also when it was cut off as it asked again. After plain talk to somebody else (five words or more, heard well) it just goes on.
- **Whose voice it was.** What is said into it is its own only when it is somewhat like it (0.42) and made of the very words it was saying then; its words in front of somebody's are taken off, but only where the whole of what was heard says nothing (`weighed` in `service.ts`): "IEM twelve five", said into "One, IEM twelve eight", is a task's name and not the fifth. Its voice alone would not tell: one day it may be yours (MAYOR-96). Once it has been taught yours, an answer to its question needs to be less like it than anything else (0.2): half of what tells a voice is lost under its own, and by the usual measure only 60 of 100 of one's own would pass. So nine in ten do, and three in ten of somebody else's.
- **How well**, in made-up rooms with the real models: its voice reaches the microphone at -12 to -24 dB, and nine others say thirteen answers into it at -28 (at the desk) to -40 dB.
  - "First one" in all its forms was taken 83 times of 96, and asked about once more 8 times; at the desk 30 of 32. A word or two ("two", "stop", "number three") 25 times of 62, and asked about again 13 times. No answer was taken for another.
  - As the last choice is over, or from a quarter of a second before that to half a second after it, 163 of 180 were taken ("one" after it 25 of 25) and 16 asked about again.
  - A task's name that shares words with the one being read ("IEM twelve five" into "One, IEM twelve eight") was taken 54 times of 127, asked about again 47 times, and taken for another once ("chapter two", heard as "chapter four"). A soft "yes" into a question that takes one was noticed 27 times of 32.
  - With headphones "first one" was taken 66 times of 68. The first question in a room it does not know: 115 of 198 answers, and 26 asked about again. Where Chromium takes out all that the computer plays: 70 of 112, and 25 asked about again. After eight seconds of talk of one's own just before the question it was noticed 27 times of 37. MAYOR-88's way took 28 of 53 in the same rooms.
  - In nearly 500 talks that nobody spoke into, a third of them with people talking in the room at -42 dB, it never stopped itself. Nor in 67 with the speakers turned up or down since, in 61 with the sound muted half way through, and in 64 through other speakers than those it knew; once in 66 in which its voice came back at another place half way through (without a look for that in 57 of 81). Turned up by 20 dB in the middle of a word it still does, each time.
  - With the speakers turned low, 18 to 14 dB over a quiet room: 74 of 74 noticed, 72 of them right. With the sound coming on 0.8 to 2.5 seconds after its first word and nobody there: it stopped itself in 5 of 38, nearly all of them where it came on last. Somebody who begins to talk within a third of a second of it: 19 of 23 noticed.
  - With a film on beside it that says such things itself it is no good: 12 of 39, and it stopped for the film in 3 of 15 talks.

  It costs 2 to 4% of a core while it talks, and nothing otherwise. All of these rooms are made up: what counts is what the log says of a real one (how loud its voice came back, how well the room it knew fitted, how much of it was left, how late it was, how often it slipped, and how much spoke for somebody).
- **Several computers in a room**: one that talks says so in the account, and the others leave everything alone meanwhile. That word takes its time, a second or two on a slow line, so the first question may be heard by another before it knows; none of them is a command.

### Falling asleep and waking

Whoever says "go to sleep" or "wake up", or presses their key, sees and hears it (MAYOR-86). Two moments more in Settings, Sound and impact, "Voice falls asleep" and "Voice wakes up", each with a style of its own and Try, and two styles made for them that any other moment can have as well (`hud/Impact.tsx`):

- **Silence** (2.4 seconds): all sound is drawn in, and with a deep boom the dark closes over the whole screen, out of the tomato. A voice's wave across the middle dies down to a flat line and what flew along hangs still. Then the dark goes back into the tomato.
- **Breaks open** (a second and a half): the same dark for a moment, with its flat line. It trembles, cracks run through it from the tomato, and it flies apart with a crash like glass, and light behind it.

The sounds are made in `lib/sfx.ts` (`asleepCue`, `awakeCue`), of tones and noise as every cue of Mayorly's, and timed to the picture; nothing is taken from a show. They play with Sound cues on. A style of None is neither seen nor heard.

- **When.** Only when somebody did it (`moment` in `service.ts`): never as it rests for a stream or comes back by itself, nor at a launch, nor as voice is turned on. "Wake up" while it rests for a stream is a waking.
- **Not over a game**: in gaming mode, during a League match of yours and over an eye break its own board and the pet say it, as before. With reduced motion the edges glow and the sound plays.
- **The words.** "Voice is asleep, Silence" stands in the middle, so "Asleep: say wake up" goes beside the pet instead of over it (`turned`).

### Settings, Voice

Every choice is a setting, each computer's own (`settings.voice`, in `DEVICE_SETTINGS` and `YOUNG_SETTINGS`: a microphone another computer turned on never comes on here), the defaults as eager as it gets:

| Setting | Default |
|---|---|
| Listen | Off until turned on |
| Let my AI work out what I mean | On, where there is an AI to read it |
| Also while I am in a call | Off: the commands work in a call, other words are not sent |
| Take commands from my voice only | On once it knows your voice |
| Ask for a yes before it clears a task | Off: "done" clears at once |
| Narration: ask its questions out loud | On, with a key of its own (Option+Shift+V) |
| Narrate its answers too | Off: the pet and the screen answer |
| Listen in gaming mode too | On |
| How sure before it acts | Eager |
| Wake phrase | Off; a phrase of your own when on |
| Words of your own | "ask AI" asks an AI |
| Ask AI: who answers | The first that can: Gemini, ChatGPT, Claude, Skydive, until you put them in another order or have them take turns; an AI key, or Mayorly's own AI with Premium, only where none of them is there |
| Ask AI: may look things up on the web | Yes |
| Ask AI: a picture of the screen goes along | No |
| Ask AI: where the answer comes up | In a small box that grows |
| Microphone | Chosen for you: the system's input, but not a Bluetooth headset while there is another |
| Do not hear what this computer plays | On on Windows; on a Mac off, since macOS asks for it |
| Keep the screen on while it listens, for an hour after you were last here | On |
| Stop while this computer runs on its battery | Off |
| Stop while you are in a call | Off |
| While a stream, a film or music plays | Rest, until it stops or you say "wake up" |

A key (Hotkeys, Voice asleep and awake) and the tray put it to sleep and wake it. An open Bluetooth headset plays as a phone call does, which is why it is passed over (`mic/pick.ts`).

It rests while the screen is locked, and starts again by itself. Before macOS 14.2 a Mac does not say whose the microphone is, so there it cannot stop for a call, and the eye break, which must never land on one unless its force mode is on, only says it is time while voice listens. What it heard in the last minutes is shown on that page only, only while you look at it, to see what it makes of your words.

### Models and engine

The three models, 163 MB, come down the first time voice is turned on, from a release of our own (`voice-models-1`, made by `.github/workflows/voice-models.yml` from their makers' files, with their licences), each checked by its sha256, into `voice/` beside the save (`models.ts`), and only where the disk has room for them and 100 MB more, or Mayorly's own save would be what does not fit. When they do not load, they are checked again and what is damaged is fetched again. Turned off, Settings offers to remove them. The engine, 35 MB, is in the app (`electron-builder.yml`, `voice-engine/`), one for each system and processor; `scripts/voice-engine.mjs` fetches the other Mac's by the lock file's checksum for a build of both.

### Permissions

macOS asks for the microphone once, the moment voice is turned on, never at launch (`NSMicrophoneUsageDescription`, `com.apple.security.device.audio-input`). It is asked with `askForMediaAccess` before the page opens anything: while macOS's question is up, an app that is opening an input holds every sound on the Mac. Windows asks nobody; Settings says when desktop apps may not use the microphone. Voice listens in the installed app only: from `npm run dev` macOS would ask in the name of the terminal.

### What it costs

- **The microphone light** (macOS's orange dot, Windows' microphone icon) is on all day while voice is on. The setting says so.
- **Privacy.** Everything said near the computer is turned into words on the computer and dropped at once unless it is a command or may be meant for Mayorly. No sound is ever kept or sent. The log has only times and scores, of commands and of what nearly was one or came in another voice, and of what an AI was asked, how long it took and whether it found a request, and an hourly count of the rest; the switch log, which is this computer's alone, has the words of the commands that moved the desk. The account has when each computer last heard one, where two listen. Five things can leave the computer, all as text: a question after "ask AI", to the AI you have (your plan, your key, or with Premium Mayorly's own, by way of its server), with nothing of Mayorly's; what may be meant for Mayorly and is no command, to the AI that reads your own words (a key of yours, else your plan, else with Premium Mayorly's own; what goes along, and what never goes, is in Any other words, and for a longer request in The rest of Mayorly); a message for its makers, once you said yes to it; a line you add, as if you had typed it; a name after "switch to" that no task answers to, with your tasks' titles, to the clerk (not in a call, nor with "In your own words" off).
- **Money.** On a plan a reading costs nothing more. With a key it is about 1,900 tokens in and a handful out. It is asked of the newest small model the key may use (`quickModel`: Claude Haiku, Gemini Flash Lite, GPT nano or mini, Grok fast), not of the one picked for filing: about fifty for a cent with Claude Haiku 5.5 or Gemini Flash Lite, against three with Claude Sonnet, which also takes longer. A longer request is read a second time with 3,000 to 6,000 tokens in and a hundred out: about twenty for a cent. A key's models are listed anew once a day, which is free, so a small one that comes out is found; one that refuses is not asked again until the next launch. Settings, Clerk, says how many were read in the last 30 days and what the clerk and voice cost together. A question to "ask AI" is answered by a bigger model: about a cent, and with Claude a cent more for each time it looks something up.
- **Power.** On an M3 MacBook Air in a room where nobody speaks: the voice process 2 to 3% of one core and 365 MB, the microphone's page 1.5% and 140 MB, by the installed app over nine minutes of a quiet evening. Asking the system who plays takes about a millisecond a second while nothing does, and six while something does. Turning something said into words takes about 25 ms (53 at most, over 80 recordings), and the voice print of a command 70 (160 at most).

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

It acts as fast as ever then: half of them within 0.34 seconds of the last word, nine in ten within 0.5. Said a second or more after a quieter voice has stopped, 461 of 492 are right, 10 wrong and 21 not heard.

With the clock running, over four task lists of ten to fifteen everyday titles (a home, a flat being cleaned, an office, a student), 4 of the 1,904 did something at Eager, and none of them moved the desk.

### How well it understands

Tried with the small model a Claude key gives the clerk (Haiku 5.5), on the exact text the app sends, with lines that nobody wrote the prompt by:

| What was said | Read right |
|---|---|
| 400 requests in free wording, over a real list of 73 tasks | 391 |
| 223 answers to what is on the screen, in any words, 25 of them talk | 221 |
| 382 lines of talk that the filter had let through | 363 |
| 140 more, by one more writer, of rests, interruptions and what is finished | 117 |
| 40 lines of talk of the same writer's, in the same words | 40 |
| 1,062 requests and lines of hard talk, over three made-up lists | 1,021 |
| 201 of the same kind of request spoken by three synthetic voices, heard by the recognizer and sorted by the filter first | 187 |

Of the 19 lines of talk read wrongly 16 come with a question mark, so Mayorly asks first; one shows what is on, one resumes a clock that runs already, and "control z, control z, oh thank god" would take back what voice did just before. Of the 23 requests of the one more writer's, twelve are interruptions, most with nothing to do in them ("the pot's boiling over, oh god"), which are left alone, and nine are rests taken for a pause, which stops the clock as well.

The filter, on lines by writers it did not learn from: in a quiet room it holds back 2% of the requests and lets 38% of ordinary talk through (most of that is a word or three), while people talk 9% and 13%. Learned from twice as many lines, or with a small network in place of the table, it is hardly better; what would help is a language model on the computer. Apple's own (macOS 26) reads 27 of 43 requests right, in over a second, so it is not used.

Longer requests (MAYOR-85), tried the same way, over a made-up account with everything in it, on lines by five more writers, a third of them in hasty second-language English or written down badly:

| What was said | Read right |
|---|---|
| 161 longer requests the filter had let through: does the first reading see one, or do what was asked by a line of its own | 156 |
| 31 lines of talk in the same words that the filter had let through | 23 |
| 156 requests and lines of talk of before | 153 |
| 226 longer requests, by what the second reading then changed or answered in the app, four strict judges | 203 |
| 17 lines of talk, had they got as far as the second reading | 15 |
| 98 things said right after Mayorly did or said something: another one was meant, take it back, and one more thing; by what then came of them, two strict judges | 80, and 9 asked about first |
| 28 lines of talk said there, let alone | 28 |
| 48 changes and questions about days, times and blocks, the same judges | 41; six of the other 7 want the block that is running longer or shorter, which nothing in Mayorly can do: four times it said so, twice it changed how long the task takes |

Of the 23 requests that did not come out as wanted, eight have been put right in the code since ("one hour later" counted from now, only the last of three days off), five are things done yesterday that are written down as done today, in three nothing happened, and in seven it took one of two things that fit, changed one thing too many or left a part out: "undo" is for those.

The filter was taught with 3,500 lines of this kind more. It holds back 9% of the longer requests in a quiet room (31 to 45% before it learned them), and still 2% of the others; of ordinary talk it lets 45% through instead of 38%, of which an AI makes nothing.

How long an AI takes, and whether it found a request, is in the log with every reading.

### Checking it

- `npx vitest run src/main/voice src/shared` for the rules, the service and the listener, on stand-ins. `E2E_CALLS=<a folder> npx vitest run src/main/busywatch.test.ts` asks the real reader who is in a call; CI does on Windows.
- `npm run web`, `/?demo`: `__mayorly.voice('switch to the dishes')` hears a line, with the board and the pet; `__mayorly.voice('learning shan bay', 'go 3')` hears one that an AI answers with `go 3`, and `__mayorly.voice('the dishes are half an hour', 'more', { do: [{ op: 'edit', id: '{Do the dishes}', estimate_min: 30 }] })` a longer request with both answers, a thing by its title in braces; and `__mayorly.voiceAsks('learning shan bay')` gives what the AI would be sent; `__mayorly.voiceStands({ phase: 'refused' })` shows how Settings looks.
- **The filter** learns from `scripts/voice-gate/lines` (a line a thing said: `s` the words, a task's name in square brackets, `w` what is meant, `none` for talk): `npx esbuild scripts/voice-gate/train.ts --bundle --platform=node --alias:@core=./src/core --alias:@shared=./src/shared --outfile=/tmp/gate.cjs`, then `node /tmp/gate.cjs --write [a file to try it on]...`; seconds. Lines it gets wrong belong in there, in words of their own, never a real person's task or name.
- `scripts/e2e-voice.ps1` on CI's Windows runner (job `voice`): the packaged app with a recording for a microphone, its models from the release, and the desk.
- **Never open a microphone from a script or a test on a Mac.** Chromium's fake device flags still open the real one there, and macOS asks in the name of whatever ran the script. Replace `navigator.mediaDevices.getUserMedia` in the page instead.
- To tune it, read the `[voice]` lines of `mayorly.log`: each command with how long it took, how sure and strained it was and how like your voice, what was let go with the command it nearly was, and how long an AI took over a reading and whether it found a request. The first half hour on the founder's MacBook, on 2026-12-23, had something 0.3 seconds long taken for "switch" at a strain of 1.39 and 0.12 sure, which is where the two rules above come from.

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

## 3. The iPhone (built, MAYOR-83)

iOS lets no app listen in the background, so away from the screen the phone goes through Siri, Apple's own wake word: "Hey Siri, switch to Baldur's Gate 3 in Mayorly". It needs iOS 17.

- **What she can be asked** (`SiriIntents.swift`): switch to a task by name, switch back, pause, resume, skip the rest, done, what's on, add a task, undo, and Ask Mayorly. Apple wants the app's name in every phrase and allows only things it knows by name inside one, never free text. So Ask Mayorly carries nothing: Siri asks what to do, and what is said then goes to the command layer (`src/shared/siri.ts` over `voice.ts`).
- **What free words come to.** All of it is meant for Mayorly, so she takes more ways to say a command than a computer in a room does ("stop", "next", "I'm done", "just pause", "take a break"), and a task's bare name switches to it. "Done with the dishes" and "pause the dishes" are for the dishes on the desk, and otherwise she says that they are not on it. A sentence that only mentions a task starts nothing, nor does "hold on". Done with one "for today" pauses it and never clears it. Time is no line to add ("add 5 minutes"): she says that a block keeps its length. A name that fits a task only in part she asks about: "Did you mean 1:1 with Mike?" A line to add is on the list within five seconds, and the clerk moves it when it is slower than that.
- **Any other words** ("kitchen duty", "that one's finished, back to the report") an AI reads, by a key of the person's own or, with Premium, Mayorly's, as on a computer (section 1), told that all of it was said to Mayorly on purpose (`TOLD_SYSTEM` in `meaning.ts`). Nothing it makes of them is asked about, since undo is there, and one undo takes back all that was done in a breath. Two things in one breath ("add buy milk and switch to the dishes") go to it first; of two places to go to, one now and one "then", only the first is gone to. Only what is not on the list is not started: she says how to add it. With Mayorly open the page asks, with the phone's keys. Behind a lock no page runs, so the server asks (`server/src/reader.ts`): it opens the account's key vault for that one call, asks the small model of one key (of the provider under Prefer first), and of the next when that takes longer than 1.2 seconds or refuses, 3.5 seconds in all, and keeps nothing but which models a key may use. The account is not held meanwhile: the command is tried first, and when it comes to a question for an AI nothing is written; the question is asked, and the command done again on the account as it is then. The phone's Settings, Siri turns it off. With no AI to ask, or no answer in time, she says what she can do.
- **Longer requests** (The rest of Mayorly, section 1) she takes too: "Ask Mayorly", "move the dentist to Friday". What she still has to know she asks at once ("What time?"), four times at most, and an answer that comes with the next "Ask Mayorly" within two minutes counts as well. A command ends the question: "Done in Mayorly" is no yes, and "Switch to the sink", after "Which one?" of what to delete, deletes no sink. Any other request is done, and she asks again. A line to add that she asks about is on the list as you said it until you answer, and Add a Task never asks. "My eye breaks" and "sounds" are the iPhone's; what is a computer's own goes there as an order it carries out when it next hears of the account. Behind a lock the server asks the AI twice, 12.5 seconds in all; what changes only the lists or the settings leaves the desk where it is. A setting that this iPhone keeps to itself only its page can change, so Mayorly opens.
- **Who does it** (`SiriDesk.swift`). Mayorly in front: its page, as a tap. Closed, or the phone locked on the counter: no page runs, so the words go to the server, which does it as that phone (`POST /siri`) and answers with what to say, what will ring and what the lock screen shows. Nothing has to open. In the simulator it took 0.3 to 1.1 seconds with Mayorly in the background, and two to four when it was not running. An answer that is late is asked for once more, and says what was done. The server out of reach for thirteen seconds, nobody signed in, or something done on the phone that never got to the account: Mayorly opens and its page does it.
- **Which tasks she knows by name.** Apple gives an app 1,000 phrases. iOS makes each one anew for every name of the app, and those that hold a task for every task: so the 108 used last (`SIRI_TASKS`; its test counts). A title is also known as its numbers are said and without the verb it begins with ("the dishes"). Any other task she finds when she asks "Which task?".
- **"Merely".** Info.plist's `INAlternativeAppNames` holds up to three other names: Merely, Mayor Lee (with a hint of how it sounds) and Tomato. Apple says to leave the app's own name out of it.
- **Without any name.** A shortcut of your own is run by the name you give it: Switch Task in one called Switch makes "Hey Siri, switch" enough. The phone's Settings, Siri says how, with a button to the Shortcuts app.
- **What she says back** is Siri's to say out loud or to show, by the iPhone's own setting.
- **Not proven: her ears.** A simulator lacks the model Siri matches apps' phrases with, so there every phrase went to her own answers ("Pause Mayorly" to music, "Ask Mayorly" to Messages). What each command does was run there through Shortcuts and Apple's test runner; hearing it takes a real iPhone. Settings shows the longer ways ("Pause my task in Mayorly"), which nothing else on the phone claims. Nor is it sure that she takes the three other names: Apple's page on them asks for an Intents extension, which Mayorly has none of, and its talks on App Shortcuts do not mention one.
- **Later, if wanted: listening while Mayorly is open**, propped on the counter: the same commands with no wake word, through Apple's on-device recognizer (as the Capture sheet's dictation), the screen kept on.

## 4. Android

There is no Android app (`src/mobile` is an old web preview). Android's way is App Actions (`shortcuts.xml`), still documented, but Gemini replaced Google Assistant on Android phones in September 2026 and how it serves App Actions is unclear. Look again when there is an Android app.

## 5. The build, in tickets

1. **MAYOR-80, the commands** (`src/shared/voice.ts`, pure; built 2026-12-22, held by `voice.test.ts`): the grammar with "switch" alone, choices and their answers, a yes for a clear when the setting asks, undo, what's on, sleep and wake; the whole-utterance rule; no clerk for anything that is not a command; the task search with the clerk's pick; the switch log's `voice`; the table of tests. Everything else waits on this.
2. **MAYOR-82, the computers: just say it** (section 2; built 2026-12-23, then any wording the same day). Done when, from the kitchen, "switch to Baldur's Gate 3" switches, "switch" goes back, "the second one" picks, and a stream saying "pause" does nothing, on both computers, through a day with no wrong acts.
3. **MAYOR-83, the iPhone: Siri** (section 3; built 2026-12-23): the App Intents and phrases, the tasks by name, the page or the server doing it, other names for the app, shortcuts of your own.

4. **MAYOR-88, its questions out loud** (Narration, and Its own voice; built 2026-12-23).
5. **MAYOR-85, all the rest of Mayorly** (The rest of Mayorly; built 2026-12-24): on the computers, and through Siri.

MAYOR-81 (talk on a hotkey) was dropped.

## Decided

The founder, 2026-12-21: every choice is a setting, and the defaults are the most eager: "done" clears without a yes, answers are motion and not speech, and voice listens in gaming mode too. 2026-12-23: no command to learn. Any wording, understood by an AI, for the requests and for the answers to its choices. The same day: its questions are asked out loud too, from the start; one can speak into them, a key turns the talking off, and so does telling it to shut up forever.

## Sources

- Skydive: [Meet Skydive](https://openai.com/index/meet-skydive/), [using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-your-mac), [docs](https://learn.chatgpt.com/docs/features/skydive), [TechCrunch](https://techcrunch.com/2026/12/14/openais-skydive-offers-high-speed-voice-controlled-computer-use/), [CNBC](https://www.cnbc.com/2026/12/14/openai-rolls-out-skydive-lets-users-control-computer-by-talking-to-it.html), [Fortune](https://fortune.com/2026/12/16/openai-skydive-voice-computing-earbuds-headphone/)
- Listening with no wake word: [Apple's Voice Control](https://support.apple.com/guide/mac-help/mchl9899c8a5), [Talon](https://talonvoice.com/dl/latest/changelog.html)
- sherpa-onnx: [repository](https://github.com/k2-fsa/sherpa-onnx), [keyword spotting](https://k2-fsa.github.io/sherpa/onnx/kws/index.html), [Node package](https://www.npmjs.com/package/sherpa-onnx-node), [speaker models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models)
- openWakeWord: [models and licence](https://huggingface.co/davidscripka/openwakeword); Picovoice: [free tier keys after June 2026](https://community.home-assistant.io/t/fyi-picovoice-confirmed-free-tier-accesskeys-will-stop-working-after-june-30-2026/1012744)
- Apple: [app name synonyms](https://developer.apple.com/documentation/sirikit/specifying-synonyms-for-your-app-name), [SpeechAnalyzer, WWDC25](https://developer.apple.com/videos/play/wwdc2025/277/), [App Shortcut phrases with parameters](https://developer.apple.com/forums/thread/759909), [parameter recognition](https://developer.apple.com/forums/thread/782605)
- Electron and Web Speech: [the `network` error](https://groups.google.com/a/chromium.org/g/chromium-dev/c/RBZXqc0Zvmc)
- Android: [App Actions](https://developer.android.com/guide/app-actions/action-schema), [Assistant replaced by Gemini](https://www.androidauthority.com/google-assistant-shutdown-3694622)
