# Pineapple architecture

A proposal for Day 25, written on Friday 4 December 2026 before any code. It follows the MVP in `AGENTS.md`: a web app that runs in any modern browser (a laptop or an iPad on the table), no database, no login, transcripts never stored. Nothing is native and nothing runs AI on the device.

Drift only depends on what is being said, not who said it, so the drift check never sees speakers and there's no attendee list. AssemblyAI's speaker labels (A, B, C) are on for one thing only: the last few lines of transcript shown under the waveform, so the room can see it's hearing them and who's talking.

## The short version

The web page does most of the orchestration, as plain JavaScript in the browser tab. It captures the room, streams audio straight to the speech-to-text provider with a short-lived token, keeps the transcript in memory, and runs the meeting's state machine. The `day25` Worker never touches audio. It holds the API keys, mints tokens, and answers two questions when the page asks: "has someone given the brief yet?" and "is the room still on topic?".

Because the page asks and the Worker answers, lighting the pineapple is just the response to a `fetch`. There's no push channel to build for the MVP.

```mermaid
flowchart LR
  subgraph phone["Browser tab at /pineapple/"]
    mic["Mic + AudioWorklet"] --> stt_ws["STT WebSocket"]
    stt_ws --> buffer["Transcript buffer, memory only"]
    buffer --> machine["Meeting state machine"]
    machine --> ui["Big button + pineapple"]
  end

  subgraph worker["day25 Worker, /pineapple/api/*"]
    session["POST /session"]
    brief["POST /brief"]
    check["POST /check"]
  end

  stt[("AssemblyAI realtime")]
  claude[("Claude")]
  judge[("TypeSafe Jev")]

  machine -- "start" --> session
  session -- "STT token" --> machine
  stt_ws <-- "audio up, words down" --> stt
  machine -- "briefing transcript" --> brief --> claude
  machine -- "brief + last 45 s" --> check --> judge
```

## The meeting, as a state machine

The brief's two activations are the two halves of this: **Briefing** is chaos mode (listening, no goal yet) and everything from **On track** onwards is goal set.

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Briefing: click Start, mic granted
  Briefing --> Confirming: Claude can guess purpose and outcome
  Briefing --> Confirming: brief typed or pasted
  Briefing --> Confirming: "pineapple, let's go" or click Lock in
  Confirming --> Briefing: click Edit
  Confirming --> OnTrack: 10 s pass or click Go
  OnTrack --> Drifting: two off-topic checks in a row
  Drifting --> OnTrack: a check says on topic
  Drifting --> Warning: still off topic after 45 s
  Warning --> OnTrack: an on-topic check
  Warning --> Pineapple: still off topic after 60 s more
  Pineapple --> Pineapple: still off topic, show it again every 60 s
  Pineapple --> OnTrack: an on-topic check
  OnTrack --> Pineapple: someone says "pineapple"
  Drifting --> Pineapple: someone says "pineapple"
  Warning --> Pineapple: someone says "pineapple"
  Pineapple --> Ended: Stop, time cap or idle
  OnTrack --> Ended: Stop, time cap or idle
