import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Brief, DriftConfig, Utterance } from '@day25/drift';
import { clock } from './clock';
import { pickHeldOut } from './holdout';
import {
  attribute,
  type DriftSpan,
  type Flag,
  flags,
  oracleJudge,
  recoveryMs,
  type SpanResult,
  spansFor,
  type TimedSpan,
  timeSpans,
} from './oracle';
import { replay, replayConfig, type Episode } from './replay';
import { toUtterances } from './utterances';

const transcriptsDir = new URL('../transcripts/', import.meta.url);
const outDir = new URL('../out/', import.meta.url);
const labelsDir = new URL('../labels/', import.meta.url);
const SECOND = 1000;
const offset = replayConfig.confirmMs;

const SWEEP: Pick<DriftConfig, 'freeDriftMs' | 'warningMs'>[] = [
  { freeDriftMs: 45 * SECOND, warningMs: 90 * SECOND },
  { freeDriftMs: 30 * SECOND, warningMs: 60 * SECOND },
  { freeDriftMs: 45 * SECOND, warningMs: 60 * SECOND },
  { freeDriftMs: 60 * SECOND, warningMs: 90 * SECOND },
  { freeDriftMs: 60 * SECOND, warningMs: 120 * SECOND },
  { freeDriftMs: 90 * SECOND, warningMs: 90 * SECOND },
];
const LONG_DRIFT_MS = 120 * SECOND;
const BUCKETS = [30, 45, 90, 135, 180, 300].map((s) => s * SECOND);

interface Labelled {
  name: string;
  heldOut: boolean;
  utterances: Utterance[];
  spans: TimedSpan[];
  brief: Brief;
  realEpisodes: Episode[] | null;
}

interface Run {
  flags: Flag[];
  results: SpanResult[];
}

const length = (s: TimedSpan) => s.endMs - s.startMs;
const median = (xs: number[]) => {
  if (xs.length === 0) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
};
const maybeClock = (ms: number | null) => (ms === null ? '-' : clock(ms));
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const tiedBackOnly = (flag: Flag, results: SpanResult[]) => {
  const covered = spansFor(flag, results);
  return covered.length > 0 && covered.every((s) => s.kind === 'story' && s.tiesBack);
};

async function run(item: Labelled, config: Partial<DriftConfig> = {}): Promise<Run> {
  const result = await replay(item.utterances, item.brief, oracleJudge(item.spans), { config });
  const machineFlags = flags(result.stages);
  return { flags: machineFlags, results: attribute(item.spans, machineFlags) };
}

function realMatches(span: TimedSpan, episodes: Episode[]): Episode[] {
  return episodes.filter((e) => e.atMs >= span.startMs && e.atMs <= span.endMs + replayConfig.windowMs);
}

function falseAlarms(spans: TimedSpan[], episodes: Episode[]): Episode[] {
  return episodes.filter((e) => !spans.some((s) => realMatches(s, [e]).length > 0));
}

function detail(item: Labelled, current: Run): string {
  const lines = [
    `# ${item.name} timings`,
    '',
    'Times are on the replay clock, the same as report.md: 10 seconds after the transcript time in utterances.txt.',
    '',
    row(['#', 'utterances', 'kind', 'starts', 'length', 'peak', 'warning', 'pineapple', 'back on track', 'recovery', 'real judge', 'note']),
    row(Array(12).fill('---')),
  ];
  current.results.forEach(({ span, flag, peak, mergedWithPrevious }, i) => {
    const real = item.realEpisodes ? realMatches(span, item.realEpisodes) : [];
    const lastUnderFlag = flag !== null && current.results[i + 1]?.flag !== flag;
    lines.push(
      row([
        i + 1,
        `${span.from}-${span.to}`,
        `${span.kind}${span.tiesBack ? ' (ties back)' : ''}`,
        clock(span.startMs),
        clock(length(span)),
        mergedWithPrevious ? `${peak} (same flag as above)` : peak,
        maybeClock(flag?.warningMs ?? null),
        maybeClock(flag?.pineappleMs ?? null),
        flag ? clock(flag.endMs) : '-',
        flag && lastUnderFlag && peak !== 'none' ? `+${clock(flag.endMs - span.endMs)}` : '-',
        real.map((e) => `${e.kind} ${clock(e.atMs)}`).join(', ') || '-',
        span.note,
      ]),
    );
  });
  if (item.realEpisodes) {
    const alarms = falseAlarms(item.spans, item.realEpisodes);
    lines.push('', `Real judge alerts outside any labelled drift: ${alarms.map((e) => `${e.kind} ${clock(e.atMs)}`).join(', ') || 'none'}.`);
  }
  return lines.join('\n') + '\n';
}

