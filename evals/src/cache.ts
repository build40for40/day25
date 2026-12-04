import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const cacheDir = new URL('../out/cache/', import.meta.url);

export async function cached<T>(key: unknown, compute: () => Promise<T>, dir: URL = cacheDir): Promise<T> {
  const file = new URL(`${createHash('sha256').update(JSON.stringify(key)).digest('hex')}.json`, dir);
  const hit = await readFile(file, 'utf8').catch(() => null);
  if (hit !== null) return JSON.parse(hit) as T;
  const value = await compute();
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(value));
  return value;
}