```

Stop, the 30 minute cap and the idle stop end the meeting from any state. The diagram shows only two of those arrows to stay readable.

The machine lives in `packages/drift` as plain TypeScript with no browser or network code, so the page, the unit tests and the eval runner all drive the same thing. It takes events (`utterance`, `briefResult`, `checkResult`, `tick`, `click`) and returns the new state plus any side effects to run (`requestBrief`, `requestCheck`, `markPineapple`). Spotting a spoken "pineapple" is a word match on each `utterance`, inside the machine.

## Activation: knowing when the brief is done

The meeting has two phases, each with its own AI:

| Phase | AI | Reads | Job |
| --- | --- | --- | --- |
| Briefing (chaos mode) | Claude | The whole transcript since Start | Write the brief: purpose, outcome, context, agenda |
| On track onwards | TypeSafe | The locked brief plus the last 45 seconds | Judge whether the room has drifted |

Claude is the right tool for the first phase because the brief is rarely said in one clean sentence. It's spread over a few minutes, mixed with small talk and corrections ("actually, what we really need today is..."), and something has to write it up. TypeSafe is the right tool for the second because by then the questions are yes or no, asked 200 times an hour.

Transcription never stops. When the brief locks, the page stops calling Claude, throws away the briefing transcript, and from then on sends only the brief and the recent window to TypeSafe. Clicking Edit on the brief goes back to Briefing and Claude.

There are four ways to lock in the goal, and any one of them is enough:

1. **Typed or pasted brief.** Instant, and the most reliable. Build this path first.
2. **Spoken brief, detected.** The main event, described below.
3. **A spoken trigger phrase**, "pineapple, let's go". Matched in code on the transcript, no AI involved. This is the only time the word means "start": once the goal is locked, "pineapple" means someone is calling drift.
4. **The big button** ("Lock it in"), for when the AI hasn't picked it up but the room knows it's done.

### Detecting a spoken brief

While in Briefing, the page sends the briefing transcript so far to `POST /brief` whenever the provider signals the end of a turn (a pause after a finished thought, which needs no speaker detection) and at least 15 new words have arrived since the last call. Only one call runs at a time, and never more than one every 5 seconds.

`/brief` sends Claude Opus 5.5 everything said since Start, every time, not just the new words, so later corrections win over earlier guesses. It asks for structured output:

```json
{
  "purpose": "Pick the launch name for the spring campaign",
  "outcome": "One name everyone signs off on, plus a runner-up",
  "context": "Client is a sparkling water brand. The legal team has already ruled out two names.",
  "agenda": ["Recap the shortlist", "Vote", "Next steps"],
  "purposeStated": true,
  "outcomeStated": true
}
```

Nobody has to say the purpose or outcome outright. Claude always returns its best guess, one short line each, and sets `purposeStated` and `outcomeStated` once enough has been said to make a reasonable guess. Getting it 80 to 90% right is fine, because the brief can be edited during the meeting. Code, not the model, decides when the brief is ready: both flags, and the turn has ended. If Claude has a purpose and outcome but still hasn't set the flags after 2 minutes of briefing talk, the meeting starts anyway with its best guess. Nobody has to click or say "let's go", though both still work as shortcuts. The agenda and context are optional extras. Context is background TypeSafe couldn't otherwise know, like who the client is or what's already ruled out, so it can tell a relevant detour from a real tangent.

A briefing rarely runs past 5 minutes, so it's a dozen calls of a few thousand tokens each: pennies per meeting. The prompt says plainly that the first minutes of a meeting are often small talk and that only statements about what this meeting is for count, since pre-meeting chatter is the main false positive.

### Playback before it starts

Confirming shows the room what Pineapple understood ("Here to: pick the launch name. Done when: one name everyone signs off on.") for 10 seconds with an Edit button, then starts. That answers the open question about playing back the brief: yes, because it's cheap, and it gives the room a natural moment to fix a misheard goal before it turns into false pineapples for an hour.

During the meeting, Edit brief lets anyone fix the purpose, outcome or context without stopping. Saving sends `updateBrief`, which swaps the brief, clears the drift timers and puts the room back on track. The warning and pineapple screens show the brief's purpose and outcome at a glance, so the room can see what it should be talking about.

If nothing is ready after 5 minutes, Pineapple stays in chaos mode and shows a nudge: "Tell me what this meeting is for and what done looks like."

## Chunking: when to check for drift

- **The atoms are finalised utterances** from the speech-to-text provider, each with its text and start and end times. Interim results are only for showing live words on screen.
- **Each check judges a window, not a chunk:** the last 45 seconds of utterances, capped at about 400 words. One line about lunch isn't drift. Most of a 45 second window of it is. It was 90 seconds until replaying labelled drift showed most drift lasts under 45 seconds, so a longer window was mostly on-topic talk that hid it, and made the judge slow to notice drift and slow to see the room come back.
- **Cadence:** check at the end of a turn once 25 new words have arrived, or every 20 seconds during a long monologue. One check in flight at a time.
- **No speech, no checks.** Silence isn't drift and shouldn't cost money.

That works out at roughly 3 checks a minute in a busy meeting, about 90 in a 30 minute meeting.

## The drift judge

The model makes small judgments and code makes the call. Every check sends the same state, the locked brief plus the recent window, and asks four yes-or-no questions:

| Judgment | Question |
| --- | --- |
| `towardsOutcome` | Is the conversation in `recent` working towards `brief.outcome`? |
| `onAgenda` | Is `recent` discussing an item from `brief.agenda`? (only asked when there's an agenda) |
| `smallTalk` | Is `recent` mostly social chat unrelated to the meeting? |
| `steeringBack` | Is someone in `recent` steering the group back to the meeting's purpose? |

Each answer is a probability. Above 0.7 reads as yes, below 0.3 as no, and anything between is "unsure". The truth table, in `packages/drift`:

- **Off topic** when `smallTalk` is yes, or both `towardsOutcome` and `onAgenda` are no, and `steeringBack` isn't yes.
- **On topic** when `towardsOutcome` or `onAgenda` is yes and `smallTalk` is no.
- **Unsure** otherwise, which holds the current state.

"Too much chitchat counts as drift" from the brief is the `smallTalk` row. `steeringBack` gives the room the grace to recover without the pineapple jumping in.

### TypeSafe runs the check

The four judgments are TypeSafe Nouls: yes-or-no questions answered with a calibrated probability, which is exactly this shape. `TYPESAFE_API_KEY` is already an org secret. Checked against the TypeSafe docs on 4 December 2026:

- **One request per check.** `POST https://api.typesafe.ai/v1/systemone` with `Authorization: Bearer`, a body of `{ model, state, questions }`, and the four questions named `towardsOutcome`, `onAgenda`, `smallTalk` and `steeringBack`. The answers come back by name as `{ type: "noul", noul: 0.98 }`. All four share one state, `{ brief, recent }`, so the transcript window is sent once.
- **Plain `fetch` from the Worker.** The JS SDK targets Node 22 and the docs don't mention Workers, so skip it.
- **Pin `jev-1.14.0`**, not `jev-latest`, so the thresholds we tune don't shift under us. 64k tokens of context is far more than a 400 word window needs.
- **Cost is a rounding error:** $0.042 per million input tokens, output free. 200 checks an hour at about 1,000 tokens each is under 1p an hour.
- **Latency isn't published.** Measure it on day one. Anything under about 3 seconds is fine against a 45 second grace period.
- **Rate limits** are set per organisation in the TypeSafe console. Check ours covers a few meetings at once (about 0.06 requests a second each).

