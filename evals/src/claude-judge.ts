import Anthropic from '@anthropic-ai/sdk';
import type { Brief, Utterance } from '@day25/drift';
import type { JudgesEnv } from '@day25/judges';
import { cached } from './cache';

const MODEL = 'claude-opus-5-5';

const SYSTEM = `You watch a work meeting through a live transcript and decide whether the room is off topic right now.

You get the meeting's brief (its purpose and the outcome it wants) and \`recent\`: roughly the last 45 seconds of speech, oldest first. The transcript has no speaker names and may be garbled.

The room is off topic when most of \`recent\` is:
- small talk: personal chat, gossip, food, travel, family, jokes that run on
- sorting out tools, laptops, accounts, the stream or the room, when that isn't what the meeting is about
- a tangent about something that doesn't help reach the outcome
- a personal story or anecdote that hasn't been connected to the work

The room is on topic when people are discussing, deciding or brainstorming towards the outcome, even loosely: wild ideas, examples of the problem, questions about the user, and quick jokes in the middle of real work all count as on topic.

Judge only the present: what \`recent\` is mostly about right now.`;

const SCHEMA = {
  type: 'object',
  properties: { offTopic: { type: 'boolean' } },
  required: ['offTopic'],
  additionalProperties: false,
};

export async function claudeOffTopic(brief: Brief, recent: Utterance[], env: JudgesEnv): Promise<boolean> {
  const content = JSON.stringify({
    brief: { purpose: brief.purpose, outcome: brief.outcome, ...(brief.agenda.length > 0 ? { agenda: brief.agenda } : {}) },
    recent: recent.map((u) => u.text).join('\n'),
  });
  return cached({ model: MODEL, system: SYSTEM, content }, async () => {
    const response = await new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }).beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content }],
    });
    if (response.stop_reason === 'refusal') throw new Error('Claude declined this window.');
    const text = response.content.find((block) => block.type === 'text');
    if (!text || text.type !== 'text') throw new Error('Claude sent no answer.');
    return (JSON.parse(text.text) as { offTopic: boolean }).offTopic;
  });
}
