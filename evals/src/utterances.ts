import { countWords, type Utterance } from '@day25/drift';

export const WORDS_PER_MINUTE = 150;
const MAX_UTTERANCE_WORDS = 40;
const SPEAKER_TURN = /(?=\b(?:Me|Them):\s)/;
const SPEAKER_LABEL = /^(?:Me|Them):\s*/;

export function splitTurns(transcript: string): string[] {
  return transcript
    .split(SPEAKER_TURN)
    .map((turn) => turn.replace(SPEAKER_LABEL, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function sentences(text: string): string[] {
  return text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
}

export function splitLongTurn(turn: string, maxWords = MAX_UTTERANCE_WORDS): string[] {
  if (countWords(turn) <= maxWords) return [turn];
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences(turn)) {
    if (current && countWords(`${current} ${sentence}`) > maxWords) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function toUtterances(transcript: string, wordsPerMinute = WORDS_PER_MINUTE): Utterance[] {
  const msPerWord = 60_000 / wordsPerMinute;
  let clock = 0;
  return splitTurns(transcript)
    .flatMap((turn) => splitLongTurn(turn))
    .map((text) => {
      const startMs = clock;
      clock += Math.round(countWords(text) * msPerWord);
      return { text, startMs, endMs: clock };
    });
}
