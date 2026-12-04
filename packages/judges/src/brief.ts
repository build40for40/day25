import Anthropic from '@anthropic-ai/sdk';
import type { BriefResult } from '@day25/drift';
import { MissingKeyError, type JudgesEnv } from './env';

function claude(env: JudgesEnv): Anthropic {
  if (!env.ANTHROPIC_API_KEY) throw new MissingKeyError('ANTHROPIC_API_KEY');
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
}

export async function writeBrief(_transcript: string, env: JudgesEnv): Promise<BriefResult> {
  claude(env);
  throw new Error('Not built yet');
}
