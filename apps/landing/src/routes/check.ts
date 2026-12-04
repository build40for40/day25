import type { Utterance } from '@day25/drift';
import { TypeSafeError, judgeDrift } from '@day25/judges';
import type { CheckRequest, CheckResponse } from '../api-types';
import type { Env } from '../env';
import { HttpError, error, json, readJson } from '../http';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_UTTERANCES = 200;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const isUtterance = (value: unknown): value is Utterance =>
  isRecord(value) && isString(value.text) && isTime(value.startMs) && isTime(value.endMs);

function parseCheck(body: unknown): CheckRequest {
  if (!isRecord(body)) throw new HttpError(400, 'Send { brief, recent }.');
  const { brief, recent } = body;

  if (
    !isRecord(brief) ||
    !isString(brief.purpose) ||
    !isString(brief.outcome) ||
    !isString(brief.context) ||
    !Array.isArray(brief.agenda) ||
    !brief.agenda.every(isString)
  ) {
    throw new HttpError(400, 'The brief needs a purpose, outcome, context and agenda.');
  }
  if (!brief.purpose.trim() && !brief.outcome.trim()) {
    throw new HttpError(400, 'The brief needs a purpose or an outcome.');
  }

  if (!Array.isArray(recent) || recent.length > MAX_UTTERANCES || !recent.every(isUtterance)) {
    throw new HttpError(400, 'Send recent as a list of utterances.');
  }
  if (!recent.some((utterance) => utterance.text.trim())) {
    throw new HttpError(400, 'Nothing has been said yet.');
  }

  return {
    brief: { purpose: brief.purpose, outcome: brief.outcome, context: brief.context, agenda: brief.agenda },
    recent,
  };
}

export async function check(request: Request, env: Env): Promise<Response> {
  if (!env.TYPESAFE_API_KEY) return error(503, "The drift judge isn't set up yet.");

  const { brief, recent } = parseCheck(await readJson(request, MAX_BODY_BYTES));
  try {
    const judgments = await judgeDrift(brief, recent, env);
    return json({ judgments } satisfies CheckResponse);
  } catch (err) {
    if (!(err instanceof TypeSafeError)) throw err;
    console.error('TypeSafe failed', err.status ?? err.message);
    return error(502, "The drift judge didn't answer. Try again.");
  }
}