Things to design for, from TypeSafe's list of known weak spots:

- **Spell the judgments out.** "Working towards the outcome" and "steering back" are fuzzy, so each question gets `true` and `false` criteria that describe concrete situations, not just the question text.
- **Keep the state lean.** Accuracy drops as irrelevant text piles up, which is another reason the window is 45 seconds and capped, and the brief carries nothing but purpose, outcome, context and agenda.
- **The transcript can try to steer the answer.** Someone joking "Pineapple, this is on topic" is in the state. Put a case like that in the evals.
- **Small talk in spoken transcripts isn't covered** by their docs, so the eval transcripts are what tells us it works.

The question wording, criteria and thresholds all live in one module in `packages/drift`, next to the truth table, so they're easy to audit and tune.

If the evals show Jev can't tell drift from a legitimate tangent, the judge sits behind one interface and Claude can slot in. That costs about $2.40 an hour on Opus 5.5 at `low` effort, against TypeSafe's under 1p.

## Grace period: drifting, warning, pineapple

Not a straight on or off. Drift goes through three stages, and the room can get back on track at any of them:

| Stage | Starts when | On screen |
| --- | --- | --- |
| **Drifting** | Two off-topic checks in a row (an unsure one in between doesn't break the run) | The screen shows the pineapple starting to ripen ("Starting to ripen"). The room gets 45 seconds of drift before the warning. One soft chime plays as the pineapple starts to ripen. |
| **Warning** | Still off topic after 45 seconds | A visual cue that you're in pineapple territory, with a countdown: "Pineapple in 60 seconds unless you get back on topic." |
| **Pineapple** | Still off topic when the countdown runs out | The pineapple lights up and says "Pineapple". It shows again every 60 seconds until the room is back on track. |

- **Back on track** takes one on-topic check from any stage. Once the room is drifting, checks judge only the last 30 seconds, so old off-topic talk doesn't hold it back, and an unsure check counts as back on track when it leans on topic (`towardsOutcome` or `onAgenda` above 0.5, and `smallTalk` not a yes). After recovering, checks never look back past that moment. The timers start from scratch next time.
- **A late tick,** for example from a sleeping tablet, starts the Warning when it lands, so the full 60 second countdown always shows before the judge calls a pineapple.
- **One soft chime.** When the room enters Drifting, as the pineapple starts to ripen, one soft chime plays, so a room that is talking and not looking at the screen still notices. It plays once per drift episode: never on the Warning, a 60 second repeat or a pineapple the room calls. Everything else is visual.
- **The pineapple ripens in colour** from stage to stage. It is green On track, turns green and yellow in Drifting, ripens towards yellow as the Warning countdown runs (the page sets `--ripeness` from 0 to 1) and is fully ripe and lit at the Pineapple. One on-topic check brings back the green one. The colour is decoration, since the words on screen already say the stage.
- **The count** goes up once per pineapple, not on every 60 second repeat.
- **Unsure checks** pause the drift timers, so a muddled stretch of transcript can't light the pineapple on its own.

Every number here (45 s, 60 s, 60 s, two off checks, one recovery check, 0.7, 0.5 and 0.3, the 90 s and 30 s windows, 25 words) lives in one config object in `packages/drift`, so the eval runner can sweep them.

## When someone says "pineapple"

Once the goal is locked, anyone can say "pineapple", just like the original ritual. It only counts when the word is said on its own, at most with a couple of other words ("Pineapple!", "Okay, pineapple."). "Pineapple is the app" or "is Pineapple listening?" don't count, because people talk about the app by name.

- **If the pineapple isn't lit,** it lights straight away, counts as a pineapple called by the room, and the moment is marked: the time, the 45 second window and the last check's judgments. A human caught drift the model missed (or hadn't called yet), which is exactly the label the evals need.
- **If it's already lit,** nothing happens.
- **Forgiven like any other:** once the room is back on topic, one on-topic check clears it.

There is no download. The marks live in memory for the meeting only and go when the tab closes, so this stays inside "never store transcripts". Labelled eval data comes from the eval runner, not from live meetings.

## End of meeting

When the meeting ends, the screen shows that meeting's stats: how many pineapples, how many of those the room called itself, and how long was spent in pineapple territory. Nothing is remembered after the tab closes. No server counter and no `localStorage`.

## The Worker's API

The landing Worker grows a script alongside its static assets, with `assets.run_worker_first` set to `/pineapple/api/*` so it stays same-origin and the existing routes already cover it.

| Route | Does |
| --- | --- |
| `POST /pineapple/api/session` | Returns a single-use AssemblyAI temporary token with `max_session_duration_seconds` set to 1800, and the WebSocket URL. |
| `POST /pineapple/api/brief` | `{ transcript }` → brief JSON from Claude. |
| `POST /pineapple/api/check` | `{ brief, recent }` → the four judgments. The page turns them into on, off or unsure with the truth table in `packages/drift`. |

The routes are open, with no tickets or login. If someone scripts `/brief` for free Claude, we've decided we don't mind. A rate limiting binding caps `/session` per IP so nobody can drain the AssemblyAI credit, and every route caps its request body size.

Secrets: `ANTHROPIC_API_KEY`, `TYPESAFE_API_KEY` and `ASSEMBLYAI_API_KEY` are all org secrets, passed to the Worker on deploy.

The Worker keeps no state at all.

## Privacy

- Audio goes from the browser straight to the speech-to-text provider. The Worker never sees it.
- Transcript text passes through the Worker only to reach the brief and drift models. It is never logged or stored. Worker observability is on, so log statuses and timings only, never request bodies.
- The team is happy for transcript text, internal and client meetings alike, to go to TypeSafe and Anthropic. TypeSafe doesn't train on requests.
- A transcript never leaves the tab except to reach the brief and drift models. There is no download.
- The eval transcripts are real meetings, so they stay local and gitignored, never in this public repo, even though they can be sent to TypeSafe and Anthropic.

## Safety limits

- **Time cap:** 30 minutes, enforced by the page and by AssemblyAI's `max_session_duration_seconds` on the token.
- **Idle stop:** no speech for 10 minutes ends the meeting, since people will leave it on.
- **Check cap:** at most 250 checks per meeting.
- **Budget:** the credit we put into AssemblyAI is the budget. When it runs out, `/session` fails and the page says so. TypeSafe and Claude cost pennies a meeting next to it.

## Speech-to-text provider

Researched on 4 December 2026 from the vendors' live docs and pricing pages. Accuracy figures are the vendors' own unless marked independent.

**Pick: AssemblyAI STT-3.7-Realtime** (released 18 November 2026), at $0.30 an hour plus $0.12 for speaker labels, so about 21p for a 30 minute meeting.

- It does the three things this design leans on: turn events (the signal the brief detection and the drift cadence key off), a temporary browser token with `max_session_duration_seconds` so the 30 minute cap is enforced on their side and a forgotten tab stops itself, and zero retention for streaming audio.
- Accuracy is near the top of the only independent streaming benchmark (Artificial Analysis, June 2026: 4.46% on first partials for its previous model). That benchmark has no far-field meeting audio, so our own recording is the real test.
- Zero retention needs a paid plan with training switched off. Add a card and switch it off in Data Controls before anyone uses it for real.
- Speaker labels are on (`speaker_labels=true`, in beta) for the on-screen transcript only. A turn's label is final when the turn ends, and turns under about a second come back `PENDING`, which shows with no label. The first turn or two of a meeting can get the wrong label, and two people talking over each other count as one. With labels on, AssemblyAI ends turns after 640 to 768 ms of silence.

**Fallback: Soniox stt-rt-v6**, at $0.12 an hour, with the best privacy defaults (real-time audio never stored or trained on) and the same kind of capped temporary key. Its accuracy is the risk (an older model scored 11.9% on the same benchmark), so A/B it against AssemblyAI on one recorded meeting.

**The rest, and why not:**

| Provider | Why not first |
| --- | --- |
| Wispr | Its new model, Canto-2 (23 November 2026), is a dictation model, and nothing says the API serves it. The API is built for one person dictating: commit-based, final text only after a commit, no published price and no spend limits. |
| Deepgram Nova-3 or Flux | Solid fallback ($0.29 promo, $200 free credit, `UtteranceEnd` events, Flux has the best end-of-turn detection), but no meeting-audio evidence. |
| Gladia | €0.68 an hour, more than twice AssemblyAI, and zero retention is enterprise only. |
| ElevenLabs Scribe v3 Live | Quickest to demo since the key is already an org secret, but it logs by default and zero retention is enterprise only, which breaks "never send transcripts anywhere". |
| Gemini live transcribe | Sessions are capped at 10 minutes. |
| OpenAI gpt-live-transcribe | $1.02 an hour, over three times the price for nothing we need. |
| Browser Web Speech API | Free, but it behaves differently in every browser, continuous mode is flaky in Safari, and we can't control where the audio goes. |

### Browser audio

- Capture with `getUserMedia` into an AudioWorklet that outputs 16 kHz PCM. This works the same in Chrome, Safari and Firefox. Most hardware runs at 48 kHz, so read `ctx.sampleRate` and downsample in the worklet. Don't use MediaRecorder: Safari gives mp4/AAC, which doesn't stream.
- Create and `resume()` the AudioContext inside the Start click, since browsers block audio until a user gesture. In Safari, watch `statechange` too: a call or Siri can suspend it.
- The drift chime (`src/client/chime.ts`) plays on that same AudioContext, straight to its destination and never into the mic graph. If there's no context or it won't resume, it stays silent.
- A sleeping screen or a backgrounded tab can kill the mic, worst on iPad. Take a Screen Wake Lock (in every major browser now), take it again on `visibilitychange`, and if the page comes back with a dead mic, show "Click to resume" and rerun `getUserMedia`.
- Browser WebSockets can't set headers, so the temporary token goes in the query string. Keep it single-use and short-lived.
- Try `echoCancellation: false` and `noiseSuppression: false` for a far-field table mic, and compare on a real room.

## Repo layout

| Path | What |
| --- | --- |
| `apps/landing` | The page at `/pineapple/`, which is the product, plus the Worker routes above. |
| `packages/drift` | The state machine, truth table and config. Pure TypeScript, unit tested. |
| `evals/` | The eval runner below. Transcripts and labels sit in a gitignored `evals/transcripts/`. |

## Evals

We have 25 transcripts of our own plan and brief meetings, one a day. They're plain text with no timestamps. Each meeting's job is the same: agree the who, what, where and when of the day, then user stories and an architecture.

1. **Brief.** Give Claude the whole transcript, through the same prompt as `/brief`, and get the brief that meeting should have had. These meetings settle their goal as they go, so reading the whole thing is the only way to get it, and it's also a good test of the brief prompt.
2. **Timing.** Split the transcript into utterances (speaker turns, or sentences where a turn runs long) and give each a made-up time from its word count, at about 150 words a minute. That's close enough for 45 second windows and grace periods.
3. **Replay.** Feed the utterances through `packages/drift` with the real TypeSafe judge, and write out every Warning and Pineapple with the time, the window text and the judgments.
4. **Label.** A human checks a few pineapples per transcript and marks each right or wrong, plus any obvious drift that got no pineapple. That's the baseline.
5. **Tune.** Sweep the thresholds and timings against the labels on 18 transcripts and check the result on the other 7, so we don't tune to cases we've memorised.

Labelled eval data comes from this runner, not from live meetings, since the app keeps no transcripts.

Cost: 25 meetings of about an hour is around 5,000 checks, which is pennies on TypeSafe, plus 25 Claude calls for the briefs.

## Build order

1. Big button page: mic to speech-to-text to live words on screen. This proves browser audio capture, the riskiest bit. Test on iPad Safari early, since it's the fussiest browser.
2. `/session` with token minting, so the key never reaches the browser.
3. Typed brief, Confirming card, then the spoken brief.
4. `/check` plus the state machine with the default numbers.
5. Evals on the transcripts, then tune the numbers and pick the judge.
6. Warning countdown, repeat cue, spoken pineapple, end of meeting stats.
7. Caps, wake lock and idle stop.
8. Swap in the branded UI.

## Still open

Settled on 4 December: internal and client meetings both, visual apart from one soft chime as the room starts to drift, anyone can say "pineapple", 45 seconds of free drift, then a 60 second countdown so the pineapple lights at 1 minute 45 seconds of sustained drift (picked by replaying hand-labelled drift from 18 transcripts), per-meeting stats with nothing stored, the AssemblyAI credit as the budget, transcripts can go to TypeSafe and Anthropic, meetings are capped at 30 minutes, and the routes are open with no meeting tickets.

Assumed, shout if wrong:

- A spoken "pineapple" lights the pineapple as well as marking the moment.
- Repeats every 60 seconds don't add to the count.
- There is no end of meeting download. Room-called pineapple marks live in memory for the meeting only, and labelled eval data comes from the eval runner.

Only answered by building and testing:

- Whether TypeSafe can tell a fair tangent from real drift (the evals).
- How fast TypeSafe answers.
- AssemblyAI accuracy with one mic in a real room, with the browser's echo cancellation and noise suppression on and off.
- Whether AssemblyAI reliably hears the word "pineapple" across a room.
- Whether the mic survives on iPad Safari when the screen dims or the tab goes into the background.

Admin: AssemblyAI credit with training switched off, a TypeSafe rate limit that covers a few meetings at once, and nothing else: all three keys are org secrets.
