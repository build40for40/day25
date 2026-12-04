import { describe, expect, it } from 'vitest';
import { answer, verdictFor } from './truth';
import type { Judgments } from './types';

const YES = 0.9;
const NO = 0.1;
const MAYBE = 0.5;

function judgments(overrides: Partial<Judgments>): Judgments {
  return { towardsOutcome: YES, onAgenda: YES, smallTalk: NO, steeringBack: NO, ...overrides };
}

describe('answer', () => {
  it('reads yes above 0.7, no below 0.3 and unsure in between', () => {
    expect(answer(0.71)).toBe('yes');
    expect(answer(0.7)).toBe('unsure');
    expect(answer(0.3)).toBe('unsure');
    expect(answer(0.29)).toBe('no');
  });

  it('takes its thresholds from the config', () => {
    expect(answer(0.6, { yesAbove: 0.5, noBelow: 0.2 })).toBe('yes');
  });
});

describe('verdictFor', () => {
  it.each([
    ['small talk is off topic', { smallTalk: YES }, 'off'],
    ['away from outcome and agenda is off topic', { towardsOutcome: NO, onAgenda: NO }, 'off'],
    ['away from the outcome with no agenda is off topic', { towardsOutcome: NO, onAgenda: null }, 'off'],
    ['steering back excuses small talk', { smallTalk: YES, steeringBack: YES }, 'unsure'],
    ['steering back excuses leaving the goal', { towardsOutcome: NO, onAgenda: NO, steeringBack: YES }, 'unsure'],
    ['towards the outcome without small talk is on topic', { onAgenda: NO }, 'on'],
    ['on the agenda without small talk is on topic', { towardsOutcome: NO }, 'on'],
    ['towards the outcome with no agenda is on topic', { onAgenda: null }, 'on'],
    ['unsure small talk is unsure', { smallTalk: MAYBE }, 'unsure'],
    ['unsure everything is unsure', { towardsOutcome: MAYBE, onAgenda: MAYBE, smallTalk: MAYBE }, 'unsure'],
    ['away from the outcome but unsure on the agenda is unsure', { towardsOutcome: NO, onAgenda: MAYBE }, 'unsure'],
  ] as const)('%s', (_name, overrides, verdict) => {
    expect(verdictFor(judgments(overrides))).toBe(verdict);
  });
});
