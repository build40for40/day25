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
