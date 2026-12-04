import { BriefError, MissingKeyError, writeBrief } from '@day25/judges';
import type { BriefRequest, BriefResponse } from '../api-types';
import type { Env } from '../env';
import { HttpError, error, json, readJson } from '../http';

const MAX_BODY_BYTES = 256 * 1024;
const MAX_TRANSCRIPT_CHARS = 100_000;

function parseRequest(body: unknown): BriefRequest {
  const transcript = (body as Partial<BriefRequest> | null)?.transcript;
  if (typeof transcript !== 'string' || transcript.trim() === '') {
    throw new HttpError(400, 'Send a transcript to write the brief from.');
  }
  if (transcript.length > MAX_TRANSCRIPT_CHARS) throw new HttpError(413, 'That transcript is too long.');
  return { transcript };
}

export async function brief(request: Request, env: Env): Promise<Response> {
  const { transcript } = parseRequest(await readJson(request, MAX_BODY_BYTES));
  if (!env.ANTHROPIC_API_KEY) return error(503, "The brief writer isn't set up yet.");

  try {
    return json((await writeBrief(transcript, env)) satisfies BriefResponse);
  } catch (err) {
    if (err instanceof MissingKeyError) return error(503, "The brief writer isn't set up yet.");
    if (err instanceof BriefError) return error(502, err.message);
    console.error('Brief failed', err instanceof Error ? err.name : typeof err);
    return error(502, "The brief writer isn't answering. Try again in a moment.");
  }
}
