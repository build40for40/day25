import { describe, expect, it } from 'vitest';
import { callsPineapple, countWords, recentWindow, saysLetsGo, type Heard } from './words';

function heard(text: string, heardAtMs: number): Heard {
  return { utterance: { text, startMs: heardAtMs - 1000, endMs: heardAtMs }, heardAtMs };
}

describe('countWords', () => {
  it('counts words split on any whitespace', () => {
    expect(countWords('  one two\nthree  ')).toBe(3);
    expect(countWords('   ')).toBe(0);
  });
});

describe('callsPineapple', () => {
  it.each([
    'Pineapple!',
    'Okay, PINEAPPLE.',
    'pineapple pineapple',
    'Pineapples, guys!',
    'Come on, pineapple.',
    'Okay, pineapple. Can we get back to the names please?',
  ])('calls drift on %s', (text) => {
    expect(callsPineapple(text, 4)).toBe(true);
  });

  it.each([
    "Let's see if Pineapple notices we're talking about football.",
    'Pineapple is the app we are building',
    'Is pineapple listening?',
    "Pineapple, let's go.",
    'pineapplejuice',
    'okay so yeah right pineapple',
  ])('ignores %s', (text) => {
    expect(callsPineapple(text, 4)).toBe(false);
  });
});

describe('saysLetsGo', () => {
  it.each(["Pineapple, let's go!", 'pineapple lets go', 'Right. Pineapple. Let’s go.'])('matches %s', (text) => {
    expect(saysLetsGo(text)).toBe(true);
  });

  it.each(["let's go, pineapple", 'pineapple', 'pineapple, let us begin'])('ignores %s', (text) => {
    expect(saysLetsGo(text)).toBe(false);
  });
});

describe('recentWindow', () => {
  it('keeps only utterances heard within the window', () => {
    const window = recentWindow([heard('old', 0), heard('edge', 10_000), heard('new', 99_000)], 100_000, 90_000, 400);
    expect(window.map((u) => u.text)).toEqual(['edge', 'new']);
  });

  it('drops the oldest utterances past the word cap', () => {
    const window = recentWindow([heard('a b c', 1), heard('d e', 2), heard('f g', 3)], 3, 90_000, 4);
    expect(window.map((u) => u.text)).toEqual(['d e', 'f g']);
  });

  it('keeps the last words of one utterance longer than the cap', () => {
    const window = recentWindow([heard('a b c d e', 1)], 1, 90_000, 2);
    expect(window.map((u) => u.text)).toEqual(['d e']);
  });
});
