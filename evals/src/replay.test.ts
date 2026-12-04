import type { Brief, Judgments, Utterance } from '@day25/drift';
import { describe, expect, it } from 'vitest';
import { replay } from './replay';

const brief: Brief = { purpose: 'Plan the day', outcome: 'A plan', context: '', agenda: [] };
const OFF: Judgments = { towardsOutcome: 0.1, onAgenda: null, smallTalk: 0.9, steeringBack: 0.1 };
const ON: Judgments = { towardsOutcome: 0.9, onAgenda: null, smallTalk: 0.1, steeringBack: 0.1 };

const talk = (count: number, text = 'one two three four five six seven eight nine ten eleven twelve'): Utterance[] =>
  Array.from({ length: count }, (_, i) => ({ text, startMs: i * 5000, endMs: (i + 1) * 5000 }));

describe('replay', () => {
  it('walks sustained drift through a warning to a pineapple at 2m15s', async () => {
    const result = await replay(talk(60), brief, async () => OFF);
    expect(result.episodes.map((e) => e.kind)).toEqual(['warning', 'pineapple']);
    const [warning, pineapple] = result.episodes;
    expect(pineapple!.atMs - warning!.atMs).toBe(90_000);
    expect(result.pineapples).toBe(1);
    expect(result.verdicts.off).toBe(result.checks);
  });

  it('stays quiet when every check is on topic', async () => {
    const result = await replay(talk(60), brief, async () => ON);
    expect(result.episodes).toEqual([]);
  });

  it('ignores a spoken pineapple by default', async () => {
    const utterances = [...talk(4), { text: 'pineapple', startMs: 20_000, endMs: 21_000 }];
    const result = await replay(utterances, brief, async () => ON);
    expect(result.episodes).toEqual([]);
    expect(result.calledByRoom).toBe(0);
  });

  it('counts a spoken pineapple as called by the room when room calls are on', async () => {
    const utterances = [...talk(4), { text: 'pineapple', startMs: 20_000, endMs: 21_000 }];
    const result = await replay(utterances, brief, async () => ON, { config: { roomCalls: true } });
    expect(result.episodes).toMatchObject([{ kind: 'pineapple', calledByRoom: true }]);
    expect(result.calledByRoom).toBe(1);
  });

  it('survives a failing judge', async () => {
    const result = await replay(talk(20), brief, async () => {
      throw new Error('down');
    });
    expect(result.failedChecks).toBeGreaterThan(0);
    expect(result.episodes).toEqual([]);
  });
});
