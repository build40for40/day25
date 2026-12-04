import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { pickHeldOut } from './holdout';
import { outDir, readBrief, readLabels, transcriptNames, transcriptsDir } from './labelled';
import { flags, oracleJudge } from './oracle';
import { replay, replayConfig } from './replay';
import { addScores, emptyScore, score, type Score } from './score';
import { toUtterances } from './utterances';
import { variants } from './variants';

const args = process.argv.slice(2);
const split = args.find((a) => a.startsWith('--split='))?.slice('--split='.length) ?? 'tuning';
const asked = args.filter((a) => !a.startsWith('--'));
const unknown = asked.filter((name) => !variants[name]);
if (unknown.length > 0) {
  console.log(`Unknown variants: ${unknown.join(', ')}. Known: ${Object.keys(variants).join(', ')}.`);
  process.exit(1);
}
const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY };
const variantsDir = new URL('variants/', outDir);

interface VariantScores {
  variant: string;
  description: string;
  split: string;
  transcripts: Record<string, Score>;
  total: Score;
  failedChecks: number;
}

const names = await transcriptNames();
const heldOut = pickHeldOut(names);
const chosen = names.filter((n) => split === 'all' || (split === 'held-out') === heldOut.has(n));

const labelled = (
  await Promise.all(
    chosen.map(async (name) => {
      const utterances = toUtterances(await readFile(new URL(`${name}.txt`, transcriptsDir), 'utf8'));
      const spans = await readLabels(name, utterances);
      const brief = await readBrief(name);
      return spans && brief ? { name, utterances, spans, brief } : null;
    }),
  )
).filter((item) => item !== null);

for (const name of asked) {
  const variant = variants[name]!;
  const config = { ...replayConfig, ...variant.config };
  const results = await Promise.all(
    labelled.map(async ({ name: transcript, utterances, spans, brief: written }) => {
      const brief = (await variant.brief?.(transcript)) ?? written;
      const onClock = utterances.map((u) => ({ ...u, startMs: u.startMs + config.confirmMs, endMs: u.endMs + config.confirmMs }));
      const ideal = flags((await replay(utterances, brief, oracleJudge(spans), { config: variant.config })).stages);
      const real = await replay(utterances, brief, variant.judge({ utterances: onClock, env }), { config: variant.config });
      console.log(`${name} ${transcript}: ${real.checks} checks, ${real.failedChecks} failed`);
      return { transcript, real, score: score(real, ideal, spans, config.windowMs) };
    }),
  );
  const scores: VariantScores = {
    variant: name,
    description: variant.description,
    split,
    transcripts: Object.fromEntries(results.map((r) => [r.transcript, r.score])),
    total: results.reduce((sum, r) => addScores(sum, r.score), emptyScore()),
    failedChecks: results.reduce((sum, r) => sum + r.real.failedChecks, 0),
  };
  await mkdir(new URL(`${name}/`, variantsDir), { recursive: true });
  await writeFile(new URL(`${name}/scores-${split}.json`, variantsDir), JSON.stringify(scores, null, 2));
  for (const r of results) await writeFile(new URL(`${name}/${r.transcript}.json`, variantsDir), JSON.stringify(r.real));
}

const all: VariantScores[] = [];
for (const dir of await readdir(variantsDir).catch(() => [] as string[])) {
  const saved = await readFile(new URL(`${dir}/scores-${split}.json`, variantsDir), 'utf8').catch(() => null);
  if (saved) all.push(JSON.parse(saved) as VariantScores);
}

const pct = (n: number, d: number) => (d === 0 ? '-' : `${Math.round((100 * n) / d)}%`);
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const report = [
  `# Variants, ${split} split`,
  '',
  'Each variant replays the labelled transcripts with the real judge. Ideal warnings and pineapples are what the same timings do with a judge that knows the labels. Caught means the variant raised one during that drift or within a window after it. False means it landed outside any labelled drift. Tied back means a pineapple on a story that tied back.',
  '',
  row(['variant', 'warnings caught', 'pineapples caught', 'false warnings', 'false pineapples', 'tied-back pineapples', 'off in drift', 'off on topic', 'unsure', 'failed checks']),
  row(['---', ...Array(9).fill('---:')]),
  ...all.map(({ variant, total: t, failedChecks }) =>
    row([
      variant,
      `${t.warningsCaught}/${t.idealWarnings}`,
      `${t.pineapplesCaught}/${t.idealPineapples}`,
      t.falseWarnings,
      t.falsePineapples,
      t.tiedBackPineapples,
      pct(t.offInDrift, t.checksInDrift),
      pct(t.offOnTopic, t.checksOnTopic),
      pct(t.unsure, t.checksInDrift + t.checksOnTopic),
      failedChecks,
    ]),
  ),
  '',
  ...all.map(({ variant, description }) => `- **${variant}:** ${description}`),
  '',
];
await writeFile(new URL(`compare-${split}.md`, outDir), report.join('\n'));
console.log(report.join('\n'));
