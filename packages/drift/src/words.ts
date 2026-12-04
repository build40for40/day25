import type { Utterance } from './types';

export interface Heard {
  utterance: Utterance;
  heardAtMs: number;
}

const PINEAPPLE = /\bpineapples?\b/i;
const LOCK_PHRASE = /\bpineapple\b[\s,.!?;:-]*\blet[’']?s\s+go\b/i;

export function wordsIn(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

export function countWords(text: string): number {
  return wordsIn(text).length;
}

export function saysPineapple(text: string): boolean {
  return PINEAPPLE.test(text);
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
