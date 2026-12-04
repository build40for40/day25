import type { Utterance } from '@day25/drift';
import { describe, expect, it } from 'vitest';
import { flags, oracleJudge, timeSpans, type DriftSpan } from './oracle';
import { replay, replayConfig } from './replay';
import { score } from './score';

const brief = { purpose: 'Plan the day', outcome: 'A plan', context: '', agenda: [] };
const talk = (count: number): Utterance[] =>
  Array.from({ length: count }, (_, i) => ({
    text: 'one two three four five six seven eight nine ten eleven twelve',
    startMs: i * 5000,
    endMs: (i + 1) * 5000,
  }));
const span = (from: number, to: number, extra: Partial<DriftSpan> = {}): DriftSpan => ({
  from,
  to,
  kind: 'tangent',
  tiesBack: false,
  note: '',
  ...extra,
});

async function scoreAgainst(labels: DriftSpan[], truth: DriftSpan[]) {
  const utterances = talk(150);
  const spans = timeSpans(truth, utterances, replayConfig.confirmMs);
  const ideal = flags((await replay(utterances, brief, oracleJudge(spans))).stages);
  const real = await replay(utterances, brief, oracleJudge(timeSpans(labels, utterances, replayConfig.confirmMs)));
  return score(real, ideal, spans, replayConfig.windowMs);
}

describe('score', () => {
  it('catches every ideal alert when the judge agrees with the labels', async () => {
    const result = await scoreAgainst([span(10, 50)], [span(10, 50)]);
    expect(result).toMatchObject({ idealWarnings: 1, warningsCaught: 1, idealPineapples: 1, pineapplesCaught: 1 });
    expect(result).toMatchObject({ falseWarnings: 0, falsePineapples: 0, offOnTopic: 0 });
  });

  it('counts alerts away from labelled drift as false and the labelled drift as missed', async () => {
    const result = await scoreAgainst([span(90, 130)], [span(10, 50)]);
    expect(result).toMatchObject({ warningsCaught: 0, pineapplesCaught: 0, falseWarnings: 1, falsePineapples: 1 });
  });

  it('counts a pineapple on a story that ties back', async () => {
    const story = span(10, 50, { kind: 'story', tiesBack: true });
    expect((await scoreAgainst([story], [story])).tiedBackPineapples).toBe(1);
  });
});
