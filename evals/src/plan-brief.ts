import { readFile } from 'node:fs/promises';
import type { Brief } from '@day25/drift';

const problemsFile = new URL('../labels/problems.json', import.meta.url);

export const PLAN_BRIEF_OUTCOME =
  'The 5 Ws for the problem (who it is for, what they need, where and when it happens, and why it matters), then one chosen idea with its user stories, an architecture, and the work divided up between the team.';

export const PLAN_BRIEF_AGENDA = [
  'The 5 Ws: who, what, where, when and why',
  'Throw ideas on the board',
  'Hone in on one idea',
  'User stories for that idea',
  'Architecture for that idea',
  'Divide up the work',
];

export function planBrief(problem: string): Brief {
  return {
    purpose: `Plan and brief the team's build for today's problem. ${problem}`,
    outcome: PLAN_BRIEF_OUTCOME,
    context: 'The team builds one app a day from a problem brought that morning. This meeting turns the problem into a plan for the day.',
    agenda: PLAN_BRIEF_AGENDA,
  };
}

export async function readPlanBrief(transcript: string): Promise<Brief | null> {
  const problems = await readFile(problemsFile, 'utf8').catch(() => null);
  const problem = problems === null ? undefined : (JSON.parse(problems) as Record<string, string>)[transcript];
  return problem ? planBrief(problem) : null;
}
