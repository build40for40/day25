import Anthropic from '@anthropic-ai/sdk';
import type { BriefResult } from '@day25/drift';
import { BRIEF_MODEL, BRIEF_SCHEMA, BRIEF_SYSTEM_PROMPT, briefUserMessage } from './brief-prompt';
import { MissingKeyError, type JudgesEnv } from './env';

export class BriefError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BriefError';
  }
}

function claude(env: JudgesEnv): Anthropic {
  if (!env.ANTHROPIC_API_KEY) throw new MissingKeyError('ANTHROPIC_API_KEY');
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
}

const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function toBriefResult(raw: unknown): BriefResult {
  if (typeof raw !== 'object' || raw === null) throw new BriefError('The brief came back malformed.');
  const r = raw as Record<string, unknown>;
  const purpose = clean(r.purpose);
  const outcome = clean(r.outcome);
  const agenda = Array.isArray(r.agenda) ? r.agenda.map(clean).filter(Boolean) : [];
  return {
    purpose,
    outcome,
    context: clean(r.context),
    agenda,
    purposeStated: r.purposeStated === true && purpose !== '',
    outcomeStated: r.outcomeStated === true && outcome !== '',
  };
}

export async function writeBrief(transcript: string, env: JudgesEnv): Promise<BriefResult> {
  const response = await claude(env).beta.messages.create({
    model: BRIEF_MODEL,
    max_tokens: 4096,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: BRIEF_SYSTEM_PROMPT,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: BRIEF_SCHEMA } },
    messages: [{ role: 'user', content: briefUserMessage(transcript) }],
  });

  if (response.stop_reason === 'refusal') throw new BriefError('The brief writer declined this transcript.');
  if (response.stop_reason === 'max_tokens') throw new BriefError('The brief ran too long.');

  const text = response.content.find((block) => block.type === 'text');
  if (!text || text.type !== 'text') throw new BriefError('The brief came back empty.');
  try {
    return toBriefResult(JSON.parse(text.text));
  } catch (err) {
    if (err instanceof BriefError) throw err;
    throw new BriefError('The brief came back malformed.');
  }
}