const files = (await readdir(transcriptsDir).catch(() => [] as string[])).filter((n) => n.endsWith('.txt')).sort();
const names = files.map((file) => basename(file, '.txt'));
const heldOut = pickHeldOut(names);
const labelled: Labelled[] = [];

for (const name of names) {
  const utterances = toUtterances(await readFile(new URL(`${name}.txt`, transcriptsDir), 'utf8'));
  await mkdir(new URL(`${name}/`, outDir), { recursive: true });
  const lines = utterances.map((u, i) => `#${i} ${clock(offset + u.startMs)} ${u.text}`);
  await writeFile(new URL(`${name}/utterances.txt`, outDir), lines.join('\n') + '\n');

  const labels = await readFile(new URL(`${name}.json`, labelsDir), 'utf8').catch(() => null);
  if (!labels) continue;
  const { spans } = JSON.parse(labels) as { spans: DriftSpan[] };
  const brief = JSON.parse(await readFile(new URL(`${name}/brief.json`, outDir), 'utf8')) as Brief;
  const real = await readFile(new URL(`${name}/result.json`, outDir), 'utf8').catch(() => null);
  labelled.push({
    name,
    heldOut: heldOut.has(name),
    utterances,
    spans: timeSpans(spans, utterances, offset),
    brief,
    realEpisodes: real ? (JSON.parse(real) as { episodes: Episode[] }).episodes : null,
  });
}

if (labelled.length === 0) {
  console.log('Wrote utterances.txt for each transcript. Label drift in evals/labels/<name>.json, then run this again.');
  process.exit(0);
}

const current = new Map<string, Run>();
for (const item of labelled) {
  const result = await run(item);
  current.set(item.name, result);
  await writeFile(new URL(`${item.name}/timings.md`, outDir), detail(item, result));
}

const allSpans = labelled.flatMap((item) => item.spans);
const allFlags = labelled.flatMap((item) => current.get(item.name)!.flags.map((flag) => ({ flag, item })));
const pineappleFlags = allFlags.filter(({ flag }) => flag.pineappleMs !== null);
const warningOnlyFlags = allFlags.filter(({ flag }) => flag.warningMs !== null && flag.pineappleMs === null);
const recoveries = (list: typeof allFlags) =>
  list.map(({ flag, item }) => recoveryMs(flag, current.get(item.name)!.results)).filter((ms): ms is number => ms !== null);

