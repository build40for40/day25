import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { judgeDrift, writeBrief } from '@day25/judges';
import type { Brief, Utterance } from '@day25/drift';
import { pickHeldOut } from './holdout';
import { replay, type Episode, type ReplayResult } from './replay';
import { toUtterances } from './utterances';

const transcriptsDir = new URL('../transcripts/', import.meta.url);
const outDir = new URL('../out/', import.meta.url);
const fresh = process.argv.includes('--fresh');
const roomCalls = process.argv.includes('--room-calls');
const env = {
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY,
};

const clock = (ms: number) => {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
};

async function briefFor(name: string, transcript: string): Promise<Brief> {
  const file = new URL(`${name}/brief.json`, outDir);
  if (!fresh) {
    const cached = await readFile(file, 'utf8').catch(() => null);
    if (cached) return JSON.parse(cached) as Brief;
  }
  const { purpose, outcome, context, agenda } = await writeBrief(transcript, env);
  const brief = { purpose, outcome, context, agenda };
  await writeFile(file, JSON.stringify(brief, null, 2));
  return brief;
}

function reportText(name: string, heldOut: boolean, brief: Brief, utterances: Utterance[], result: ReplayResult): string {
  const lines = [
    `# ${name}${heldOut ? ' (held out)' : ''}`,
    '',
    `Utterances ${utterances.length}, replayed length ${clock(result.durationMs)}.`,
    `Checks ${result.checks} (failed ${result.failedChecks}), verdicts on ${result.verdicts.on}, off ${result.verdicts.off}, unsure ${result.verdicts.unsure}.`,
    `Pineapples ${result.pineapples} (called by the room ${result.calledByRoom}), time in pineapple territory ${clock(result.territoryMs)}.`,
    '',
    '## Brief',
    '',
    `Purpose: ${brief.purpose}`,
    `Outcome: ${brief.outcome}`,
    `Context: ${brief.context}`,
    `Agenda: ${brief.agenda.join(' | ')}`,
    '',
    '## Warnings and pineapples',
    '',
  ];
  if (result.episodes.length === 0) lines.push('None.');
  result.episodes.forEach((episode: Episode, i) => {
    lines.push(
      `### ${i + 1}. ${episode.kind}${episode.calledByRoom ? ' (called by the room)' : ''} at ${clock(episode.atMs)}`,
      '',
      `Verdict ${episode.verdict ?? 'none yet'}, judgments ${JSON.stringify(episode.judgments)}`,
      '',
      'Label: [ ] right  [ ] wrong',
      '',
      '> ' + episode.window.map((u) => u.text).join('\n> '),
      '',
    );
  });
  return lines.join('\n');
}

const files = (await readdir(transcriptsDir).catch(() => [] as string[])).filter((n) => n.endsWith('.txt')).sort();
if (files.length === 0) {
  console.log('No transcripts in evals/transcripts/. See evals/README.md.');
  process.exit(0);
}

const names = files.map((file) => basename(file, '.txt'));
const heldOut = pickHeldOut(names);
await mkdir(outDir, { recursive: true });

interface Row {
  name: string;
  heldOut: boolean;
  words: number;
  utterances: number;
  result: ReplayResult;
}

const rows: Row[] = await Promise.all(
  names.map(async (name) => {
    await mkdir(new URL(`${name}/`, outDir), { recursive: true });
    const transcript = await readFile(new URL(`${name}.txt`, transcriptsDir), 'utf8');
    const utterances = toUtterances(transcript);
    const brief = await briefFor(name, transcript);
    const result = await replay(utterances, brief, (b, recent) => judgeDrift(b, recent, env), { config: { roomCalls } });
    await writeFile(new URL(`${name}/report.md`, outDir), reportText(name, heldOut.has(name), brief, utterances, result));
    await writeFile(new URL(`${name}/result.json`, outDir), JSON.stringify(result, null, 2));
    console.log(`${name}: ${result.checks} checks, ${result.pineapples} pineapples`);
    return { name, heldOut: heldOut.has(name), words: transcript.split(/\s+/).length, utterances: utterances.length, result };
  }),
);

const summary = [
  '# Eval summary',
  '',
  '| transcript | split | words | replayed | checks | failed | off | unsure | warnings | pineapples | by the room |',
  '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...rows.map(({ name, heldOut: held, words, result: r }) =>
    [
      name,
      held ? 'held out' : 'tuning',
      words,
      clock(r.durationMs),
      r.checks,
      r.failedChecks,
      r.verdicts.off,
      r.verdicts.unsure,
      r.episodes.filter((e) => e.kind === 'warning').length,
      r.pineapples,
      r.calledByRoom,
    ].join(' | ').replace(/^/, '| ').replace(/$/, ' |'),
  ),
  '',
  `Held out: ${[...heldOut].join(', ') || 'none'}`,
  '',
];
await writeFile(new URL('summary.md', outDir), summary.join('\n'));
await writeFile(
  new URL('held-out.json', outDir),
  JSON.stringify({ heldOut: [...heldOut], tuning: names.filter((n) => !heldOut.has(n)) }, null, 2),
);
console.log(summary.join('\n'));
