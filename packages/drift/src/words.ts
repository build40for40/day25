import type { Utterance } from './types';

export interface Heard {
  utterance: Utterance;
  heardAtMs: number;
}

const PINEAPPLE = /^pineapples?$/;
const LOCK_PHRASE = /\bpineapple\b[\s,.!?;:-]*\blet[’']?s\s+go\b/i;
const INTERJECTIONS = new Set([
  'ah',
  'alright',
  'come',
  'erm',
  'everyone',
  'folks',
  'guys',
  'hey',
  'oh',
  'oi',
  'ok',
  'okay',
  'on',
  'people',
  'please',
  'right',
  'so',
  'team',
  'uh',
  'um',
  'well',
  'yeah',
  'yes',
]);

export function wordsIn(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

export function countWords(text: string): number {
  return wordsIn(text).length;
}

/** "Pineapple!" or "Okay, pineapple." calls drift. "Let's see if Pineapple notices" doesn't. */
export function callsPineapple(text: string, maxWords: number): boolean {
  return text.split(/[.!?…]+/).some((sentence) => {
    const words = sentence.toLowerCase().match(/[a-z’']+/g) ?? [];
    return (
      words.length <= maxWords &&
      words.some((word) => PINEAPPLE.test(word)) &&
      words.every((word) => PINEAPPLE.test(word) || INTERJECTIONS.has(word))
    );
  });
}

export function saysLetsGo(text: string): boolean {
  return LOCK_PHRASE.test(text);
}

export function recentWindow(
  heard: readonly Heard[],
  nowMs: number,
  windowMs: number,
  maxWords: number,
): Utterance[] {
  const recent: Utterance[] = [];
  let words = 0;
  for (let i = heard.length - 1; i >= 0; i--) {
    const { utterance, heardAtMs } = heard[i]!;
    if (heardAtMs < nowMs - windowMs) break;
    const count = countWords(utterance.text);
    if (words + count > maxWords) {
      if (recent.length === 0) {
        recent.push({ ...utterance, text: wordsIn(utterance.text).slice(-maxWords).join(' ') });
      }
      break;
    }
    recent.unshift(utterance);
    words += count;
  }
  return recent;
}
