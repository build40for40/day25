import type { Brief, Judgments, Utterance } from '@day25/drift';
import { MissingKeyError, type JudgesEnv } from './env';
import { TYPESAFE_MODEL, TYPESAFE_URL, questions, type JudgmentName, type NoulQuestion } from './typesafe-questions';

const TIMEOUT_MS = 10_000;

export class TypeSafeError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'TypeSafeError';
  }
}

export interface DriftRequest {
  model: string;
  state: {
    brief: { purpose: string; outcome: string; context?: string; agenda?: string[] };
    recent: string;
  };
  questions: Partial<Record<JudgmentName, NoulQuestion>>;
}

export function driftRequest(brief: Brief, recent: Utterance[]): DriftRequest {
  const context = brief.context.trim();
  const agenda = brief.agenda.map((item) => item.trim()).filter(Boolean);
  const { onAgenda, ...always } = questions;

  return {
    model: TYPESAFE_MODEL,
    state: {
      brief: {
        purpose: brief.purpose.trim(),
        outcome: brief.outcome.trim(),
        ...(context ? { context } : {}),
        ...(agenda.length > 0 ? { agenda } : {}),
      },
      recent: recent
        .map((utterance) => utterance.text.trim())
        .filter(Boolean)
        .join('\n'),
    },
    questions: agenda.length > 0 ? { ...always, onAgenda } : always,
  };
}

export function noul(answers: Record<string, unknown>, name: string): number {
  const answer = answers[name] as { type?: unknown; noul?: unknown } | undefined;
  const value = answer?.noul;
  if (answer?.type !== 'noul' || typeof value !== 'number' || !(value >= 0 && value <= 1)) {
    throw new TypeSafeError(`TypeSafe sent no usable answer for ${name}`);
  }
  return value;
}

export async function askTypeSafe(body: object, env: JudgesEnv): Promise<Record<string, unknown>> {
  if (!env.TYPESAFE_API_KEY) throw new MissingKeyError('TYPESAFE_API_KEY');

  let response: Response;
  try {
    response = await fetch(TYPESAFE_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TYPESAFE_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new TypeSafeError(`TypeSafe didn't answer: ${err instanceof Error ? err.name : 'unknown error'}`);
  }
  if (!response.ok) throw new TypeSafeError(`TypeSafe answered ${response.status}`, response.status);

  const payload = (await response.json().catch(() => null)) as { answers?: unknown } | null;
  const answers = payload?.answers;
  if (typeof answers !== 'object' || answers === null) throw new TypeSafeError('TypeSafe sent no answers');
  return answers as Record<string, unknown>;
}

export function judgmentsFrom(named: Record<string, unknown>, body: DriftRequest): Judgments {
  return {
    towardsOutcome: noul(named, 'towardsOutcome'),
    onAgenda: body.questions.onAgenda ? noul(named, 'onAgenda') : null,
    smallTalk: noul(named, 'smallTalk'),
    steeringBack: noul(named, 'steeringBack'),
  };
}

export async function judgeDrift(brief: Brief, recent: Utterance[], env: JudgesEnv): Promise<Judgments> {
  const body = driftRequest(brief, recent);
  return judgmentsFrom(await askTypeSafe(body, env), body);
}
