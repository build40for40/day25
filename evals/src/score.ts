import { flags, type Flag, type TimedSpan } from './oracle';
import type { ReplayResult } from './replay';

export interface Score {
  idealWarnings: number;
  warningsCaught: number;
  idealPineapples: number;
  pineapplesCaught: number;
  falseWarnings: number;
  falsePineapples: number;
  tiedBackPineapples: number;
  checksInDrift: number;
  offInDrift: number;
  checksOnTopic: number;
  offOnTopic: number;
  unsure: number;
}

const EARLY_MS = 30_000;

export function emptyScore(): Score {
  return {
    idealWarnings: 0,
    warningsCaught: 0,
    idealPineapples: 0,
    pineapplesCaught: 0,
    falseWarnings: 0,
    falsePineapples: 0,
    tiedBackPineapples: 0,
    checksInDrift: 0,
    offInDrift: 0,
    checksOnTopic: 0,
    offOnTopic: 0,
    unsure: 0,
  };
}

export function addScores(a: Score, b: Score): Score {
  return Object.fromEntries(Object.keys(a).map((k) => [k, a[k as keyof Score] + b[k as keyof Score]])) as unknown as Score;
}

export function score(real: ReplayResult, ideal: Flag[], spans: TimedSpan[], tailMs: number): Score {
  const realFlags = flags(real.stages);
  const warnings = realFlags.flatMap((f) => (f.warningMs === null ? [] : [f.warningMs]));
  const pineapples = realFlags.flatMap((f) => (f.pineappleMs === null ? [] : [f.pineappleMs]));
  const during = (t: number, f: Flag) => t >= f.startMs - EARLY_MS && t <= f.endMs + tailMs;
  const spansAt = (t: number, tail: number) => spans.filter((s) => t > s.startMs && t <= s.endMs + tail);
  const idealWarnings = ideal.filter((f) => f.warningMs !== null);
  const idealPineapples = ideal.filter((f) => f.pineappleMs !== null);
  const inDrift = real.checkLog.filter((c) => spansAt(c.atMs, 0).length > 0);
  const onTopic = real.checkLog.filter((c) => spansAt(c.atMs, 0).length === 0);

  return {
    idealWarnings: idealWarnings.length,
    warningsCaught: idealWarnings.filter((f) => warnings.some((t) => during(t, f))).length,
    idealPineapples: idealPineapples.length,
    pineapplesCaught: idealPineapples.filter((f) => pineapples.some((t) => during(t, f))).length,
    falseWarnings: warnings.filter((t) => spansAt(t, tailMs).length === 0).length,
    falsePineapples: pineapples.filter((t) => spansAt(t, tailMs).length === 0).length,
    tiedBackPineapples: pineapples.filter((t) => {
      const hit = spansAt(t, tailMs);
      return hit.length > 0 && hit.every((s) => s.kind === 'story' && s.tiesBack);
    }).length,
    checksInDrift: inDrift.length,
    offInDrift: inDrift.filter((c) => c.verdict === 'off').length,
    checksOnTopic: onTopic.length,
    offOnTopic: onTopic.filter((c) => c.verdict === 'off').length,
    unsure: real.checkLog.filter((c) => c.verdict === 'unsure').length,
  };
}
