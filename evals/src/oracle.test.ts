import type { Brief, Utterance } from '@day25/drift';
import { describe, expect, it } from 'vitest';
import { attribute, flags, oracleJudge, recoveryMs, timeSpans, type DriftSpan } from './oracle';
import { replay, replayConfig } from './replay';

const brief: Brief = { purpose: 'Plan the day', outcome: 'A plan', context: '', agenda: [] };
const offset = replayConfig.confirmMs;

const talk = (count: number): Utterance[] =>
  Array.from({ length: count }, (_, i) => ({
    text: 'one two three four five six seven eight nine ten eleven twelve',
    startMs: i * 5000,
    endMs: (i + 1) * 5000,
  }));

const span = (from: number, to: number, extra: Partial<DriftSpan> = {}): DriftSpan => ({
  from,
  to,
  kind: 'smallTalk',
  tiesBack: false,
  note: '',
  ...extra,
});

async function replayLabels(utterances: Utterance[], labels: DriftSpan[]) {
  const spans = timeSpans(labels, utterances, offset);
  const result = await replay(utterances, brief, oracleJudge(spans));
  const machineFlags = flags(result.stages);
  return { spans, machineFlags, results: attribute(spans, machineFlags) };
}

describe('timeSpans', () => {
  it('times a span from its first utterance start to its last utterance end, on the replay clock', () => {
    expect(timeSpans([span(2, 4)], talk(6), offset)[0]).toMatchObject({ startMs: offset + 10_000, endMs: offset + 25_000 });
  });
});

describe('labelled replay', () => {
  it('stays quiet on a short story', async () => {
    const { results } = await replayLabels(talk(60), [span(10, 13, { kind: 'story', tiesBack: true })]);
    expect(results[0]!.peak).toBe('none');
  });

  it('warns on a minute of drift without lighting the pineapple', async () => {
    const { results } = await replayLabels(talk(60), [span(10, 25)]);
    expect(results[0]!.peak).toBe('warning');
  });

  it('lights the pineapple on long drift and measures recovery from the end of the drift', async () => {
    const { machineFlags, results } = await replayLabels(talk(120), [span(10, 50)]);
    expect(results[0]!.peak).toBe('pineapple');
    const recovery = recoveryMs(machineFlags[0]!, results)!;
    expect(recovery).toBeGreaterThan(0);
    expect(recovery).toBeLessThan(60_000);
  });

  it('marks a stretch that follows straight on while the flag is still up as merged', async () => {
    const { results } = await replayLabels(talk(120), [span(10, 40), span(41, 50)]);
    expect(results.map((r) => r.mergedWithPrevious)).toEqual([false, true]);
  });
});
