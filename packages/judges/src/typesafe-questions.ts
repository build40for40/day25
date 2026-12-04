import type { Judgments } from '@day25/drift';

export const TYPESAFE_URL = 'https://api.typesafe.ai/v1/systemone';
export const TYPESAFE_MODEL = 'jev-1.14.0';

export type JudgmentName = keyof Judgments;

export interface NoulQuestion {
  type: 'noul';
  instructions: string;
  criteria: { true: string; false: string };
}

export const questions: Record<JudgmentName, NoulQuestion> = {
  towardsOutcome: {
    type: 'noul',
    instructions:
      '`recent` is what was said in the last minute or two of a meeting. Is the conversation in `recent` working towards `brief.outcome`?',
    criteria: {
      true: 'People are discussing, deciding or gathering what they need to reach `brief.outcome`. A detour into background that bears on it, such as the client, the budget, a constraint or an option already ruled out, still counts.',
      false:
        "People are talking about something that doesn't help reach `brief.outcome`, such as another project, weekend plans, the weather or lunch.",
    },
  },
  onAgenda: {
    type: 'noul',
    instructions: '`recent` is what was said in the last minute or two of a meeting. Is `recent` discussing an item from `brief.agenda`?',
    criteria: {
      true: 'Most of `recent` is about one of the items in `brief.agenda`, even if people word it differently.',
      false: 'Most of `recent` is about something that appears nowhere in `brief.agenda`, such as another client, last night\'s match or plans for the weekend.',
    },
  },
  smallTalk: {
    type: 'noul',
    instructions: '`recent` is what was said in the last minute or two of a meeting. Is `recent` mostly social chat unrelated to the meeting?',
    criteria: {
      true: 'Most of `recent` is chitchat that has nothing to do with `brief.purpose`: holidays, weekend plans, sport, the weather, food, gossip or jokes.',
      false: 'Most of `recent` is about the work in `brief`, even if the tone is relaxed or there is a quick greeting or joke along the way.',
    },
  },
  steeringBack: {
    type: 'noul',
    instructions:
      '`recent` is what was said in the last minute or two of a meeting. Does someone in `recent` try to bring the conversation back to `brief.purpose` after it wandered off?',
    criteria: {
      true: 'The talk had moved away from `brief.purpose` and someone tries to bring it back, for example "anyway, back to the brief", "we should get back to the agenda" or "let\'s park that for now".',
      false: 'Nobody redirects the conversation. People who were already on topic and move on to the next point are not bringing it back.',
    },
  },
};
