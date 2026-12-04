import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../env';
import { session } from './session';

const env = (over: Partial<Env> = {}, success = true) =>
  ({ ASSEMBLYAI_API_KEY: 'key', SESSION_LIMITER: { limit: async () => ({ success }) }, ...over }) as Env;
const post = () => new Request('https://x/pineapple/api/session', { method: 'POST', body: '{}' });

afterEach(() => vi.unstubAllGlobals());

describe('session', () => {
  it('mints a capped token and returns the websocket url', async () => {
    const fetchMock = vi.fn(async () => Response.json({ token: 'tok', expires_in_seconds: 60 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await session(post(), env());
    const body = (await res.json()) as { token: string; maxSessionSeconds: number; websocketUrl: string };
    expect(body.token).toBe('tok');
    expect(body.maxSessionSeconds).toBe(1800);
    const url = new URL(body.websocketUrl);
    expect(url.host).toBe('streaming.assemblyai.com');
    expect(url.searchParams.get('sample_rate')).toBe('16000');
    expect(url.searchParams.get('token')).toBe('tok');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).max_session_duration_seconds).toBe(1800);
  });

  it('answers 503 without a key', async () => {
    expect((await session(post(), env({ ASSEMBLYAI_API_KEY: undefined }))).status).toBe(503);
  });

  it('answers 429 when rate limited', async () => {
    expect((await session(post(), env({}, false))).status).toBe(429);
  });

  it('answers 502 when AssemblyAI refuses', async () => {
    vi.stubGlobal('fetch', async () => new Response('no', { status: 401 }));
    expect((await session(post(), env())).status).toBe(502);
  });
});
