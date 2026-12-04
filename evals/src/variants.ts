import { answer, defaultConfig, verdictFor, type Brief, type DriftConfig, type Utterance } from '@day25/drift';
import {
  askTypeSafe,
  driftRequest,
  judgmentsFrom,
  noul,
  questions,
  type DriftRequest,
  type JudgesEnv,
  type NoulQuestion,
} from '@day25/judges';
import { cached } from './cache';
import { readPlanBrief } from './plan-brief';
import type { Judge } from './replay';

export interface VariantContext {
  utterances: Utterance[];
  env: JudgesEnv;
}

export interface Variant {
  description: string;
  config?: Partial<DriftConfig>;
  brief?: (transcript: string) => Promise<Brief | null>;
  judge: (context: VariantContext) => Judge;
}

const SECOND = 1000;
const EARLIER_MS = 120 * SECOND;

const ask = (body: object, env: JudgesEnv) => cached(body, () => askTypeSafe(body, env));

const shipped =
  ({ env }: VariantContext): Judge =>
  async (brief, recent) => {
    const body = driftRequest(brief, recent);
    return judgmentsFrom(await ask(body, env), body);
  };

const withoutContext = (context: VariantContext): Judge => {
  const judge = shipped(context);
  return (brief, recent) => judge({ ...brief, context: '' }, recent);
};

const withEarlier = (question: NoulQuestion): NoulQuestion => ({
  ...question,
  instructions: `\`earlier\` is what was said just before \`recent\`, for context. ${question.instructions}`,
});

const earlier =
  ({ utterances, env }: VariantContext): Judge =>
  async (brief, recent) => {
    const body = driftRequest(brief, recent);
    const from = recent[0]?.startMs ?? 0;
    const before = utterances
      .filter((u) => u.endMs <= from && u.endMs > from - EARLIER_MS)
      .map((u) => u.text)
      .join('\n');
    if (!before) return judgmentsFrom(await ask(body, env), body);
    const request = {
      ...body,
      state: { ...body.state, earlier: before },
      questions: Object.fromEntries(Object.entries(body.questions).map(([name, q]) => [name, withEarlier(q)])),
    };
    return judgmentsFrom(await ask(request, env), body);
  };

const RECENT = '`recent` is what was said in the last minute or two of a meeting.';

const extraQuestions: Record<'aboutTools' | 'tellingStory' | 'storyMakesPoint', NoulQuestion> = {
  aboutTools: {
    type: 'noul',
    instructions: `${RECENT} Is \`recent\` mostly about getting tools, devices or accounts working?`,
    criteria: {
      true: 'People are installing software, sorting out a laptop, camera, microphone, stream or login, or setting up the room, and `brief.purpose` is not about those tools.',
      false: 'People are discussing the subject of `brief.purpose`, even if they mention a tool along the way.',
    },
  },
  tellingStory: {
    type: 'noul',
    instructions: `${RECENT} Is someone in \`recent\` telling a story, an anecdote or an analogy?`,
    criteria: {
      true: 'Someone recounts something that happened to them or to someone else, describes a film, show or game, or draws an analogy from outside the work.',
      false: 'People are discussing the work directly: ideas, decisions, questions and plans.',
    },
  },
  storyMakesPoint: {
    type: 'noul',
    instructions: `${RECENT} Is the story or analogy in \`recent\` being used to make a point about \`brief.purpose\`?`,
    criteria: {
      true: 'The teller connects it to the work, as an example of the problem, an analogy for an idea, or the seed of an idea for `brief.outcome`.',
      false: 'The story stands on its own: nobody connects it to the work, or it is told for fun.',
    },
  },
};

const atomic =
  ({ env }: VariantContext): Judge =>
  async (brief, recent) => {
    const body = driftRequest(brief, recent);
    const request: DriftRequest & { questions: Record<string, NoulQuestion> } = {
      ...body,
      questions: { ...body.questions, ...extraQuestions },
    };
    const answers = await ask(request, env);
    const judgments = judgmentsFrom(answers, body);
    const base = verdictFor(judgments, defaultConfig);
    const yes = (name: string) => answer(noul(answers, name), defaultConfig) === 'yes';
    if (yes('aboutTools') && answer(judgments.steeringBack, defaultConfig) !== 'yes') return { ...judgments, verdict: 'off' };
    if (base === 'off' && yes('tellingStory') && yes('storyMakesPoint')) return { ...judgments, verdict: 'unsure' };
    return judgments;
  };

