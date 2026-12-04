# Evals

Replays our own plan and brief meetings through the real drift machine and the real judges, so we can see when Pineapple would have lit up and tune the numbers against human labels.

The transcripts are real meetings, so they live in the gitignored `evals/transcripts/`, and every result lives in the gitignored `evals/out/`. Nothing from either belongs in a commit, a PR or a card comment.

## Getting transcripts

Put one plain text file per meeting in `evals/transcripts/`, named `<name>.txt`. Turns are marked `Me:` and `Them:` (what Superthread's transcript pages use), and everything before the first marker is ignored. The pages are HTML, so strip the tags first, for example:

```sh
st pages get <page id> -o json | jq -r .content \
  | sed -e 's/<\/p>/\n/g' -e 's/<[^>]*>//g' > evals/transcripts/day25-plan.txt
```

## Running it

From the repo root, with `ANTHROPIC_API_KEY` and `TYPESAFE_API_KEY` in `.env`:

```sh
pnpm --filter @day25/evals start
```

For each transcript it:

1. Splits it into utterances (speaker turns, or sentence groups of up to 40 words when a turn is long) and times them at 150 words a minute.
2. Writes the brief with `writeBrief` over the whole transcript. The brief is cached in `evals/out/<name>/brief.json`; pass `--fresh` to write it again.
3. Starts the machine with that brief already locked, then replays the utterances with the real `judgeDrift`. Checks follow the machine's own cadence, each answer lands 2 seconds after it was asked, and the 30 minute cap, idle stop and check cap are switched off because the meetings run longer than that.
4. Writes `evals/out/<name>/report.md` (every Warning and Pineapple with its time, window and judgments) and `result.json`, then `evals/out/summary.md`.

About 30 percent of the transcripts are held out for testing, picked by hashing their names, so the same ones are held out every run and as more transcripts arrive. `evals/out/held-out.json` records which. Tune on the others, and look at the held out ones only to check the result.

Spoken "pineapple"s are ignored by default, because in our own plan meetings the word is usually the product's name, not someone calling drift. Pass `--room-calls` to count them, for transcripts downloaded from real Pineapple meetings where each one marks drift the judge missed.

## Labelling

Open a report and mark each Warning and Pineapple `right` or `wrong` by editing its `Label` line. Read the window under it and the judgments, then decide as if you were in the room.

- **Right:** the room really had drifted: small talk, or a tangent nobody was steering back from. A warning or pineapple on a fair tangent that served the goal is wrong.
- **Wrong:** the room was working on the goal, or someone was already steering back.
- **Missed drift:** if you read a stretch of the transcript that was clearly off topic for a couple of minutes and got no Warning, add a line at the bottom of the report: `Missed: <time>, <one phrase on what it was>`.
- A spoken "pineapple" that isn't a call (the product's name, a joke) is wrong. One that was a real call the model hadn't made is a missed drift the model should have caught.

Labels stay in `evals/out/` with the reports.

## Timings

The judge and the timings fail in different ways, so they are tuned apart. Label where each meeting really drifted, then replay those labels through the drift machine with a judge that knows the answer. That shows what the current grace periods would flag, how long each pineapple takes to clear, and what other grace periods would do.

```sh
pnpm --filter @day25/evals timings
```

The first run writes `evals/out/<name>/utterances.txt`, the transcript as numbered utterances on the replay clock. Label each drift stretch in the gitignored `evals/labels/<name>.json`. Labels describe real meetings, so like the transcripts they never go in a commit:

```json
{ "spans": [{ "from": 12, "to": 30, "kind": "smallTalk", "tiesBack": false, "note": "weekend plans" }] }
```

`from` and `to` are inclusive utterance numbers. `kind` is `smallTalk`, `setup` (tech or logistics that isn't the meeting's work), `tangent` or `story`. Set `tiesBack` on a story or analogy that lands back on the goal.

- **Stories:** a story or analogy is drift while it's told. Up to about a minute, a warning is right, but it shouldn't become a pineapple if it ties back.
- **Old names:** talk about another era can sound off topic when it isn't, like hostile takeovers being the old name for private equity.
- **Deliberate tangents:** a tangent on purpose, like filming content, is still drift.
- **Not drift:** ideation that serves the goal, wild ideas for the client included, and explaining a concept the solution needs.

Run it again to write `evals/out/timings.md` (every transcript, how long drift lasts, recovery, other grace periods) and `evals/out/<name>/timings.md` (every stretch, what it reached, when the machine was back on track, and what the real judge did there).

## Comparing judges

With the drift labels in place, try a different judge against them:

```sh
pnpm --filter @day25/evals compare baseline window45 atomic
```

Each name is a variant from `src/variants.ts`: different questions, state or windows for TypeSafe, or a different config for the machine. A variant replays the tuning transcripts with the real judge and is scored against what a judge that knows the labels would do with the same timings: the warnings and pineapples it caught, the ones it raised outside any labelled drift, and the pineapples it lit on stories that tied back. `--split=held-out` scores the held out transcripts instead, once a variant has been picked. Results go to `evals/out/compare-<split>.md`, with every variant run so far side by side.

Every plan and brief meeting has the same shape: the day's problem, then the 5 Ws, ideas on the board, honing in on one, user stories, architecture and dividing up the work. The `planBrief` variants give the judge that brief instead of the one Claude wrote from the whole transcript, built from each day's problem in the gitignored `evals/labels/problems.json` (`{ "<transcript>": "Day N, \"<problem>\": <a sentence or two>" }`). The grading page uses them too.

TypeSafe answers are cached in `evals/out/cache/` by their exact request, so a variant that only changes code or thresholds costs nothing, and a crashed run picks up where it left off.

## Grading windows

The drift labels were a first pass, and the judges disagree with them on a lot of windows. To settle who's right, grade those windows yourself:

```sh
pnpm --filter @day25/evals grade
```

It serves a page at http://localhost:4545/ on your machine only, since the windows are real meetings. It samples 150 windows well inside labelled drift and 150 clearly on topic from the tuning transcripts (it needs a `window45` compare run), has TypeSafe and Claude judge each one, then shows you every window where any of them disagree with the labels, plus 30 where they all agree as a control. You see the brief and the 45 seconds, nothing else. Grades save to the gitignored `evals/labels/window-grades.json` as you go, and the results view shows how often the labels and each judge agreed with you.
