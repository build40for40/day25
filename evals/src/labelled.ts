import { readdir, readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Brief, Utterance } from '@day25/drift';
import { timeSpans, type DriftSpan, type TimedSpan } from './oracle';
import { replayConfig } from './replay';

export const transcriptsDir = new URL('../transcripts/', import.meta.url);
export const outDir = new URL('../out/', import.meta.url);
const labelsDir = new URL('../labels/', import.meta.url);

export async function transcriptNames(): Promise<string[]> {
  const files = await readdir(transcriptsDir).catch(() => [] as string[]);
  return files.filter((n) => n.endsWith('.txt')).sort().map((file) => basename(file, '.txt'));
}

export async function readLabels(name: string, utterances: Utterance[]): Promise<TimedSpan[] | null> {
  const labels = await readFile(new URL(`${name}.json`, labelsDir), 'utf8').catch(() => null);
  if (labels === null) return null;
  return timeSpans((JSON.parse(labels) as { spans: DriftSpan[] }).spans, utterances, replayConfig.confirmMs);
}

export async function readBrief(name: string): Promise<Brief | null> {
  const brief = await readFile(new URL(`${name}/brief.json`, outDir), 'utf8').catch(() => null);
  return brief === null ? null : (JSON.parse(brief) as Brief);
}
