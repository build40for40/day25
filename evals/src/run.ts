import { readdir } from 'node:fs/promises';

const transcriptsDir = new URL('../transcripts/', import.meta.url);

const files = await readdir(transcriptsDir).catch(() => [] as string[]);
const transcripts = files.filter((name) => name.endsWith('.txt'));

console.log(`Found ${transcripts.length} transcripts in evals/transcripts/. The replay isn't built yet.`);