const VOTES = 4;

const voting = (inner: (context: VariantContext) => Judge) => (context: VariantContext): Judge => {
  const judge = inner(context);
  const recent: number[] = [];
  return async (brief, window) => {
    const judgments = await judge(brief, window);
    const verdict = judgments.verdict ?? verdictFor(judgments, defaultConfig);
    recent.push(verdict === 'off' ? 1 : verdict === 'unsure' ? 0.5 : 0);
    if (recent.length > VOTES) recent.shift();
    const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
    return { ...judgments, verdict: mean >= 0.5 ? 'off' : mean <= 0.25 ? 'on' : 'unsure' };
  };
};

export const variants: Record<string, Variant> = {
  planBrief: {
    description: 'The shipped judge over the last 45 seconds, with a brief built from the day\'s problem and the plan and brief meeting\'s own outcome and agenda.',
    config: { windowMs: 45 * SECOND },
    brief: readPlanBrief,
    judge: shipped,
  },
  planBriefSmoothed: {
    description: 'The plan brief, on the smoothed machine: drift after one off check, recover after two.',
    config: { windowMs: 45 * SECOND, driftAfterOffChecks: 1, recoverChecks: 2 },
    brief: readPlanBrief,
    judge: shipped,
  },
  baseline: {
    description: 'The judge as first shipped: four questions over the last 90 seconds.',
    config: { windowMs: 90 * SECOND },
    judge: shipped,
  },
  window45: {
    description: 'The shipped questions over the last 45 seconds only.',
    config: { windowMs: 45 * SECOND },
    judge: shipped,
  },
  window150: {
    description: 'The shipped questions over the last 2.5 minutes.',
    config: { windowMs: 150 * SECOND, windowMaxWords: 650 },
    judge: shipped,
  },
  earlier: {
    description: 'The shipped questions, plus the 2 minutes before the window sent as `earlier`, so a story can be read against what led into it.',
    judge: earlier,
  },
  atomic: {
    description:
      'Three more questions: is the room getting tools working, is someone telling a story, and does the story make a point about the purpose. Tools count as drift, and drift that is a story making a point is only unsure.',
    judge: atomic,
  },
  thresholds: {
    description: 'The shipped answers read with a narrower unsure band: yes above 0.6, no below 0.4.',
    config: { yesAbove: 0.6, noBelow: 0.4 },
    judge: shipped,
  },
  noContext: {
    description: 'The shipped questions with the brief cut to purpose, outcome and agenda, no context.',
    judge: withoutContext,
  },
  window45thresholds: {
    description: 'The last 45 seconds, read with the narrower unsure band.',
    config: { windowMs: 45 * SECOND, yesAbove: 0.6, noBelow: 0.4 },
    judge: shipped,
  },
  window45noContext: {
    description: 'The last 45 seconds, with no context in the brief.',
    config: { windowMs: 45 * SECOND },
    judge: withoutContext,
  },
  window45smoothed: {
    description: 'The last 45 seconds, with a machine that drifts after one off check and needs two on-topic checks to recover.',
    config: { windowMs: 45 * SECOND, driftAfterOffChecks: 1, recoverChecks: 2 },
    judge: shipped,
  },
  window45smoothedNoContext: {
    description: 'The smoothed machine over the last 45 seconds, with no context in the brief.',
    config: { windowMs: 45 * SECOND, driftAfterOffChecks: 1, recoverChecks: 2 },
    judge: withoutContext,
  },
  window45vote: {
    description: 'The last 45 seconds with no brief context, voting over the last 4 checks: off counts 1, unsure half, and the room is off when the average reaches a half.',
    config: { windowMs: 45 * SECOND },
    judge: voting(withoutContext),
  },
  window45voteSmoothed: {
    description: 'The vote, on the smoothed machine.',
    config: { windowMs: 45 * SECOND, driftAfterOffChecks: 1, recoverChecks: 2 },
    judge: voting(withoutContext),
  },
};