const report = [
  '# Timings',
  '',
  `Labelled drift from ${labelled.length} transcripts, replayed through the drift machine with a judge that knows the labels: every check is off while the newest utterance sits in a labelled stretch and on otherwise. That isolates the timings from the real judge. Checks still follow the machine's cadence (every ${replayConfig.checkEveryMs / SECOND}s or ${replayConfig.checkMinNewWords} new words, answered ${2}s later).`,
  '',
  `Current timings: a warning after ${replayConfig.freeDriftMs / SECOND}s of drift, the pineapple ${replayConfig.warningMs / SECOND}s later, again every ${replayConfig.repeatMs / SECOND}s. Drift starts after ${replayConfig.driftAfterOffChecks} off-topic checks in a row, and the room is back on track after ${replayConfig.recoverChecks} on-topic check.`,
  '',
  '## Per transcript, current timings',
  '',
  row(['transcript', 'split', 'stretches', 'drift time', 'over 45s', 'warnings', 'pineapples', 'on tied-back stories', 'median recovery', 'real warnings', 'real pineapples', 'real on labelled drift', 'real false alarms']),
  row(['---', '---', ...Array(11).fill('---:')]),
  ...labelled.map((item) => {
    const { flags: f, results } = current.get(item.name)!;
    const pineapples = f.filter((x) => x.pineappleMs !== null);
    const real = item.realEpisodes ?? [];
    return row([
      item.name,
      item.heldOut ? 'held out' : 'tuning',
      item.spans.length,
      clock(item.spans.reduce((sum, s) => sum + length(s), 0)),
      item.spans.filter((s) => length(s) > 45 * SECOND).length,
      f.filter((x) => x.warningMs !== null).length,
      pineapples.length,
      pineapples.filter((x) => tiedBackOnly(x, results)).length,
      maybeClock(median(f.filter((x) => x.warningMs !== null).map((x) => recoveryMs(x, results)).filter((ms): ms is number => ms !== null))),
      real.filter((e) => e.kind === 'warning').length,
      real.filter((e) => e.kind === 'pineapple').length,
      real.length - falseAlarms(item.spans, real).length,
      falseAlarms(item.spans, real).length,
    ]);
  }),
  '',
  'Real columns come from the last `pnpm eval` run. An alert counts as on labelled drift when it lands inside a stretch or within the 90s window after it.',
  '',
  '## How long the drift lasts',
  '',
  row(['kind', 'stretches', ...BUCKETS.map((b, i) => `${i === 0 ? 'under' : `${clock(BUCKETS[i - 1]!)} to`} ${clock(b)}`), `over ${clock(BUCKETS.at(-1)!)}`]),
  row(['---', ...Array(BUCKETS.length + 2).fill('---:')]),
  ...(['smallTalk', 'setup', 'tangent', 'story', 'all'] as const).map((kind) => {
    const spans = kind === 'all' ? allSpans : allSpans.filter((s) => s.kind === kind);
    const counts = [...BUCKETS, Number.POSITIVE_INFINITY].map(
      (b, i) => spans.filter((s) => length(s) >= (i === 0 ? 0 : BUCKETS[i - 1]!) && length(s) < b).length,
    );
    return row([kind, spans.length, ...counts]);
  }),
  '',
  `Stories that tie back: ${allSpans.filter((s) => s.tiesBack).length}, median length ${maybeClock(median(allSpans.filter((s) => s.tiesBack).map(length)))}.`,
  '',
  '## Recovery, current timings',
  '',
  'From the end of the labelled drift to the machine being back on track.',
  '',
  row(['after', 'flags', 'median', 'longest']),
  row(['---', '---:', '---:', '---:']),
  row(['a warning', warningOnlyFlags.length, maybeClock(median(recoveries(warningOnlyFlags))), maybeClock(Math.max(0, ...recoveries(warningOnlyFlags)))]),
  row(['a pineapple', pineappleFlags.length, maybeClock(median(recoveries(pineappleFlags))), maybeClock(Math.max(0, ...recoveries(pineappleFlags)))]),
  '',
  `Pineapples stayed lit for a median of ${maybeClock(median(pineappleFlags.map(({ flag }) => flag.endMs - flag.pineappleMs!)))}.`,
  '',
  '## Other timings',
  '',
  'Same labels, different grace periods. Tied-back pineapples are pineapples where every stretch under them is a story that tied back, which should never light. Long drift missed is stretches over 2 minutes that never reached a pineapple.',
  '',
  row(['warning after', 'pineapple after', 'warnings', 'pineapples', 'tied-back pineapples', 'long drift missed', 'median drift start to pineapple']),
  row(['---:', '---:', '---:', '---:', '---:', '---:', '---:']),
];

for (const config of SWEEP) {
  const runs = await Promise.all(labelled.map(async (item) => ({ item, run: await run(item, config) })));
  const f = runs.flatMap(({ run: r }) => r.flags.map((flag) => ({ flag, results: r.results })));
  const pineapples = f.filter(({ flag }) => flag.pineappleMs !== null);
  report.push(
    row([
      clock(config.freeDriftMs),
      clock(config.freeDriftMs + config.warningMs),
      f.filter(({ flag }) => flag.warningMs !== null).length,
      pineapples.length,
      pineapples.filter(({ flag, results }) => tiedBackOnly(flag, results)).length,
      runs.flatMap(({ run: r }) => r.results).filter((r) => length(r.span) > LONG_DRIFT_MS && r.peak !== 'pineapple').length,
      maybeClock(median(pineapples.map(({ flag, results }) => flag.pineappleMs! - spansFor(flag, results)[0]!.startMs))),
    ]),
  );
}

await writeFile(new URL('timings.md', outDir), report.join('\n') + '\n');
console.log(report.join('\n'));
