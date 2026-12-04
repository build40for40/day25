import type { Brief, Judgments, Utterance } from '@day25/drift';
import { MissingKeyError, type JudgesEnv } from './env';

export async function judgeDrift(
  _brief: Brief,
  _recent: Utterance[],
  env: JudgesEnv,
): Promise<Judgments> {
  if (!env.TYPESAFE_API_KEY) throw new MissingKeyError('TYPESAFE_API_KEY');
  throw new Error('Not built yet');
}
