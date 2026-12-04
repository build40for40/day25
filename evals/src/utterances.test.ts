import { describe, expect, it } from 'vitest';
import { splitLongTurn, splitTurns, toUtterances } from './utterances';

describe('splitTurns', () => {
  it('splits on speaker labels and drops them', () => {
    expect(splitTurns('Me: Hello there. Them: Hi back. Me: Okay.')).toEqual(['Hello there.', 'Hi back.', 'Okay.']);
  });
});

describe('splitLongTurn', () => {
  it('keeps short turns whole and splits long ones on sentence ends', () => {
    expect(splitLongTurn('One two three.', 5)).toEqual(['One two three.']);
    expect(splitLongTurn('One two three. Four five six. Seven.', 5)).toEqual(['One two three.', 'Four five six. Seven.']);
  });
});

describe('toUtterances', () => {
  it('times utterances at 150 words a minute, back to back', () => {
    const words = Array.from({ length: 150 }, () => 'word').join(' ');
    const [first, second] = toUtterances(`Me: ${words}. Them: ${words}.`);
    expect(first).toMatchObject({ startMs: 0, endMs: 60_000 });
    expect(second).toMatchObject({ startMs: 60_000, endMs: 120_000 });
  });
});
