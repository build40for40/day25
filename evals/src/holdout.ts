import { createHash } from 'node:crypto';

export const HOLDOUT_SHARE = 0.3;

const rank = (name: string) => createHash('sha256').update(name).digest('hex');

export function pickHeldOut(names: string[], share = HOLDOUT_SHARE): Set<string> {
  if (names.length < 2) return new Set();
  const count = Math.max(1, Math.round(names.length * share));
  return new Set([...names].sort((a, b) => rank(a).localeCompare(rank(b))).slice(0, count));
}
