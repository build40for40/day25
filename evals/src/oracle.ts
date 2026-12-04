import type { Judgments, Stage, Utterance } from '@day25/drift';
import type { Judge } from './replay';

export type DriftKind = 'smallTalk' | 'setup' | 'tangent' | 'story';

export interface DriftSpan {
  from: number;
  to: number;
  kind: DriftKind;
  tiesBack: boolean;
  note: string;
}

export interface TimedSpan extends DriftSpan {
  startMs: number;
  endMs: number;
}

export interface Flag {
  startMs: number;
  warningMs: number | null;
  pineappleMs: number | null;
  endMs: number;
}

export type Peak = 'none' | 'warning' | 'pineapple';

export interface SpanResult {
  span: TimedSpan;
  flag: Flag | null;
  peak: Peak;
  mergedWithPrevious: boolean;
}

const OFF: Judgments = { towardsOutcome: 0, onAgenda: null, smallTalk: 1, steeringBack: 0 };
const ON: Judgments = { towardsOutcome: 1, onAgenda: null, smallTalk: 0, steeringBack: 0 };

export function timeSpans(spans: DriftSpan[], utterances: Utterance[], offsetMs: number): TimedSpan[] {
  return spans.map((span) => ({
    ...span,
    startMs: offsetMs + utterances[span.from]!.startMs,
    endMs: offsetMs + utterances[span.to]!.endMs,
  }));
}

export function oracleJudge(spans: TimedSpan[]): Judge {
  return async (_brief, recent) => {
    const at = recent.at(-1)?.endMs ?? -1;
    return spans.some((s) => at > s.startMs && at <= s.endMs) ? OFF : ON;
  };
}

export function flags(stages: { stage: Stage; atMs: number }[]): Flag[] {
  const out: Flag[] = [];
  let open: Flag | null = null;
  for (const { stage, atMs: at } of stages) {
    if (stage === 'drifting' && !open) open = { startMs: at, warningMs: null, pineappleMs: null, endMs: at };
    else if (!open) continue;
    else if (stage === 'warning') open.warningMs ??= at;
    else if (stage === 'pineapple') open.pineappleMs ??= at;
    else if (stage === 'onTrack' || stage === 'ended') {
      open.endMs = at;
      out.push(open);
      open = null;
    }
  }
  return out;
}

export const peakOf = (flag: Flag | null): Peak =>
  flag?.pineappleMs != null ? 'pineapple' : flag?.warningMs != null ? 'warning' : 'none';

export function attribute(spans: TimedSpan[], machineFlags: Flag[]): SpanResult[] {
  let previous: Flag | null = null;
  return spans.map((span) => {
    const overlap = (f: Flag) => Math.min(f.endMs, span.endMs) - Math.max(f.startMs, span.startMs);
    const flag = machineFlags.filter((f) => overlap(f) >= 0).sort((a, b) => overlap(b) - overlap(a))[0] ?? null;
    const mergedWithPrevious = flag !== null && flag === previous;
    previous = flag;
    return { span, flag, peak: peakOf(flag), mergedWithPrevious };
  });
}

export function spansFor(flag: Flag, results: SpanResult[]): TimedSpan[] {
  return results.filter((r) => r.flag === flag).map((r) => r.span);
}

export function recoveryMs(flag: Flag, results: SpanResult[]): number | null {
  const covered = spansFor(flag, results);
  if (covered.length === 0) return null;
  return flag.endMs - Math.max(...covered.map((s) => s.endMs));
}
