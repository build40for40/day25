import { readFile } from 'node:fs/promises';
import { verdictFor, type Brief, type Utterance, type Verdict } from '@day25/drift';
import { askTypeSafe, driftRequest, judgmentsFrom, type JudgesEnv } from '@day25/judges';
import { cached } from './cache';
import { claudeOffTopic } from './claude-judge';
import { pickHeldOut } from './holdout';
import { outDir, readBrief, readLabels, transcriptNames, transcriptsDir } from './labelled';
import { readPlanBrief } from './plan-brief';
import { replayConfig } from './replay';
import { toUtterances } from './utterances';

export const WINDOW_MS = 45_000;
const DEEP_MS = 20_000;
const CLEAR_BEFORE_MS = 30_000;
const CLEAR_AFTER_MS = 45_000;
const PER_SIDE = 150;

export interface SampledWindow {
  id: string;
  transcript: string;
  atMs: number;
  brief: Pick<Brief, 'purpose' | 'outcome' | 'agenda'>;
  lines: string[];
  label: 'drift' | 'onTopic';
  claude: 'off' | 'on';
  typesafe: Verdict;
}

const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

export async function sampleWindows(env: JudgesEnv): Promise<SampledWindow[]> {
  const names = await transcriptNames();
  const heldOut = pickHeldOut(names);
  const pool: Omit<SampledWindow, 'claude' | 'typesafe'>[] = [];
  const recents = new Map<string, { brief: Brief; recent: Utterance[] }>();

  for (const transcript of names.filter((n) => !heldOut.has(n))) {
    const utterances = toUtterances(await readFile(new URL(`${transcript}.txt`, transcriptsDir), 'utf8'));
    const spans = await readLabels(transcript, utterances);
    const planned = await readPlanBrief(transcript);
    const written = await readBrief(transcript);
    const brief = planned ?? (written ? { ...written, context: '' } : null);
    const run = await readFile(new URL(`variants/window45/${transcript}.json`, outDir), 'utf8').catch(() => null);
    if (!spans || !brief || !run) continue;
    const onClock = utterances.map((u) => ({ ...u, startMs: u.startMs + replayConfig.confirmMs, endMs: u.endMs + replayConfig.confirmMs }));

    for (const { atMs } of (JSON.parse(run) as { checkLog: { atMs: number }[] }).checkLog) {
      const recent = onClock.filter((u) => u.endMs > atMs - WINDOW_MS && u.endMs <= atMs);
      if (recent.length === 0) continue;
      const deep = spans.some((s) => atMs > s.startMs + DEEP_MS && atMs <= s.endMs && !(s.kind === 'story' && s.tiesBack));
      const clear = !spans.some((s) => atMs > s.startMs - CLEAR_BEFORE_MS && atMs <= s.endMs + CLEAR_AFTER_MS);
      if (!deep && !clear) continue;
      const id = `${transcript}@${atMs}`;
      recents.set(id, { brief, recent });
      pool.push({
        id,
        transcript,
        atMs,
        brief: { purpose: brief.purpose, outcome: brief.outcome, agenda: brief.agenda },
        lines: recent.map((u) => u.text),
        label: deep ? 'drift' : 'onTopic',
      });
    }
  }

  const random = seeded(42);
  const shuffled = pool.map((w) => ({ w, key: random() })).sort((a, b) => a.key - b.key).map(({ w }) => w);
  const chosen = [
    ...shuffled.filter((w) => w.label === 'drift').slice(0, PER_SIDE),
    ...shuffled.filter((w) => w.label === 'onTopic').slice(0, PER_SIDE),
  ];

  const sampled: SampledWindow[] = [];
  for (let i = 0; i < chosen.length; i += 10) {
    const batch = await Promise.all(
      chosen.slice(i, i + 10).map(async (w) => {
        const { brief, recent } = recents.get(w.id)!;
        const body = driftRequest(brief, recent);
        const typesafe = verdictFor(judgmentsFrom(await cached(body, () => askTypeSafe(body, env)), body));
        const claude: 'off' | 'on' = (await claudeOffTopic(brief, recent, env)) ? 'off' : 'on';
        return { ...w, typesafe, claude };
      }),
    );
    sampled.push(...batch);
  }
  return sampled;
}

export const disputed = (w: SampledWindow) =>
  (w.label === 'drift') !== (w.claude === 'off') || (w.label === 'drift') !== (w.typesafe === 'off');
