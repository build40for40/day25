# Pineapple architecture

A proposal for Day 25, written on Friday 4 December 2026 before any code. It follows the MVP in `AGENTS.md`: web app on an iPhone or iPad, no database, no login, transcripts never stored.

## The short version

The phone on the table does almost all of the work. It captures the room, streams audio straight to the speech-to-text provider with a short-lived token, keeps the transcript in memory, and runs the meeting's state machine. The `day25` Worker never touches audio. It holds the API keys, mints tokens, and answers two questions when the page asks: "has someone given the brief yet?" and "is the room still on topic?".

Because the page asks and the Worker answers, lighting the pineapple is just the response to a `fetch`. There's no push channel to build for the MVP.

```mermaid
flowchart LR
  subgraph phone["iPhone or iPad, Safari"]
    mic["Mic + AudioWorklet"] --> stt_ws["STT WebSocket"]
    stt_ws --> buffer["Transcript buffer, memory only"]
    buffer --> machine["Meeting state machine"]
    machine --> ui["Big button + pineapple"]
  end

  subgraph worker["day25 Worker, /day25/api/*"]
    session["POST /session"]
    brief["POST /brief"]
    check["POST /check"]
    stats["POST /pineapple, GET /stats"]
  end

  stt[("AssemblyAI realtime")]
  claude[("Claude")]
  judge[("Drift judge")]
  counter[("Counter Durable Object")]

  machine -- "start" --> session
  session -- "STT token + meeting ticket" --> machine
  stt_ws <-- "audio up, words down" --> stt
  machine -- "briefing transcript" --> brief --> claude
  machine -- "brief + last 90 s" --> check --> judge
  machine -- "pineapple lit" --> stats --> counter
```

## The meeting, as a state machine

The brief's two activations are the two halves of this: **Briefing** is chaos mode (listening, no goal yet) and everything from **On track** onwards is goal set.

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Briefing: tap Start, mic granted
  Briefing --> Confirming: purpose and outcome heard
  Briefing --> Confirming: brief typed or pasted
  Briefing --> Confirming: "pineapple, let's go" or tap Lock in
  Confirming --> Briefing: tap Edit
  Confirming --> OnTrack: 10 s pass or tap Go
  OnTrack --> Wobbling: a check says off topic
  Wobbling --> OnTrack: next check is on topic
  Wobbling --> Pineapple: off topic for the whole grace period
  Pineapple --> OnTrack: two on-topic checks in a row
  OnTrack --> Ended: Stop, time cap or budget
  Wobbling --> Ended: Stop, time cap or budget
  Pineapple --> Ended: Stop, time cap or budget
