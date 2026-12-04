import type { SessionResponse } from '../api-types';
import type { Env } from '../env';
import { error, json, readJson } from '../http';

const MAX_BODY_BYTES = 1024;
const TOKEN_URL = 'https://token.assemblyai.com/v1/token';
const STREAM_URL = 'wss://streaming.assemblyai.com/v3/ws';
const SPEECH_MODEL = 'assemblyai-stt-3-7-realtime';
const SAMPLE_RATE = 16000;
const ENCODING = 'pcm_s16le';
const TOKEN_REDEEM_SECONDS = 60;
export const MAX_SESSION_SECONDS = 1800;

export async function session(request: Request, env: Env): Promise<Response> {
  await readJson(request, MAX_BODY_BYTES);

  if (!env.ASSEMBLYAI_API_KEY) return error(503, 'Speech to text is not set up yet.');

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const { success } = await env.SESSION_LIMITER.limit({ key: ip });
  if (!success) {
    return error(429, 'Slow down, too many meetings started. Try again in a minute.', { 'retry-after': '60' });
  }

  let upstream: Response;
  try {
    upstream = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { authorization: env.ASSEMBLYAI_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        product: 'streaming',
        expires_in_seconds: TOKEN_REDEEM_SECONDS,
        max_session_duration_seconds: MAX_SESSION_SECONDS,
      }),
    });
  } catch {
    return error(502, 'Could not reach the speech to text service.');
  }

  if (!upstream.ok) {
    console.error('AssemblyAI token request failed', upstream.status);
    return error(502, 'Could not start speech to text. The credit may have run out.');
  }

  const { token } = (await upstream.json().catch(() => ({}))) as { token?: string };
  if (!token) return error(502, 'Speech to text sent back something odd.');

  const params = new URLSearchParams({
    speech_model: SPEECH_MODEL,
    sample_rate: String(SAMPLE_RATE),
    encoding: ENCODING,
    token,
  });

  return json({
    token,
    maxSessionSeconds: MAX_SESSION_SECONDS,
    websocketUrl: `${STREAM_URL}?${params}`,
  } satisfies SessionResponse);
}