```

The machine lives in `packages/drift` as plain TypeScript with no browser or network code, so the page, the unit tests and the eval runner all drive the same thing. It takes events (`utterance`, `briefResult`, `checkResult`, `tick`, `tap`) and returns the new state plus any side effects to run (`requestBrief`, `requestCheck`, `countPineapple`).

## Activation: knowing when the brief is done

There are four ways to lock in the goal, and any one of them is enough:

1. **Typed or pasted brief.** Instant, and the most reliable. Build this path first.
2. **Spoken brief, detected.** The main event, described below.
3. **A spoken trigger phrase**, like "pineapple, let's go". Matched in code on the transcript, no AI involved.
4. **The big button** ("Lock it in"), for when the AI hasn't picked it up but the room knows it's done.

### Detecting a spoken brief

While in Briefing, the page sends the briefing transcript so far to `POST /brief` whenever a speaker finishes a turn (the provider's end-of-utterance event) and at least 15 new words have arrived since the last call. Only one call runs at a time, and never more than one every 5 seconds.

`/brief` asks Claude for structured output, generated, not judged, because the playback needs the goal in words:

```json
{
  "purpose": "Pick the launch name for the spring campaign",
  "outcome": "One name everyone signs off on, plus a runner-up",
  "agenda": ["Recap the shortlist", "Vote", "Next steps"],
  "attendees": ["Sam", "Priya", "client team"],
  "purposeStated": true,
  "outcomeStated": true
}
```

Code, not the model, decides when the brief is ready: `purposeStated && outcomeStated`, and the speaker has finished their turn. Agenda and attendees are optional extras that help the drift check later. The prompt says plainly that the first minutes of a meeting are often small talk and that only statements about what this meeting is for count, since pre-meeting chatter is the main false positive.

### Playback before it starts

Confirming shows the room what Pineapple understood ("Here to: pick the launch name. Done when: one name everyone signs off on.") for 10 seconds with an Edit button, then starts. That answers the open question about playing back the brief: yes, because it's cheap, and it gives the room a natural moment to fix a misheard goal before it turns into false pineapples for an hour.

If nothing is ready after 5 minutes, Pineapple stays in chaos mode and shows a nudge: "Tell me what this meeting is for and what done looks like."

## Chunking: when to check for drift

- **The atoms are finalised utterances** from the speech-to-text provider, with text, start and end times, and a speaker label if diarization is on. Interim results are only for showing live words on screen.
- **Each check judges a window, not a chunk:** the last 90 seconds of utterances, capped at about 400 words. One line about lunch isn't drift. Ninety seconds of it is.
- **Cadence:** check at the end of a turn once 25 new words have arrived, or every 20 seconds during a long monologue. One check in flight at a time.
- **No speech, no checks.** Silence isn't drift and shouldn't cost money.

That works out at roughly 3 checks a minute in a busy meeting, about 200 an hour.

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

"Too much chitchat counts as drift" from the brief is the `smallTalk` row. `steeringBack` gives the speaker the grace to recover without the pineapple jumping in.

**Which model:** TypeSafe's Jev is built for exactly this shape (yes-or-no questions with calibrated probabilities, many of them, cheaply), and `TYPESAFE_API_KEY` is already an org secret. Claude Opus 5.5 at `low` effort with structured outputs is the comparison. At about 1,500 input and 300 output tokens a check, 200 checks an hour on Opus 5.5 is roughly $2.40 an hour. Claude Haiku 5.5 would be about a fortieth of that, so whether to drop to it is a call to make after the evals, not before. Both judges sit behind one interface, and the evals pick.

## The fire alarm: grace period and hysteresis

- The first off-topic check moves to **Wobbling** and starts a grace timer. Nothing changes on screen.
- The pineapple lights when every check for **45 seconds** (and at least two checks) says off topic. That's one pineapple on the count.
- It goes out after **two on-topic checks in a row**, and the grace timer starts from scratch next time.

Every number here (45 s, two checks, 0.7 and 0.3, the 90 s window, 25 words) lives in one config object in `packages/drift`, so the eval runner can sweep them.

## The Worker's API

The landing Worker grows a script alongside its static assets, with `assets.run_worker_first` set to `/day25/api/*` so it stays same-origin and the existing routes already cover it.

| Route | Does |
| --- | --- |
| `POST /day25/api/session` | Returns a single-use AssemblyAI temporary token with `max_session_duration_seconds` set to 5400, and a meeting ticket: an HMAC-signed `{ meetingId, startedAt, exp }` with `exp` 90 minutes out. |
| `POST /day25/api/brief` | `{ ticket, transcript }` → brief JSON from Claude. |
| `POST /day25/api/check` | `{ ticket, brief, recent }` → the four judgments and the off, on or unsure verdict. |
| `POST /day25/api/pineapple` | `{ ticket }` → adds one to today's count. |
| `GET /day25/api/stats` | Today's and yesterday's pineapple counts, by UK date. |

Every route but `/stats` refuses an expired ticket, and a rate limiting binding caps requests per IP.

Secrets: `ANTHROPIC_API_KEY` and `TYPESAFE_API_KEY` are already org secrets. `ASSEMBLYAI_API_KEY` and the ticket signing key (`TICKET_SECRET`) are new repo secrets.

The stats counter is the one bit of state: a single Durable Object holding a count per UK date. It stores numbers only, never text, so it stays inside "no database" in spirit. Per-device counts in `localStorage` are the fallback if we'd rather have no server state at all.

## Privacy

- Audio goes from the phone straight to the speech-to-text provider. The Worker never sees it.
- Transcript text passes through the Worker only to reach the brief and drift models. It is never logged or stored. Worker observability is on, so log statuses and timings only, never request bodies.
- Use each provider's no-retention and no-training options.
- The eval transcripts are real meetings, so they stay local and gitignored, never in this public repo.

## Safety limits

- **Time cap:** 90 minutes, enforced by the page and by the ticket expiry on the Worker.
- **Idle stop:** no speech for 10 minutes ends the meeting, since people will leave it on.
- **Check cap:** at most 400 checks per meeting.
- **Spend limits** set on the provider accounts, so a bug can't run up a bill overnight.

## Speech-to-text provider

Researched on 4 December 2026 from the vendors' live docs and pricing pages. Accuracy figures are the vendors' own unless marked independent.

**Pick: AssemblyAI STT-3.7-Realtime** (released 18 November 2026), at $0.30 an hour, so about 45p for a 90 minute meeting.

- It's the only streaming model pitched at live meetings, and the only one with a published result on far-field meeting audio (6.3% diarization error on NOTSOFAR, vendor-reported).
- Its turn events are exactly the end-of-utterance signal that the brief detection and the drift cadence key off.
- The temporary token takes `max_session_duration_seconds`, so the 90 minute cap is enforced on their side too, and a forgotten iPad stops itself.
- Streaming audio gets zero retention once training is opted out, which needs a paid plan. Add a card and switch it off in Data Controls before anyone uses it for real.
- Leave speaker labels off at first (+$0.12 an hour). The drift check needs the words, not who said them.

**Fallback: Soniox stt-rt-v6**, at $0.12 an hour with diarization included and the best privacy defaults (real-time audio never stored or trained on). Its accuracy is the risk, so A/B it against AssemblyAI on one recorded meeting.

**The rest, and why not:**

| Provider | Why not first |
| --- | --- |
| Wispr | Its new model, Canto-2 (23 November 2026), is a dictation model, and nothing says the API serves it. The API is built for one person dictating: commit-based, final text only after a commit, no diarization, no published price and no spend limits. |
| Deepgram Nova-3 or Flux | Solid fallback ($0.29 promo, $200 free credit, `UtteranceEnd` events, Flux has the best end-of-turn detection), but no meeting-audio evidence. |
| Gladia | No streaming diarization, €0.68 an hour, zero retention is enterprise only. |
| ElevenLabs Scribe v3 Live | Quickest to demo since the key is already an org secret, but it logs by default and zero retention is enterprise only, which breaks "never send transcripts anywhere". |
| Gemini live transcribe | Sessions are capped at 10 minutes. |
| OpenAI gpt-live-transcribe | $1.02 an hour, no diarization. |
| Safari Web Speech | Free, but continuous mode is flaky on iOS and we can't control where the audio goes. |

### iOS Safari audio

- Capture with `getUserMedia` into an AudioWorklet that outputs 16 kHz PCM. iOS hardware usually runs at 48 kHz, so read `ctx.sampleRate` and downsample in the worklet. MediaRecorder on iOS gives mp4/AAC, which doesn't stream.
- Create and `resume()` the AudioContext inside the Start tap, and watch `statechange`: a call or Siri can suspend it.
- Locking the screen kills the mic. Take a Screen Wake Lock (iOS Safari 16.4+), take it again on `visibilitychange`, and if the page comes back with a dead mic, show "Tap to resume" and rerun `getUserMedia`.
- Browser WebSockets can't set headers, so the temporary token goes in the query string. Keep it single-use and short-lived.
- Try `echoCancellation: false` and `noiseSuppression: false` for a far-field table mic, and compare on a real room.

## Repo layout

| Path | What |
| --- | --- |
| `apps/landing` | The page at `/day25/`, which is the product, plus the Worker routes above. |
| `packages/drift` | The state machine, truth table and config. Pure TypeScript, unit tested. |
| `evals/` | Replays the transcripts with their timestamps through `packages/drift` and the real judge, and reports where the pineapple would light against the human labels. Transcripts are read from a gitignored folder. |

## Build order

1. Big button page: mic to speech-to-text to live words on screen. This proves the iOS audio path, the riskiest bit.
2. `/session` with token minting, so the key never reaches the browser.
3. Typed brief, Confirming card, then the spoken brief.
4. `/check` plus the state machine with the default numbers.
5. Evals on the transcripts, then tune the numbers and pick the judge.
6. Caps, wake lock, idle stop and the stats counter.
7. Swap in the branded UI.

## What this adds to the open questions

- Is a counts-only Durable Object fine for the global pineapple stats, or should stats be per device?
- The 45 second grace period is a guess. What does a Brand Director think is a fair amount of drift before someone says pineapple?
- Showing Wobbling as a faint cue would help us tune live on stream, but may make the room self-conscious. Debug only?
